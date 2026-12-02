import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces'
import type {
  Block,
  ConvertOptions,
  DocModel,
  ImageModel,
  ListItem,
  PageSize,
  TextRun,
} from '@/types/convert'
import { bytesToBase64 } from '@/utils/base64'
import { encodeImage } from '../image/write'

const A4: [number, number] = [595.28, 841.89]
const LETTER: [number, number] = [612, 792]
const MARGIN = 56
/** CSS pixels → PDF points. */
const PX = 0.75

// ─── Documents → PDF (pdfmake) ────────────────────────────────────────────────

type Inline = {
  text: string
  bold?: boolean
  italics?: boolean
  decoration?: ('underline' | 'lineThrough')[]
  link?: string
  color?: string
  background?: string
}

function inlines(runs: TextRun[]): Inline[] {
  return runs.map((r) => {
    const deco: ('underline' | 'lineThrough')[] = []
    if (r.underline || r.link) deco.push('underline')
    if (r.strike) deco.push('lineThrough')
    return {
      text: r.text + (r.br ? '\n' : ''),
      bold: r.bold || undefined,
      italics: r.italic || undefined,
      decoration: deco.length ? deco : undefined,
      link: r.link,
      color: r.link ? '#1d4ed8' : undefined,
      background: r.code ? '#eef2f6' : undefined,
    }
  })
}

function listContent(l: { ordered: boolean; items: ListItem[] }): Content {
  const items = l.items.map((it) =>
    it.children
      ? { stack: [{ text: inlines(it.runs) }, listContent(it.children)] }
      : { text: inlines(it.runs) },
  )
  return (
    l.ordered ? { ol: items, margin: [0, 0, 0, 8] } : { ul: items, margin: [0, 0, 0, 8] }
  ) as Content
}

function blockContent(b: Block, contentWidth: number): Content | undefined {
  switch (b.type) {
    case 'heading':
      return { text: inlines(b.runs), style: `h${b.level}` }
    case 'paragraph':
      return { text: inlines(b.runs), style: 'p' }
    case 'quote':
      return { text: inlines(b.runs), style: 'quote' }
    case 'code':
      return {
        table: {
          widths: ['*'],
          body: [[{ text: b.text, fontSize: 9, preserveLeadingSpaces: true }]],
        },
        layout: {
          fillColor: '#f1f5f9',
          hLineWidth: () => 0,
          vLineWidth: () => 0,
          paddingLeft: () => 8,
          paddingRight: () => 8,
          paddingTop: () => 6,
          paddingBottom: () => 6,
        },
        margin: [0, 0, 0, 10],
      } as Content
    case 'list':
      return listContent(b)
    case 'table': {
      const width = Math.max(1, ...b.rows.map((r) => r.length))
      const body = b.rows.map((r, i) =>
        Array.from({ length: width }, (_, c) => ({
          text: inlines(r[c] ?? []),
          bold: (b.header && i === 0) || undefined,
          fontSize: width > 6 ? 8 : 10,
        })),
      )
      return {
        table: {
          headerRows: b.header ? 1 : 0,
          widths: Array.from({ length: width }, () => '*'),
          body,
        },
        layout: 'lightHorizontalLines',
        margin: [0, 4, 0, 12],
      } as Content
    }
    case 'image': {
      const w = Math.min(b.image.width * PX, contentWidth)
      return {
        image: `data:${b.image.mime};base64,${bytesToBase64(b.image.bytes)}`,
        width: w,
        margin: [0, 4, 0, 10],
      } as Content
    }
    case 'rule':
      return {
        canvas: [
          {
            type: 'line',
            x1: 0,
            y1: 0,
            x2: contentWidth,
            y2: 0,
            lineWidth: 0.75,
            lineColor: '#cbd5e1',
          },
        ],
        margin: [0, 6, 0, 12],
      } as Content
    case 'pageBreak':
      return { text: '', pageBreak: 'after' }
  }
}

let pdfMakeReady: Promise<(typeof import('pdfmake/build/pdfmake.js'))['default']> | undefined

function loadPdfMake() {
  pdfMakeReady ??= (async () => {
    const [{ default: pdfMake }, { default: vfs }] = await Promise.all([
      import('pdfmake/build/pdfmake.js'),
      import('pdfmake/build/vfs_fonts.js'),
    ])
    pdfMake.addVirtualFileSystem(vfs)
    // Documents are self-contained: never let pdfmake fetch a URL.
    pdfMake.setUrlAccessPolicy(() => false)
    return pdfMake
  })()
  return pdfMakeReady
}

/** Lays out a DocModel as a real text PDF (selectable, searchable) on A4. */
export async function docToPdf(doc: DocModel): Promise<Uint8Array> {
  const pdfMake = await loadPdfMake()
  const contentWidth = A4[0] - MARGIN * 2
  const content = doc.blocks
    .map((b) => blockContent(b, contentWidth))
    .filter((c): c is Content => !!c)
  // A trailing page break would add an empty page.
  const last = content.at(-1) as { pageBreak?: string } | undefined
  if (last?.pageBreak) content.pop()
  const def: TDocumentDefinitions = {
    pageSize: 'A4',
    pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN],
    info: { title: doc.title ?? '', producer: 'SlimFile', creator: 'SlimFile' },
    content: content.length ? content : [{ text: ' ' }],
    defaultStyle: { font: 'Roboto', fontSize: 11, lineHeight: 1.25, color: '#1e293b' },
    styles: {
      h1: { fontSize: 22, bold: true, margin: [0, 10, 0, 8] },
      h2: { fontSize: 17, bold: true, margin: [0, 10, 0, 6] },
      h3: { fontSize: 14, bold: true, margin: [0, 8, 0, 4] },
      h4: { fontSize: 12, bold: true, margin: [0, 6, 0, 4] },
      h5: { fontSize: 11, bold: true, margin: [0, 6, 0, 4] },
      h6: { fontSize: 11, bold: true, italics: true, margin: [0, 6, 0, 4] },
      p: { margin: [0, 0, 0, 8] },
      quote: { italics: true, color: '#475569', margin: [16, 0, 0, 8] },
    },
  }
  const buf = await pdfMake.createPdf(def).getBuffer()
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}

// ─── Images → PDF (pdf-lib) ───────────────────────────────────────────────────

function pageFor(size: PageSize, w: number, h: number): [number, number] {
  if (size === 'fit') return [w * PX, h * PX]
  const [a, b] = size === 'a4' ? A4 : LETTER
  return w > h ? [b, a] : [a, b]
}

/**
 * One page per image. JPEGs are embedded byte-for-byte (no recompression); everything else is
 * embedded losslessly as PNG.
 */
export async function imagesToPdf(
  images: ImageModel[],
  o: ConvertOptions,
  title?: string,
): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.setProducer('SlimFile')
  pdf.setCreator('SlimFile')
  if (title) pdf.setTitle(title)
  for (const img of images) {
    const embedded =
      img.passthrough?.mime === 'image/jpeg'
        ? await pdf.embedJpg(img.passthrough.bytes)
        : await pdf.embedPng(
            img.passthrough?.mime === 'image/png'
              ? img.passthrough.bytes
              : await encodeImage(img, 'png', o),
          )
    const [pw, ph] = pageFor(o.pageSize, img.width, img.height)
    const page = pdf.addPage([pw, ph])
    const margin = o.pageSize === 'fit' ? 0 : 36
    const scale = Math.min(
      (pw - margin * 2) / (img.width * PX),
      (ph - margin * 2) / (img.height * PX),
      o.pageSize === 'fit' ? 1 : Infinity,
    )
    const w = img.width * PX * scale
    const h = img.height * PX * scale
    page.drawImage(embedded, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h })
  }
  return pdf.save()
}

/** Appends whole PDFs one after another. Pages are copied unchanged. */
export async function mergePdfs(pdfs: Uint8Array[], title?: string): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib')
  const out = await PDFDocument.create()
  out.setProducer('SlimFile')
  if (title) out.setTitle(title)
  for (const bytes of pdfs) {
    let src
    try {
      src = await PDFDocument.load(bytes, { updateMetadata: false })
    } catch (err) {
      if (err instanceof Error && /encrypt/i.test(err.message))
        throw new Error('Encrypted PDFs cannot be merged without the password.')
      throw err
    }
    const pages = await out.copyPages(src, src.getPageIndices())
    for (const p of pages) out.addPage(p)
  }
  return out.save()
}
