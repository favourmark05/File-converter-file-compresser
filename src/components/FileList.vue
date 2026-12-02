<script setup lang="ts">
import { ref, watch } from 'vue'
import { useFilesStore } from '@/stores/files'
import { formatPercentSaved } from '@/utils/format'
import FileCard from './FileCard.vue'

const store = useFilesStore()
const announcement = ref('')

// Announce finished files to screen readers (one polite live region for the whole list).
const announced = new Set<string>()
watch(
  () => store.items.map((i) => `${i.id}:${i.status}`),
  () => {
    for (const i of store.items) {
      if (announced.has(i.id) || i.status === 'queued' || i.status === 'processing') continue
      announced.add(i.id)
      announcement.value =
        i.status === 'verified' && i.output
          ? `${i.name} optimized and verified, ${formatPercentSaved(i.size, i.output.size)} smaller.`
          : `${i.name}: ${i.status === 'no-gain' ? 'no reduction possible, original kept' : 'failed'}.`
    }
  },
)
</script>

<template>
  <section v-if="store.items.length" aria-labelledby="files-title">
    <div class="mb-3 flex items-center justify-between">
      <h2 id="files-title" class="text-base font-semibold">
        Files
        <span class="font-normal text-slate-600 dark:text-slate-400"
          >({{ store.items.length }})</span
        >
      </h2>
      <button
        type="button"
        class="btn-ghost text-xs"
        :disabled="store.items.every((i) => i.status === 'queued' || i.status === 'processing')"
        @click="store.clear()"
      >
        Clear finished
      </button>
    </div>
    <ul class="space-y-3" data-testid="file-list">
      <FileCard
        v-for="item in store.items"
        :key="item.id"
        :item="item"
        @retry="store.retry(item.id)"
        @remove="store.remove(item.id)"
      />
    </ul>
    <p class="sr-only" aria-live="polite">{{ announcement }}</p>
  </section>
</template>
