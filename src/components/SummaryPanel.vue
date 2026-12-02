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
  <section class="card p-5" aria-labelledby="summary-title" data-testid="summary">
    <h2 id="summary-title" class="text-base font-semibold">Summary</h2>
    <dl class="mt-4 grid grid-cols-3 gap-3 text-center">
      <div class="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
        <dt class="text-xs text-slate-600 dark:text-slate-400">Original</dt>
        <dd class="mt-1 text-sm font-semibold tabular-nums">
          {{ formatBytes(store.totals.original) }}
        </dd>
      </div>
      <div class="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
        <dt class="text-xs text-slate-600 dark:text-slate-400">Optimized</dt>
        <dd class="mt-1 text-sm font-semibold tabular-nums">
          {{ formatBytes(store.totals.optimized) }}
        </dd>
      </div>
      <div class="rounded-xl bg-brand-50 p-3 dark:bg-brand-800/25">
        <dt class="text-xs text-brand-800 dark:text-brand-100">Saved</dt>
        <dd
          class="mt-1 text-sm font-semibold text-brand-800 tabular-nums dark:text-brand-100"
          data-testid="total-saved"
        >
          {{ formatBytes(store.totals.saved) }}
        </dd>
      </div>
    </dl>
    <div
      class="mt-4 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
      role="img"
      :aria-label="`Optimized size is ${(ratio * 100).toFixed(1)}% of the original`"
    >
      <div
        class="h-full rounded-full bg-brand-600 transition-all duration-500 dark:bg-brand-400"
        :style="{ width: `${ratio * 100}%` }"
      />
    </div>
    <p class="mt-2 text-xs text-slate-600 dark:text-slate-400">
      {{ store.totals.count }} file{{ store.totals.count === 1 ? '' : 's' }} done ·
      {{ formatPercentSaved(store.totals.original, store.totals.optimized) }} smaller overall
    </p>
    <button
      type="button"
      class="btn-primary mt-4 w-full py-2"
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
        aria-hidden="true"
      >
        <path
          d="M12 4v12m0 0l-4-4m4 4l4-4M4 20h16"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      {{ zipping ? 'Creating ZIP…' : 'Download all as ZIP' }}
    </button>
    <p v-if="error" class="mt-2 text-xs text-red-700 dark:text-red-400" role="alert">{{ error }}</p>
  </section>
</template>
