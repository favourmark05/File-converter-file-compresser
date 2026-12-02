<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useConvertStore } from '@/stores/convert'
import { DEFAULT_CONVERT_OPTIONS, type PageSize } from '@/types/convert'
import ToggleSwitch from '../ToggleSwitch.vue'

const store = useConvertStore()
const { options } = storeToRefs(store)

const pageSizes: { value: PageSize; label: string }[] = [
  { value: 'fit', label: 'Fit image' },
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'Letter' },
]

function reset() {
  options.value = { ...DEFAULT_CONVERT_OPTIONS, combine: options.value.combine }
}
</script>

<template>
  <section class="section-rule" aria-labelledby="convert-options-title">
    <div class="flex items-center justify-between">
      <h2 id="convert-options-title" class="text-base font-semibold tracking-tight">
        Conversion options
      </h2>
      <button type="button" class="btn-ghost -my-2 -mr-2 text-xs text-muted" @click="reset">
        Reset
      </button>
    </div>

    <div class="mt-4 space-y-6">
      <div>
        <label for="conv-quality" class="flex items-center justify-between text-sm font-medium">
          JPEG / WebP / AVIF quality
          <span class="font-semibold nums">{{ options.quality }}</span>
        </label>
        <input
          id="conv-quality"
          v-model.number="options.quality"
          type="range"
          min="50"
          max="100"
          step="1"
          class="mt-2 w-full"
        />
        <p class="mt-1 text-xs text-muted">PNG output is always lossless.</p>
      </div>

      <ToggleSwitch
        v-model="options.webpLossless"
        label="Lossless WebP"
        description="Pixel-exact WebP. Turn off for smaller, lossy WebP at the quality above."
      />

      <fieldset>
        <legend class="text-sm font-medium">Image → PDF page size</legend>
        <div class="mt-2 grid grid-cols-3 gap-0.5 rounded-md border border-rule bg-wash p-0.5">
          <label
            v-for="p in pageSizes"
            :key="p.value"
            class="relative flex min-h-9 cursor-pointer items-center justify-center rounded-[5px] px-2 text-center text-xs font-semibold text-muted transition-colors duration-150 hover:text-ink has-checked:bg-sheet has-checked:text-ink has-checked:shadow-[0_1px_2px_rgb(0_0_0/0.08)] has-focus-visible:outline-2 has-focus-visible:outline-ink"
          >
            <input
              v-model="options.pageSize"
              type="radio"
              name="page-size"
              :value="p.value"
              class="absolute inset-0 cursor-pointer opacity-0"
            />
            {{ p.label }}
          </label>
        </div>
      </fieldset>

      <div>
        <label for="conv-dpi" class="block text-sm font-medium">PDF / SVG render resolution</label>
        <select id="conv-dpi" v-model.number="options.dpi" class="select-field mt-2 w-full">
          <option :value="72">72 DPI: screen, small files</option>
          <option :value="150">150 DPI: balanced</option>
          <option :value="300">300 DPI: print quality</option>
        </select>
      </div>
    </div>
  </section>
</template>
