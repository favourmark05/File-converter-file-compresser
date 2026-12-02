import { parse } from 'parse5'
import type { Block, DocImage, DocModel, ListItem, TextRun } from '@/types/convert'
import { parseDataUrl } from '@/utils/base64'
import { imageInfo } from '@/utils/imageInfo'

/** Minimal view of parse5's default tree nodes. */
interface HNode {
  nodeName: string
  tagName?: string
  value?: string
  attrs?: { name: string; value: string }[]
  childNodes?: HNode[]
  content?: HNode
}

const SKIP = new Set([
  'head',
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'object',
  'svg',
  'canvas',
  'button',
  'select',
  'input',
  'textarea',
  'nav',
])
const INLINE = new Set([
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'cite',
  'code',
  'data',
  'del',
  'dfn',
  'em',
  'i',
  'ins',
  'kbd',
  'label',
  'mark',
  'q',
  'rp',
  'rt',
  'ruby',
  's',
  'samp',
  'small',
  'span',
  'strike',
  'strong',
  'sub',
  'sup',
  'time',
  'tt',
  'u',
  'var',
  'wbr',
  'br',
  'font',
  'img',
])

type Style = Omit<TextRun, 'text' | 'br'>

/**
 * Converts HTML (pasted pages, Markdown output, Word content via mammoth…) into a DocModel.
 * Only `data:` images are kept – remote resources are never fetched, so nothing leaves the device.
 */
export function htmlToDoc(html: string): DocModel {
  const root = parse(html) as unknown as HNode
  const blocks: Block[] = []
  const warnings = new Set<string>()
  let title: string | undefined
  let pendingRuns: TextRun[] = []
  let pendingImages: Block[] = []

  const attr = (n: HNode, name: string) => n.attrs?.find((a) => a.name === name)?.value
  const tag = (n: HNode) => n.tagName?.toLowerCase() ?? ''
  const children = (n: HNode) => (n.content ? n.content.childNodes : n.childNodes) ?? []

  function image(n: HNode): Block | undefined {
    const src = attr(n, 'src') ?? ''
    const data = parseDataUrl(src)
    if (!data) {
      if (src)
        warnings.add(
          'Images that link to the web were skipped (SlimFile never downloads anything).',
        )
      return undefined
    }
    const info = imageInfo(data.bytes)
    if (!info) {
      warnings.add(
        'Some embedded images use a format that cannot be converted (e.g. EMF/WMF) and were skipped.',
      )
      return undefined
    }
    const img: DocImage = {
      mime: info.mime,
      bytes: data.bytes,
      width: info.width,
      height: info.height,
      alt: attr(n, 'alt'),
    }
    return { type: 'image', image: img }
  }

  function inline(n: HNode, style: Style, out: TextRun[], images: Block[]): void {
    if (n.nodeName === '#text') {
      const text = (n.value ?? '').replace(/\s+/g, ' ')
      if (text) out.push({ text, ...style })
      return
    }
    if (n.nodeName.startsWith('#')) return
    const t = tag(n)
    if (SKIP.has(t)) return
    if (t === 'br') {
      const last = out.at(-1)
      if (last && !last.br) last.br = true
      else out.push({ text: '', br: true, ...style })
      return
    }
    if (t === 'img') {
      const b = image(n)
      if (b) images.push(b)
      return
    }
    const s: Style = { ...style }
    if (t === 'b' || t === 'strong') s.bold = true
    if (t === 'i' || t === 'em' || t === 'cite' || t === 'dfn' || t === 'var') s.italic = true
    if (t === 'u' || t === 'ins') s.underline = true
    if (t === 's' || t === 'del' || t === 'strike') s.strike = true
    if (t === 'code' || t === 'kbd' || t === 'samp' || t === 'tt') s.code = true
    if (t === 'a') {
      const href = attr(n, 'href') ?? ''
      if (/^(https?:|mailto:)/i.test(href)) s.link = href
    }
    for (const c of children(n)) inline(c, s, out, images)
  }

  function runsOf(n: HNode): { runs: TextRun[]; images: Block[] } {
    const runs: TextRun[] = []
    const images: Block[] = []
    for (const c of children(n)) inline(c, {}, runs, images)
    return { runs: tidy(runs), images }
  }

  function flushInline(): void {
    const runs = tidy(pendingRuns)
    if (runs.length) blocks.push({ type: 'paragraph', runs })
    blocks.push(...pendingImages)
    pendingRuns = []
    pendingImages = []
  }

  function list(n: HNode): { ordered: boolean; items: ListItem[] } {
    const items: ListItem[] = []
    for (const li of children(n)) {
      if (tag(li) !== 'li') continue
      const runs: TextRun[] = []
      const images: Block[] = []
      let nested: ListItem['children']
      for (const c of children(li)) {
        const ct = tag(c)
        if (ct === 'ul' || ct === 'ol') nested = list(c)
        else if (ct === 'p' || ct === 'div') {
          if (runs.length) runs.push({ text: ' ' })
          for (const cc of children(c)) inline(cc, {}, runs, images)
        } else inline(c, {}, runs, images)
      }
      items.push({ runs: tidy(runs), children: nested })
    }
    return { ordered: tag(n) === 'ol', items }
  }

  function table(n: HNode): Block {
    const rows: TextRun[][][] = []
    let header = false
    const visit = (node: HNode, inHead: boolean) => {
      for (const c of children(node)) {
        const t = tag(c)
        if (t === 'thead') visit(c, true)
        else if (t === 'tbody' || t === 'tfoot') visit(c, false)
        else if (t === 'tr') {
          const cells = children(c).filter((x) => tag(x) === 'td' || tag(x) === 'th')
          if (
            rows.length === 0 &&
            (inHead || (cells.length > 0 && cells.every((x) => tag(x) === 'th')))
          )
            header = true
          rows.push(cells.map((cell) => runsOf(cell).runs))
        }
      }
    }
    visit(n, false)
    return { type: 'table', rows, header }
  }

  function flow(n: HNode): void {
    for (const c of children(n)) {
      if (c.nodeName === '#text') {
        inline(c, {}, pendingRuns, pendingImages)
        continue
      }
      if (c.nodeName.startsWith('#')) continue
      const t = tag(c)
      if (t === 'title') {
        title ??= textContent(c).trim() || undefined
        continue
      }
      if (t === 'head') {
        const titleNode = children(c).find((x) => tag(x) === 'title')
        if (titleNode) title ??= textContent(titleNode).trim() || undefined
        continue
      }
      if (SKIP.has(t)) continue
      if (INLINE.has(t)) {
        inline(c, {}, pendingRuns, pendingImages)
        continue
      }
      flushInline()
      const h = /^h([1-6])$/.exec(t)
      if (h) {
        const { runs, images } = runsOf(c)
        if (runs.length)
          blocks.push({ type: 'heading', level: Number(h[1]) as 1 | 2 | 3 | 4 | 5 | 6, runs })
        blocks.push(...images)
      } else if (t === 'p') {
        const { runs, images } = runsOf(c)
        if (runs.length) blocks.push({ type: 'paragraph', runs })
        blocks.push(...images)
      } else if (t === 'blockquote') {
        const { runs } = runsOf(c)
        if (runs.length) blocks.push({ type: 'quote', runs })
      } else if (t === 'pre') {
        blocks.push({ type: 'code', text: textContent(c).replace(/\n$/, '') })
      } else if (t === 'ul' || t === 'ol') {
        const l = list(c)
        if (l.items.length) blocks.push({ type: 'list', ...l })
      } else if (t === 'table') {
        blocks.push(table(c))
      } else if (t === 'hr') {
        blocks.push({ type: 'rule' })
      } else {
        // div, section, article, body, figure, li outside lists, …
        flow(c)
        flushInline()
      }
    }
  }

  flow(root)
  flushInline()
  return { type: 'document', title, blocks, warnings: [...warnings] }
}

function textContent(n: HNode): string {
  if (n.nodeName === '#text') return n.value ?? ''
  return (n.childNodes ?? []).map(textContent).join('')
}

/** Trims leading/trailing whitespace of a paragraph and merges adjacent runs with equal style. */
export function tidy(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = []
  for (const r of runs) {
    const prev = out.at(-1)
    if (prev && !prev.br && sameStyle(prev, r)) {
      prev.text += r.text
      prev.br = r.br
    } else out.push({ ...r })
  }
  // Collapse double spaces across run boundaries, trim the ends.
  for (let i = 0; i < out.length; i++) {
    const r = out[i]!
    const prev = out[i - 1]
    if ((i === 0 || prev?.br || prev?.text.endsWith(' ')) && !r.code)
      r.text = r.text.replace(/^ +/, '')
  }
  const last = out.at(-1)
  if (last && !last.code) last.text = last.text.replace(/ +$/, '')
  while (out.length && out.at(-1)!.text === '' && out.at(-1)!.br) out.pop()
  return out.filter((r) => r.text !== '' || r.br)
}

function sameStyle(a: TextRun, b: TextRun): boolean {
  return (
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.strike === !!b.strike &&
    !!a.code === !!b.code &&
    a.link === b.link
  )
}
