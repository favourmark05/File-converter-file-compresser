<script setup lang="ts">
import { computed, reactive } from 'vue'
import { storeToRefs } from 'pinia'
import type { TargetFormat } from '@/types/convert'
import { useConvertStore } from '@/stores/convert'
import { TARGETS } from '@/converters/formats'
import { formatBytes } from '@/utils/format'
import { saveBlob } from '@/utils/download'
import DropZone from '../DropZone.vue'
import PrivacyNotice from '../PrivacyNotice.vue'
import ConvertCard from './ConvertCard.vue'
import ConvertOptionsPanel from './ConvertOptionsPanel.vue'
import SupportedConversions from './SupportedConversions.vue'
import TargetSelect from './TargetSelect.vue'
import FilePreview from '../preview/FilePreview.vue'
import { previewKindForTarget } from '@/utils/preview'

const store = useConvertStore()
const { items, combined, options, busy, commonTargets, combineTarget, combineError, combining } =
  storeToRefs(store)

const allTarget = computed<TargetFormat | undefined>({
  get: () => {
    const ts = new Set(items.value.filter((i) => i.source).map((i) => i.target))
    const [t] = ts
    return ts.size === 1 && t && commonTargets.value.includes(t) ? t : undefined
  },
  set: (t) => t && store.setAllTargets(t),
})
const convertible = computed(() => items.value.filter((i) => i.source && i.target).length)
const previewing = reactive(new Set<string>())
const togglePreview = (id: string) =>
  previewing.has(id) ? previewing.delete(id) : previewing.add(id)
const willCombine = computed(() => options.value.combine && !!combineTarget.value)
</script>

<template>
  <div class="grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-14 xl:gap-16">
    <div class="min-w-0 space-y-10">
      <DropZone
        verb="convert"
        hint="PDF, Word, Excel, CSV, JSON, Markdown, HTML, text and images, converted on your device."
        @files="store.addFiles"
      />

      <section v-if="items.length" aria-labelledby="convert-list-title">
        <div class="border-b-2 border-brand pb-3">
          <h2 id="convert-list-title" class="text-lg font-semibold tracking-tight">
            Files to convert
            <span class="font-normal text-muted nums">({{ items.length }})</span>
          </h2>
        </div>

        <div
          class="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-brand-tint bg-brand-wash/70 px-3 py-3 sm:px-4"
        >
          <TargetSelect
            v-if="commonTargets.length > 1 || items.length > 1"
            v-model="allTarget"
            :targets="commonTargets"
            label="All to"
            placeholder="Mixed"
            :disabled="busy"
          />
          <label
            v-if="combineTarget"
            class="flex min-h-9 cursor-pointer items-center gap-2 text-sm"
          >
            <input
              v-model="options.combine"
              type="checkbox"
              class="size-4 cursor-pointer"
              data-testid="combine"
            />
            Combine into one {{ TARGETS[combineTarget].label }}
          </label>
          <div class="ml-auto flex gap-1.5">
            <button type="button" class="btn-ghost" :disabled="busy" @click="store.clear()">
              Clear
            </button>
            <button
              type="button"
              class="btn-primary"
              :disabled="busy || !convertible"
              data-testid="convert-all"
              @click="store.convertAll()"
            >
              {{
                combining
                  ? 'Combining…'
                  : willCombine
                    ? `Combine ${convertible} files`
                    : convertible > 1
                      ? `Convert all ${convertible}`
                      : 'Convert'
              }}
            </button>
          </div>
        </div>

        <p v-if="combineError" class="mt-3 text-sm text-fail" role="alert">
          {{ combineError }}
        </p>

        <TransitionGroup
          v-if="combined.length"
          tag="ul"
          name="row"
          class="mt-5 space-y-3"
          aria-label="Combined files"
        >
          <li
            v-for="c in combined"
            :key="c.id"
            class="border border-brand bg-brand-wash/50 p-4"
            data-testid="combined"
          >
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex min-w-0 items-center gap-3">
                <span class="stamp text-ink-2">Combined</span>
                <div class="min-w-0">
                  <p class="truncate text-sm font-semibold">{{ c.output.name }}</p>
                  <p class="mt-0.5 truncate text-xs text-muted nums" :title="c.names.join(', ')">
                    {{ c.names.length }} files combined · {{ formatBytes(c.output.size) }}
                  </p>
                </div>
              </div>
              <div class="flex shrink-0 gap-1">
                <button
                  type="button"
                  class="btn-ghost"
                  :aria-expanded="previewing.has(c.id)"
                  data-testid="preview-combined"
                  @click="togglePreview(c.id)"
                >
                  {{ previewing.has(c.id) ? 'Hide preview' : 'Preview' }}
                </button>
                <button
                  type="button"
                  class="btn-primary"
                  data-testid="download-combined"
                  @click="saveBlob(c.output.blob, c.output.name)"
                >
                  <svg
                    class="size-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />
                  </svg>
                  Download
                </button>
                <button
                  type="button"
                  class="btn-ghost w-10 px-0 text-muted hover:text-ink sm:w-9"
                  :aria-label="`Remove ${c.output.name}`"
                  @click="store.removeCombined(c.id)"
                >
                  <svg
                    class="size-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              </div>
            </div>
            <ul v-if="c.warnings.length" class="mt-3 space-y-1 text-xs text-lossy">
              <li v-for="w in c.warnings" :key="w">{{ w }}</li>
            </ul>
            <Transition name="reveal">
              <div v-if="previewing.has(c.id)">
                <div class="min-h-0 overflow-hidden">
                  <div class="mt-4 h-128 overflow-hidden border border-rule">
                    <FilePreview
                      :blob="c.output.blob"
                      :kind="previewKindForTarget(c.target)"
                      :label="c.output.name"
                    />
                  </div>
                </div>
              </div>
            </Transition>
          </li>
        </TransitionGroup>

        <TransitionGroup tag="ul" name="row">
          <ConvertCard v-for="item in items" :key="item.id" :item="item" />
        </TransitionGroup>
      </section>
    </div>
    <div class="space-y-10 lg:sticky lg:top-24 lg:self-start">
      <ConvertOptionsPanel />
      <SupportedConversions />
      <PrivacyNotice />
    </div>
  </div>
</template>
