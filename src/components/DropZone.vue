<script setup lang="ts">
import { onBeforeUnmount, ref, useId } from 'vue'
import { MAX_FILE_SIZE } from '@/types'
import { formatBytes } from '@/utils/format'

const props = withDefaults(defineProps<{ hint?: string; verb?: string }>(), { verb: 'compress' })
const emit = defineEmits<{ files: [files: File[]] }>()
const hintId = useId()
const input = ref<HTMLInputElement>()
const dragging = ref(false)
const dragCount = ref(0)
const added = ref('')
let depth = 0
let addedTimer: ReturnType<typeof setTimeout> | undefined

function accept(files: File[]) {
  if (!files.length) return
  emit('files', files)
  added.value = `${files.length} file${files.length === 1 ? '' : 's'} added`
  clearTimeout(addedTimer)
  addedTimer = setTimeout(() => (added.value = ''), 2600)
}

function onDrop(e: DragEvent) {
  depth = 0
  dragging.value = false
  accept(Array.from(e.dataTransfer?.files ?? []))
}

function onEnter(e: DragEvent) {
  depth++
  dragging.value = true
  dragCount.value = Array.from(e.dataTransfer?.items ?? []).filter((i) => i.kind === 'file').length
}

function onLeave() {
  depth = Math.max(0, depth - 1)
  if (depth === 0) dragging.value = false
}

function onPick() {
  accept(Array.from(input.value?.files ?? []))
  if (input.value) input.value.value = ''
}

function open() {
  input.value?.click()
}

onBeforeUnmount(() => clearTimeout(addedTimer))
</script>

<template>
  <div
    class="group relative flex cursor-pointer flex-col gap-5 rounded-md border px-5 py-7 transition-[background-color,border-color,box-shadow] duration-200 ease-out sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:py-9"
    :class="
      dragging
        ? 'border-brand bg-brand-wash shadow-[inset_0_0_0_1px_var(--brand)]'
        : 'border-brand/60 bg-sheet shadow-[0_1px_2px_rgb(15_25_45/0.04),0_8px_24px_-16px_rgb(31_63_120/0.35)] hover:border-brand hover:bg-brand-wash/40'
    "
    role="button"
    tabindex="0"
    :aria-label="`Add files to ${props.verb}: drop files here or press Enter to browse`"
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
    <div class="flex items-start gap-4">
      <span
        class="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-md border transition-[transform,color,border-color] duration-200 ease-out"
        :class="
          dragging
            ? '-translate-y-0.5 border-brand bg-brand text-on-brand'
            : 'border-brand bg-brand text-on-brand group-hover:-translate-y-0.5'
        "
        aria-hidden="true"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 15V4m0 0L8 8m4-4 4 4" />
          <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
        </svg>
      </span>
      <div class="min-w-0">
        <p class="text-base font-semibold sm:text-[1.0625rem]">
          <template v-if="dragging">
            Release to add {{ dragCount > 1 ? `${dragCount} files` : 'the file' }}
          </template>
          <template v-else>Drop files to {{ props.verb }}</template>
        </p>
        <p :id="hintId" class="mt-1 text-sm leading-relaxed text-muted">
          <template v-if="props.hint">{{ props.hint }}</template>
          <template v-else>
            PNG, JPEG, WebP, GIF, SVG, PDF. Any other file is GZIP-compressed. Up to
            {{ formatBytes(MAX_FILE_SIZE, 0) }} per file.
          </template>
        </p>
      </div>
    </div>
    <div class="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
      <span class="btn-primary pointer-events-none" aria-hidden="true">Choose files</span>
      <Transition name="fade">
        <span
          v-if="added"
          class="flex items-center gap-1 text-xs font-semibold text-muted"
          aria-hidden="true"
        >
          <svg
            class="size-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="m5 12 5 5L20 7" />
          </svg>
          {{ added }}
        </span>
      </Transition>
    </div>
    <p class="sr-only" aria-live="polite">{{ added }}</p>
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
