<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import AppHeader from '@/components/AppHeader.vue'
import CompressView from '@/components/CompressView.vue'

const ConvertView = defineAsyncComponent(() => import('@/components/convert/ConvertView.vue'))

type Mode = 'compress' | 'convert'
const modeFromHash = (): Mode => (location.hash === '#convert' ? 'convert' : 'compress')
const mode = ref<Mode>(modeFromHash())

function setMode(m: Mode) {
  mode.value = m
  history.replaceState(null, '', m === 'convert' ? '#convert' : location.pathname + location.search)
}
const onHash = () => (mode.value = modeFromHash())
onMounted(() => window.addEventListener('hashchange', onHash))
onBeforeUnmount(() => window.removeEventListener('hashchange', onHash))

const tabs: { id: Mode; label: string }[] = [
  { id: 'compress', label: 'Compress' },
  { id: 'convert', label: 'Convert' },
]

function onTabKey(e: KeyboardEvent) {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  const next = mode.value === 'compress' ? 'convert' : 'compress'
  setMode(next)
  document.getElementById(`tab-${next}`)?.focus()
}
</script>

<template>
  <a
    href="#main"
    class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow"
  >
    Skip to content
  </a>
  <AppHeader />
  <main id="main" class="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
    <div class="mb-6 max-w-2xl">
      <h1 class="text-2xl font-bold tracking-tight text-balance sm:text-3xl">
        {{
          mode === 'compress'
            ? 'Smaller files. Zero quality loss.'
            : 'Convert files without uploading them.'
        }}
      </h1>
      <p class="mt-2 text-slate-600 dark:text-slate-400">
        <template v-if="mode === 'compress'">
          SlimFile recompresses images, PDFs and other files losslessly, then proves it: every
          result is decoded and compared with the original before you can download it. If a file
          can't get smaller, you keep the original.
        </template>
        <template v-else>
          PDF to Word, Word to PDF, images to PDF, spreadsheets to CSV and more – all in your
          browser. Each conversion is labelled honestly: exact, high quality, or approximate layout.
        </template>
      </p>
    </div>

    <div
      role="tablist"
      aria-label="Mode"
      class="mb-6 inline-flex rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800"
    >
      <button
        v-for="t in tabs"
        :id="`tab-${t.id}`"
        :key="t.id"
        type="button"
        role="tab"
        :aria-selected="mode === t.id"
        aria-controls="mode-panel"
        :tabindex="mode === t.id ? 0 : -1"
        class="rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors aria-selected:bg-white aria-selected:shadow-sm dark:aria-selected:bg-slate-700 aria-[selected=false]:text-slate-600 dark:aria-[selected=false]:text-slate-400"
        @click="setMode(t.id)"
        @keydown="onTabKey"
      >
        {{ t.label }}
      </button>
    </div>

    <div id="mode-panel" role="tabpanel" :aria-labelledby="`tab-${mode}`">
      <KeepAlive>
        <CompressView v-if="mode === 'compress'" />
        <ConvertView v-else />
      </KeepAlive>
    </div>
  </main>
  <footer class="mx-auto max-w-6xl px-4 pb-8 text-xs text-slate-600 sm:px-6 dark:text-slate-400">
    Everything runs in your browser – files never leave your device. Compression is lossless by
    default and verified before download.
  </footer>
</template>
