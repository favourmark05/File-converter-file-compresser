<script setup lang="ts">
import { useId } from 'vue'

defineProps<{ label: string; description?: string; disabled?: boolean; tone?: 'brand' | 'warn' }>()
const model = defineModel<boolean>({ required: true })
const id = useId()
</script>

<template>
  <div class="flex items-start justify-between gap-4" :class="{ 'opacity-50': disabled }">
    <div class="min-w-0">
      <label
        :for="id"
        class="text-sm font-medium"
        :class="disabled ? 'cursor-not-allowed' : 'cursor-pointer'"
        >{{ label }}</label
      >
      <p
        v-if="description"
        :id="`${id}-desc`"
        class="mt-0.5 text-xs text-slate-600 dark:text-slate-400"
      >
        {{ description }}
      </p>
    </div>
    <button
      :id="id"
      type="button"
      role="switch"
      :aria-checked="model"
      :aria-describedby="description ? `${id}-desc` : undefined"
      :disabled="disabled"
      class="relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed"
      :class="
        model
          ? tone === 'warn'
            ? 'bg-amber-600'
            : 'bg-brand-700 dark:bg-brand-500'
          : 'bg-slate-300 dark:bg-slate-600'
      "
      @click="model = !model"
    >
      <span
        class="inline-block size-5 rounded-full bg-white shadow transition-transform"
        :class="model ? 'translate-x-5.5' : 'translate-x-0.5'"
      />
    </button>
  </div>
</template>
