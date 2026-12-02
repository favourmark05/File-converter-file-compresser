<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import AppHeader, { type Mode } from '@/components/AppHeader.vue'
import CompressView from '@/components/CompressView.vue'

const ConvertView = defineAsyncComponent(() => import('@/components/convert/ConvertView.vue'))

const modeFromHash = (): Mode => (location.hash === '#convert' ? 'convert' : 'compress')
const mode = ref<Mode>(modeFromHash())

function setMode(m: Mode) {
  mode.value = m
  history.replaceState(null, '', m === 'convert' ? '#convert' : location.pathname + location.search)
}
const year = new Date().getFullYear()
const onHash = () => (mode.value = modeFromHash())
onMounted(() => window.addEventListener('hashchange', onHash))
onBeforeUnmount(() => window.removeEventListener('hashchange', onHash))
</script>

<template>
  <a
    href="#main"
    class="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-paper"
  >
    Skip to content
  </a>
  <AppHeader :mode="mode" @select="setMode" />
  <main id="main" class="mx-auto max-w-360 px-4 pt-8 pb-16 sm:px-6 sm:pt-12 lg:px-10">
    <div class="mb-8 sm:mb-10">
      <h1
        class="text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-balance sm:text-[2.125rem]"
      >
        {{
          mode === 'compress'
            ? 'Smaller files. Zero quality loss.'
            : 'Convert files without uploading them.'
        }}
      </h1>
      <p
        class="mt-3 max-w-[62ch] text-[0.9375rem] leading-relaxed text-pretty text-muted sm:text-base"
      >
        <template v-if="mode === 'compress'">
          Every result is decoded and compared with the original before you can download it. If a
          file can't get smaller, you keep the original.
        </template>
        <template v-else>
          PDF, Word, images and spreadsheets, converted in your browser and labelled honestly:
          exact, high quality, or approximate layout.
        </template>
      </p>
    </div>

    <div id="mode-panel" role="tabpanel" :aria-labelledby="`tab-${mode}`">
      <Transition name="fade" mode="out-in">
        <KeepAlive>
          <CompressView v-if="mode === 'compress'" />
          <ConvertView v-else />
        </KeepAlive>
      </Transition>
    </div>
  </main>
  <footer class="border-t border-rule bg-sheet">
    <div
      class="mx-auto flex max-w-360 flex-col gap-1 px-4 py-6 text-xs text-muted sm:flex-row sm:justify-between sm:px-6 lg:px-10"
    >
      <p>Everything runs in your browser. Files never leave your device.</p>
      <p>Compression is lossless by default and verified before download.</p>
    </div>
    <div class="border-t border-rule">
      <p
        class="mx-auto max-w-360 px-4 py-4 text-xs text-muted sm:px-6 lg:px-10"
        data-testid="copyright"
      >
        © {{ year }}
        <a
          href="https://mfonidomark.netlify.app/"
          target="_blank"
          rel="noopener noreferrer"
          class="font-semibold text-brand underline decoration-brand-tint underline-offset-3 transition-colors hover:decoration-brand"
          >Mfonido Mark</a
        >. All rights reserved.
      </p>
    </div>
  </footer>
</template>
