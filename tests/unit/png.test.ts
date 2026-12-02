import { describe, expect, it } from 'vitest'
import { deflateSync } from 'node:zlib'
import { pngOptimizer } from '@/optimizers/png'
import { processBuffer } from '@/workers/pipeline'
import { DEFAULT_OPTIONS } from '@/types'
import { decodePng, parsePngChunks, pngPixelsEqual, serializePng } from '@/utils/png'
import { ab, gradientRgba, makePng, noise, textChunk } from './helpers/fixtures'

const iccp = {
  type: 'iCCP',
  data: new Uint8Array([
    ...new TextEncoder().encode('prof'),
    0,
    0,
    ...deflateSync(new Uint8Array(200)),
  ]),
}

describe('PNG decoder (verification foundation)', () => {
  it('treats the same pixels in different encodings as equal', () => {
    // 2×2 image: red, green / blue, red – as RGB8 and as a palette image.
    const rgb = makePng({
      width: 2,
      height: 2,
      colorType: 2,
      rows: [new Uint8Array([255, 0, 0, 0, 255, 0]), new Uint8Array([0, 0, 255, 255, 0, 0])],
    })
    const pal = makePng({
      width: 2,
      height: 2,
      colorType: 3,
      bitDepth: 2,
      palette: new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255]),
      rows: [new Uint8Array([0b00010000]), new Uint8Array([0b10000000])],
    })
    expect(pngPixelsEqual(rgb, pal)).toBe(true)
  })

  it('detects a single changed pixel', () => {
    const a = makePng({ width: 4, height: 4, rows: gradientRgba(4, 4) })
    const rows = gradientRgba(4, 4)
    rows[2]![5] = (rows[2]![5]! + 1) & 0xff
    const b = makePng({ width: 4, height: 4, rows })
    expect(pngPixelsEqual(a, b)).toBe(false)
  })

  it('distinguishes 16-bit samples that only differ in the low byte', () => {
    const a = makePng({
      width: 1,
      height: 1,
      colorType: 0,
      bitDepth: 16,
      rows: [new Uint8Array([0x12, 0x34])],
    })
    const b = makePng({
      width: 1,
      height: 1,
      colorType: 0,
      bitDepth: 16,
      rows: [new Uint8Array([0x12, 0x35])],
    })
    expect(pngPixelsEqual(a, b)).toBe(false)
    expect(decodePng(a).samples[0]).toBe(0x1234)
  })

  it('rejects corrupt files (bad CRC)', () => {
    const png = makePng({ width: 2, height: 2, rows: gradientRgba(2, 2) })
    png[20] = png[20]! ^ 0xff // inside IHDR
    expect(() => decodePng(png)).toThrow(/CRC/)
  })
})

describe('pngOptimizer', () => {
  it('shrinks an uncompressed PNG and the result verifies pixel-identical', async () => {
    const input = makePng({
      width: 64,
      height: 64,
      rows: gradientRgba(64, 64),
      extra: [textChunk('Comment', 'x'.repeat(500))],
    })
    const out = await pngOptimizer.optimize(ab(input), DEFAULT_OPTIONS)
    expect(out.byteLength).toBeLessThan(input.length)
    expect(await pngOptimizer.verify(ab(input), out)).toBe(true)
    // Metadata was removed.
    expect(parsePngChunks(new Uint8Array(out)).some((c) => c.type === 'tEXt')).toBe(false)
  })

  it('keeps the colour profile by default and removes it only when asked', async () => {
    const input = makePng({ width: 32, height: 32, rows: gradientRgba(32, 32), extra: [iccp] })
    const kept = await pngOptimizer.optimize(ab(input), DEFAULT_OPTIONS)
    expect(parsePngChunks(new Uint8Array(kept)).some((c) => c.type === 'iCCP')).toBe(true)
    const opts = { ...DEFAULT_OPTIONS, keepColorProfile: false }
    const removed = await pngOptimizer.optimize(ab(input), opts)
    expect(parsePngChunks(new Uint8Array(removed)).some((c) => c.type === 'iCCP')).toBe(false)
    expect(await pngOptimizer.verify(ab(input), removed, opts)).toBe(true)
  })

  it('keeps all chunks when metadata stripping is off', async () => {
    const input = makePng({
      width: 16,
      height: 16,
      rows: gradientRgba(16, 16),
      extra: [textChunk('Author', 'me')],
    })
    const out = await pngOptimizer.optimize(ab(input), { ...DEFAULT_OPTIONS, stripMetadata: false })
    expect(parsePngChunks(new Uint8Array(out)).some((c) => c.type === 'tEXt')).toBe(true)
  })

  it('verify() rejects an output whose pixels differ', async () => {
    const input = makePng({ width: 16, height: 16, rows: gradientRgba(16, 16) })
    const rows = gradientRgba(16, 16)
    rows[0]![0] = 7
    const tampered = makePng({ width: 16, height: 16, rows, level: 9 })
    expect(await pngOptimizer.verify(ab(input), ab(tampered))).toBe(false)
  })

  it('verify() rejects an output that drops a kept colour profile', async () => {
    const input = makePng({ width: 8, height: 8, rows: gradientRgba(8, 8), extra: [iccp] })
    const noProfile = serializePng(parsePngChunks(input).filter((c) => c.type !== 'iCCP'))
    expect(await pngOptimizer.verify(ab(input), ab(noProfile))).toBe(false)
  })

  it('verify() rejects garbage output', async () => {
    const input = makePng({ width: 8, height: 8, rows: gradientRgba(8, 8) })
    expect(await pngOptimizer.verify(ab(input), ab(noise(100)))).toBe(false)
  })

  it('preserves transparent-pixel colour values (no alpha optimisation)', async () => {
    const rows = gradientRgba(16, 16)
    for (const r of rows) for (let x = 0; x < 16; x += 2) r[x * 4 + 3] = 0 // hidden colour under alpha=0
    const input = makePng({ width: 16, height: 16, rows })
    const out = await pngOptimizer.optimize(ab(input), DEFAULT_OPTIONS)
    expect(pngPixelsEqual(input, new Uint8Array(out))).toBe(true)
  })
})

describe('pipeline with PNG', () => {
  it('returns a verified, smaller result', async () => {
    const input = makePng({ width: 64, height: 64, rows: gradientRgba(64, 64) })
    const r = await processBuffer(ab(input), 'a.png', DEFAULT_OPTIONS)
    expect(r.status).toBe('verified')
    expect(r.output!.byteLength).toBeLessThan(input.length)
    expect(r.detected.kind).toBe('png')
  })

  it('never returns a larger file: an already-optimal PNG reports no-gain', async () => {
    const input = makePng({ width: 64, height: 64, rows: gradientRgba(64, 64) })
    const once = await processBuffer(ab(input), 'a.png', DEFAULT_OPTIONS)
    const twice = await processBuffer(once.output!, 'a.png', DEFAULT_OPTIONS)
    expect(twice.status).toBe('no-gain')
    expect(twice.output).toBeUndefined()
  })

  it('reports corrupt PNGs as failed', async () => {
    const input = makePng({ width: 8, height: 8, rows: gradientRgba(8, 8) })
    const r = await processBuffer(ab(input.subarray(0, 50)), 'broken.png', DEFAULT_OPTIONS)
    expect(r.status).toBe('failed')
    expect(r.message).toMatch(/corrupt/i)
  })
})
