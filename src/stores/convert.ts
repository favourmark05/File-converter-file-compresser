import { defineStore } from 'pinia'
import { computed, markRaw, ref, watch } from 'vue'
import { MAX_FILE_SIZE } from '@/types'
import {
  DEFAULT_CONVERT_OPTIONS,
  type ConvertInput,
  type ConvertOptions,
  type SourceInfo,
  type TargetFormat,
  type UnsupportedSource,
} from '@/types/convert'
import {
  COMBINABLE,
  TARGETS,
  defaultTarget,
  fidelityOf,
  needsMainThread,
  targetsFor,
  type FidelityInfo,
} from '@/converters/formats'
import { formatBytes } from '@/utils/format'
import { extensionOf, sizeBucket, track } from '@/utils/analytics'
import { useWorkerPool } from '@/composables/useWorkerPool'

export type ConvertStatus = 'detecting' | 'ready' | 'converting' | 'done' | 'failed' | 'unsupported'

export interface ConvertedOutput {
  name: string
  blob: Blob
  size: number
}

export interface ConvertItem {
  id: string
  file: File
  name: string
  size: number
  source?: SourceInfo
  unsupportedReason?: string
  target?: TargetFormat
  status: ConvertStatus
  progress: number
  stage: string
  outputs: ConvertedOutput[]
  warnings: string[]
  error?: string
}

export interface CombinedResult {
  id: string
  target: TargetFormat
  names: string[]
  output: ConvertedOutput
  warnings: string[]
}

const OPTIONS_KEY = 'slimfile:convert-options'

function loadOptions(): ConvertOptions {
  try {
    const raw = localStorage.getItem(OPTIONS_KEY)
    // "Combine" is a per-session choice; it is never restored.
    return raw
      ? {
          ...DEFAULT_CONVERT_OPTIONS,
          ...(JSON.parse(raw) as Partial<ConvertOptions>),
          combine: false,
        }
      : { ...DEFAULT_CONVERT_OPTIONS }
  } catch {
    return { ...DEFAULT_CONVERT_OPTIONS }
  }
}

let counter = 0

export const useConvertStore = defineStore('convert', () => {
  const items = ref<ConvertItem[]>([])
  const combined = ref<CombinedResult[]>([])
  const options = ref<ConvertOptions>(loadOptions())
  const combining = ref(false)
  const combineError = ref<string>()

  watch(
    options,
    (v) => {
      try {
        localStorage.setItem(OPTIONS_KEY, JSON.stringify(v))
      } catch {
        /* ignore */
      }
    },
    { deep: true },
  )

  const get = (id: string) => items.value.find((i) => i.id === id)
  const ready = computed(() =>
    items.value.filter(
      (i) =>
        i.source &&
        i.target &&
        (i.status === 'ready' || i.status === 'done' || i.status === 'failed'),
    ),
  )
  const busy = computed(
    () =>
      items.value.some((i) => i.status === 'detecting' || i.status === 'converting') ||
      combining.value,
  )

  /** Targets every convertible file supports – for the "Convert all to" picker. */
  const commonTargets = computed<TargetFormat[]>(() => {
    const sources = items.value.filter((i) => i.source).map((i) => i.source!.kind)
    if (!sources.length) return []
    const [first, ...rest] = sources.map(targetsFor)
    return (first ?? []).filter((t) => rest.every((ts) => ts.includes(t)))
  })

  /** Combining is possible when ≥ 2 files share a combinable target. */
  const combineTarget = computed<TargetFormat | undefined>(() => {
    const targets = new Set(ready.value.map((i) => i.target))
    if (ready.value.length < 2 || targets.size !== 1) return undefined
    const t = [...targets][0]
    return t && COMBINABLE.has(t) ? t : undefined
  })

  function fidelity(item: ConvertItem): FidelityInfo | undefined {
    return item.source && item.target
      ? fidelityOf(item.source.kind, item.target, options.value)
      : undefined
  }

  async function addFiles(files: Iterable<File>): Promise<void> {
    const { detectSource } = await import('@/converters/detect')
    const added: Promise<void>[] = []
    for (const file of files) {
      const item: ConvertItem = {
        id: `c${++counter}-${Date.now().toString(36)}`,
        file: markRaw(file),
        name: file.name,
        size: file.size,
        status: 'detecting',
        progress: 0,
        stage: 'Detecting type',
        outputs: [],
        warnings: [],
      }
      items.value.push(item)
      added.push(
        (async () => {
          const it = get(item.id)!
          if (file.size > MAX_FILE_SIZE) {
            it.status = 'unsupported'
            it.unsupportedReason = `This file is ${formatBytes(file.size)}; the limit is ${formatBytes(MAX_FILE_SIZE, 0)}.`
            return
          }
          let detected: SourceInfo | UnsupportedSource
          try {
            detected = await detectSource(file, file.name)
          } catch {
            detected = {
              kind: 'unsupported',
              label: 'Unreadable file',
              reason: 'The file could not be read.',
            }
          }
          if (detected.kind === 'unsupported') {
            track('Convert unsupported', { ext: extensionOf(file.name) })
            it.status = 'unsupported'
            it.unsupportedReason = detected.reason
            it.source = undefined
            it.stage = detected.label
            return
          }
          it.source = detected
          it.target = defaultTarget(detected.kind)
          it.status = 'ready'
          it.stage = ''
        })(),
      )
    }
    await Promise.all(added)
  }

  function setTarget(id: string, target: TargetFormat): void {
    const it = get(id)
    if (!it || it.status === 'converting') return
    it.target = target
    if (it.status === 'done' || it.status === 'failed') resetItem(it)
  }

  function setAllTargets(target: TargetFormat): void {
    for (const it of items.value)
      if (it.source && targetsFor(it.source.kind).includes(target)) setTarget(it.id, target)
  }

  function resetItem(it: ConvertItem) {
    it.status = 'ready'
    it.outputs = []
    it.warnings = []
    it.error = undefined
    it.progress = 0
  }

  async function buildInput(
    it: ConvertItem,
    target: TargetFormat,
    onProgress: (p: number, s: string) => void,
  ): Promise<ConvertInput> {
    const kind = it.source!.kind
    if (needsMainThread(kind, target)) {
      const { prepareOnMainThread } = await import('@/converters/prepare')
      const models = await prepareOnMainThread(it.file, kind, target, options.value, onProgress)
      return { name: it.name, kind, models }
    }
    return { name: it.name, kind, buffer: await it.file.arrayBuffer() }
  }

  async function convert(id: string): Promise<void> {
    const it = get(id)
    if (!it?.source || !it.target || it.status === 'converting') return
    const target = it.target
    resetItem(it)
    it.status = 'converting'
    it.stage = 'Starting'
    const progress = (p: number, stage: string) => {
      const cur = get(id)
      if (!cur) return
      cur.progress = p
      cur.stage = stage
    }
    try {
      const input = await buildInput(it, target, (p, s) => progress(p * 0.5, s))
      const prepared = !!input.models
      const result = await useWorkerPool().convert(
        {
          inputs: [input],
          target,
          options: { ...options.value, combine: false },
          outputBaseName: it.name,
        },
        (p, s) => progress(prepared ? 0.5 + p * 0.5 : p, s),
      )
      const cur = get(id)
      if (!cur) return
      cur.outputs = result.outputs.map((o) =>
        markRaw({
          name: o.name,
          size: o.buffer.byteLength,
          blob: new Blob([o.buffer], { type: o.mime }),
        }),
      )
      cur.warnings = result.warnings
      cur.status = 'done'
      cur.progress = 1
      cur.stage = 'Done'
      track('Convert', {
        from: it.source.kind,
        to: target,
        result: 'done',
        size: sizeBucket(it.size),
      })
    } catch (err) {
      track('Convert', { from: it.source.kind, to: target, result: 'failed' })
      const cur = get(id)
      if (!cur) return
      cur.status = 'failed'
      cur.error = err instanceof Error ? err.message : 'The conversion failed.'
    }
  }

  async function convertAll(): Promise<void> {
    if (options.value.combine && combineTarget.value) {
      await combineAll()
      return
    }
    await Promise.all(
      items.value
        .filter((i) => i.source && i.target && i.status !== 'converting')
        .map((i) => convert(i.id)),
    )
  }

  /** Converts every ready file to the shared target and merges them into one output. */
  async function combineAll(): Promise<void> {
    const target = combineTarget.value
    if (!target) return
    const group = [...ready.value]
    combining.value = true
    combineError.value = undefined
    for (const it of group) {
      resetItem(it)
      it.status = 'converting'
      it.stage = 'Waiting to combine'
    }
    try {
      const inputs: ConvertInput[] = []
      for (const it of group)
        inputs.push(
          await buildInput(it, target, (p, s) => ((it.progress = p * 0.5), (it.stage = s))),
        )
      const base = `combined-${new Date().toISOString().slice(0, 10)}`
      const result = await useWorkerPool().convert(
        { inputs, target, options: { ...options.value, combine: true }, outputBaseName: base },
        (p, s) => group.forEach((it) => ((it.progress = 0.5 + p * 0.5), (it.stage = s))),
      )
      const out = result.outputs[0]!
      combined.value.unshift(
        markRaw({
          id: `m${++counter}`,
          target,
          names: group.map((g) => g.name),
          output: {
            name: out.name,
            size: out.buffer.byteLength,
            blob: new Blob([out.buffer], { type: out.mime }),
          },
          warnings: result.warnings,
        }),
      )
      track('Combine', { to: target, files: String(group.length), result: 'done' })
      for (const it of group) {
        it.status = 'ready'
        it.stage = ''
        it.progress = 0
      }
    } catch (err) {
      combineError.value = err instanceof Error ? err.message : 'Combining failed.'
      track('Combine', { to: target, files: String(group.length), result: 'failed' })
      for (const it of group) {
        it.status = 'ready'
        it.stage = ''
      }
    } finally {
      combining.value = false
    }
  }

  function remove(id: string): void {
    items.value = items.value.filter((i) => i.id !== id)
  }

  function removeCombined(id: string): void {
    combined.value = combined.value.filter((c) => c.id !== id)
  }

  function clear(): void {
    items.value = items.value.filter((i) => i.status === 'converting' || i.status === 'detecting')
    combined.value = []
  }

  return {
    items,
    combined,
    options,
    combining,
    combineError,
    busy,
    commonTargets,
    combineTarget,
    fidelity,
    addFiles,
    setTarget,
    setAllTargets,
    convert,
    convertAll,
    remove,
    removeCombined,
    clear,
    targetsFor,
    TARGETS,
  }
})
