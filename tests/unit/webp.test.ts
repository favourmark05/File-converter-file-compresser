import { describe, expect, it } from 'vitest'
import encode from '@jsquash/webp/encode.js'
import decode from '@jsquash/webp/decode.js'
import { webpOptimizer } from '@/optimizers/webp'
import { DEFAULT_OPTIONS } from '@/types'
import { parseWebp, serializeWebp, webpExifOrientation } from '@/utils/webp'
import { buildOrientationTiff } from '@/utils/exif'
import { ab } from './helpers/fixtures'
import { photoRgba } from './helpers/jpeg'

const image = (w = 64, h = 48) => new ImageData(new Uint8ClampedArray(photoRgba(w, h, 8)), w, h)

/** Wraps a simple WebP into VP8X with metadata chunks. */
function withMetadata(webp: Uint8Array, extra: { fourcc: string; data: Uint8Array }[]): Uint8Array {
  const chunks = parseWebp(webp)
  const x = new Uint8Array(10)
  x[0] = 0x08 | 0x04 | 0x10 // EXIF + XMP + alpha
  x[4] = 63
  x[7] = 47
  return serializeWebp([{ fourcc: 'VP8X', data: x }, ...chunks, ...extra])
}

describe('webpOptimizer', () => {
  it('re-encodes lossless WebP at higher effort with identical pixels', async () => {
    const fast = new Uint8Array(
      await encode(image(), { lossless: 1, method: 0, quality: 0, exact: 1 }),
    )
    const out = await webpOptimizer.optimize(ab(fast), DEFAULT_OPTIONS)
    expect(out.byteLength).toBeLessThan(fast.length)
    expect(await webpOptimizer.verify(ab(fast), out)).toBe(true)
    const [a, b] = await Promise.all([decode(ab(fast)), decode(out)])
    expect(Array.from(b.data)).toEqual(Array.from(a.data))
  })

  it('strips EXIF/XMP from lossy WebP without touching image data, keeping orientation', async () => {
    const lossy = new Uint8Array(await encode(image(), { quality: 80 }))
    const input = withMetadata(lossy, [
      {
        fourcc: 'EXIF',
        data: new Uint8Array([...buildOrientationTiff(3), ...new Uint8Array(3000)]),
      },
      { fourcc: 'XMP ', data: new TextEncoder().encode('<x:xmpmeta/>'.repeat(200)) },
    ])
    const out = new Uint8Array(await webpOptimizer.optimize(ab(input), DEFAULT_OPTIONS))
    expect(out.length).toBeLessThan(input.length - 3000)
    const chunks = parseWebp(out)
    expect(chunks.some((c) => c.fourcc === 'XMP ')).toBe(false)
    expect(webpExifOrientation(chunks)).toBe(3)
    expect(await webpOptimizer.verify(ab(input), ab(out))).toBe(true)
  })

  it('verify() rejects different pixels', async () => {
    const a = new Uint8Array(await encode(image(), { lossless: 1 }))
    const other = image()
    other.data[0] = (other.data[0]! + 9) & 0xff
    const b = new Uint8Array(await encode(other, { lossless: 1 }))
    expect(await webpOptimizer.verify(ab(a), ab(b))).toBe(false)
  })

  it('verify() rejects a lossy re-encode of a lossy image', async () => {
    const a = new Uint8Array(await encode(image(), { quality: 90 }))
    const b = new Uint8Array(await encode(image(), { quality: 50 }))
    expect(await webpOptimizer.verify(ab(a), ab(b))).toBe(false)
  })
})
