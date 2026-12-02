import { ref, watchEffect } from 'vue'

export type Theme = 'light' | 'dark'
const KEY = 'slimfile:theme'

const media =
  typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : undefined
const stored =
  typeof localStorage !== 'undefined' ? (localStorage.getItem(KEY) as Theme | null) : null
const theme = ref<Theme>(stored ?? (media?.matches ? 'dark' : 'light'))

watchEffect(() => {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('dark', theme.value === 'dark')
})

export function useTheme() {
  function toggle() {
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem(KEY, theme.value)
    } catch {
      /* ignore */
    }
  }
  return { theme, toggle }
}
