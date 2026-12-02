<script setup lang="ts">
import { ref, toRef } from 'vue'
import { useObjectUrl } from '@/composables/useObjectUrl'
import type { OptimizeMode } from '@/types'

const props = defineProps<{ original: Blob; optimized: Blob; name: string; mode: OptimizeMode }>()

const originalUrl = useObjectUrl(toRef(props, 'original'))
const optimizedUrl = useObjectUrl(toRef(props, 'optimized'))
const position = ref(50)
const layout = ref<'slider' | 'side'>('slider')
</script>

<template>
  <div class="space-y-3" data-testid="compare">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="flex items-center gap-1.5 text-xs text-ink-2">
        <span
          class="size-1.5 shrink-0 rounded-full"
          :class="mode === 'lossless' ? 'bg-verified' : 'bg-lossy'"
          aria-hidden="true"
        />
        <template v-if="mode === 'lossless'"
          >Pixel-identical: verified by decoding both files and comparing every pixel.</template
        >
        <template v-else-if="mode === 'strong'"
          >Strong compression: the image was re-encoded (and possibly resized). Compare to judge the
          quality.</template
        >
        <template v-else>Visually lossless: pixels differ slightly from the original.</template>
      </p>
      <div
        class="inline-flex rounded-md border border-rule bg-wash p-0.5 text-xs"
        role="group"
        aria-label="Comparison layout"
      >
        <button
          v-for="opt in ['slider', 'side'] as const"
          :key="opt"
          type="button"
          class="min-h-8 rounded-[5px] px-3 font-semibold transition-colors duration-150"
          :class="
            layout === opt
              ? 'bg-sheet text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08)]'
              : 'text-muted hover:text-ink'
          "
          :aria-pressed="layout === opt"
          @click="layout = opt"
        >
          {{ opt === 'slider' ? 'Slider' : 'Side by side' }}
        </button>
      </div>
    </div>

    <template v-if="layout === 'slider'">
      <div class="checkerboard relative overflow-hidden border border-rule">
        <img
          :src="optimizedUrl"
          :alt="`Optimized ${name}`"
          class="block max-h-[28rem] w-full object-contain"
        />
        <img
          :src="originalUrl"
          :alt="`Original ${name}`"
          class="absolute inset-0 block size-full max-h-[28rem] object-contain"
          :style="{ clipPath: `inset(0 ${100 - position}% 0 0)` }"
        />
        <div
          class="pointer-events-none absolute inset-y-0 w-px bg-brand shadow-[0_0_0_1px_rgb(255_255_255/0.6)]"
          :style="{ left: `${position}%` }"
          aria-hidden="true"
        >
          <span
            class="absolute top-1/2 left-1/2 flex size-7 -translate-1/2 items-center justify-center rounded-full border border-brand bg-sheet text-brand shadow-[0_2px_6px_rgb(0_0_0/0.18)]"
          >
            <svg
              class="size-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.25"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="m9 6-6 6 6 6M15 6l6 6-6 6" />
            </svg>
          </span>
        </div>
        <span
          class="absolute top-2 left-2 rounded-[3px] bg-ink/85 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-paper"
          >Original</span
        >
        <span
          class="absolute top-2 right-2 rounded-[3px] bg-ink/85 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-paper"
          >Optimized</span
        >
      </div>
      <label class="block">
        <span class="sr-only"
          >Comparison position: original on the left, optimized on the right</span
        >
        <input v-model.number="position" type="range" min="0" max="100" class="w-full" />
      </label>
    </template>

    <div v-else class="grid gap-3 sm:grid-cols-2">
      <figure v-for="(src, i) in [originalUrl, optimizedUrl]" :key="i" class="space-y-1.5">
        <div class="checkerboard overflow-hidden border border-rule">
          <img
            :src="src"
            :alt="`${i === 0 ? 'Original' : 'Optimized'} ${name}`"
            class="block max-h-80 w-full object-contain"
          />
        </div>
        <figcaption class="label-caps text-center">
          {{ i === 0 ? 'Original' : 'Optimized' }}
        </figcaption>
      </figure>
    </div>
  </div>
</template>
