<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useFilesStore } from '@/stores/files'
import { formatPercentSaved } from '@/utils/format'
import FileCard from './FileCard.vue'

const store = useFilesStore()
const announcement = ref('')

const counts = computed(() => {
  let active = 0
  let verified = 0
  for (const i of store.items) {
    if (i.status === 'queued' || i.status === 'processing') active++
    else if (i.status === 'verified') verified++
  }
  return { active, verified }
})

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
    <div
      class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b-2 border-brand pb-3"
    >
      <div class="flex items-baseline gap-3">
        <h2 id="files-title" class="text-lg font-semibold tracking-tight">
          Files
          <span class="font-normal text-muted nums">({{ store.items.length }})</span>
        </h2>
        <p class="text-xs text-muted nums">
          <template v-if="counts.active">{{ counts.active }} in progress · </template>
          {{ counts.verified }} verified
        </p>
      </div>
      <button
        type="button"
        class="btn-ghost -mr-2 text-xs"
        :disabled="store.items.every((i) => i.status === 'queued' || i.status === 'processing')"
        @click="store.clear()"
      >
        Clear finished
      </button>
    </div>

    <div
      class="hidden grid-cols-[minmax(0,1fr)_6.5rem_6.5rem_5.5rem_9rem] gap-4 border-b border-rule py-2.5 md:grid"
      aria-hidden="true"
    >
      <span class="label-caps">File</span>
      <span class="label-caps text-right">Original</span>
      <span class="label-caps text-right">Result</span>
      <span class="label-caps text-right">Saved</span>
      <span class="label-caps">Finding</span>
    </div>

    <TransitionGroup tag="ul" name="row" data-testid="file-list">
      <FileCard
        v-for="item in store.items"
        :key="item.id"
        :item="item"
        @retry="store.retry(item.id)"
        @remove="store.remove(item.id)"
      />
    </TransitionGroup>
    <p class="sr-only" aria-live="polite">{{ announcement }}</p>
  </section>
</template>
