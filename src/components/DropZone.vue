<script setup lang="ts">
import { ref, useId } from 'vue'
import { MAX_FILE_SIZE } from '@/types'
import { formatBytes } from '@/utils/format'

const props = defineProps<{ hint?: string }>()
const emit = defineEmits<{ files: [files: File[]] }>()
const hintId = useId()
const input = ref<HTMLInputElement>()
const dragging = ref(false)
let depth = 0

function onDrop(e: DragEvent) {
  depth = 0
  dragging.value = false
  const files = Array.from(e.dataTransfer?.files ?? [])
  if (files.length) emit('files', files)
}

function onEnter() {
  depth++
  dragging.value = true
}

function onLeave() {
  depth = Math.max(0, depth - 1)
  if (depth === 0) dragging.value = false
}

function onPick() {
  const files = Array.from(input.value?.files ?? [])
  if (files.length) emit('files', files)
  if (input.value) input.value.value = ''
}

function open() {
  input.value?.click()
}
</script>

<template>
  <div
    class="group relative flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors"
    :class="
      dragging
        ? 'border-brand-600 bg-brand-50 dark:border-brand-400 dark:bg-brand-800/20'
        : 'border-slate-300 bg-white hover:border-brand-600 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-brand-400'
    "
    role="button"
    tabindex="0"
    aria-label="Add files: drop files here or press Enter to browse"
    :aria-describedby="hintId"
    data-testid="dropzone"
    @click="open"
    @keydown.enter.prevent="open"
    @keydown.space.prevent="open"
    @dragenter.prevent="onEnter"
    @dragover.prevent
    @dragleave.prevent="onLeave"
    @drop.prevent="onDrop"
  >
    <div
      class="rounded-full bg-brand-100 p-3 text-brand-700 dark:bg-brand-800/40 dark:text-brand-400"
    >
      <svg
        class="size-7"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        aria-hidden="true"
      >
        <path d="M12 16V4m0 0l-4 4m4-4l4 4" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" stroke-linecap="round" />
      </svg>
    </div>
    <div>
      <p class="text-base font-semibold">
        {{ dragging ? 'Drop to optimize' : 'Drop files here or click to browse' }}
      </p>
      <p :id="hintId" class="mt-1 text-sm text-slate-600 dark:text-slate-400">
        <template v-if="props.hint">{{ props.hint }}</template>
        <template v-else>
          PNG, JPEG, WebP, GIF, SVG, PDF – any other file is GZIP-compressed. Up to
          {{ formatBytes(MAX_FILE_SIZE, 0) }} per file.
        </template>
      </p>
    </div>
    <input
      ref="input"
      type="file"
      multiple
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      data-testid="file-input"
      @change="onPick"
      @click.stop
    />
  </div>
</template>
