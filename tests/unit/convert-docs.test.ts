import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { runConversion } from '@/converters/run'
import { docToPdf, imagesToPdf, mergePdfs } from '@/converters/doc/pdf'
import { docToDocx } from '@/converters/doc/docx'
import { docxToDoc } from '@/converters/readers/docx'
import { pdfToDoc } from '@/converters/readers/pdfText'
import {
  DEFAULT_CONVERT_OPTIONS,
  type ConvertJob,
  type DocModel,
  type ImageModel,
} from '@/types/convert'
import { toArrayBuffer } from '@/utils/bytes'

const sample: DocModel = {
  type: 'document',
  title: 'Quarterly report',
  blocks: [
    { type: 'heading', level: 1, runs: [{ text: 'Quarterly report' }] },
    {
      type: 'paragraph',
      runs: [
        { text: 'Revenue grew ' },
        { text: 'strongly', bold: true },
        { text: ' this quarter, see ' },
        { text: 'site', link: 'https://example.org' },
        { text: '.' },
      ],
    },
    { type: 'heading', level: 2, runs: [{ text: 'Highlights' }] },
    {
      type: 'list',
      ordered: false,
      items: [{ runs: [{ text: 'First point' }] }, { runs: [{ text: 'Second point' }] }],
    },
    {
      type: 'table',
      header: true,
      rows: [
        [[{ text: 'Region' }], [{ text: 'Sales' }]],
        [[{ text: 'North' }], [{ text: '42' }]],
      ],
    },
    {
      type: 'paragraph',
      runs: [
        { text: 'Closing paragraph with ' },
        { text: 'italic', italic: true },
        { text: ' text.' },
      ],
    },
  ],
}

const plain = (d: DocModel) =>
  d.blocks
    .flatMap((b) =>
      'runs' in b
        ? [b.runs.map((r) => r.text).join('')]
        : b.type === 'list'
          ? b.items.map((i) => i.runs.map((r) => r.text).join(''))
          : b.type === 'table'
            ? b.rows.flat().map((c) => c.map((r) => r.text).join(''))
            : [],
    )
    .join('\n')

describe('Word (.docx)', () => {
  it('writes a .docx that reads back with headings, styles, lists and tables', async () => {
    const bytes = await docToDocx(sample)
    expect(bytes[0]).toBe(0x50) // ZIP
    const back = await docxToDoc(toArrayBuffer(bytes))
    const types = back.blocks.map((b) => b.type)
    expect(types).toContain('heading')
    expect(types).toContain('list')
    expect(types).toContain('table')
    const h = back.blocks.find((b) => b.type === 'heading')!
    expect(h.type === 'heading' && h.level).toBe(1)
    const para = back.blocks.find((b) => b.type === 'paragraph')!
    expect(para.type === 'paragraph' && para.runs.find((r) => r.bold)?.text).toBe('strongly')
    expect(plain(back)).toContain('Second point')
  })
})

describe('PDF', () => {
  it('writes a PDF whose text and headings can be read back', async () => {
    const pdf = await docToPdf(sample)
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe('%PDF-')
    const back = await pdfToDoc(toArrayBuffer(pdf))
    const text = plain(back)
    for (const s of [
      'Quarterly report',
      'Revenue grew strongly',
      'Second point',
      'North',
      'Closing paragraph',
    ])
      expect(text).toContain(s)
    const headings = back.blocks.filter((b) => b.type === 'heading')
    expect(headings.length).toBeGreaterThanOrEqual(2)
    expect(headings[0]!.type === 'heading' && headings[0]!.level).toBe(1)
  })

  it('embeds JPEGs byte-for-byte and fits pages to images', async () => {
    const { makeJpeg } = await import('./helpers/jpeg')
    const jpg = makeJpeg(120, 80)
    const img: ImageModel = {
      type: 'image',
      width: 120,
      height: 80,
      data: new Uint8ClampedArray(120 * 80 * 4),
      passthrough: { mime: 'image/jpeg', bytes: jpg },
    }
    const pdf = await imagesToPdf([img, img], DEFAULT_CONVERT_OPTIONS)
    const doc = await PDFDocument.load(pdf)
    expect(doc.getPageCount()).toBe(2)
    expect(doc.getPage(0).getSize().width / doc.getPage(0).getSize().height).toBeCloseTo(1.5, 2)
    // The original JPEG stream is inside the PDF unchanged.
    expect(Buffer.from(pdf).includes(Buffer.from(jpg))).toBe(true)

    const a4 = await PDFDocument.load(
      await imagesToPdf([img], { ...DEFAULT_CONVERT_OPTIONS, pageSize: 'a4' }),
    )
    const { width, height } = a4.getPage(0).getSize()
    // Landscape images get a landscape A4 page.
    expect([Math.round(width), Math.round(height)].sort()).toEqual([595, 842])
  })

  it('merges PDFs keeping every page', async () => {
    const one = await docToPdf(sample)
    const merged = await PDFDocument.load(await mergePdfs([one, one, one], 'All'))
    const single = await PDFDocument.load(one)
    expect(merged.getPageCount()).toBe(single.getPageCount() * 3)
  })
})

describe('runConversion', () => {
  const job = (
    name: string,
    kind: ConvertJob['inputs'][0]['kind'],
    text: string,
    target: ConvertJob['target'],
    combine = false,
  ): ConvertJob => ({
    inputs: [{ name, kind, buffer: toArrayBuffer(new TextEncoder().encode(text)) }],
    target,
    options: { ...DEFAULT_CONVERT_OPTIONS, combine },
    outputBaseName: name,
  })

  it('converts CSV → XLSX → CSV losslessly', async () => {
    const csv = 'Name,Score\r\nAna,10\r\n"Bo, Jr",7.5\r\n'
    const x = await runConversion(job('s.csv', 'csv', csv, 'xlsx'))
    expect(x.outputs[0]!.name).toBe('s.xlsx')
    const back = await runConversion({
      inputs: [{ name: 's.xlsx', kind: 'xlsx', buffer: x.outputs[0]!.buffer }],
      target: 'csv',
      options: DEFAULT_CONVERT_OPTIONS,
      outputBaseName: 's',
    })
    expect(new TextDecoder().decode(back.outputs[0]!.buffer).replace(/^﻿/, '')).toBe(csv)
  })

  it('converts Markdown → Word and → PDF', async () => {
    const md = '# Title\n\nHello **world**.\n'
    const docx = await runConversion(job('n.md', 'markdown', md, 'docx'))
    expect(docx.outputs[0]!.name).toBe('n.docx')
    const pdf = await runConversion(job('n.md', 'markdown', md, 'pdf'))
    expect(plain(await pdfToDoc(pdf.outputs[0]!.buffer))).toContain('Hello world')
  })

  it('combines several documents into one Word file', async () => {
    const enc = (s: string) => toArrayBuffer(new TextEncoder().encode(s))
    const r = await runConversion({
      inputs: [
        { name: 'a.txt', kind: 'text', buffer: enc('Alpha text') },
        { name: 'b.md', kind: 'markdown', buffer: enc('# Beta') },
      ],
      target: 'docx',
      options: { ...DEFAULT_CONVERT_OPTIONS, combine: true },
      outputBaseName: 'combined',
    })
    expect(r.outputs).toHaveLength(1)
    const text = plain(await docxToDoc(r.outputs[0]!.buffer))
    expect(text).toMatch(/Alpha text[\s\S]*Beta/)
  })

  it('reports a scanned (text-less) PDF clearly', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    const r = runConversion({
      inputs: [{ name: 'scan.pdf', kind: 'pdf', buffer: toArrayBuffer(await doc.save()) }],
      target: 'docx',
      options: DEFAULT_CONVERT_OPTIONS,
      outputBaseName: 'scan',
    })
    await expect(r).rejects.toThrow(/text/i)
  })
})
