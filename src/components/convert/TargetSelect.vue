<script setup lang="ts">
import { computed, useId } from 'vue'
import type { TargetFormat } from '@/types/convert'
import { TARGETS } from '@/converters/formats'

const props = defineProps<{
  targets: TargetFormat[]
  label?: string
  placeholder?: string
  disabled?: boolean
}>()
const model = defineModel<TargetFormat | undefined>()
const id = useId()

const groups = computed(() => {
  const out = new Map<string, TargetFormat[]>()
  for (const t of props.targets) {
    const g = TARGETS[t].group
    out.set(g, [...(out.get(g) ?? []), t])
  }
  return [...out.entries()]
})
</script>

<template>
  <div class="flex min-w-0 items-center gap-2.5">
    <label :for="id" class="text-sm whitespace-nowrap text-muted">{{
      label ?? 'Convert to'
    }}</label>
    <select
      :id="id"
      v-model="model"
      :disabled="disabled"
      class="select-field"
      data-testid="target-select"
    >
      <option v-if="placeholder" :value="undefined" disabled>{{ placeholder }}</option>
      <optgroup v-for="[group, ts] in groups" :key="group" :label="group">
        <option v-for="t in ts" :key="t" :value="t">{{ TARGETS[t].label }}</option>
      </optgroup>
    </select>
  </div>
</template>
