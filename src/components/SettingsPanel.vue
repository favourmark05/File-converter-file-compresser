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
    hint: 'Identical quality, verified. Savings depend on how the file was made: already-compressed photos and PDFs may shrink only a little.',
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
  <section class="section-rule" aria-labelledby="settings-title">
    <div class="flex items-center justify-between">
      <h2 id="settings-title" class="text-base font-semibold tracking-tight">Settings</h2>
      <button
        type="button"
        class="btn-ghost -my-2 -mr-2 text-xs text-muted"
        @click="settings.reset()"
      >
        Reset
      </button>
    </div>
    <p class="mt-1 text-xs text-muted">Applies to files you add next.</p>
    <Transition name="fade">
      <button
        v-if="finishedCount"
        type="button"
        class="btn-outline mt-3 w-full"
        :disabled="files.busy"
        data-testid="reprocess"
        @click="files.reprocessAll()"
      >
        <svg
          class="size-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
        </svg>
        Apply to {{ finishedCount === 1 ? 'the file' : `all ${finishedCount} files` }} already added
      </button>
    </Transition>

    <fieldset class="mt-5" data-testid="mode">
      <legend class="text-sm font-semibold">Compression level</legend>
      <div class="mt-2 border-t border-rule">
        <label
          v-for="m in modes"
          :key="m.value"
          class="group relative flex cursor-pointer gap-3 border-b border-rule py-3 transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
        >
          <input
            v-model="options.mode"
            type="radio"
            name="compression-mode"
            :value="m.value"
            class="peer absolute mt-0.5 size-4 cursor-pointer opacity-0"
            :data-testid="`mode-${m.value}`"
          />
          <span
            class="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-[1.5px] border-muted transition-colors duration-150 group-hover:border-brand peer-checked:border-brand"
            aria-hidden="true"
          >
            <span
              class="size-2 scale-0 rounded-full bg-brand transition-transform duration-150 ease-out group-has-checked:scale-100"
            />
          </span>
          <span>
            <span
              class="block text-sm font-medium text-ink-2 group-has-checked:font-semibold group-has-checked:text-ink"
              >{{ m.label }}</span
            >
            <span class="mt-0.5 block text-xs leading-relaxed text-muted">{{ m.hint }}</span>
          </span>
        </label>
      </div>

      <Transition name="reveal">
        <div v-if="strong">
          <div class="min-h-0 overflow-hidden">
            <div class="mt-4 space-y-5 border border-lossy/35 bg-lossy-wash/60 p-4">
              <div>
                <label
                  for="strong-quality"
                  class="flex items-center justify-between text-sm font-medium"
                >
                  Image quality
                  <span class="font-semibold nums">{{ options.quality }}</span>
                </label>
                <input
                  id="strong-quality"
                  v-model.number="options.quality"
                  type="range"
                  min="30"
                  max="95"
                  step="1"
                  class="mt-2 w-full"
                  data-testid="quality"
                />
                <p class="mt-1 flex justify-between text-xs text-muted">
                  <span>Smallest</span><span>75 recommended</span><span>Best</span>
                </p>
              </div>
              <div>
                <label for="strong-size" class="block text-sm font-medium"
                  >Resize large images to</label
                >
                <select
                  id="strong-size"
                  v-model.number="options.maxDimension"
                  class="select-field mt-2 w-full"
                >
                  <option v-for="sz in sizes" :key="sz.value" :value="sz.value">
                    {{ sz.label }}
                  </option>
                </select>
                <p class="mt-1 text-xs text-muted">Longest side. Images are never enlarged.</p>
              </div>
              <div>
                <label for="strong-dpi" class="block text-sm font-medium">Images inside PDFs</label>
                <select
                  id="strong-dpi"
                  v-model.number="options.pdfImageDpi"
                  class="select-field mt-2 w-full"
                >
                  <option :value="300">300 DPI (print)</option>
                  <option :value="150">150 DPI (recommended)</option>
                  <option :value="96">96 DPI (smallest)</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </Transition>

      <p
        v-if="lossy"
        class="mt-3 flex gap-2 text-xs leading-relaxed font-medium text-lossy"
        role="status"
      >
        <svg
          class="mt-px size-4 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3.5 2.5 20h19L12 3.5z" />
          <path d="M12 10v4.5M12 17.25v.01" />
        </svg>
        <span>
          <template v-if="strong">
            Lossy mode is ON. Images change and are checked to still match the original, not to be
            identical. The original is kept whenever the result isn't smaller.
          </template>
          <template v-else>
            Lossy mode is ON. JPEGs are only checked to be visually close (PSNR ≥ 42 dB), not
            identical.
          </template>
        </span>
      </p>
    </fieldset>

    <fieldset class="mt-6">
      <legend class="text-sm font-semibold">Metadata</legend>
      <div class="mt-3 space-y-4">
        <ToggleSwitch
          v-model="options.stripMetadata"
          label="Remove metadata"
          description="EXIF, XMP, comments, thumbnails and editor data. Never affects how the file looks."
        />
        <div class="space-y-4 pl-5">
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
    </fieldset>
  </section>
</template>
