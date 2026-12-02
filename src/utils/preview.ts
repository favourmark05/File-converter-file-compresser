import type { SourceKind, TargetFormat } from '@/types/convert'
import type { Sheet } from '@/types/convert'

/** How a file is shown in a preview pane. */
export type PreviewKind =
  'image' | 'pdf' | 'docx' | 'html' | 'markdown' | 'csv' | 'xlsx' | 'json' | 'text'

/** Text-like previews read at most this much of the file. */
export const TEXT_PREVIEW_BYTES = 256 * 1024
/** Table previews show at most this many rows / columns. */
export const MAX_ROWS = 200
export const MAX_COLS = 40

export function previewKindForSource(kind: SourceKind): PreviewKind {
  switch (kind) {
    case 'png':
    case 'jpeg':
    case 'webp':
    case 'gif':
    case 'bmp':
    case 'avif':
    case 'svg':
      return 'image'
    case 'pdf':
    case 'docx':
    case 'html':
    case 'markdown':
    case 'csv':
    case 'xlsx':
    case 'json':
    case 'text':
      return kind
  }
}

export function previewKindForTarget(target: TargetFormat): PreviewKind {
  switch (target) {
    case 'png':
    case 'jpeg':
    case 'webp':
    case 'avif':
      return 'image'
    case 'md':
      return 'markdown'
    case 'txt':
      return 'text'
    default:
      return target
  }
}

/** Preview kind for a Compress-tab file (by detected kind), if it can be previewed. */
export function previewKindForDetected(kind: string): PreviewKind | undefined {
  if (['png', 'jpeg', 'webp', 'gif', 'svg'].includes(kind)) return 'image'
  if (kind === 'pdf') return 'pdf'
  return undefined
}

/**
 * Wraps body HTML in a document for a sandboxed `srcdoc` iframe. The CSP forbids every network
 * request and all scripts; only inline styles and `data:` images/fonts are allowed.
 */
export function previewDocument(bodyHtml: string, dark: boolean): string {
  const fg = dark ? '#e8ecf3' : '#111724'
  const bg = dark ? '#161b24' : '#ffffff'
  const muted = dark ? '#2a3242' : '#e3e8ef'
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">
<style>
body{margin:0;padding:20px 24px;font:14px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:${fg};background:${bg};word-wrap:break-word}
h1,h2,h3,h4,h5,h6{line-height:1.25;margin:1.2em 0 .5em}h1{font-size:1.7em}h2{font-size:1.35em}h3{font-size:1.15em}
img{max-width:100%;height:auto}table{border-collapse:collapse;margin:1em 0}td,th{border:1px solid ${muted};padding:4px 8px;text-align:left;vertical-align:top}
th{background:${muted}}pre{background:${muted};padding:10px;overflow:auto;border-radius:6px}code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em}
blockquote{border-left:3px solid ${muted};margin:1em 0;padding-left:12px;opacity:.85}a{color:inherit}.page-break{border-top:1px dashed ${muted};margin:24px 0}
</style></head><body>${bodyHtml}</body></html>`
}

/** Extracts `<body>` contents from a full HTML document produced by SlimFile's own writer. */
function bodyOf(html: string): string {
  const m = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)
  return m ? m[1]! : html
}

/** Untrusted HTML → clean HTML: parsed into SlimFile's document model and re-serialized (escaped). */
async function cleanHtml(html: string): Promise<string> {
  const [{ htmlToDoc }, { docToHtml }] = await Promise.all([
    import('@/converters/readers/html'),
    import('@/converters/doc/text'),
  ])
  return bodyOf(docToHtml(htmlToDoc(html)))
}

async function readText(
  blob: Blob,
  limit = TEXT_PREVIEW_BYTES,
): Promise<{ text: string; truncated: boolean }> {
  const { decodeTextFile } = await import('@/converters/readers/text')
  const truncated = blob.size > limit
  const bytes = new Uint8Array(await blob.slice(0, limit).arrayBuffer())
  let text = decodeTextFile(bytes)
  // A cut may split a multi-byte character or a line; drop the partial last line.
  if (truncated) text = text.slice(0, Math.max(0, text.lastIndexOf('\n')))
  return { text, truncated }
}

export type PreviewContent =
  | { type: 'html'; body: string; note?: string }
  | { type: 'text'; text: string; truncated: boolean }
  | { type: 'table'; sheets: Sheet[]; truncated: boolean }

/** Builds the content for non-image, non-PDF previews. Runs on the main thread, lazily. */
export async function loadPreview(blob: Blob, kind: PreviewKind): Promise<PreviewContent> {
  switch (kind) {
    case 'docx': {
      const { docxToDoc } = await import('@/converters/readers/docx')
      const { docToHtml } = await import('@/converters/doc/text')
      return {
        type: 'html',
        body: bodyOf(docToHtml(await docxToDoc(await blob.arrayBuffer()))),
        note: 'Content preview – Word page layout (margins, columns, fonts) is not shown.',
      }
    }
    case 'html': {
      const { text, truncated } = await readText(blob, 8 * 1024 * 1024)
      return {
        type: 'html',
        body: await cleanHtml(text),
        note: `Safe preview – scripts, styles and web content are not loaded${truncated ? '; only the start of the file is shown' : ''}.`,
      }
    }
    case 'markdown': {
      const { text } = await readText(blob, 4 * 1024 * 1024)
      const { marked } = await import('marked')
      return {
        type: 'html',
        body: await cleanHtml(marked.parse(text, { async: false, gfm: true })),
      }
    }
    case 'csv': {
      const { text, truncated } = await readText(blob, 2 * 1024 * 1024)
      const { csvToSheet } = await import('@/converters/sheet/csv')
      return limitSheets([csvToSheet(text.replace(/^﻿/, ''))], truncated)
    }
    case 'xlsx': {
      const { readXlsx } = await import('@/converters/sheet/xlsx')
      return limitSheets(readXlsx(new Uint8Array(await blob.arrayBuffer())).sheets, false)
    }
    case 'json': {
      const { text, truncated } = await readText(blob)
      if (!truncated) {
        try {
          return {
            type: 'text',
            text: JSON.stringify(JSON.parse(text.replace(/^﻿/, '')), null, 2),
            truncated,
          }
        } catch {
          /* show as-is */
        }
      }
      return { type: 'text', text, truncated }
    }
    default: {
      return { type: 'text', ...(await readText(blob)) }
    }
  }
}

function limitSheets(sheets: Sheet[], truncated: boolean): PreviewContent {
  let cut = truncated
  const out = sheets.map((s) => {
    if (s.rows.length > MAX_ROWS || s.rows.some((r) => r.length > MAX_COLS)) cut = true
    return { ...s, rows: s.rows.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS)) }
  })
  return { type: 'table', sheets: out, truncated: cut }
}
