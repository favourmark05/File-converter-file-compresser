<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { TargetFormat } from '@/types/convert'
import { useConvertStore, type ConvertItem } from '@/stores/convert'
import { targetsFor } from '@/converters/formats'
import { formatBytes } from '@/utils/format'
import { buildZip, saveBlob } from '@/utils/download'
import { CATEGORY_TAG, fileCategory } from '@/utils/fileCategory'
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

const category = computed(() => fileCategory(props.item.source?.kind, props.item.name))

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
  <li class="border-b border-rule py-5" data-testid="convert-card" :data-status="item.status">
    <div class="flex items-center gap-3">
      <span
        class="flex size-10 shrink-0 items-center justify-center rounded-md border text-[0.625rem] font-bold tracking-wide"
        :class="CATEGORY_TAG[category]"
        aria-hidden="true"
      >
        {{ typeLabel }}
      </span>
      <div class="min-w-0 flex-1">
        <h3 class="truncate text-sm font-semibold" :title="item.name">{{ item.name }}</h3>
        <p class="mt-0.5 truncate text-xs text-muted nums">
          <span v-if="item.source">{{ item.source.label }} · </span>{{ formatBytes(item.size) }}
        </p>
      </div>
      <span
        v-if="item.status === 'done'"
        class="stamp hidden text-ink-2 sm:inline-flex"
        aria-hidden="true"
        >Converted</span
      >
      <button
        type="button"
        class="btn-ghost w-10 shrink-0 px-0 text-muted hover:text-ink sm:w-9"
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
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>

    <div class="md:pl-13">
      <div v-if="item.status === 'detecting'" class="mt-3 max-w-md">
        <div class="h-1 overflow-hidden rounded-full bg-brand-wash" aria-hidden="true">
          <div class="sweep h-full w-2/5 rounded-full bg-brand/70" />
        </div>
        <p class="mt-1.5 text-xs text-muted">Detecting file type…</p>
      </div>

      <p
        v-else-if="item.status === 'unsupported'"
        class="mt-3 border border-rule bg-wash px-3 py-2.5 text-xs leading-relaxed text-ink-2"
        data-testid="unsupported"
      >
        {{ item.unsupportedReason }}
      </p>

      <template v-else-if="item.source">
        <div class="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <TargetSelect v-model="target" :targets="targetsFor(item.source.kind)" :disabled="busy" />
          <span class="flex gap-1">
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

        <p v-if="fidelity" class="mt-3 flex items-start gap-2.5 text-xs leading-relaxed text-muted">
          <FidelityBadge :level="fidelity.level" />
          <span class="pt-px">{{ fidelity.note }}</span>
        </p>

        <div v-if="item.status === 'converting'" class="mt-3 max-w-md">
          <div
            class="h-1 overflow-hidden rounded-full bg-brand-wash"
            role="progressbar"
            :aria-valuenow="Math.round(item.progress * 100)"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-label="`${item.name}: ${item.stage}`"
          >
            <div
              class="h-full rounded-full bg-brand transition-[width] duration-300 ease-out"
              :style="{ width: `${Math.max(2, item.progress * 100)}%` }"
            />
          </div>
          <p class="mt-1.5 text-xs text-muted">{{ item.stage }}…</p>
        </div>

        <p
          v-if="item.error"
          class="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-fail"
          role="alert"
          data-testid="error"
        >
          <svg
            class="mt-px size-3.5 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.25"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7.5v5.5M12 16.5v.01" />
          </svg>
          <span>{{ item.error }}</span>
        </p>

        <ul v-if="item.warnings.length" class="mt-3 space-y-1 text-xs leading-relaxed text-lossy">
          <li v-for="w in item.warnings" :key="w" class="flex gap-1.5">
            <svg
              class="mt-px size-3.5 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3.5 2.5 20h19L12 3.5z" />
              <path d="M12 10v4.5M12 17.25v.01" />
            </svg>
            {{ w }}
          </li>
        </ul>

        <div
          v-if="item.outputs.length"
          class="mt-4 overflow-hidden border border-rule bg-sheet"
          data-testid="outputs"
        >
          <ul class="max-h-60 divide-y divide-rule overflow-y-auto">
            <li
              v-for="o in item.outputs"
              :key="o.name"
              class="flex items-center justify-between gap-3 py-2 pr-2 pl-3"
            >
              <span class="min-w-0 truncate text-sm font-medium" :title="o.name">{{ o.name }}</span>
              <span class="flex shrink-0 items-center gap-3">
                <span class="text-xs text-muted nums">{{ formatBytes(o.size) }}</span>
                <button
                  type="button"
                  class="btn-primary"
                  data-testid="download-output"
                  @click="saveBlob(o.blob, o.name)"
                >
                  <svg
                    class="size-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />
                  </svg>
                  Download<span class="sr-only"> {{ o.name }}</span>
                </button>
              </span>
            </li>
          </ul>
          <div
            v-if="item.outputs.length > 1"
            class="flex justify-end border-t border-rule bg-wash/60 px-2 py-1.5"
          >
            <button type="button" class="btn-ghost" :disabled="zipping" @click="downloadAll">
              {{ zipping ? 'Creating ZIP…' : `Download all ${item.outputs.length} as ZIP` }}
            </button>
          </div>
        </div>

        <Transition name="reveal">
          <div v-if="showCompare && before">
            <div class="min-h-0 overflow-hidden">
              <div class="mt-5">
                <ComparePanes
                  v-model:selected="selectedOutput"
                  :before="before"
                  :after="after"
                  :choices="item.outputs"
                />
              </div>
            </div>
          </div>
        </Transition>
      </template>
    </div>
  </li>
</template>
