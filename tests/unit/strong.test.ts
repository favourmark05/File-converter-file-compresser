import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, StandardFonts } from 'pdf-lib'
import { processBuffer } from '@/workers/pipeline'
import { jpegOptimizer } from '@/optimizers/jpeg'
import { pngOptimizer } from '@/optimizers/png'
import { pdfOptimizer } from '@/optimizers/pdf'
import { DEFAULT_OPTIONS, type OptimizeOptions } from '@/types'
import {
  fitWithin,
  pngToRgba8,
  psnrRgba,
  quantizeRgba,
  resizeRgba,
  similarEnough,
} from '@/utils/lossy'
import { unpredictPng } from '@/optimizers/pdfImages'
import { parsePngChunks, readIhdr } from '@/utils/png'
import { findFrame, parseJpeg } from '@/utils/jpeg/parse'
import { ab, makePng } from './helpers/fixtures'
import {
  exifWithOrientation,
  insertSegments,
  makeJpeg,
  photoRgba,
  segment,
  text,
} from './helpers/jpeg'

const STRONG: OptimizeOptions = { ...DEFAULT_OPTIONS, mode: 'strong' }

function photoPng(w: number, h: number): Uint8Array {
  const px = photoRgba(w, h, 24)
  const rows = Array.from({ length: h }, (_, y) => px.subarray(y * w * 4, (y + 1) * w * 4))
  return makePng({ width: w, height: h, rows, level: 6 })
}

describe('lossy helpers', () => {
  it('fits within a box without upscaling', () => {
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 })
    expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 })
    expect(fitWithin(800, 600, 0)).toEqual({ width: 800, height: 600 })
  })

  it('area-averages when shrinking and keeps flat colours exact', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4)
    for (let i = 0; i < 16; i++) data.set(i % 2 ? [0, 0, 0, 255] : [255, 255, 255, 255], i * 4)
    const half = resizeRgba({ width: 4, height: 4, data }, 2, 2)
    expect([...half.data.subarray(0, 4)].map((v) => Math.round(v / 10))).toEqual([13, 13, 13, 26])
    const flat = new Uint8ClampedArray(9 * 7 * 4).fill(200)
    expect(new Set(resizeRgba({ width: 9, height: 7, data: flat }, 4, 3).data)).toEqual(
      new Set([200]),
    )
  })

  it('does not bleed colour from transparent pixels', () => {
    const data = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 0])
    const out = resizeRgba({ width: 2, height: 1, data }, 1, 1)
    expect([...out.data]).toEqual([255, 0, 0, 128])
  })

  it('quantizes to ≤ 256 colours with good fidelity', () => {
    const w = 120
    const h = 90
    const img = { width: w, height: h, data: new Uint8ClampedArray(photoRgba(w, h, 24)) }
    const q = quantizeRgba(img)!
    const colours = new Set(new Uint32Array(q.buffer))
    expect(colours.size).toBeLessThanOrEqual(256)
    expect(psnrRgba(img, { width: w, height: h, data: q })).toBeGreaterThan(28)
    // Already-few-colour images are left to the lossless palette reduction.
    expect(quantizeRgba({ width: 2, height: 1, data: new Uint8ClampedArray(8) })).toBeUndefined()
  })

  it('rejects a different picture or a changed aspect ratio', () => {
    const a = { width: 40, height: 30, data: new Uint8ClampedArray(photoRgba(40, 30)) }
    const b = { width: 40, height: 30, data: new Uint8ClampedArray(40 * 30 * 4).fill(255) }
    expect(similarEnough(a, a)).toBe(true)
    expect(similarEnough(a, b)).toBe(false)
    expect(similarEnough(a, resizeRgba(a, 20, 15))).toBe(true)
    expect(similarEnough(a, resizeRgba(a, 20, 10))).toBe(false)
  })

  it('reverses PNG predictors', () => {
    // 2 rows × 3 bytes, bpp 1: row 0 Sub, row 1 Up.
    const src = new Uint8Array([1, 10, 5, 5, 2, 1, 1, 1])
    expect([...unpredictPng(src, 3, 2, 1)!]).toEqual([10, 15, 20, 11, 16, 21])
  })
})

describe('strong mode', () => {
  it('shrinks a high-quality JPEG substantially and verifies it', async () => {
    const jpg = makeJpeg(640, 480, 95, 24)
    const r = await processBuffer(ab(jpg), 'photo.jpg', STRONG)
    expect(r.status).toBe('verified')
    expect(r.output!.byteLength).toBeLessThan(jpg.length * 0.6)
    // Lossless on the same file barely moves it.
    const lossless = await processBuffer(ab(jpg), 'photo.jpg', DEFAULT_OPTIONS)
    expect(lossless.output?.byteLength ?? jpg.length).toBeGreaterThan(jpg.length * 0.8)
  })

  it('downscales JPEGs and keeps the orientation tag', async () => {
    const jpg = insertSegments(makeJpeg(640, 480, 92, 24), exifWithOrientation(6))
    const r = await processBuffer(ab(jpg), 'p.jpg', { ...STRONG, maxDimension: 320 })
    expect(r.status).toBe('verified')
    const items = parseJpeg(new Uint8Array(r.output!)).items
    const frame = findFrame(items)
    expect([frame.width, frame.height]).toEqual([320, 240])
    expect(items.some((i) => i.kind === 'segment' && i.marker === 0xe1)).toBe(true)
  })

  it('lossy JPEG output is rejected outside strong mode, and a wrong image is rejected in it', async () => {
    const jpg = makeJpeg(200, 150, 95, 24)
    const out = await jpegOptimizer.optimize(ab(jpg), STRONG)
    expect(await jpegOptimizer.verify(ab(jpg), out, STRONG)).toBe(true)
    expect(await jpegOptimizer.verify(ab(jpg), out, DEFAULT_OPTIONS)).toBe(false)
    const other = makeJpeg(200, 150, 60, 200)
    expect(await jpegOptimizer.verify(ab(jpg), ab(other), STRONG)).toBe(false)
  })

  it('turns a true-colour PNG into a much smaller palette PNG', async () => {
    const png = photoPng(256, 192)
    const r = await processBuffer(ab(png), 'shot.png', STRONG)
    expect(r.status).toBe('verified')
    expect(r.output!.byteLength).toBeLessThan(png.length * 0.6)
    expect(readIhdr(parsePngChunks(new Uint8Array(r.output!))).colorType).toBe(3)
    const back = pngToRgba8(new Uint8Array(r.output!))
    expect([back.width, back.height]).toEqual([256, 192])
    expect(await pngOptimizer.verify(ab(png), r.output!, DEFAULT_OPTIONS)).toBe(false)
  })

  it('recompresses and downsamples images inside a PDF, leaving text intact', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 200]) // ≈ 4.2 in wide → at 150 DPI ≤ 625 px
    const font = await doc.embedFont(StandardFonts.Helvetica)
    page.drawText('Invoice 42', { x: 20, y: 170, size: 14, font })
    const png = await doc.embedPng(photoPng(1200, 800))
    page.drawImage(png, { x: 0, y: 0, width: 300, height: 160 })
    const jpg = await doc.embedJpg(makeJpeg(1000, 700, 95, 24))
    doc.addPage([300, 200]).drawImage(jpg, { x: 0, y: 0, width: 300, height: 200 })
    const input = await doc.save()

    const r = await processBuffer(ab(input), 'doc.pdf', STRONG)
    expect(r.status).toBe('verified')
    expect(r.output!.byteLength).toBeLessThan(input.length * 0.3)

    const out = await PDFDocument.load(r.output!)
    expect(out.getPageCount()).toBe(2)
    const widths = out.context
      .enumerateIndirectObjects()
      .map(([, o]) => o)
      .filter((o): o is PDFRawStream => o instanceof PDFRawStream)
      .filter((o) => o.dict.get(PDFName.of('Subtype'))?.toString() === '/Image')
      .map((o) => (o.dict.get(PDFName.of('Width')) as PDFNumber).asNumber())
    // Page is 300 pt (≈ 4.17 in) wide: at 150 DPI images need at most ≈ 625 px.
    expect(widths.length).toBeGreaterThanOrEqual(2)
    for (const w of widths) expect(w).toBeLessThanOrEqual(625)
    const { pdfToDoc } = await import('@/converters/readers/pdfText')
    const text = (await pdfToDoc(r.output!)).blocks
      .map((b) => ('runs' in b ? b.runs.map((x) => x.text).join('') : ''))
      .join(' ')
    expect(text).toContain('Invoice 42')

    // The lossless verifier would reject this output; strong-mode verification accepts it.
    expect(await pdfOptimizer.verify(ab(input), r.output!, DEFAULT_OPTIONS)).toBe(false)
  })

  it('removes the hidden extra image of a multi-picture JPEG (phone HDR / gain map)', async () => {
    const main = makeJpeg(400, 300, 95, 24)
    const hidden = makeJpeg(400, 300, 98, 200) // stands in for a gain map appended after EOI
    const withMpf = new Uint8Array([
      ...insertSegments(main, segment(0xe2, text('MPF\0MM\0*'))),
      ...hidden,
    ])

    const lossless = await processBuffer(ab(withMpf), 'hdr.jpg', DEFAULT_OPTIONS)
    expect(lossless.status).toBe('no-gain')
    expect(lossless.message).toMatch(/hidden image[\s\S]*Strong compression/)

    const r = await processBuffer(ab(withMpf), 'hdr.jpg', STRONG)
    expect(r.status).toBe('verified')
    expect(r.message).toMatch(/extra image .* was removed/)
    expect(r.output!.byteLength).toBeLessThan(main.length)
    const out = parseJpeg(new Uint8Array(r.output!))
    expect(out.trailing?.length ?? 0).toBe(0)
    expect(
      out.items.some((i) => i.kind === 'segment' && i.marker === 0xe2 && i.data[0] === 0x4d),
    ).toBe(false)
  })

  it('suggests strong mode when lossless cannot shrink a file', async () => {
    const jpg = makeJpeg(64, 48, 80, 255)
    const once = await processBuffer(ab(jpg), 'a.jpg', DEFAULT_OPTIONS)
    const again = await processBuffer(once.output ?? ab(jpg), 'a.jpg', DEFAULT_OPTIONS)
    expect(again.status).toBe('no-gain')
    expect(again.message).toMatch(/Strong compression/)
  })
})
