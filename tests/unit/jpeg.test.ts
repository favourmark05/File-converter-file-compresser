import { describe, expect, it } from 'vitest'
import { jpegOptimizer } from '@/optimizers/jpeg'
import { DEFAULT_OPTIONS } from '@/types'
import { parseJpeg, isExif, isIcc } from '@/utils/jpeg/parse'
import { decodeCoefficients, optimalTable, optimizeHuffman } from '@/utils/jpeg/huffman'
import { readTiffOrientation } from '@/utils/exif'
import { serializeJpeg } from '@/utils/jpeg/parse'
import { processBuffer } from '@/workers/pipeline'
import { ab } from './helpers/fixtures'
import {
  decodePixels,
  exifWithOrientation,
  iccSegment,
  insertSegments,
  makeJpeg,
  segment,
  text,
} from './helpers/jpeg'

describe('optimal Huffman tables', () => {
  it('never produces codes longer than 16 bits', () => {
    // Fibonacci frequencies force very deep trees before length limiting.
    const freq = new Uint32Array(256)
    let a = 1
    let b = 1
    for (let i = 0; i < 40; i++) {
      freq[i] = a
      ;[a, b] = [b, Math.min(a + b, 2 ** 31)]
    }
    const t = optimalTable(freq)
    expect(t.counts.length).toBe(16)
    expect(t.values.length).toBe(40)
    // Kraft inequality holds strictly (all-ones code reserved).
    const kraft = Array.from(t.counts).reduce((s, n, i) => s + n / 2 ** (i + 1), 0)
    expect(kraft).toBeLessThan(1)
  })
})

describe('JPEG Huffman re-encoding', () => {
  it('keeps every DCT coefficient identical', () => {
    const items = parseJpeg(makeJpeg()).items
    const before = decodeCoefficients(items)
    const after = decodeCoefficients(optimizeHuffman(items))
    expect(after.blocks).toEqual(before.blocks)
  })

  it('handles restart intervals', () => {
    const base = parseJpeg(makeJpeg(64, 48)).items
    const coef = decodeCoefficients(base)
    // Add DRI = 3 MCUs and encode the same coefficients: the encoder must emit RST markers.
    const withDri = [...base]
    withDri.splice(
      withDri.findIndex((i) => i.kind === 'scan'),
      0,
      { kind: 'segment', marker: 0xdd, data: new Uint8Array([0, 3]) },
    )
    const restartCoded = optimizeHuffman(withDri, coef)
    const scan = restartCoded.find((i) => i.kind === 'scan')!
    expect(
      scan.kind === 'scan' &&
        scan.entropy.some((b, i) => b === 0xff && scan.entropy[i + 1] === 0xd0),
    ).toBe(true)
    expect(decodeCoefficients(restartCoded).blocks).toEqual(coef.blocks)
    // And a restart-coded file can itself be re-optimized losslessly.
    expect(decodeCoefficients(optimizeHuffman(restartCoded)).blocks).toEqual(coef.blocks)
  })
})

describe('jpegOptimizer', () => {
  it('shrinks a baseline JPEG and the result is pixel-identical', async () => {
    const input = makeJpeg(160, 120)
    const out = await jpegOptimizer.optimize(ab(input), DEFAULT_OPTIONS)
    expect(out.byteLength).toBeLessThan(input.length)
    expect(await jpegOptimizer.verify(ab(input), out)).toBe(true)
    // Independent check with a different decoder.
    expect(decodePixels(out)).toEqual(decodePixels(input))
  })

  it('strips EXIF/XMP/comments but keeps orientation and ICC by default', async () => {
    const xmp = segment(
      0xe1,
      text('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>' + 'x'.repeat(3000) + '</x:xmpmeta>'),
    )
    const com = segment(0xfe, text('Made with SomeEditor'))
    const icc = iccSegment(new Uint8Array(500).fill(7))
    const input = insertSegments(makeJpeg(), exifWithOrientation(6), xmp, com, icc)
    const out = new Uint8Array(await jpegOptimizer.optimize(ab(input), DEFAULT_OPTIONS))
    const items = parseJpeg(out).items
    const exif = items.find((i) => i.kind === 'segment' && isExif(i.marker, i.data))
    expect(exif && exif.kind === 'segment' && readTiffOrientation(exif.data.subarray(6))).toBe(6)
    expect(items.some((i) => i.kind === 'segment' && isIcc(i.marker, i.data))).toBe(true)
    expect(items.some((i) => i.kind === 'segment' && i.marker === 0xfe)).toBe(false)
    expect(out.length).toBeLessThan(input.length - 4000)
    expect(await jpegOptimizer.verify(ab(input), ab(out))).toBe(true)
  })

  it('verify() rejects an output that lost the orientation', async () => {
    const input = insertSegments(makeJpeg(), exifWithOrientation(8))
    const plain = makeJpeg()
    expect(await jpegOptimizer.verify(ab(input), ab(plain))).toBe(false)
  })

  it('verify() rejects changed coefficients', async () => {
    const input = makeJpeg()
    const other = makeJpeg(96, 80, 84) // different quantization
    expect(await jpegOptimizer.verify(ab(input), ab(other))).toBe(false)
  })

  it('verify() rejects an altered coefficient with identical tables', async () => {
    const items = parseJpeg(makeJpeg()).items
    const optimized = optimizeHuffman(items)
    const scanIdx = optimized.findIndex((i) => i.kind === 'scan')
    const scan = optimized[scanIdx]!
    if (scan.kind !== 'scan') throw new Error()
    const entropy = scan.entropy.slice()
    const mid = entropy.length >> 1
    entropy[mid] = entropy[mid]! ^ 0x10
    const tampered = [...optimized]
    tampered[scanIdx] = { ...scan, entropy }
    expect(await jpegOptimizer.verify(ab(makeJpeg()), ab(serializeJpeg(tampered)))).toBe(false)
  })

  it('leaves multi-picture (MPF) JPEGs untouched', async () => {
    const mpf = segment(0xe2, text('MPF\0MM\0*'))
    const input = insertSegments(makeJpeg(), mpf)
    const r = await processBuffer(ab(input), 'hdr.jpg', DEFAULT_OPTIONS)
    expect(r.status).toBe('no-gain')
    expect(r.message).toMatch(/Multi-picture/)
  })

  it('reports truncated JPEGs as failed', async () => {
    const input = makeJpeg()
    const r = await processBuffer(
      ab(input.subarray(0, input.length >> 1)),
      'cut.jpg',
      DEFAULT_OPTIONS,
    )
    expect(r.status).toBe('failed')
    expect(r.message).toMatch(/corrupt/i)
  })

  it('a second pass gains nothing (never larger)', async () => {
    const once = await processBuffer(ab(makeJpeg()), 'a.jpg', DEFAULT_OPTIONS)
    expect(once.status).toBe('verified')
    const twice = await processBuffer(once.output!, 'a.jpg', DEFAULT_OPTIONS)
    expect(twice.status).toBe('no-gain')
  })
})

describe('jpegOptimizer with mozjpeg-encoded input', () => {
  async function mozjpegBaseline(
    width: number,
    height: number,
    subsample: number,
  ): Promise<Uint8Array> {
    const { default: encode } = await import('@jsquash/jpeg/encode.js')
    const { photoRgba } = await import('./helpers/jpeg')
    const img = new ImageData(new Uint8ClampedArray(photoRgba(width, height)), width, height)
    return new Uint8Array(
      await encode(img, {
        quality: 80,
        baseline: true,
        progressive: false,
        optimize_coding: false,
        auto_subsample: false,
        chroma_subsample: subsample,
      }),
    )
  }

  it.each([
    ['4:2:0, odd size', 101, 67, 2],
    ['4:4:4', 64, 64, 1],
  ])('re-encodes %s losslessly', async (_label, w, h, sub) => {
    const input = await mozjpegBaseline(w, h, sub)
    const out = await jpegOptimizer.optimize(ab(input), DEFAULT_OPTIONS)
    expect(out.byteLength).toBeLessThan(input.length)
    expect(await jpegOptimizer.verify(ab(input), out)).toBe(true)
    expect(decodePixels(out)).toEqual(decodePixels(input))
  })

  it('progressive JPEGs: metadata is removed, image data is copied byte-for-byte', async () => {
    const { default: encode } = await import('@jsquash/jpeg/encode.js')
    const { photoRgba } = await import('./helpers/jpeg')
    const prog = new Uint8Array(
      await encode(new ImageData(new Uint8ClampedArray(photoRgba(64, 64)), 64, 64), {
        progressive: true,
      }),
    )
    const input = insertSegments(prog, segment(0xfe, text('comment '.repeat(100))))
    const out = await jpegOptimizer.optimize(ab(input), DEFAULT_OPTIONS)
    expect(out.byteLength).toBe(prog.length)
    expect(await jpegOptimizer.verify(ab(input), out)).toBe(true)
  })

  it('visually-lossless mode is opt-in, smaller, and checked by PSNR', async () => {
    const input = makeJpeg(160, 120, 98, 4) // smooth, photo-like content
    const opts = { ...DEFAULT_OPTIONS, mode: 'visually-lossless' as const }
    const lossless = await jpegOptimizer.optimize(ab(input), DEFAULT_OPTIONS)
    const lossy = await jpegOptimizer.optimize(ab(input), opts)
    expect(lossy.byteLength).toBeLessThan(lossless.byteLength)
    // Not acceptable as lossless…
    expect(await jpegOptimizer.verify(ab(input), lossy, DEFAULT_OPTIONS)).toBe(false)
    // …but passes the visually-lossless threshold.
    expect(await jpegOptimizer.verify(ab(input), lossy, opts)).toBe(true)
  })

  it('visually-lossless mode falls back to lossless when quality would suffer', async () => {
    const input = makeJpeg(160, 120, 98, 64) // heavy noise – re-encoding cannot reach the PSNR bar
    const opts = { ...DEFAULT_OPTIONS, mode: 'visually-lossless' as const }
    const out = await jpegOptimizer.optimize(ab(input), opts)
    expect(await jpegOptimizer.verify(ab(input), out, DEFAULT_OPTIONS)).toBe(true)
  })
})
