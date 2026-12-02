<script setup lang="ts">
import { computed } from 'vue'
import { useTheme } from '@/composables/useTheme'
import { useSettingsStore } from '@/stores/settings'

export type Mode = 'compress' | 'convert'

const props = defineProps<{ mode: Mode }>()
const emit = defineEmits<{ select: [mode: Mode] }>()

const settings = useSettingsStore()
const { theme, toggle } = useTheme()

const tabs: { id: Mode; label: string }[] = [
  { id: 'compress', label: 'Compress' },
  { id: 'convert', label: 'Convert' },
]

const method = computed(() => {
  switch (settings.options.mode) {
    case 'strong':
      return { label: 'Strong compression', lossy: true }
    case 'visually-lossless':
      return { label: 'Visually lossless', lossy: true }
    default:
      return { label: 'Lossless', lossy: false }
  }
})

function onTabKey(e: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
  e.preventDefault()
  const next: Mode =
    e.key === 'Home'
      ? 'compress'
      : e.key === 'End'
        ? 'convert'
        : props.mode === 'compress'
          ? 'convert'
          : 'compress'
  emit('select', next)
  document.getElementById(`tab-${next}`)?.focus()
}
</script>

<template>
  <header class="sticky top-0 z-30 border-b border-ink bg-paper/92 backdrop-blur-md">
    <div class="mx-auto flex h-15 max-w-360 items-center gap-4 px-4 sm:gap-8 sm:px-6 lg:px-10">
      <a href="/" class="flex shrink-0 items-center gap-2.5 rounded-md" aria-label="SlimFile home">
        <svg class="size-7" viewBox="0 0 32 32" aria-hidden="true">
          <rect width="32" height="32" rx="7" class="fill-ink" />
          <path
            d="M10 7h8.5L23 11.5V24a1 1 0 0 1-1 1H10a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"
            class="fill-paper"
          />
          <path
            d="M12 13h6M12 16.5h8"
            class="stroke-ink"
            stroke-width="1.5"
            stroke-linecap="round"
          />
          <path
            d="m12.5 21 2 2 4-4"
            class="stroke-verified"
            stroke-width="2"
            fill="none"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span class="text-[1.0625rem] font-bold tracking-tight">SlimFile</span>
      </a>

      <div role="tablist" aria-label="Mode" class="flex h-full items-stretch gap-1 sm:gap-5">
        <button
          v-for="t in tabs"
          :id="`tab-${t.id}`"
          :key="t.id"
          type="button"
          role="tab"
          :aria-selected="mode === t.id"
          aria-controls="mode-panel"
          :tabindex="mode === t.id ? 0 : -1"
          class="relative px-2 text-sm font-semibold text-muted transition-colors duration-150 after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:origin-center after:scale-x-0 after:bg-ink after:transition-transform after:duration-200 after:ease-out hover:text-ink focus-visible:-outline-offset-4 aria-selected:text-ink aria-selected:after:scale-x-100"
          @click="emit('select', t.id)"
          @keydown="onTabKey"
        >
          {{ t.label }}
        </button>
      </div>

      <div class="ml-auto flex items-center gap-2 sm:gap-4">
        <p
          class="hidden items-center gap-2 text-xs font-semibold tracking-[0.08em] uppercase md:flex"
          :class="method.lossy ? 'text-lossy' : 'text-muted'"
          data-testid="method"
        >
          <span
            class="size-1.5 rounded-full"
            :class="method.lossy ? 'bg-lossy' : 'bg-ink'"
            aria-hidden="true"
          />
          <span class="sr-only">Current compression method:</span>
          {{ method.label }}
        </p>
        <button
          type="button"
          class="btn-ghost size-10 px-0 sm:size-9"
          :aria-label="theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
          :aria-pressed="theme === 'dark'"
          :title="theme === 'dark' ? 'Light theme' : 'Dark theme'"
          @click="toggle"
        >
          <svg
            v-if="theme === 'dark'"
            class="size-[1.125rem]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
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
            class="size-[1.125rem]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            aria-hidden="true"
          >
            <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" stroke-linejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  </header>
</template>
