<script setup lang="ts">
import { computed } from 'vue'
import type { Fidelity } from '@/types/convert'

const props = defineProps<{ level: Fidelity }>()

const info = computed(() => {
  switch (props.level) {
    case 'exact':
      return {
        label: 'Exact',
        cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200',
      }
    case 'high':
      return {
        label: 'High quality',
        cls: 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200',
      }
    default:
      return {
        label: 'Approximate layout',
        cls: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
      }
  }
})
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium"
    :class="info.cls"
    data-testid="fidelity"
  >
    {{ info.label }}
  </span>
</template>
