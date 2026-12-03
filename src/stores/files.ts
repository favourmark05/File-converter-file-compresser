import { defineStore } from 'pinia'
import { computed, markRaw, ref } from 'vue'
import {
  MAX_FILE_SIZE,
  type DetectedType,
  type JobStatus,
  type OptimizeMode,
  type OptimizeOptions,
} from '@/types'
import { formatBytes } from '@/utils/format'
import { savingsBucket, sizeBucket, track } from '@/utils/analytics'
import { useWorkerPool } from '@/composables/useWorkerPool'
import { useSettingsStore } from './settings'

export interface OptimizedOutput {
  blob: Blob
  name: string
  size: number
  mime: string
  verification: string
}

export interface FileItem {
  id: string
  file: File
  name: string
  size: number
  status: JobStatus
  progress: number
  stage: string
  detected?: DetectedType
  output?: OptimizedOutput
  message?: string
  mode: OptimizeMode
  durationMs?: number
}

let counter = 0

export const useFilesStore = defineStore('files', () => {
  const items = ref<FileItem[]>([])
  const settings = useSettingsStore()

  const finished = computed(() =>
    items.value.filter((i) => i.status === 'verified' || i.status === 'no-gain'),
  )
  const busy = computed(() =>
    items.value.some((i) => i.status === 'queued' || i.status === 'processing'),
  )
  const totals = computed(() => {
    let original = 0
    let optimized = 0
    for (const i of finished.value) {
      original += i.size
      optimized += i.output?.size ?? i.size
    }
    return { original, optimized, saved: original - optimized, count: finished.value.length }
  })
  const hasResults = computed(() => items.value.some((i) => i.status === 'verified'))

  function get(id: string): FileItem | undefined {
    return items.value.find((i) => i.id === id)
  }

  function addFiles(files: Iterable<File>): void {
    const options = settings.snapshot()
    for (const file of files) {
      const item: FileItem = {
        id: `f${++counter}-${Date.now().toString(36)}`,
        // Files and Blobs must not be wrapped in reactive proxies.
        file: markRaw(file),
        name: file.name,
        size: file.size,
        status: 'queued',
        progress: 0,
        stage: 'Queued',
        mode: options.mode,
      }
      items.value.push(item)
      if (file.size > MAX_FILE_SIZE) {
        fail(
          item.id,
          `This file is ${formatBytes(file.size)} – the limit is ${formatBytes(MAX_FILE_SIZE, 0)} so the browser does not run out of memory.`,
        )
        continue
      }
      void process(item.id, options)
    }
  }

  async function process(id: string, options: OptimizeOptions): Promise<void> {
    const item = get(id)
    if (!item) return
    let buffer: ArrayBuffer
    try {
      buffer = await item.file.arrayBuffer()
    } catch {
      fail(id, 'The file could not be read. It may have been moved or deleted.')
      return
    }
    try {
      const result = await useWorkerPool().run({
        name: item.name,
        buffer, // transferred to the worker – not copied
        options,
        onProgress: (progress, stage) => {
          const it = get(id)
          if (!it) return
          it.status = 'processing'
          it.progress = progress
          it.stage = stage
        },
      })
      const it = get(id)
      if (!it) return
      it.detected = result.detected
      it.durationMs = result.durationMs
      it.message = result.message
      it.progress = 1
      it.status = result.status
      it.stage =
        result.status === 'verified'
          ? 'Verified'
          : result.status === 'no-gain'
            ? 'No gain'
            : 'Failed'
      if (result.status === 'verified' && result.output) {
        it.output = markRaw({
          blob: new Blob([result.output], { type: result.outputMime }),
          name: result.outputName ?? it.name,
          size: result.output.byteLength,
          mime: result.outputMime ?? 'application/octet-stream',
          verification: result.verification ?? '',
        })
      }
      track('Compress', {
        format: result.detected?.kind ?? 'unknown',
        result: result.status,
        mode: options.mode,
        size: sizeBucket(it.size),
        saved: savingsBucket(it.size, it.output?.size ?? it.size),
      })
    } catch (err) {
      fail(id, err instanceof Error ? err.message : 'Unexpected error.')
      track('Compress', { format: 'unknown', result: 'error', mode: options.mode })
    }
  }

  function fail(id: string, message: string): void {
    const it = get(id)
    if (!it) return
    it.status = 'failed'
    it.stage = 'Failed'
    it.progress = 1
    it.message = message
  }

  /** Runs a file again with the current settings. */
  function retry(id: string): void {
    const it = get(id)
    if (!it || it.status === 'queued' || it.status === 'processing') return
    const options = settings.snapshot()
    Object.assign(it, {
      status: 'queued',
      progress: 0,
      stage: 'Queued',
      output: undefined,
      message: undefined,
      mode: options.mode,
    })
    void process(id, options)
  }

  /** Re-runs every finished file with the current settings (e.g. after switching to strong mode). */
  function reprocessAll(): void {
    for (const it of items.value) retry(it.id)
  }

  function remove(id: string): void {
    items.value = items.value.filter((i) => i.id !== id)
  }

  function clear(): void {
    items.value = items.value.filter((i) => i.status === 'queued' || i.status === 'processing')
  }

  return { items, finished, busy, totals, hasResults, addFiles, retry, reprocessAll, remove, clear }
})
