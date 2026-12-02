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
  <section class="card p-5" aria-labelledby="convert-options-title">
    <div class="flex items-center justify-between">
      <h2 id="convert-options-title" class="text-base font-semibold">Conversion options</h2>
      <button type="button" class="btn-ghost -mr-2 text-xs" @click="reset">Reset</button>
    </div>

    <div class="mt-4 space-y-5">
      <div>
        <label for="conv-quality" class="flex items-center justify-between text-sm font-medium">
          JPEG / WebP / AVIF quality
          <span class="text-slate-600 tabular-nums dark:text-slate-400">{{ options.quality }}</span>
        </label>
        <input
          id="conv-quality"
          v-model.number="options.quality"
          type="range"
          min="50"
          max="100"
          step="1"
          class="mt-2 w-full accent-brand-600"
        />
        <p class="mt-1 text-xs text-slate-600 dark:text-slate-400">
          PNG output is always lossless.
        </p>
      </div>

      <ToggleSwitch
        v-model="options.webpLossless"
        label="Lossless WebP"
        description="Pixel-exact WebP. Turn off for smaller, lossy WebP at the quality above."
      />

      <fieldset>
        <legend class="text-sm font-medium">Image → PDF page size</legend>
        <div class="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <label
            v-for="p in pageSizes"
            :key="p.value"
            class="cursor-pointer rounded-md px-2 py-1 text-center text-xs font-medium has-checked:bg-white has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-brand-500 dark:has-checked:bg-slate-700"
          >
            <input
              v-model="options.pageSize"
              type="radio"
              name="page-size"
              :value="p.value"
              class="sr-only"
            />
            {{ p.label }}
          </label>
        </div>
      </fieldset>

      <div>
        <label for="conv-dpi" class="text-sm font-medium">PDF / SVG render resolution</label>
        <select
          id="conv-dpi"
          v-model.number="options.dpi"
          class="mt-2 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
        >
          <option :value="72">72 DPI – screen, small files</option>
          <option :value="150">150 DPI – balanced</option>
          <option :value="300">300 DPI – print quality</option>
        </select>
      </div>
    </div>
  </section>
</template>
