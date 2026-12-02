<script setup lang="ts">
import type { PreviewKind } from '@/utils/preview'
import { formatBytes } from '@/utils/format'
import FilePreview from './FilePreview.vue'

export interface PaneFile {
  blob: Blob
  name: string
  kind: PreviewKind
}

defineProps<{
  before: PaneFile
  after?: PaneFile
  /** Other outputs to choose from (e.g. one image per PDF page). */
  choices?: { name: string }[]
  emptyText?: string
}>()
const selected = defineModel<number>('selected', { default: 0 })
</script>

<template>
  <div class="grid gap-3 lg:grid-cols-2" data-testid="compare-panes">
    <figure
      class="flex min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
    >
      <figcaption
        class="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/60"
      >
        <span class="min-w-0 truncate"
          ><span class="font-semibold">Original</span> · {{ before.name }}</span
        >
        <span class="shrink-0 tabular-nums text-slate-600 dark:text-slate-400">{{
          formatBytes(before.blob.size)
        }}</span>
      </figcaption>
      <div class="h-[28rem] min-h-0">
        <FilePreview :blob="before.blob" :kind="before.kind" :label="`Original: ${before.name}`" />
      </div>
    </figure>

    <figure
      class="flex min-w-0 flex-col overflow-hidden rounded-xl border border-brand-300 dark:border-brand-700"
    >
      <figcaption
        class="flex items-center justify-between gap-2 border-b border-slate-200 bg-brand-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-brand-900/20"
      >
        <span class="flex min-w-0 items-center gap-1.5">
          <span class="font-semibold">Result</span>
          <template v-if="after">
            <span aria-hidden="true">·</span>
            <select
              v-if="choices && choices.length > 1"
              v-model.number="selected"
              class="min-w-0 truncate rounded border border-slate-300 bg-white py-0.5 pr-6 pl-1 text-xs dark:border-slate-600 dark:bg-slate-800"
              aria-label="Choose output file"
              data-testid="compare-output"
            >
              <option v-for="(c, i) in choices" :key="c.name" :value="i">{{ c.name }}</option>
            </select>
            <span v-else class="truncate">{{ after.name }}</span>
          </template>
        </span>
        <span v-if="after" class="shrink-0 tabular-nums text-slate-600 dark:text-slate-400">{{
          formatBytes(after.blob.size)
        }}</span>
      </figcaption>
      <div class="h-[28rem] min-h-0">
        <FilePreview
          v-if="after"
          :blob="after.blob"
          :kind="after.kind"
          :label="`Result: ${after.name}`"
        />
        <p
          v-else
          class="flex h-full items-center justify-center p-6 text-center text-sm text-slate-600 dark:text-slate-400"
        >
          {{ emptyText ?? 'Convert the file to see the result here.' }}
        </p>
      </div>
    </figure>
  </div>
</template>
