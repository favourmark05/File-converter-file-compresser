<script setup lang="ts">
import { computed, ref } from 'vue'
import { useFilesStore } from '@/stores/files'
import { formatBytes, formatPercentSaved } from '@/utils/format'
import { buildZip, saveBlob } from '@/utils/download'

const store = useFilesStore()
const zipping = ref(false)
const error = ref<string>()

const ratio = computed(() =>
  store.totals.original > 0 ? store.totals.optimized / store.totals.original : 1,
)

async function downloadAll() {
  zipping.value = true
  error.value = undefined
  try {
    // Every finished file, optimized where possible, otherwise the untouched original.
    const files = store.finished.map((i) =>
      i.output ? { name: i.output.name, blob: i.output.blob } : { name: i.name, blob: i.file },
    )
    saveBlob(await buildZip(files), 'slimfile-optimized.zip')
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not create the ZIP.'
  } finally {
    zipping.value = false
  }
}
</script>

<template>
  <section
    class="border-t-2 border-brand bg-brand-wash px-5 pt-4 pb-5"
    aria-labelledby="summary-title"
    data-testid="summary"
  >
    <h2 id="summary-title" class="label-caps text-brand">Total saved</h2>
    <p
      class="mt-2 text-[2.75rem] leading-none font-semibold tracking-[-0.035em] nums"
      :class="store.totals.saved > 0 ? 'text-brand' : 'text-muted'"
      data-testid="total-saved"
    >
      {{ formatBytes(store.totals.saved) }}
    </p>

    <div
      v-if="store.totals.count"
      class="mt-5 h-1.5 overflow-hidden rounded-full bg-brand-tint"
      role="img"
      :aria-label="`${((1 - ratio) * 100).toFixed(1)}% saved overall`"
    >
      <div
        class="h-full rounded-full bg-brand transition-[width] duration-500 ease-out"
        :style="{ width: `${(1 - ratio) * 100}%` }"
      />
    </div>

    <dl class="mt-4 text-sm nums">
      <div class="flex justify-between border-b border-brand-tint py-2">
        <dt class="text-muted">Original</dt>
        <dd>{{ formatBytes(store.totals.original) }}</dd>
      </div>
      <div class="flex justify-between border-b border-brand-tint py-2">
        <dt class="text-muted">Optimized</dt>
        <dd class="font-semibold">{{ formatBytes(store.totals.optimized) }}</dd>
      </div>
    </dl>
    <p class="mt-2.5 text-xs text-muted">
      {{ store.totals.count }} file{{ store.totals.count === 1 ? '' : 's' }} done ·
      {{ formatPercentSaved(store.totals.original, store.totals.optimized) }} smaller overall
    </p>

    <button
      type="button"
      class="btn-primary mt-5 w-full sm:min-h-11"
      :disabled="!store.hasResults || zipping || store.busy"
      data-testid="download-all"
      @click="downloadAll"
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
        <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />
      </svg>
      {{ zipping ? 'Creating ZIP…' : 'Download all as ZIP' }}
    </button>
    <p v-if="error" class="mt-2 text-xs text-fail" role="alert">{{ error }}</p>
  </section>
</template>
