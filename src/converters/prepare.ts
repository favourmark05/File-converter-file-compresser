import type { ConvertOptions, ImageModel, SourceKind, TargetFormat } from '@/types/convert'
import { needsMainThread } from './formats'

/** Largest bitmap we create per page/image (≈ 50 MP, ~200 MB RGBA). */
const MAX_PIXELS = 50_000_000
const MAX_SIDE = 16_384

/**
 * Steps that need the browser's own renderer (DOM): rasterizing SVG and rendering PDF pages.
 * They run on the main thread; the resulting pixels are then transferred to a worker for encoding.
 */
export async function prepareOnMainThread(
  file: Blob,
  kind: SourceKind,
  target: TargetFormat,
  options: ConvertOptions,
  onProgress: (progress: number, stage: string) => void = () => {},
): Promise<ImageModel[] | undefined> {
  if (!needsMainThread(kind, target)) return undefined
  if (kind === 'svg') {
    onProgress(0.05, 'Rendering SVG')
    return [await rasterizeSvg(file, options.dpi)]
  }
  return renderPdfPages(file, options.dpi, onProgress)
}

function fitScale(w: number, h: number, scale: number): number {
  let s = scale
  if (w * s > MAX_SIDE || h * s > MAX_SIDE) s = Math.min(MAX_SIDE / w, MAX_SIDE / h)
  if (w * s * h * s > MAX_PIXELS) s = Math.sqrt(MAX_PIXELS / (w * h))
  return s
}

function canvas2d(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas is not available in this browser.')
  return { canvas, ctx }
}

async function rasterizeSvg(file: Blob, dpi: number): Promise<ImageModel> {
  const text = await file.text()
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    try {
      await img.decode()
    } catch {
      throw new Error('The SVG could not be rendered – it may be invalid.')
    }
    let w = img.naturalWidth
    let h = img.naturalHeight
    if (!w || !h) {
      // No intrinsic size: fall back to the viewBox (or a sensible default).
      const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text)
      w = Number(vb?.[1]) || 1024
      h = Number(vb?.[2]) || 1024
    }
    const s = fitScale(w, h, dpi / 96)
    const width = Math.max(1, Math.round(w * s))
    const height = Math.max(1, Math.round(h * s))
    const { ctx } = canvas2d(width, height)
    ctx.drawImage(img, 0, 0, width, height)
    return { type: 'image', width, height, data: ctx.getImageData(0, 0, width, height).data }
  } finally {
    URL.revokeObjectURL(url)
  }
}

let pdfjsMain: Promise<typeof import('pdfjs-dist')> | undefined

export function loadPdfjsMain() {
  pdfjsMain ??= (async () => {
    if (!('toHex' in Uint8Array.prototype)) {
      // Older browser: pdf.js's own worker would need ES2025 APIs it can't polyfill there,
      // so parse in this thread instead (slower, but works).
      const { loadPdfjsInThread } = await import('@/utils/pdfjs')
      return loadPdfjsInThread()
    }
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ])
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })()
  return pdfjsMain
}

async function renderPdfPages(
  file: Blob,
  dpi: number,
  onProgress: (progress: number, stage: string) => void,
): Promise<ImageModel[]> {
  const pdfjs = await loadPdfjsMain()
  const { pdfjsAssetParams } = await import('@/utils/pdfjs')
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    ...pdfjsAssetParams(),
  })
  let pdf
  try {
    pdf = await task.promise
  } catch (err) {
    if (err instanceof Error && err.name === 'PasswordException')
      throw new Error('This PDF is password-protected.')
    throw new Error('The PDF could not be opened – it may be damaged.')
  }
  try {
    const pages: ImageModel[] = []
    for (let p = 1; p <= pdf.numPages; p++) {
      onProgress(((p - 1) / pdf.numPages) * 0.5, `Rendering page ${p} of ${pdf.numPages}`)
      const page = await pdf.getPage(p)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: fitScale(base.width, base.height, dpi / 72) })
      const width = Math.max(1, Math.floor(viewport.width))
      const height = Math.max(1, Math.floor(viewport.height))
      const { canvas, ctx } = canvas2d(width, height)
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, width, height)
      await page.render({ canvas, canvasContext: ctx, viewport }).promise
      pages.push({ type: 'image', width, height, data: ctx.getImageData(0, 0, width, height).data })
      page.cleanup()
      // Release the canvas memory before the next page.
      canvas.width = canvas.height = 0
    }
    return pages
  } finally {
    await task.destroy()
  }
}
