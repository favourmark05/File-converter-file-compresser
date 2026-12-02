import type { Block, DocModel, ListItem, TextRun } from '@/types/convert'
import { bytesToBase64 } from '@/utils/base64'

const plain = (runs: TextRun[]) => runs.map((r) => r.text + (r.br ? '\n' : '')).join('')

export function docToText(doc: DocModel): string {
  const out: string[] = []
  const list = (l: { ordered: boolean; items: ListItem[] }, depth: number) =>
    l.items.forEach((it, i) => {
      out.push(`${'  '.repeat(depth)}${l.ordered ? `${i + 1}.` : '•'} ${plain(it.runs)}`)
      if (it.children) list(it.children, depth + 1)
    })
  for (const b of doc.blocks) {
    switch (b.type) {
      case 'heading':
      case 'paragraph':
      case 'quote':
        out.push(plain(b.runs), '')
        break
      case 'code':
        out.push(b.text, '')
        break
      case 'list':
        list(b, 0)
        out.push('')
        break
      case 'table':
        out.push(...b.rows.map((r) => r.map(plain).join('\t')), '')
        break
      case 'image':
        out.push(`[image${b.image.alt ? `: ${b.image.alt}` : ''}]`, '')
        break
      case 'rule':
        out.push('----------', '')
        break
      case 'pageBreak':
        out.push('\f')
        break
    }
  }
  return (
    out
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  )
}

// ─── Markdown ─────────────────────────────────────────────────────────────────

const mdEscape = (s: string) =>
  s.replace(/([\\`*_[\]<>|])/g, '\\$1').replace(/^(\s*)([#+-]|\d+\.)(\s)/, '$1\\$2$3')

function mdRuns(runs: TextRun[]): string {
  return runs
    .map((r) => {
      if (!r.text) return r.br ? '  \n' : ''
      const lead = /^\s*/.exec(r.text)?.[0] ?? ''
      const trail = /\s*$/.exec(r.text)?.[0] ?? ''
      const core = r.text.trim()
      let s = r.code ? `\`${core.replace(/`/g, 'ˋ')}\`` : mdEscape(core)
      if (core && !r.code) {
        if (r.bold) s = `**${s}**`
        if (r.italic) s = `*${s}*`
        if (r.strike) s = `~~${s}~~`
      }
      if (r.link) s = `[${s}](${r.link})`
      return lead + s + trail + (r.br ? '  \n' : '')
    })
    .join('')
}

function mdImage(b: Extract<Block, { type: 'image' }>): string {
  return `![${mdEscape(b.image.alt ?? '')}](data:${b.image.mime};base64,${bytesToBase64(b.image.bytes)})`
}

export function docToMarkdown(doc: DocModel): string {
  const out: string[] = []
  const list = (l: { ordered: boolean; items: ListItem[] }, indent: string) =>
    l.items.forEach((it, i) => {
      const marker = l.ordered ? `${i + 1}.` : '-'
      out.push(`${indent}${marker} ${mdRuns(it.runs)}`)
      if (it.children) list(it.children, indent + ' '.repeat(marker.length + 1))
    })
  for (const b of doc.blocks) {
    switch (b.type) {
      case 'heading':
        out.push(`${'#'.repeat(b.level)} ${mdRuns(b.runs)}`, '')
        break
      case 'paragraph':
        out.push(mdRuns(b.runs), '')
        break
      case 'quote':
        out.push(`> ${mdRuns(b.runs)}`, '')
        break
      case 'code':
        out.push('```', b.text, '```', '')
        break
      case 'list':
        list(b, '')
        out.push('')
        break
      case 'table': {
        const width = Math.max(1, ...b.rows.map((r) => r.length))
        const cell = (r: TextRun[][], i: number) => mdRuns(r[i] ?? []).replace(/\n/g, ' ')
        const [first, ...rest] = b.header
          ? b.rows
          : [Array.from({ length: width }, () => [] as TextRun[]), ...b.rows]
        out.push(`| ${Array.from({ length: width }, (_, i) => cell(first ?? [], i)).join(' | ')} |`)
        out.push(`|${' --- |'.repeat(width)}`)
        for (const r of rest)
          out.push(`| ${Array.from({ length: width }, (_, i) => cell(r, i)).join(' | ')} |`)
        out.push('')
        break
      }
      case 'image':
        out.push(mdImage(b), '')
        break
      case 'rule':
        out.push('---', '')
        break
      case 'pageBreak':
        out.push('---', '')
        break
    }
  }
  return (
    out
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  )
}

// ─── HTML ─────────────────────────────────────────────────────────────────────

const h = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function htmlRuns(runs: TextRun[]): string {
  return runs
    .map((r) => {
      let s = h(r.text)
      if (r.code) s = `<code>${s}</code>`
      if (r.bold) s = `<strong>${s}</strong>`
      if (r.italic) s = `<em>${s}</em>`
      if (r.underline) s = `<u>${s}</u>`
      if (r.strike) s = `<s>${s}</s>`
      if (r.link) s = `<a href="${h(r.link)}">${s}</a>`
      return s + (r.br ? '<br>' : '')
    })
    .join('')
}

export function docToHtml(doc: DocModel): string {
  const body: string[] = []
  const list = (l: { ordered: boolean; items: ListItem[] }): string => {
    const t = l.ordered ? 'ol' : 'ul'
    return `<${t}>${l.items.map((it) => `<li>${htmlRuns(it.runs)}${it.children ? list(it.children) : ''}</li>`).join('')}</${t}>`
  }
  for (const b of doc.blocks) {
    switch (b.type) {
      case 'heading':
        body.push(`<h${b.level}>${htmlRuns(b.runs)}</h${b.level}>`)
        break
      case 'paragraph':
        body.push(`<p>${htmlRuns(b.runs)}</p>`)
        break
      case 'quote':
        body.push(`<blockquote>${htmlRuns(b.runs)}</blockquote>`)
        break
      case 'code':
        body.push(`<pre><code>${h(b.text)}</code></pre>`)
        break
      case 'list':
        body.push(list(b))
        break
      case 'table': {
        const rows = b.rows.map((r, i) => {
          const tag = b.header && i === 0 ? 'th' : 'td'
          return `<tr>${r.map((c) => `<${tag}>${htmlRuns(c)}</${tag}>`).join('')}</tr>`
        })
        const head = b.header && rows.length ? `<thead>${rows.shift()}</thead>` : ''
        body.push(`<table>${head}<tbody>${rows.join('')}</tbody></table>`)
        break
      }
      case 'image':
        body.push(
          `<p><img src="data:${b.image.mime};base64,${bytesToBase64(b.image.bytes)}" width="${b.image.width}" height="${b.image.height}" alt="${h(b.image.alt ?? '')}"></p>`,
        )
        break
      case 'rule':
        body.push('<hr>')
        break
      case 'pageBreak':
        body.push('<div class="page-break"></div>')
        break
    }
  }
  const title = h(doc.title ?? 'Document')
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="SlimFile">
<title>${title}</title>
<style>
  body { font: 16px/1.6 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; max-width: 48rem; margin: 2rem auto; padding: 0 1rem; color: #1e293b; }
  h1, h2, h3, h4 { line-height: 1.25; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; width: 100%; margin: 1rem 0; }
  th, td { border: 1px solid #cbd5e1; padding: .35rem .6rem; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; }
  pre { background: #f1f5f9; padding: .75rem 1rem; overflow-x: auto; border-radius: .4rem; }
  code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .9em; }
  blockquote { margin: 1rem 0; padding-left: 1rem; border-left: 3px solid #cbd5e1; color: #475569; }
  .page-break { break-after: page; border-top: 1px dashed #cbd5e1; margin: 2rem 0; }
</style>
</head>
<body>
${body.join('\n')}
</body>
</html>
`
}
