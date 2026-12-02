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
  <div class="flex items-center gap-2">
    <label :for="id" class="text-sm whitespace-nowrap text-slate-600 dark:text-slate-400">{{
      label ?? 'Convert to'
    }}</label>
    <select
      :id="id"
      v-model="model"
      :disabled="disabled"
      class="min-w-0 rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-sm font-medium disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
      data-testid="target-select"
    >
      <option v-if="placeholder" :value="undefined" disabled>{{ placeholder }}</option>
      <optgroup v-for="[group, ts] in groups" :key="group" :label="group">
        <option v-for="t in ts" :key="t" :value="t">{{ TARGETS[t].label }}</option>
      </optgroup>
    </select>
  </div>
</template>
