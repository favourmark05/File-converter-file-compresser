<script setup lang="ts">
import { useId } from 'vue'

defineProps<{ label: string; description?: string; disabled?: boolean; tone?: 'brand' | 'warn' }>()
const model = defineModel<boolean>({ required: true })
const id = useId()
</script>

<template>
  <div
    class="flex items-start justify-between gap-4 transition-opacity duration-150"
    :class="{ 'opacity-50': disabled }"
  >
    <div class="min-w-0">
      <label
        :for="id"
        class="text-sm font-medium"
        :class="disabled ? 'cursor-not-allowed' : 'cursor-pointer'"
        >{{ label }}</label
      >
      <p v-if="description" :id="`${id}-desc`" class="mt-0.5 text-xs leading-relaxed text-muted">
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
      class="relative mt-0.5 inline-flex h-5.5 w-9.5 shrink-0 items-center rounded-full border transition-colors duration-200 ease-out disabled:cursor-not-allowed"
      :class="
        model
          ? tone === 'warn'
            ? 'border-lossy bg-lossy'
            : 'border-brand bg-brand'
          : 'border-rule bg-wash hover:border-muted'
      "
      @click="model = !model"
    >
      <span
        class="inline-block size-4 rounded-full shadow-[0_1px_2px_rgb(0_0_0/0.25)] transition-transform duration-200 ease-out"
        :class="model ? 'translate-x-4.5 bg-on-brand' : 'translate-x-0.5 bg-sheet'"
      />
    </button>
  </div>
</template>
