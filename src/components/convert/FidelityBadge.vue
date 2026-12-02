<script setup lang="ts">
import { computed } from 'vue'
import type { Fidelity } from '@/types/convert'

const props = defineProps<{ level: Fidelity }>()

const info = computed(() => {
  switch (props.level) {
    case 'exact':
      return { label: 'Exact', cls: 'border-ink/40 bg-sheet text-ink' }
    case 'high':
      return { label: 'High quality', cls: 'border-rule bg-wash text-ink-2' }
    default:
      return { label: 'Approximate layout', cls: 'border-lossy/45 bg-lossy-wash text-lossy' }
  }
})
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center rounded-[3px] border px-1.5 py-0.5 text-[0.6875rem] leading-4 font-bold tracking-[0.06em] whitespace-nowrap uppercase"
    :class="info.cls"
    data-testid="fidelity"
  >
    {{ info.label }}
  </span>
</template>
