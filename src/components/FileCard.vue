<script setup lang="ts">
import { computed, ref } from 'vue'
import type { FileItem } from '@/stores/files'
import { formatBytes, formatPercentSaved } from '@/utils/format'
import { saveBlob } from '@/utils/download'
import CompareView from './CompareView.vue'
import ComparePanes from './preview/ComparePanes.vue'

const props = defineProps<{ item: FileItem }>()
const emit = defineEmits<{ retry: []; remove: [] }>()
const showCompare = ref(false)

const PREVIEWABLE = new Set(['png', 'jpeg', 'webp', 'gif', 'svg', 'pdf'])

const statusInfo = computed(() => {
  switch (props.item.status) {
    case 'queued':
      return {
        label: 'Queued',
        cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
      }
    case 'processing':
      return {
        label: 'Processing',
        cls: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
      }
    case 'verified':
      return {
        label: 'Verified',
        cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
      }
    case 'no-gain':
      return {
        label: 'No gain',
        cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
      }
    default:
      return {
        label: 'Failed',
        cls: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200',
      }
  }
})

const typeLabel = computed(() => {
  const kind = props.item.detected?.kind
  return kind && kind !== 'generic' ? kind.toUpperCase() : extension(props.item.name)
})
const canCompare = computed(
  () => props.item.output && props.item.detected && PREVIEWABLE.has(props.item.detected.kind),
)
const active = computed(() => props.item.status === 'queued' || props.item.status === 'processing')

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
  <li class="card p-4" :data-testid="`file-card`" :data-status="item.status">
    <div class="flex items-start gap-3">
      <div
        class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-[11px] font-bold tracking-wide text-slate-700 dark:bg-slate-800 dark:text-slate-300"
        aria-hidden="true"
      >
        {{ typeLabel }}
      </div>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 class="truncate text-sm font-semibold" :title="item.name">{{ item.name }}</h3>
          <span
            class="rounded-full px-2 py-0.5 text-xs font-medium"
            :class="statusInfo.cls"
            data-testid="status"
          >
            {{ statusInfo.label }}
          </span>
          <span
            v-if="item.mode !== 'lossless' && item.status === 'verified'"
            class="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
            data-testid="lossy-badge"
          >
            {{ item.mode === 'strong' ? 'Strong (lossy)' : 'Visually lossless' }}
          </span>
        </div>

        <p class="mt-1 text-xs text-slate-600 tabular-nums dark:text-slate-400">
          <span v-if="item.detected">{{ item.detected.label }} · </span>
          <span>{{ formatBytes(item.size) }}</span>
          <template v-if="item.output">
            <span aria-hidden="true"> → </span><span class="sr-only"> optimized to </span>
            <span
              class="font-semibold text-slate-900 dark:text-slate-100"
              data-testid="optimized-size"
              >{{ formatBytes(item.output.size) }}</span
            >
            <span
              class="ml-1.5 font-semibold text-emerald-700 dark:text-emerald-400"
              data-testid="saved"
            >
              −{{ formatPercentSaved(item.size, item.output.size) }}
            </span>
          </template>
        </p>

        <div
          v-if="active"
          class="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
          role="progressbar"
          :aria-valuenow="Math.round(item.progress * 100)"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="`${item.name}: ${item.stage}`"
        >
          <div
            class="h-full rounded-full bg-brand-600 transition-[width] duration-300 dark:bg-brand-400"
            :class="{ 'animate-pulse': item.status === 'queued' }"
            :style="{ width: `${Math.max(4, item.progress * 100)}%` }"
          />
        </div>
        <p v-if="active" class="mt-1 text-xs text-slate-600 dark:text-slate-400">
          {{ item.stage }}…
        </p>

        <p
          v-if="item.output?.verification"
          class="mt-1.5 flex items-center gap-1 text-xs text-emerald-800 dark:text-emerald-300"
        >
          <svg
            class="size-3.5 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="3"
            aria-hidden="true"
          >
            <path d="M5 12l5 5L20 7" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          {{ item.output.verification }}
        </p>
        <p
          v-if="item.message"
          class="mt-1.5 text-xs"
          :class="
            item.status === 'failed'
              ? 'text-red-700 dark:text-red-400'
              : 'text-slate-600 dark:text-slate-400'
          "
          data-testid="message"
        >
          {{ item.message }}
        </p>
      </div>
    </div>

    <div v-if="!active" class="mt-3 flex flex-wrap justify-end gap-1.5">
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
        class="btn-ghost"
        :aria-label="`Remove ${item.name}`"
        @click="emit('remove')"
      >
        Remove
      </button>
      <button
        v-if="item.output"
        type="button"
        class="btn-primary"
        data-testid="download"
        @click="download"
      >
        <svg
          class="size-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <path
            d="M12 4v12m0 0l-4-4m4 4l4-4M4 20h16"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        Download<span class="sr-only"> {{ item.output.name }}</span>
      </button>
    </div>

    <div
      v-if="showCompare && item.output"
      class="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800"
    >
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
  </li>
</template>
