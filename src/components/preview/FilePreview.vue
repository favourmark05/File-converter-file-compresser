<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useObjectUrl } from '@/composables/useObjectUrl'
import { useTheme } from '@/composables/useTheme'
import {
  loadPreview,
  previewDocument,
  type PreviewContent,
  type PreviewKind,
} from '@/utils/preview'
import PdfPreview from './PdfPreview.vue'

const props = defineProps<{ blob: Blob; kind: PreviewKind; label: string }>()

const { theme } = useTheme()
const imageUrl = useObjectUrl(computed(() => (props.kind === 'image' ? props.blob : undefined)))
const content = ref<PreviewContent>()
const error = ref<string>()
const loading = ref(false)
const sheetIndex = ref(0)

watch(
  () => [props.blob, props.kind] as const,
  async ([blob, kind]) => {
    content.value = undefined
    error.value = undefined
    sheetIndex.value = 0
    if (kind === 'image' || kind === 'pdf') return
    loading.value = true
    try {
      const c = await loadPreview(blob, kind)
      if (blob === props.blob) content.value = c
    } catch {
      if (blob === props.blob) error.value = 'This file could not be previewed.'
    } finally {
      loading.value = false
    }
  },
  { immediate: true },
)

const srcdoc = computed(() =>
  content.value?.type === 'html' ? previewDocument(content.value.body, theme.value === 'dark') : '',
)
const sheet = computed(() =>
  content.value?.type === 'table' ? content.value.sheets[sheetIndex.value] : undefined,
)
const cellText = (v: unknown) => (v === null || v === undefined ? '' : String(v))
</script>

<template>
  <div class="flex h-full flex-col" data-testid="file-preview" :data-kind="kind">
    <PdfPreview v-if="kind === 'pdf'" :blob="blob" :label="label" class="min-h-0 flex-1" />

    <div
      v-else-if="kind === 'image'"
      class="checkerboard flex min-h-0 flex-1 items-center justify-center overflow-auto p-2"
    >
      <img :src="imageUrl" :alt="label" class="max-h-full max-w-full object-contain" />
    </div>

    <p v-else-if="error" class="p-4 text-sm text-slate-600 dark:text-slate-400">{{ error }}</p>
    <p v-else-if="loading || !content" class="p-4 text-sm text-slate-600 dark:text-slate-400">
      Loading preview…
    </p>

    <template v-else-if="content.type === 'html'">
      <iframe
        :srcdoc="srcdoc"
        sandbox=""
        referrerpolicy="no-referrer"
        :title="label"
        class="min-h-0 w-full flex-1 bg-white dark:bg-slate-900"
      />
      <p
        v-if="content.note"
        class="border-t border-slate-200 px-3 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400"
      >
        {{ content.note }}
      </p>
    </template>

    <template v-else-if="content.type === 'text'">
      <pre
        class="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap"
        >{{ content.text }}</pre>
      <p
        v-if="content.truncated"
        class="border-t border-slate-200 px-3 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400"
      >
        Showing the start of the file.
      </p>
    </template>

    <template v-else-if="content.type === 'table'">
      <div
        v-if="content.sheets.length > 1"
        class="flex gap-1 overflow-x-auto border-b border-slate-200 p-1.5 dark:border-slate-700"
        role="tablist"
        aria-label="Sheets"
      >
        <button
          v-for="(s, i) in content.sheets"
          :key="s.name + i"
          type="button"
          role="tab"
          :aria-selected="i === sheetIndex"
          class="rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap aria-selected:bg-slate-200 dark:aria-selected:bg-slate-700"
          @click="sheetIndex = i"
        >
          {{ s.name }}
        </button>
      </div>
      <div class="min-h-0 flex-1 overflow-auto">
        <table v-if="sheet" class="min-w-full border-collapse text-xs">
          <tbody>
            <tr
              v-for="(row, r) in sheet.rows"
              :key="r"
              :class="
                sheet.header && r === 0
                  ? 'sticky top-0 bg-slate-100 font-semibold dark:bg-slate-800'
                  : ''
              "
            >
              <td
                v-for="(cell, c) in row"
                :key="c"
                class="border border-slate-200 px-2 py-1 whitespace-nowrap tabular-nums dark:border-slate-700"
              >
                {{ cellText(cell) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p
        v-if="content.truncated"
        class="border-t border-slate-200 px-3 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400"
      >
        Showing the first rows and columns.
      </p>
    </template>
  </div>
</template>
