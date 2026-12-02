<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'

const props = defineProps<{ blob: Blob; label: string }>()

const container = ref<HTMLDivElement>()
const canvas = ref<HTMLCanvasElement>()
const page = ref(1)
const pages = ref(0)
const error = ref<string>()
const loading = ref(true)
const pdf = shallowRef<PDFDocumentProxy>()
let task: PDFDocumentLoadingTask | undefined
let rendering: RenderTask | undefined
let width = 0
let observer: ResizeObserver | undefined

async function open(blob: Blob) {
  close()
  loading.value = true
  error.value = undefined
  page.value = 1
  try {
    const [{ loadPdfjsMain }, { pdfjsAssetParams }] = await Promise.all([
      import('@/converters/prepare'),
      import('@/utils/pdfjs'),
    ])
    const pdfjs = await loadPdfjsMain()
    const t = pdfjs.getDocument({
      data: new Uint8Array(await blob.arrayBuffer()),
      ...pdfjsAssetParams(),
    })
    task = t
    const doc = await t.promise
    if (task !== t) return
    pdf.value = doc
    pages.value = doc.numPages
    await render()
  } catch (err) {
    error.value =
      err instanceof Error && err.name === 'PasswordException'
        ? 'This PDF is password-protected and cannot be previewed.'
        : 'This PDF could not be previewed.'
  } finally {
    loading.value = false
  }
}

function close() {
  rendering?.cancel()
  rendering = undefined
  void task?.destroy()
  task = undefined
  pdf.value = undefined
  pages.value = 0
}

async function render() {
  const doc = pdf.value
  const el = canvas.value
  if (!doc || !el || !width) return
  rendering?.cancel()
  const p = await doc.getPage(page.value)
  const base = p.getViewport({ scale: 1 })
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const viewport = p.getViewport({ scale: (width / base.width) * dpr })
  el.width = Math.floor(viewport.width)
  el.height = Math.floor(viewport.height)
  const ctx = el.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, el.width, el.height)
  const r = p.render({ canvas: el, canvasContext: ctx, viewport })
  rendering = r
  try {
    await r.promise
  } catch {
    /* cancelled by a newer render */
  }
}

watch(
  () => props.blob,
  (b) => void open(b),
)
watch(page, () => void render())

onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    const w = Math.floor(entry?.contentRect.width ?? 0)
    if (w && Math.abs(w - width) > 8) {
      width = w
      void render()
    }
  })
  if (container.value) observer.observe(container.value)
  width = container.value?.clientWidth ?? 0
  void open(props.blob)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  close()
})
</script>

<template>
  <div class="flex h-full flex-col">
    <div ref="container" class="min-h-0 flex-1 overflow-auto bg-slate-100 p-3 dark:bg-slate-950">
      <p v-if="error" class="p-4 text-sm text-slate-600 dark:text-slate-400">{{ error }}</p>
      <p v-else-if="loading" class="p-4 text-sm text-slate-600 dark:text-slate-400">Rendering…</p>
      <canvas
        v-show="!error && !loading"
        ref="canvas"
        class="mx-auto block w-full shadow-md"
        role="img"
        :aria-label="`${label}, page ${page} of ${pages}`"
        data-testid="pdf-canvas"
      />
    </div>
    <div
      v-if="pages > 1"
      class="flex items-center justify-center gap-2 border-t border-slate-200 py-1.5 text-xs dark:border-slate-700"
    >
      <button
        type="button"
        class="btn-ghost px-2 py-1"
        :disabled="page <= 1"
        aria-label="Previous page"
        @click="page--"
      >
        ‹
      </button>
      <span class="tabular-nums" data-testid="pdf-page">Page {{ page }} of {{ pages }}</span>
      <button
        type="button"
        class="btn-ghost px-2 py-1"
        :disabled="page >= pages"
        aria-label="Next page"
        @click="page++"
      >
        ›
      </button>
    </div>
  </div>
</template>
