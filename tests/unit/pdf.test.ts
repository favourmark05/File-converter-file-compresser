import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib'
import { pdfOptimizer } from '@/optimizers/pdf'
import { DEFAULT_OPTIONS } from '@/types'
import { processBuffer } from '@/workers/pipeline'
import { ab } from './helpers/fixtures'

async function makePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  const page = doc.addPage([300, 300])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Hello SlimFile', { x: 20, y: 250, size: 18, font })
  // An uncompressed content stream (common in older/generated PDFs).
  const ops = 'q 0 0 1 rg 10 10 50 50 re f Q\n'.repeat(200)
  page.node.addContentStream(doc.context.register(doc.context.stream(ops)))
  // An orphaned object left behind by an edit.
  doc.context.register(doc.context.stream('orphan data '.repeat(500)))
  return doc.save({ useObjectStreams: false })
}

describe('pdfOptimizer', () => {
  it('shrinks the PDF and verifies the full object graph', async () => {
    const input = await makePdf()
    const out = await pdfOptimizer.optimize(ab(input), DEFAULT_OPTIONS)
    expect(out.byteLength).toBeLessThan(input.length)
    expect(await pdfOptimizer.verify(ab(input), out)).toBe(true)
    const doc = await PDFDocument.load(new Uint8Array(out))
    expect(doc.getPageCount()).toBe(1)
  })

  it('verify() rejects modified page content', async () => {
    const input = await makePdf()
    const doc = await PDFDocument.load(input)
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      if (
        obj instanceof PDFRawStream &&
        !obj.dict.has(PDFName.of('Filter')) &&
        obj.contents.length > 1000
      ) {
        const changed = obj.contents.slice()
        changed[5] = 0x32 // 0 → 2 in a colour operand
        doc.context.assign(ref, PDFRawStream.of(obj.dict, changed))
      }
    }
    const tampered = await doc.save({ useObjectStreams: false })
    expect(await pdfOptimizer.verify(ab(input), ab(tampered))).toBe(false)
  })

  it('verify() rejects a removed page', async () => {
    const input = await makePdf()
    const doc = await PDFDocument.load(input)
    doc.addPage()
    const twoPages = await doc.save()
    expect(await pdfOptimizer.verify(ab(twoPages), ab(input))).toBe(false)
  })

  it('leaves signed PDFs untouched', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    // A signature dictionary carries /ByteRange (the signed byte ranges).
    doc.catalog.set(
      PDFName.of('SigTest'),
      doc.context.obj({ Type: 'Sig', ByteRange: [0, 100, 200, 300] }),
    )
    const r = await processBuffer(ab(await doc.save()), 'signed.pdf', DEFAULT_OPTIONS)
    expect(r.status).toBe('no-gain')
    expect(r.message).toMatch(/signed/i)
  })

  it('reports corrupt PDFs as failed', async () => {
    const r = await processBuffer(
      ab(new TextEncoder().encode('%PDF-1.7\ngarbage')),
      'bad.pdf',
      DEFAULT_OPTIONS,
    )
    expect(r.status).toBe('failed')
  })
})
