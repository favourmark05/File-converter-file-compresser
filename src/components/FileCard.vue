<script setup lang="ts">
import { computed, ref } from 'vue'
import type { FileItem } from '@/stores/files'
import { formatBytes, formatPercentSaved } from '@/utils/format'
import { saveBlob } from '@/utils/download'
import { CATEGORY_TAG, fileCategory } from '@/utils/fileCategory'
import CompareView from './CompareView.vue'
import ComparePanes from './preview/ComparePanes.vue'

const props = defineProps<{ item: FileItem }>()
const emit = defineEmits<{ retry: []; remove: [] }>()
const showCompare = ref(false)

const PREVIEWABLE = new Set(['png', 'jpeg', 'webp', 'gif', 'svg', 'pdf'])

const finding = computed(() => {
  switch (props.item.status) {
    case 'queued':
      return { label: 'Queued', cls: 'text-muted' }
    case 'processing':
      return { label: 'Processing', cls: 'text-brand' }
    case 'verified':
      return { label: 'Verified', cls: 'stamp stamp-press text-verified' }
    case 'no-gain':
      return { label: 'Original kept', cls: 'text-muted' }
    default:
      return { label: 'Failed', cls: 'text-fail' }
  }
})

const typeLabel = computed(() => {
  const kind = props.item.detected?.kind
  return kind && kind !== 'generic' ? kind.toUpperCase() : extension(props.item.name)
})
const category = computed(() => fileCategory(props.item.detected?.kind, props.item.name))
const canCompare = computed(
  () => props.item.output && props.item.detected && PREVIEWABLE.has(props.item.detected.kind),
)
const active = computed(() => props.item.status === 'queued' || props.item.status === 'processing')
const percent = computed(() => Math.round(props.item.progress * 100))

function extension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0
    ? name
        .slice(dot + 1)
        .toUpperCase()
        .slice(0, 4)
    : 'FILE'
}

function download() {
  if (props.item.output) saveBlob(props.item.output.blob, props.item.output.name)
}
</script>

<template>
  <li class="border-b border-rule py-4 sm:py-5" data-testid="file-card" :data-status="item.status">
    <div
      class="grid grid-cols-3 items-center gap-x-4 gap-y-3 md:grid-cols-[minmax(0,1fr)_6.5rem_6.5rem_5.5rem_9rem]"
    >
      <!-- File -->
      <div class="col-span-2 flex min-w-0 items-center gap-3 md:col-span-1">
        <span
          class="flex size-10 shrink-0 items-center justify-center rounded-md border text-[0.625rem] font-bold tracking-wide"
          :class="CATEGORY_TAG[category]"
          aria-hidden="true"
        >
          {{ typeLabel }}
        </span>
        <div class="min-w-0">
          <h3 class="truncate text-sm font-semibold" :title="item.name">{{ item.name }}</h3>
          <p class="mt-0.5 truncate text-xs text-muted">
            {{ item.detected?.label ?? (active ? 'Reading file' : typeLabel + ' file') }}
          </p>
        </div>
      </div>

      <!-- Finding (sits beside the name on small screens, last column on wide ones) -->
      <div class="col-span-1 flex flex-col items-end gap-1.5 md:order-last md:items-start">
        <span
          :key="item.status"
          class="inline-flex items-center gap-1.5 text-xs font-semibold"
          :class="finding.cls"
          data-testid="status"
        >
          <span
            v-if="item.status === 'processing'"
            class="size-1.5 animate-pulse rounded-full bg-brand"
            aria-hidden="true"
          />
          <svg
            v-else-if="item.status === 'verified'"
            class="size-3"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m5 12 5 5L20 7" />
          </svg>
          <svg
            v-else-if="item.status === 'failed'"
            class="size-3.5"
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
          {{ finding.label }}
        </span>
        <span
          v-if="item.mode !== 'lossless' && item.status === 'verified'"
          class="rounded-[3px] bg-lossy-wash px-1.5 py-0.5 text-[0.6875rem] font-semibold text-lossy"
          data-testid="lossy-badge"
          >{{ item.mode === 'strong' ? 'Strong (lossy)' : 'Visually lossless' }}</span
        >
      </div>

      <!-- Original -->
      <p class="text-sm nums md:text-right">
        <span class="label-caps block md:sr-only">Original</span>
        <span class="text-ink-2">{{ formatBytes(item.size) }}</span>
      </p>

      <!-- Result -->
      <p class="text-sm nums md:text-right">
        <span class="label-caps block md:sr-only">Result</span>
        <span v-if="item.output" class="font-semibold" data-testid="optimized-size">{{
          formatBytes(item.output.size)
        }}</span>
        <span v-else-if="item.status === 'no-gain'" class="text-muted">Unchanged</span>
        <span v-else class="text-muted" aria-label="none yet">—</span>
      </p>

      <!-- Saved -->
      <p class="text-sm nums md:text-right">
        <span class="label-caps block md:sr-only">Saved</span>
        <span
          v-if="item.output"
          class="text-base font-bold tracking-tight text-brand"
          data-testid="saved"
          >−{{ formatPercentSaved(item.size, item.output.size) }}</span
        >
        <span v-else-if="item.status === 'no-gain'" class="text-muted">0%</span>
        <span v-else class="text-muted" aria-label="none yet">—</span>
      </p>
    </div>

    <!-- Detail line: progress, proof or reason, and actions -->
    <div class="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 md:pl-13">
      <div class="min-w-0 flex-1 basis-64">
        <div v-if="active" class="max-w-md">
          <div
            class="h-1 overflow-hidden rounded-full bg-brand-wash"
            role="progressbar"
            :aria-valuenow="percent"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-label="`${item.name}: ${item.stage}`"
          >
            <div
              class="h-full rounded-full bg-brand transition-[width] duration-300 ease-out"
              :style="{ width: `${Math.max(2, item.progress * 100)}%` }"
            />
          </div>
          <p class="mt-1.5 flex justify-between gap-3 text-xs text-muted">
            <span>{{ item.stage }}…</span>
            <span v-if="item.status === 'processing' && percent > 0" class="nums"
              >{{ percent }}%</span
            >
          </p>
        </div>

        <p
          v-if="item.output?.verification"
          class="flex items-start gap-1.5 text-xs leading-relaxed text-ink-2"
        >
          <svg
            class="mt-0.5 size-3.5 shrink-0 text-verified"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M12 3 4.5 6v5.5c0 4.4 3.1 8.2 7.5 9.5 4.4-1.3 7.5-5.1 7.5-9.5V6L12 3z" />
            <path d="m8.5 12 2.5 2.5 4.5-5" />
          </svg>
          <span>{{ item.output.verification }}</span>
        </p>
        <p
          v-if="item.message"
          class="text-xs leading-relaxed"
          :class="[
            item.status === 'failed' ? 'text-fail' : 'text-muted',
            item.output?.verification ? 'mt-1' : '',
          ]"
          data-testid="message"
        >
          {{ item.message }}
        </p>
      </div>

      <div v-if="!active" class="flex flex-wrap items-center gap-1">
        <button
          v-if="canCompare"
          type="button"
          class="btn-ghost"
          :aria-expanded="showCompare"
          @click="showCompare = !showCompare"
        >
          {{ showCompare ? 'Hide comparison' : 'Compare' }}
        </button>
        <button
          v-if="item.status !== 'verified'"
          type="button"
          class="btn-ghost"
          @click="emit('retry')"
        >
          Retry
        </button>
        <button
          type="button"
          class="btn-ghost text-muted hover:text-ink"
          :aria-label="`Remove ${item.name}`"
          @click="emit('remove')"
        >
          Remove
        </button>
        <button
          v-if="item.output"
          type="button"
          class="btn-primary ml-1"
          data-testid="download"
          @click="download"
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
          Download<span class="sr-only"> {{ item.output.name }}</span>
        </button>
      </div>
    </div>

    <Transition name="reveal">
      <div v-if="showCompare && item.output">
        <div class="min-h-0 overflow-hidden">
          <div class="mt-5 md:pl-13">
            <ComparePanes
              v-if="item.detected?.kind === 'pdf'"
              :before="{ blob: item.file, name: item.name, kind: 'pdf' }"
              :after="{ blob: item.output.blob, name: item.output.name, kind: 'pdf' }"
            />
            <CompareView
              v-else
              :original="item.file"
              :optimized="item.output.blob"
              :name="item.name"
              :mode="item.mode"
            />
          </div>
        </div>
      </div>
    </Transition>
  </li>
</template>
