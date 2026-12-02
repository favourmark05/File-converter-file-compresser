import { describe, expect, it } from 'vitest'
import {
  loadPreview,
  previewDocument,
  previewKindForSource,
  previewKindForTarget,
  MAX_ROWS,
} from '@/utils/preview'
import { docToDocx } from '@/converters/doc/docx'
import { writeXlsx } from '@/converters/sheet/xlsx'

const blob = (s: string | Uint8Array) => new Blob([s as BlobPart])

describe('preview kinds', () => {
  it('maps sources and targets', () => {
    expect(previewKindForSource('jpeg')).toBe('image')
    expect(previewKindForSource('svg')).toBe('image')
    expect(previewKindForSource('docx')).toBe('docx')
    expect(previewKindForTarget('md')).toBe('markdown')
    expect(previewKindForTarget('txt')).toBe('text')
    expect(previewKindForTarget('avif')).toBe('image')
    expect(previewKindForTarget('xlsx')).toBe('xlsx')
  })
})

describe('safe HTML previews', () => {
  it('strips scripts, event handlers, remote images and meta refresh from HTML', async () => {
    const html =
      '<meta http-equiv="refresh" content="0;url=https://evil.example"><script>alert(1)</script>' +
      '<h1 onclick="steal()">Title</h1><img src="https://evil.example/t.png"><iframe src="https://x"></iframe>' +
      '<p>Body <a href="javascript:alert(1)">x</a></p>'
    const c = await loadPreview(blob(html), 'html')
    expect(c.type).toBe('html')
    const body = c.type === 'html' ? c.body : ''
    expect(body).toContain('<h1>Title</h1>')
    for (const bad of ['script', 'onclick', 'evil.example', 'iframe', 'javascript:', 'refresh'])
      expect(body).not.toContain(bad)
  })

  it('does not let raw HTML inside Markdown through', async () => {
    const c = await loadPreview(
      blob('# Hi\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n**bold**'),
      'markdown',
    )
    const body = c.type === 'html' ? c.body : ''
    expect(body).toContain('<strong>bold</strong>')
    expect(body).not.toMatch(/script|onerror/)
  })

  it('wraps previews in a document whose CSP blocks scripts and the network', () => {
    const doc = previewDocument('<p>x</p>', false)
    expect(doc).toContain("default-src 'none'")
    expect(doc).toContain('img-src data:')
    expect(doc).not.toMatch(/script-src/)
  })

  it('renders Word documents', async () => {
    const docx = await docToDocx({
      type: 'document',
      blocks: [
        { type: 'heading', level: 1, runs: [{ text: 'Report' }] },
        { type: 'paragraph', runs: [{ text: 'Hello ' }, { text: 'world', bold: true }] },
      ],
    })
    const c = await loadPreview(blob(docx), 'docx')
    const body = c.type === 'html' ? c.body : ''
    expect(body).toContain('<h1>Report</h1>')
    expect(body).toContain('<strong>world</strong>')
  })
})

describe('data previews', () => {
  it('shows CSV and Excel as tables, limited in size', async () => {
    const csv = ['a,b', ...Array.from({ length: 500 }, (_, i) => `${i},x${i}`)].join('\n')
    const c = await loadPreview(blob(csv), 'csv')
    expect(c.type).toBe('table')
    if (c.type !== 'table') return
    expect(c.sheets[0]!.rows).toHaveLength(MAX_ROWS)
    expect(c.sheets[0]!.rows[1]).toEqual([0, 'x0'])
    expect(c.truncated).toBe(true)

    const xlsx = writeXlsx({
      type: 'sheet',
      sheets: [
        {
          name: 'One',
          rows: [
            ['k', 'v'],
            ['a', 1],
          ],
        },
        { name: 'Two', rows: [['z']] },
      ],
    })
    const x = await loadPreview(blob(xlsx), 'xlsx')
    expect(x.type === 'table' && x.sheets.map((s) => s.name)).toEqual(['One', 'Two'])
  })

  it('pretty-prints JSON and truncates long text', async () => {
    const j = await loadPreview(blob('{"a":[1,2]}'), 'json')
    expect(j.type === 'text' && j.text).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}')
    const long = 'line\n'.repeat(100_000)
    const t = await loadPreview(blob(long), 'text')
    expect(t.type === 'text' && t.truncated).toBe(true)
    expect(t.type === 'text' && t.text.endsWith('line')).toBe(true)
  })
})
