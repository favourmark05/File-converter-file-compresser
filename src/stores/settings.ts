import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { DEFAULT_OPTIONS, type OptimizeOptions } from '@/types'

const STORAGE_KEY = 'slimfile:settings'

function load(): OptimizeOptions {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_OPTIONS }
    const parsed = JSON.parse(raw) as Partial<OptimizeOptions>
    const num = (v: unknown, min: number, max: number, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fallback
    return {
      // Visually-lossless mode is never restored. Strong compression is an explicit, clearly
      // labelled choice, so it is remembered; everything else starts strictly lossless.
      mode: parsed.mode === 'strong' ? 'strong' : 'lossless',
      stripMetadata: parsed.stripMetadata ?? DEFAULT_OPTIONS.stripMetadata,
      keepColorProfile: parsed.keepColorProfile ?? DEFAULT_OPTIONS.keepColorProfile,
      keepOrientation: parsed.keepOrientation ?? DEFAULT_OPTIONS.keepOrientation,
      quality: num(parsed.quality, 30, 95, DEFAULT_OPTIONS.quality),
      maxDimension: num(parsed.maxDimension, 0, 20000, DEFAULT_OPTIONS.maxDimension),
      pdfImageDpi: num(parsed.pdfImageDpi, 50, 600, DEFAULT_OPTIONS.pdfImageDpi),
    }
  } catch {
    return { ...DEFAULT_OPTIONS }
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const options = ref<OptimizeOptions>(load())

  watch(
    options,
    (v) => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(v))
      } catch {
        /* storage unavailable (private mode) – settings just won't persist */
      }
    },
    { deep: true },
  )

  function reset() {
    options.value = { ...DEFAULT_OPTIONS }
  }

  /** Plain, structured-clone-safe copy for sending to workers. */
  function snapshot(): OptimizeOptions {
    return { ...options.value }
  }

  return { options, reset, snapshot }
})
