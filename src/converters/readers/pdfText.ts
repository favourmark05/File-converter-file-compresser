import type { Block, DocModel, ListItem, TextRun } from '@/types/convert'
import { loadPdfjsInThread, pdfjsAssetParams } from '@/utils/pdfjs'

interface Item {
  str: string
  x: number
  y: number
  width: number
  size: number
  bold: boolean
  italic: boolean
  eol: boolean
}

interface Line {
  text: string
  runs: TextRun[]
  x: number
  y: number
  size: number
  bold: boolean
}

export class NoTextLayerError extends Error {
  constructor() {
    super(
      'This PDF has no text layer (it is probably a scan). Converting scans requires OCR, which is not supported.',
    )
    this.name = 'NoTextLayerError'
  }
}

const BULLET = /^\s*([•◦▪▫●○■□‣⁃–\-*])\s+/
const NUMBERED = /^\s*(\d{1,3}|[a-z])[.)]\s+/

/**
 * Extracts the text of a PDF and rebuilds its structure: lines → paragraphs, larger text →
 * headings, bullet/numbered lines → lists, one page break per page. Layout is approximate.
 */
export async function pdfToDoc(
  bytes: ArrayBuffer,
  onPage?: (page: number, total: number) => void,
): Promise<DocModel> {
  const pdfjs = await loadPdfjsInThread()
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), ...pdfjsAssetParams() })
  const pdf = await task.promise
  try {
    const pages: Line[][] = []
    for (let p = 1; p <= pdf.numPages; p++) {
      onPage?.(p, pdf.numPages)
      const page = await pdf.getPage(p)
      const content = await page.getTextContent()
      const fontNames = await resolveFontNames(page, content.styles)
      const items: Item[] = []
      for (const it of content.items) {
        if (!('str' in it)) continue
        const t = it.transform as number[]
        const size = Math.hypot(t[2] ?? 0, t[3] ?? 0) || it.height || 10
        const font = `${fontNames.get(it.fontName) ?? ''} ${content.styles[it.fontName]?.fontFamily ?? ''}`
        items.push({
          str: it.str,
          x: t[4] ?? 0,
          y: t[5] ?? 0,
          width: it.width,
          size,
          bold: /bold|black|heavy|semibold|demi/i.test(font),
          italic: /italic|oblique/i.test(font),
          eol: it.hasEOL,
        })
      }
      pages.push(toLines(items))
      page.cleanup()
    }
    const doc = linesToDoc(pages)
    if (!doc.blocks.some((b) => b.type !== 'pageBreak')) throw new NoTextLayerError()
    return doc
  } finally {
    await task.destroy()
  }
}

/** Real font names (e.g. "ABCDEF+Arial-BoldMT") are only known after the page's fonts are loaded. */
async function resolveFontNames(
  page: {
    getOperatorList(): Promise<unknown>
    commonObjs: { has(id: string): boolean; get(id: string): unknown }
  },
  styles: Record<string, unknown>,
): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  try {
    await page.getOperatorList()
    for (const id of Object.keys(styles)) {
      if (!page.commonObjs.has(id)) continue
      const font = page.commonObjs.get(id) as { name?: string } | undefined
      if (font?.name) names.set(id, font.name)
    }
  } catch {
    /* fall back to style information only */
  }
  return names
}

function toLines(items: Item[]): Line[] {
  const lines: Line[] = []
  let cur: { items: Item[]; y: number; size: number } | undefined
  const flush = () => {
    if (!cur) return
    const runs: TextRun[] = []
    let prev: Item | undefined
    for (const it of cur.items) {
      let text = it.str
      if (prev && text && !/^\s/.test(text) && !/\s$/.test(prev.str)) {
        const gap = it.x - (prev.x + prev.width)
        if (gap > it.size * 0.15) text = ' ' + text
      }
      const last = runs.at(-1)
      if (last && !!last.bold === it.bold && !!last.italic === it.italic) last.text += text
      else if (text) runs.push({ text, bold: it.bold || undefined, italic: it.italic || undefined })
      prev = it
    }
    const text = runs
      .map((r) => r.text)
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
    if (text) {
      const first = cur.items.find((i) => i.str.trim())
      const chars = cur.items.reduce((n, i) => n + i.str.length, 0)
      const boldChars = cur.items.filter((i) => i.bold).reduce((n, i) => n + i.str.length, 0)
      lines.push({
        text,
        runs,
        x: first?.x ?? 0,
        y: cur.y,
        size: cur.size,
        bold: boldChars > chars / 2,
      })
    }
    cur = undefined
  }
  for (const it of items) {
    if (!it.str && !it.eol) continue
    if (cur && Math.abs(it.y - cur.y) > Math.max(it.size, cur.size) * 0.5) flush()
    if (it.str) {
      cur ??= { items: [], y: it.y, size: it.size }
      cur.items.push(it)
      cur.size = Math.max(cur.size, it.size)
    }
    if (it.eol) flush()
  }
  flush()
  return lines
}

function linesToDoc(pages: Line[][]): DocModel {
  // Body text size = the size covering the most characters.
  const weight = new Map<number, number>()
  for (const l of pages.flat()) {
    const s = Math.round(l.size * 2) / 2
    weight.set(s, (weight.get(s) ?? 0) + l.text.length)
  }
  const body = [...weight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12

  const blocks: Block[] = []
  pages.forEach((lines, pageIndex) => {
    if (pageIndex > 0) blocks.push({ type: 'pageBreak' })
    let para: Line[] = []
    let listBlock: { ordered: boolean; items: ListItem[] } | undefined

    const flushPara = () => {
      if (!para.length) return
      const runs: TextRun[] = []
      para.forEach((l, i) => {
        const lr = l.runs.map((r) => ({ ...r }))
        if (i > 0) {
          const prev = runs.at(-1)
          // Re-join hyphenated words; otherwise lines are joined with a space.
          if (prev && /[a-z]-$/.test(prev.text) && /^[a-z]/.test(l.text))
            prev.text = prev.text.slice(0, -1)
          else if (lr[0]) lr[0].text = ' ' + lr[0].text.trimStart()
        }
        runs.push(...lr)
      })
      blocks.push({ type: 'paragraph', runs: clean(runs) })
      para = []
    }
    const flushList = () => {
      if (listBlock?.items.length) blocks.push({ type: 'list', ...listBlock })
      listBlock = undefined
    }

    lines.forEach((line, i) => {
      const prev = lines[i - 1]
      const ratio = line.size / body
      const heading = headingLevel(ratio, line)
      const bullet = BULLET.exec(line.text) ?? NUMBERED.exec(line.text)

      if (heading) {
        flushPara()
        flushList()
        const last = blocks.at(-1)
        // Multi-line headings: consecutive lines of the same size.
        if (
          last?.type === 'heading' &&
          prev &&
          Math.abs(prev.size - line.size) < 0.5 &&
          prev.y - line.y < line.size * 1.6
        ) {
          last.runs.push({ text: ' ' + line.text })
        } else {
          blocks.push({ type: 'heading', level: heading, runs: [{ text: line.text }] })
        }
        return
      }
      if (bullet) {
        flushPara()
        const ordered = NUMBERED.test(line.text)
        if (listBlock && listBlock.ordered !== ordered) flushList()
        listBlock ??= { ordered, items: [] }
        listBlock.items.push({
          runs: [{ text: line.text.replace(ordered ? NUMBERED : BULLET, '') }],
        })
        return
      }
      // Continuation of a wrapped list item.
      if (
        listBlock &&
        prev &&
        !para.length &&
        prev.y - line.y < line.size * 1.6 &&
        line.x > prev.x - 1
      ) {
        const item = listBlock.items.at(-1)
        if (item) item.runs.push({ text: ' ' + line.text })
        return
      }
      flushList()
      const gap = prev ? prev.y - line.y : 0
      const newPara =
        !prev ||
        gap > line.size * 1.7 ||
        gap < 0 ||
        Math.abs(prev.size - line.size) > 1 ||
        (prev.text.length < 40 && /[.:!?]$/.test(prev.text))
      if (newPara) flushPara()
      para.push(line)
    })
    flushPara()
    flushList()
  })
  return { type: 'document', blocks }
}

function headingLevel(ratio: number, line: Line): 1 | 2 | 3 | undefined {
  if (line.text.length > 150) return undefined
  if (ratio >= 1.6) return 1
  if (ratio >= 1.3) return 2
  if (ratio >= 1.1 && line.bold && line.text.length < 90) return 3
  return undefined
}

function clean(runs: TextRun[]): TextRun[] {
  const merged: TextRun[] = []
  for (const r of runs) {
    const t = r.text.replace(/\s+/g, ' ')
    const last = merged.at(-1)
    if (last && !!last.bold === !!r.bold && !!last.italic === !!r.italic) last.text += t
    else merged.push({ ...r, text: t })
  }
  if (merged[0]) merged[0].text = merged[0].text.trimStart()
  const last = merged.at(-1)
  if (last) last.text = last.text.trimEnd()
  return merged.filter((r) => r.text)
}
