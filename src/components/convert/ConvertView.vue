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
  <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
    <div class="space-y-6">
      <DropZone
        hint="PDF, Word, Excel, CSV, JSON, Markdown, HTML, text and images – converted on your device."
        @files="store.addFiles"
      />

      <section v-if="items.length" class="space-y-4" aria-labelledby="convert-list-title">
        <div class="card flex flex-wrap items-center gap-3 p-3">
          <h2 id="convert-list-title" class="sr-only">Files to convert</h2>
          <TargetSelect
            v-if="commonTargets.length > 1 || items.length > 1"
            v-model="allTarget"
            :targets="commonTargets"
            label="All to"
            placeholder="Mixed"
            :disabled="busy"
          />
          <label v-if="combineTarget" class="flex items-center gap-2 text-sm">
            <input
              v-model="options.combine"
              type="checkbox"
              class="size-4 accent-brand-600"
              data-testid="combine"
            />
            Combine into one {{ TARGETS[combineTarget].label }}
          </label>
          <div class="ml-auto flex gap-2">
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

        <p v-if="combineError" class="text-sm text-red-700 dark:text-red-400" role="alert">
          {{ combineError }}
        </p>

        <ul v-if="combined.length" class="space-y-3" aria-label="Combined files">
          <li
            v-for="c in combined"
            :key="c.id"
            class="card border-brand-300 p-4 dark:border-brand-700"
            data-testid="combined"
          >
            <div class="flex items-center justify-between gap-3">
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold">{{ c.output.name }}</p>
                <p
                  class="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-400"
                  :title="c.names.join(', ')"
                >
                  {{ c.names.length }} files combined · {{ formatBytes(c.output.size) }}
                </p>
              </div>
              <div class="flex shrink-0 gap-2">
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
                  Download
                </button>
                <button
                  type="button"
                  class="btn-ghost"
                  :aria-label="`Remove ${c.output.name}`"
                  @click="store.removeCombined(c.id)"
                >
                  ✕
                </button>
              </div>
            </div>
            <ul
              v-if="c.warnings.length"
              class="mt-2 space-y-1 text-xs text-amber-900 dark:text-amber-200"
            >
              <li v-for="w in c.warnings" :key="w">{{ w }}</li>
            </ul>
            <div
              v-if="previewing.has(c.id)"
              class="mt-3 h-[32rem] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
            >
              <FilePreview
                :blob="c.output.blob"
                :kind="previewKindForTarget(c.target)"
                :label="c.output.name"
              />
            </div>
          </li>
        </ul>

        <ul class="space-y-3">
          <ConvertCard v-for="item in items" :key="item.id" :item="item" />
        </ul>
      </section>
    </div>
    <div class="space-y-6 lg:sticky lg:top-6 lg:self-start">
      <ConvertOptionsPanel />
      <SupportedConversions />
      <PrivacyNotice />
    </div>
  </div>
</template>
