<script setup lang="ts">
import { useTheme } from '@/composables/useTheme'
import { useSettingsStore } from '@/stores/settings'

const settings = useSettingsStore()

const { theme, toggle } = useTheme()
</script>

<template>
  <header
    class="border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-900/80"
  >
    <div class="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
      <a href="/" class="flex items-center gap-2.5 rounded-lg" aria-label="SlimFile home">
        <img src="/favicon.svg" alt="" class="size-8" width="32" height="32" />
        <span class="text-lg font-semibold tracking-tight">SlimFile</span>
        <span
          v-if="settings.options.mode === 'lossless'"
          class="hidden rounded-full bg-brand-100 px-2 py-0.5 text-xs font-medium text-brand-800 sm:inline dark:bg-brand-800/40 dark:text-brand-100"
        >
          Lossless
        </span>
        <span
          v-else
          class="hidden rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 sm:inline dark:bg-amber-900/40 dark:text-amber-200"
        >
          {{ settings.options.mode === 'strong' ? 'Strong compression' : 'Visually lossless' }}
        </span>
      </a>
      <button
        type="button"
        class="btn-ghost"
        :aria-label="theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
        :aria-pressed="theme === 'dark'"
        @click="toggle"
      >
        <svg
          v-if="theme === 'dark'"
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path
            d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
            stroke-linecap="round"
          />
        </svg>
        <svg
          v-else
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" stroke-linejoin="round" />
        </svg>
        <span class="hidden sm:inline">{{ theme === 'dark' ? 'Light' : 'Dark' }}</span>
      </button>
    </div>
  </header>
</template>
