import { describe, expect, it } from 'vitest'
import { readImage } from '@/converters/image/read'
import { encodeImage } from '@/converters/image/write'
import { runConversion } from '@/converters/run'
import { decodeGifFirstFrame } from '@/utils/gif'
import { loadWebp } from '@/utils/codecs'
import { DEFAULT_CONVERT_OPTIONS } from '@/types/convert'
import { toArrayBuffer } from '@/utils/bytes'
import { gradientRgba, makePng } from './helpers/fixtures'
import { decodePixels, exifWithOrientation, insertSegments, makeJpeg } from './helpers/jpeg'

const png = makePng({ width: 32, height: 24, rows: gradientRgba(32, 24) })

describe('image conversion', () => {
  it('PNG → WebP (lossless) is pixel-exact', async () => {
    const img = await readImage('png', toArrayBuffer(png))
    const webp = await encodeImage(img, 'webp', DEFAULT_CONVERT_OPTIONS)
    const back = await (await loadWebp()).decode(toArrayBuffer(webp))
    expect(Buffer.from(back.data)).toEqual(Buffer.from(img.data))
  })

  it('PNG → JPEG → PNG round-trip through runConversion', async () => {
    const r = await runConversion({
      inputs: [{ name: 'g.png', kind: 'png', buffer: toArrayBuffer(png) }],
      target: 'jpeg',
      options: DEFAULT_CONVERT_OPTIONS,
      outputBaseName: 'g.png',
    })
    expect(r.outputs[0]!.name).toBe('g.jpg')
    const jpg = new Uint8Array(r.outputs[0]!.buffer)
    expect([jpg[0], jpg[1]]).toEqual([0xff, 0xd8])
    const back = await runConversion({
      inputs: [{ name: 'g.jpg', kind: 'jpeg', buffer: r.outputs[0]!.buffer }],
      target: 'png',
      options: DEFAULT_CONVERT_OPTIONS,
      outputBaseName: 'g',
    })
    const img = await readImage('png', back.outputs[0]!.buffer)
    expect([img.width, img.height]).toEqual([32, 24])
  })

  it('PNG → AVIF produces a decodable file', async () => {
    const img = await readImage('png', toArrayBuffer(png))
    const avif = await encodeImage(img, 'avif', DEFAULT_CONVERT_OPTIONS)
    expect(new TextDecoder().decode(avif.subarray(4, 8))).toBe('ftyp')
    const back = await readImage('avif', toArrayBuffer(avif))
    expect([back.width, back.height]).toEqual([32, 24])
  })

  it('applies EXIF orientation once (regression: no double rotation)', async () => {
    const base = makeJpeg(40, 20)
    const rotated = insertSegments(base, exifWithOrientation(6))
    const img = await readImage('jpeg', toArrayBuffer(rotated))
    // Orientation 6 = rotate 90° CW → width and height swap.
    expect([img.width, img.height]).toEqual([20, 40])
    // A non-default orientation means the JPEG bytes cannot be reused as-is.
    expect(img.passthrough).toBeUndefined()
    // Pixel check: the decoded raw image's top-left corner ends up at the top-right.
    const raw = decodePixels(base)
    const tl = [...raw.subarray(0, 3)]
    const tr = [...img.data.subarray((20 - 1) * 4, (20 - 1) * 4 + 3)]
    tl.forEach((v, i) => expect(Math.abs(v - tr[i]!)).toBeLessThanOrEqual(2))
  })

  it('reuses JPEG bytes when orientation is normal', async () => {
    const jpg = makeJpeg(40, 20)
    const img = await readImage('jpeg', toArrayBuffer(jpg))
    expect(img.passthrough?.bytes).toEqual(jpg)
  })

  it('decodes the first frame of a GIF', () => {
    // 2×2 GIF, palette [red, blue], pixels R B / B R (LZW min code size 2).
    const gif = new Uint8Array([
      ...new TextEncoder().encode('GIF89a'),
      2,
      0,
      2,
      0,
      0x80,
      0,
      0,
      255,
      0,
      0,
      0,
      0,
      255,
      0x2c,
      0,
      0,
      0,
      0,
      2,
      0,
      2,
      0,
      0,
      2,
      3,
      0x44,
      0x02,
      0x05,
      0,
      0x3b,
    ])
    const f = decodeGifFirstFrame(gif)
    expect([f.width, f.height, f.frameCount]).toEqual([2, 2, 1])
    expect([...f.rgba]).toEqual([255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255, 255, 0, 0, 255])
  })

  it('combines images into one multi-page PDF', async () => {
    const jpg = toArrayBuffer(makeJpeg(60, 40))
    const r = await runConversion({
      inputs: [
        { name: 'a.jpg', kind: 'jpeg', buffer: jpg },
        { name: 'b.png', kind: 'png', buffer: toArrayBuffer(png) },
      ],
      target: 'pdf',
      options: { ...DEFAULT_CONVERT_OPTIONS, combine: true },
      outputBaseName: 'album',
    })
    const { PDFDocument } = await import('pdf-lib')
    expect((await PDFDocument.load(r.outputs[0]!.buffer)).getPageCount()).toBe(2)
  })
})
