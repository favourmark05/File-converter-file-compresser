<script setup lang="ts">
import { useFilesStore } from '@/stores/files'
import DropZone from './DropZone.vue'
import FileList from './FileList.vue'
import PrivacyNotice from './PrivacyNotice.vue'
import SettingsPanel from './SettingsPanel.vue'
import SummaryPanel from './SummaryPanel.vue'

const files = useFilesStore()
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
    <div class="space-y-6">
      <DropZone @files="files.addFiles" />
      <FileList />
    </div>
    <div class="space-y-6 lg:sticky lg:top-6 lg:self-start">
      <SummaryPanel />
      <SettingsPanel />
      <PrivacyNotice />
    </div>
  </div>
</template>
