<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { TargetFormat } from '@/types/convert'
import { useConvertStore, type ConvertItem } from '@/stores/convert'
import { targetsFor } from '@/converters/formats'
import { formatBytes } from '@/utils/format'
import { buildZip, saveBlob } from '@/utils/download'
import FidelityBadge from './FidelityBadge.vue'
import TargetSelect from './TargetSelect.vue'
import ComparePanes from '../preview/ComparePanes.vue'
import { previewKindForSource, previewKindForTarget } from '@/utils/preview'

const props = defineProps<{ item: ConvertItem }>()
const store = useConvertStore()
const zipping = ref(false)
const showCompare = ref(false)
const selectedOutput = ref(0)
watch(
  () => props.item.outputs,
  () => (selectedOutput.value = 0),
)

const before = computed(() =>
  props.item.source
    ? {
        blob: props.item.file,
        name: props.item.name,
        kind: previewKindForSource(props.item.source.kind),
      }
    : undefined,
)
const after = computed(() => {
  const outputs = props.item.outputs
  const o = outputs[Math.min(selectedOutput.value, outputs.length - 1)]
  const t = props.item.target
  return o && t && props.item.status === 'done'
    ? { blob: o.blob, name: o.name, kind: previewKindForTarget(t) }
    : undefined
})

const target = computed({
  get: () => props.item.target,
  set: (t: TargetFormat | undefined) => t && store.setTarget(props.item.id, t),
})
const fidelity = computed(() => store.fidelity(props.item))
const busy = computed(() => props.item.status === 'converting' || props.item.status === 'detecting')
const typeLabel = computed(() => {
  const k = props.item.source?.kind
  if (k === 'markdown') return 'MD'
  if (k === 'text') return 'TXT'
  if (k) return k.toUpperCase().slice(0, 4)
  const dot = props.item.name.lastIndexOf('.')
  return dot > 0 ? props.item.name.slice(dot + 1, dot + 5).toUpperCase() : 'FILE'
})

async function downloadAll() {
  zipping.value = true
  try {
    const dot = props.item.name.lastIndexOf('.')
    const base = dot > 0 ? props.item.name.slice(0, dot) : props.item.name
    saveBlob(await buildZip(props.item.outputs), `${base}-${props.item.target}.zip`)
  } finally {
    zipping.value = false
  }
}
</script>

<template>
  <li class="card p-4" data-testid="convert-card" :data-status="item.status">
    <div class="flex items-start gap-3">
      <div
        class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[11px] font-bold tracking-wide text-slate-700 dark:bg-slate-800 dark:text-slate-300"
        aria-hidden="true"
      >
        {{ typeLabel }}
      </div>
      <div class="min-w-0 flex-1">
        <h3 class="truncate text-sm font-semibold" :title="item.name">{{ item.name }}</h3>
        <p class="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
          <span v-if="item.source">{{ item.source.label }} · </span>{{ formatBytes(item.size) }}
        </p>
      </div>
      <button
        type="button"
        class="btn-ghost -mt-1 -mr-2 shrink-0"
        :disabled="busy"
        :aria-label="`Remove ${item.name}`"
        @click="store.remove(item.id)"
      >
        <svg
          class="size-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6L6 18" stroke-linecap="round" />
        </svg>
      </button>
    </div>

    <p v-if="item.status === 'detecting'" class="mt-3 text-xs text-slate-600 dark:text-slate-400">
      Detecting file type…
    </p>

    <p
      v-else-if="item.status === 'unsupported'"
      class="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300"
      data-testid="unsupported"
    >
      {{ item.unsupportedReason }}
    </p>

    <template v-else-if="item.source">
      <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
        <TargetSelect v-model="target" :targets="targetsFor(item.source.kind)" :disabled="busy" />
        <span class="flex gap-2">
          <button
            type="button"
            class="btn-ghost"
            :aria-expanded="showCompare"
            data-testid="compare-toggle"
            @click="showCompare = !showCompare"
          >
            {{ showCompare ? 'Hide preview' : item.outputs.length ? 'Compare' : 'Preview' }}
          </button>
          <button
            type="button"
            class="btn-primary"
            :disabled="busy || !item.target"
            data-testid="convert"
            @click="store.convert(item.id)"
          >
            {{
              item.status === 'converting'
                ? 'Converting…'
                : item.status === 'done'
                  ? 'Convert again'
                  : 'Convert'
            }}
          </button>
        </span>
      </div>

      <p
        v-if="fidelity"
        class="mt-2.5 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400"
      >
        <FidelityBadge :level="fidelity.level" />
        <span class="pt-0.5">{{ fidelity.note }}</span>
      </p>

      <div v-if="item.status === 'converting'" class="mt-3">
        <div
          class="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
          role="progressbar"
          :aria-valuenow="Math.round(item.progress * 100)"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="`${item.name}: ${item.stage}`"
        >
          <div
            class="h-full rounded-full bg-brand-600 transition-[width] duration-300 dark:bg-brand-400"
            :style="{ width: `${Math.max(4, item.progress * 100)}%` }"
          />
        </div>
        <p class="mt-1 text-xs text-slate-600 dark:text-slate-400">{{ item.stage }}…</p>
      </div>

      <p
        v-if="item.error"
        class="mt-3 text-xs text-red-700 dark:text-red-400"
        role="alert"
        data-testid="error"
      >
        {{ item.error }}
      </p>

      <ul
        v-if="item.warnings.length"
        class="mt-3 space-y-1 text-xs text-amber-900 dark:text-amber-200"
      >
        <li v-for="w in item.warnings" :key="w" class="flex gap-1.5">
          <svg
            class="mt-0.5 size-3.5 shrink-0"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M12 2 1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z" />
          </svg>
          {{ w }}
        </li>
      </ul>

      <div
        v-if="item.outputs.length"
        class="mt-3 rounded-xl border border-slate-200 dark:border-slate-700"
        data-testid="outputs"
      >
        <ul class="max-h-56 divide-y divide-slate-200 overflow-y-auto dark:divide-slate-700">
          <li
            v-for="o in item.outputs"
            :key="o.name"
            class="flex items-center justify-between gap-2 px-3 py-2"
          >
            <span class="min-w-0 truncate text-sm" :title="o.name">{{ o.name }}</span>
            <span class="flex shrink-0 items-center gap-2">
              <span class="text-xs text-slate-600 tabular-nums dark:text-slate-400">{{
                formatBytes(o.size)
              }}</span>
              <button
                type="button"
                class="btn-primary py-1"
                data-testid="download-output"
                @click="saveBlob(o.blob, o.name)"
              >
                Download<span class="sr-only"> {{ o.name }}</span>
              </button>
            </span>
          </li>
        </ul>
        <div
          v-if="item.outputs.length > 1"
          class="border-t border-slate-200 px-3 py-2 text-right dark:border-slate-700"
        >
          <button type="button" class="btn-ghost" :disabled="zipping" @click="downloadAll">
            {{ zipping ? 'Creating ZIP…' : `Download all ${item.outputs.length} as ZIP` }}
          </button>
        </div>
      </div>

      <div
        v-if="showCompare && before"
        class="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800"
      >
        <ComparePanes
          v-model:selected="selectedOutput"
          :before="before"
          :after="after"
          :choices="item.outputs"
        />
      </div>
    </template>
  </li>
</template>
