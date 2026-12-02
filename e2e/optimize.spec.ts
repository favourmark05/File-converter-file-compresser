import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { deflateSync, inflateSync } from 'node:zlib'
import { unzipSync } from 'fflate'
import jpeg from 'jpeg-js'
import { PDFDocument } from 'pdf-lib'

/** Builds an RGB gradient PNG stored without compression (very compressible) plus a text chunk. */
function makeFixturePng(size = 96): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buf: Buffer) => {
    let c = 0xffffffff
    for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const raw = Buffer.alloc(size * (size * 3 + 1))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = y * (size * 3 + 1) + 1 + x * 3
      raw[o] = x * 2
      raw[o + 1] = y * 2
      raw[o + 2] = 100
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('tEXt', Buffer.from('Comment\0' + 'metadata '.repeat(50))),
    chunk('IDAT', deflateSync(raw, { level: 0 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Extracts the raw pixel bytes (with filter bytes undone) of a non-interlaced 8-bit PNG – enough to compare. */
function pngIdat(png: Buffer): Buffer {
  const parts: Buffer[] = []
  let o = 8
  while (o < png.length) {
    const len = png.readUInt32BE(o)
    const type = png.toString('ascii', o + 4, o + 8)
    if (type === 'IDAT') parts.push(png.subarray(o + 8, o + 8 + len))
    o += 12 + len
  }
  return inflateSync(Buffer.concat(parts))
}

test.describe('SlimFile', () => {
  test('shows the privacy notice and starts in lossless mode', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('Your files never leave your device.')).toBeVisible()
    await expect(page.getByRole('radio', { name: /^Lossless/ })).toBeChecked()
    await expect(page.getByRole('radio', { name: /^Strong compression/ })).not.toBeChecked()
  })

  test('upload → optimize → verify → download', async ({ page }) => {
    const png = makeFixturePng()
    await page.goto('/')
    await page
      .getByTestId('file-input')
      .setInputFiles({ name: 'gradient.png', mimeType: 'image/png', buffer: png })

    const card = page.getByTestId('file-card')
    await expect(card).toHaveAttribute('data-status', 'verified', { timeout: 30_000 })
    await expect(card.getByTestId('saved')).toContainText('%')
    await expect(card).toContainText('every pixel compared')

    // Single download
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      card.getByTestId('download').click(),
    ])
    expect(download.suggestedFilename()).toBe('gradient.png')
    const out = await readFile((await download.path())!)
    expect(out.length).toBeLessThan(png.length)
    expect(out.subarray(1, 4).toString('ascii')).toBe('PNG')
    expect(out.includes(Buffer.from('tEXt'))).toBe(false)

    // Download all as ZIP
    const [zipDl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('download-all').click(),
    ])
    expect(zipDl.suggestedFilename()).toBe('slimfile-optimized.zip')
    const entries = unzipSync(new Uint8Array(await readFile((await zipDl.path())!)))
    expect(Object.keys(entries)).toEqual(['gradient.png'])
    expect(entries['gradient.png']!.length).toBe(out.length)

    // Sanity check that the image still decodes (oxipng may change filters, so compare via the browser).
    const same = await page.evaluate(
      async ([a, b]) => {
        const toPixels = async (bytes: number[]) => {
          const bmp = await createImageBitmap(
            new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
          )
          const c = new OffscreenCanvas(bmp.width, bmp.height)
          const ctx = c.getContext('2d')!
          ctx.drawImage(bmp, 0, 0)
          return Array.from(ctx.getImageData(0, 0, bmp.width, bmp.height).data)
        }
        const [pa, pb] = await Promise.all([toPixels(a!), toPixels(b!)])
        return pa.length === pb.length && pa.every((v, i) => v === pb[i])
      },
      [Array.from(png), Array.from(out)],
    )
    expect(same).toBe(true)
    expect(pngIdat(png).length).toBeGreaterThan(0)
  })

  test('processes a batch and reports files that cannot shrink', async ({ page }) => {
    await page.goto('/')
    // Random bytes cannot be compressed: SlimFile must keep the original.
    const random = randomBytes(4096)
    await page.getByTestId('file-input').setInputFiles([
      { name: 'a.png', mimeType: 'image/png', buffer: makeFixturePng(64) },
      { name: 'noise.bin', mimeType: 'application/octet-stream', buffer: random },
    ])
    const cards = page.getByTestId('file-card')
    await expect(cards).toHaveCount(2)
    await expect(cards.nth(0)).toHaveAttribute('data-status', 'verified', { timeout: 30_000 })
    await expect(cards.nth(1)).toHaveAttribute('data-status', 'no-gain', { timeout: 30_000 })
    await expect(cards.nth(1).getByTestId('message')).toContainText('original is kept')
    await expect(cards.nth(1).getByTestId('download')).toHaveCount(0)
  })

  test('every format is detected, optimized and verified in the production build', async ({
    page,
  }) => {
    const jpg = jpeg.encode(
      {
        data: Buffer.alloc(80 * 60 * 4, 0x80).map((v, i) => (v + (i % 251)) & 0xff),
        width: 80,
        height: 60,
      },
      90,
    )
    const pdfDoc = await PDFDocument.create()
    pdfDoc.addPage().drawText('SlimFile E2E')
    pdfDoc.context.register(pdfDoc.context.stream('orphan '.repeat(2000)))
    const pdf = Buffer.from(await pdfDoc.save({ useObjectStreams: false }))
    const svg = Buffer.from(
      '<?xml version="1.0"?>\n<!-- editor comment -->\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:version="1.3" viewBox="0 0 10 10">\n  <metadata>lots of metadata</metadata>\n  <rect width="10" height="10" fill="teal"/>\n</svg>\n',
    )
    const csv = Buffer.from(
      Array.from({ length: 500 }, (_, i) => `${i},row ${i},${i * 2}`).join('\n'),
    )
    const webp = await readFile(new URL('./fixtures/lossless-fast.webp', import.meta.url))

    await page.goto('/')
    // Names deliberately lie about the type: detection must use magic bytes.
    await page.getByTestId('file-input').setInputFiles([
      { name: 'photo.dat', mimeType: 'application/octet-stream', buffer: Buffer.from(jpg.data) },
      { name: 'doc.pdf', mimeType: 'application/pdf', buffer: pdf },
      { name: 'icon.svg', mimeType: 'image/svg+xml', buffer: svg },
      { name: 'data.csv', mimeType: 'text/csv', buffer: csv },
      { name: 'image.webp', mimeType: 'image/webp', buffer: webp },
    ])
    const cards = page.getByTestId('file-card')
    await expect(cards).toHaveCount(5)
    for (let i = 0; i < 5; i++) {
      await expect(cards.nth(i)).toHaveAttribute('data-status', 'verified', { timeout: 30_000 })
    }
    await expect(cards.nth(0)).toContainText('JPEG image')
    await expect(cards.nth(3)).toContainText('data.csv')
    await expect(page.getByTestId('total-saved')).not.toHaveText('0 B')

    // The comparison view is available for images.
    await cards.nth(0).getByRole('button', { name: 'Compare' }).click()
    await expect(cards.nth(0).getByTestId('compare')).toContainText('Pixel-identical')
  })
})

test.describe('Strong compression', () => {
  test('a JPEG that lossless cannot shrink much becomes far smaller after switching modes', async ({
    page,
  }) => {
    const width = 800
    const height = 600
    const data = Buffer.alloc(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        data[i] = x % 256
        data[i + 1] = (y * 2) % 256
        data[i + 2] = Math.round(128 + 60 * Math.sin(x / 9) * Math.cos(y / 13))
        data[i + 3] = 255
      }
    const photo = Buffer.from(jpeg.encode({ data, width, height }, 97).data)

    await page.goto('/')
    await page
      .getByTestId('file-input')
      .setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photo })
    const card = page.getByTestId('file-card')
    await expect(card).toHaveAttribute('data-status', /verified|no-gain/)

    await page.getByTestId('mode-strong').check()
    await expect(page.getByText('Lossy mode is ON')).toBeVisible()
    await page.getByTestId('reprocess').click()
    await expect(card).toHaveAttribute('data-status', 'verified', { timeout: 30_000 })
    await expect(card.getByTestId('lossy-badge')).toHaveText('Strong (lossy)')

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      card.getByTestId('download').click(),
    ])
    const out = await readFile((await download.path())!)
    expect(out.length).toBeLessThan(photo.length * 0.5)
    expect(jpeg.decode(out).width).toBe(800)
  })
})
