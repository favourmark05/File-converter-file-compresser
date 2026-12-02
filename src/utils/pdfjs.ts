import type * as Pdfjs from 'pdfjs-dist'
import { ensureUint8ArrayToHex } from './polyfills'

export type PdfjsLib = typeof Pdfjs

let inThread: Promise<PdfjsLib> | undefined

/**
 * pdf.js running entirely in the current thread – used inside SlimFile's own worker
 * (and in Node tests), where spawning a nested worker is unnecessary.
 */
export function loadPdfjsInThread(): Promise<PdfjsLib> {
  inThread ??= (async () => {
    ensureUint8ArrayToHex()
    const g = globalThis as { pdfjsWorker?: unknown }
    if (!g.pdfjsWorker) g.pdfjsWorker = await import('pdfjs-dist/build/pdf.worker.min.mjs')
    return import('pdfjs-dist')
  })()
  return inThread
}

/** Where pdf.js finds its character maps and standard fonts (served by the Vite plugin). */
export function pdfjsAssetParams(): {
  cMapUrl?: string
  cMapPacked?: boolean
  standardFontDataUrl?: string
} {
  const loc = (globalThis as { location?: { origin: string } }).location
  if (!loc || !/^https?:/.test(loc.origin)) return {}
  const base = `${loc.origin}${import.meta.env.BASE_URL ?? '/'}pdfjs/`
  return {
    cMapUrl: `${base}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${base}standard_fonts/`,
  }
}
