<script setup lang="ts">
import { useFilesStore } from '@/stores/files'
import DropZone from './DropZone.vue'
import FileList from './FileList.vue'
import PrivacyNotice from './PrivacyNotice.vue'
import SettingsPanel from './SettingsPanel.vue'
import SummaryPanel from './SummaryPanel.vue'

const files = useFilesStore()

const steps = [
  {
    title: 'Optimized on this device',
    text: 'Metadata is removed and the data recompressed in a Web Worker. Nothing is uploaded.',
  },
  {
    title: 'Compared with the original',
    text: 'Both files are decoded and checked pixel by pixel, coefficient by coefficient or byte by byte.',
  },
  {
    title: 'Issued only if it passes',
    text: 'If verification fails or the file isn’t smaller, you keep the original and see why.',
  },
]
</script>

<template>
  <div class="grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-14 xl:gap-16">
    <div class="min-w-0 space-y-10">
      <DropZone @files="files.addFiles" />
      <FileList />
      <section v-if="!files.items.length" aria-labelledby="procedure-title" class="section-rule">
        <h2 id="procedure-title" class="text-base font-semibold tracking-tight">
          How each file is handled
        </h2>
        <ol class="mt-4 grid gap-6 sm:grid-cols-3 sm:gap-8">
          <li v-for="(s, i) in steps" :key="s.title" class="flex gap-3">
            <span
              class="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-semibold text-on-brand nums"
              aria-hidden="true"
              >{{ i + 1 }}</span
            >
            <div>
              <p class="text-sm font-semibold">{{ s.title }}</p>
              <p class="mt-1 text-sm leading-relaxed text-muted">{{ s.text }}</p>
            </div>
          </li>
        </ol>
      </section>
    </div>
    <div class="space-y-10 lg:sticky lg:top-24 lg:self-start">
      <SummaryPanel />
      <SettingsPanel />
      <PrivacyNotice />
    </div>
  </div>
</template>
