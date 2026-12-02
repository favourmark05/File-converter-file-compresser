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
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-slate-600 dark:text-slate-400">
        <template v-if="mode === 'lossless'"
          >Pixel-identical – verified by decoding both files and comparing every pixel.</template
        >
        <template v-else-if="mode === 'strong'"
          >Strong compression – the image was re-encoded (and possibly resized). Compare to judge
          the quality.</template
        >
        <template v-else>Visually lossless – pixels differ slightly from the original.</template>
      </p>
      <div
        class="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800"
        role="group"
        aria-label="Comparison layout"
      >
        <button
          v-for="opt in ['slider', 'side'] as const"
          :key="opt"
          type="button"
          class="rounded-md px-2.5 py-1 font-medium"
          :class="
            layout === opt
              ? 'bg-white shadow-sm dark:bg-slate-700'
              : 'text-slate-600 dark:text-slate-400'
          "
          :aria-pressed="layout === opt"
          @click="layout = opt"
        >
          {{ opt === 'slider' ? 'Slider' : 'Side by side' }}
        </button>
      </div>
    </div>

    <div
      v-if="layout === 'slider'"
      class="checkerboard relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
    >
      <img
        :src="optimizedUrl"
        :alt="`Optimized ${name}`"
        class="block max-h-96 w-full object-contain"
      />
      <img
        :src="originalUrl"
        :alt="`Original ${name}`"
        class="absolute inset-0 block size-full max-h-96 object-contain"
        :style="{ clipPath: `inset(0 ${100 - position}% 0 0)` }"
      />
      <div
        class="pointer-events-none absolute inset-y-0 w-0.5 bg-brand-600 shadow"
        :style="{ left: `${position}%` }"
        aria-hidden="true"
      />
      <span
        class="absolute top-2 left-2 rounded bg-slate-900/75 px-1.5 py-0.5 text-[11px] font-medium text-white"
        >Original</span
      >
      <span
        class="absolute top-2 right-2 rounded bg-slate-900/75 px-1.5 py-0.5 text-[11px] font-medium text-white"
        >Optimized</span
      >
    </div>
    <label v-if="layout === 'slider'" class="block">
      <span class="sr-only">Comparison position: original on the left, optimized on the right</span>
      <input
        v-model.number="position"
        type="range"
        min="0"
        max="100"
        class="w-full accent-brand-700"
      />
    </label>

    <div v-else class="grid gap-3 sm:grid-cols-2">
      <figure v-for="(src, i) in [originalUrl, optimizedUrl]" :key="i" class="space-y-1">
        <div
          class="checkerboard overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
        >
          <img
            :src="src"
            :alt="`${i === 0 ? 'Original' : 'Optimized'} ${name}`"
            class="block max-h-72 w-full object-contain"
          />
        </div>
        <figcaption class="text-center text-xs text-slate-600 dark:text-slate-400">
          {{ i === 0 ? 'Original' : 'Optimized' }}
        </figcaption>
      </figure>
    </div>
  </div>
</template>
