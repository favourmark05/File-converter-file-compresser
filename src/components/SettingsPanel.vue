<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useSettingsStore } from '@/stores/settings'
import { useFilesStore } from '@/stores/files'
import type { OptimizeMode } from '@/types'
import ToggleSwitch from './ToggleSwitch.vue'

const settings = useSettingsStore()
const { options } = storeToRefs(settings)

const modes: { value: OptimizeMode; label: string; hint: string }[] = [
  {
    value: 'lossless',
    label: 'Lossless',
    hint: 'Identical quality, verified. Savings depend on how the file was made – already-compressed photos and PDFs may shrink only a little.',
  },
  {
    value: 'visually-lossless',
    label: 'Visually lossless',
    hint: 'JPEGs re-encoded at very high quality (PSNR ≥ 42 dB). Changes are invisible.',
  },
  {
    value: 'strong',
    label: 'Strong compression',
    hint: 'Much smaller files. JPEG, PNG, WebP and the images inside PDFs are re-encoded at the quality below and can be resized. Text in PDFs stays sharp.',
  },
]
const files = useFilesStore()
const finishedCount = computed(() => files.finished.length)
const strong = computed(() => options.value.mode === 'strong')
const lossy = computed(() => options.value.mode !== 'lossless')
const sizes = [
  { value: 0, label: 'Keep original size' },
  { value: 3840, label: '3840 px (4K)' },
  { value: 2560, label: '2560 px' },
  { value: 1920, label: '1920 px (Full HD)' },
  { value: 1280, label: '1280 px' },
]
</script>

<template>
  <section class="card p-5" aria-labelledby="settings-title">
    <div class="flex items-center justify-between">
      <h2 id="settings-title" class="text-base font-semibold">Settings</h2>
      <button type="button" class="btn-ghost -mr-2 text-xs" @click="settings.reset()">Reset</button>
    </div>
    <p class="mt-1 text-xs text-slate-600 dark:text-slate-400">Applies to files you add next.</p>
    <button
      v-if="finishedCount"
      type="button"
      class="btn-primary mt-3 w-full"
      :disabled="files.busy"
      data-testid="reprocess"
      @click="files.reprocessAll()"
    >
      Apply to {{ finishedCount === 1 ? 'the file' : `all ${finishedCount} files` }} already added
    </button>

    <fieldset class="mt-4" data-testid="mode">
      <legend class="text-sm font-semibold">Compression level</legend>
      <div class="mt-2 space-y-2">
        <label
          v-for="m in modes"
          :key="m.value"
          class="flex cursor-pointer gap-3 rounded-xl border border-slate-200 p-3 has-checked:border-brand-500 has-checked:bg-brand-50 has-focus-visible:ring-2 has-focus-visible:ring-brand-500 dark:border-slate-700 dark:has-checked:border-brand-400 dark:has-checked:bg-brand-900/20"
        >
          <input
            v-model="options.mode"
            type="radio"
            name="compression-mode"
            :value="m.value"
            class="mt-0.5 size-4 shrink-0 accent-brand-600"
            :data-testid="`mode-${m.value}`"
          />
          <span>
            <span class="block text-sm font-medium">{{ m.label }}</span>
            <span class="mt-0.5 block text-xs text-slate-600 dark:text-slate-400">{{
              m.hint
            }}</span>
          </span>
        </label>
      </div>

      <div
        v-if="strong"
        class="mt-4 space-y-4 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700/60 dark:bg-amber-950/30"
      >
        <div>
          <label for="strong-quality" class="flex items-center justify-between text-sm font-medium">
            Image quality
            <span class="tabular-nums">{{ options.quality }}</span>
          </label>
          <input
            id="strong-quality"
            v-model.number="options.quality"
            type="range"
            min="30"
            max="95"
            step="1"
            class="mt-2 w-full accent-brand-600"
            data-testid="quality"
          />
          <p class="mt-1 flex justify-between text-xs text-slate-600 dark:text-slate-400">
            <span>Smallest</span><span>75 recommended</span><span>Best</span>
          </p>
        </div>
        <div>
          <label for="strong-size" class="text-sm font-medium">Resize large images to</label>
          <select
            id="strong-size"
            v-model.number="options.maxDimension"
            class="mt-2 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <option v-for="sz in sizes" :key="sz.value" :value="sz.value">{{ sz.label }}</option>
          </select>
          <p class="mt-1 text-xs text-slate-600 dark:text-slate-400">
            Longest side. Images are never enlarged.
          </p>
        </div>
        <div>
          <label for="strong-dpi" class="text-sm font-medium">Images inside PDFs</label>
          <select
            id="strong-dpi"
            v-model.number="options.pdfImageDpi"
            class="mt-2 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <option :value="300">300 DPI (print)</option>
            <option :value="150">150 DPI (recommended)</option>
            <option :value="96">96 DPI (smallest)</option>
          </select>
        </div>
      </div>

      <p
        v-if="lossy"
        class="mt-3 flex gap-2 text-xs font-medium text-amber-900 dark:text-amber-200"
        role="status"
      >
        <svg class="size-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2 1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z" />
        </svg>
        <template v-if="strong">
          Lossy mode is ON. Images change and are checked to still match the original, not to be
          identical. The original is kept whenever the result isn't smaller.
        </template>
        <template v-else>
          Lossy mode is ON. JPEGs are only checked to be visually close (PSNR ≥ 42 dB), not
          identical.
        </template>
      </p>
    </fieldset>

    <div class="mt-6 space-y-4">
      <ToggleSwitch
        v-model="options.stripMetadata"
        label="Remove metadata"
        description="EXIF, XMP, comments, thumbnails and editor data. Never affects how the file looks."
      />
      <div class="space-y-4 border-l-2 border-slate-200 pl-4 dark:border-slate-700">
        <ToggleSwitch
          v-model="options.keepColorProfile"
          :disabled="!options.stripMetadata"
          label="Keep colour profile"
          description="ICC profiles and gamma info. Removing them can shift colours on wide-gamut screens."
        />
        <ToggleSwitch
          v-model="options.keepOrientation"
          :disabled="!options.stripMetadata"
          label="Keep orientation"
          description="Keeps the EXIF rotation flag so photos stay upright."
        />
      </div>
    </div>
  </section>
</template>
