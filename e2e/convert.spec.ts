import { expect, test, type Download, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import jpeg from 'jpeg-js'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'

const bytesOf = async (d: Download) => new Uint8Array(await readFile((await d.path())!))

function makeJpeg(width: number, height: number, hue = 0): Buffer {
  const data = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = (i * 3 + hue) & 0xff
    data[i * 4 + 1] = (i >> 4) & 0xff
    data[i * 4 + 2] = 180
    data[i * 4 + 3] = 255
  }
  return jpeg.encode({ data, width, height }, 90).data
}

async function makeTextPdf(lines: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText(lines[0]!, { x: 56, y: 770, size: 24, font: bold })
  lines.slice(1).forEach((l, i) => page.drawText(l, { x: 56, y: 730 - i * 16, size: 11, font }))
  return Buffer.from(await doc.save())
}

async function makeDocx(): Promise<Buffer> {
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            children: [new TextRun('Project brief')],
          }),
          new Paragraph({
            children: [
              new TextRun('This document was written in '),
              new TextRun({ text: 'Word', bold: true }),
              new TextRun('.'),
            ],
          }),
        ],
      },
    ],
  })
  return Buffer.from(await Packer.toBuffer(doc))
}

async function openConvert(page: Page) {
  await page.goto('/#convert')
  await expect(page.getByRole('tab', { name: 'Convert' })).toHaveAttribute('aria-selected', 'true')
}

async function convertAndDownload(page: Page, card = page.getByTestId('convert-card').first()) {
  await card.getByTestId('convert').click()
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 45_000 })
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    card.getByTestId('download-output').first().click(),
  ])
  return download
}

test.describe('Convert', () => {
  test('mode tabs switch views and follow the URL hash', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('tab', { name: 'Convert' }).click()
    await expect(page).toHaveURL(/#convert$/)
    await expect(page.getByRole('heading', { name: 'What converts to what' })).toBeVisible()
    await page.getByRole('tab', { name: 'Compress' }).click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  })

  test('Word → PDF', async ({ page }) => {
    await openConvert(page)
    await page.getByTestId('file-input').setInputFiles({
      name: 'brief.docx',
      mimeType: 'application/octet-stream',
      buffer: await makeDocx(),
    })
    const card = page.getByTestId('convert-card')
    await expect(card.getByTestId('target-select')).toHaveValue('pdf')
    await expect(card.getByTestId('fidelity')).toBeVisible()
    const dl = await convertAndDownload(page)
    expect(dl.suggestedFilename()).toBe('brief.pdf')
    const pdf = await PDFDocument.load(await bytesOf(dl))
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1)
  })

  test('PDF → Word keeps the text and the heading', async ({ page }) => {
    await openConvert(page)
    const pdf = await makeTextPdf([
      'Annual summary',
      'The first line of body text.',
      'A second line of body text.',
    ])
    await page
      .getByTestId('file-input')
      .setInputFiles({ name: 'summary.pdf', mimeType: 'application/pdf', buffer: pdf })
    const card = page.getByTestId('convert-card')
    await expect(card.getByTestId('target-select')).toHaveValue('docx')
    await expect(card.getByTestId('fidelity')).toHaveText(/Approximate/)
    const dl = await convertAndDownload(page)
    expect(dl.suggestedFilename()).toBe('summary.docx')
    const xml = strFromU8(unzipSync(await bytesOf(dl))['word/document.xml']!)
    expect(xml).toContain('Annual summary')
    expect(xml).toContain('The first line of body text.')
    expect(xml).toMatch(/Heading1|Title/)
  })

  test('PDF → PNG renders each page in the browser', async ({ page }) => {
    await openConvert(page)
    await page.getByTestId('file-input').setInputFiles({
      name: 'p.pdf',
      mimeType: 'application/pdf',
      buffer: await makeTextPdf(['Render me']),
    })
    const card = page.getByTestId('convert-card')
    await card.getByTestId('target-select').selectOption('png')
    const dl = await convertAndDownload(page)
    const png = await bytesOf(dl)
    expect([...png.subarray(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG')
    // A4 at 150 DPI ≈ 1240 px wide.
    const width = new DataView(png.buffer, png.byteOffset).getUint32(16)
    expect(width).toBeGreaterThan(1200)
    expect(width).toBeLessThan(1260)
  })

  test('JPEG → PNG and CSV → Excel', async ({ page }) => {
    await openConvert(page)
    await page.getByTestId('file-input').setInputFiles([
      { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: makeJpeg(64, 48) },
      {
        name: 'data.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('city,people\nLagos,15400000\nAbuja,3800000\n'),
      },
    ])
    const cards = page.getByTestId('convert-card')
    await expect(cards).toHaveCount(2)
    await cards.nth(0).getByTestId('target-select').selectOption('png')
    const png = await convertAndDownload(page, cards.nth(0))
    expect(png.suggestedFilename()).toBe('photo.png')
    await expect(cards.nth(1).getByTestId('target-select')).toHaveValue('xlsx')
    const xlsx = await convertAndDownload(page, cards.nth(1))
    const files = unzipSync(await bytesOf(xlsx))
    expect(strFromU8(files['xl/worksheets/sheet1.xml']!)).toContain('Lagos')
  })

  test('two JPEGs → one combined PDF with the original JPEG bytes', async ({ page }) => {
    await openConvert(page)
    const a = makeJpeg(80, 60, 10)
    const b = makeJpeg(60, 80, 90)
    await page.getByTestId('file-input').setInputFiles([
      { name: 'a.jpg', mimeType: 'image/jpeg', buffer: a },
      { name: 'b.jpg', mimeType: 'image/jpeg', buffer: b },
    ])
    await expect(page.getByTestId('convert-card')).toHaveCount(2)
    await page.getByLabel('All to').selectOption('pdf')
    await page.getByTestId('combine').check()
    await expect(page.getByTestId('convert-all')).toHaveText('Combine 2 files')
    await page.getByTestId('convert-all').click()
    const result = page.getByTestId('combined')
    await expect(result).toBeVisible({ timeout: 45_000 })
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      result.getByTestId('download-combined').click(),
    ])
    const bytes = Buffer.from(await bytesOf(dl))
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2)
    expect(bytes.includes(a)).toBe(true)
    expect(bytes.includes(b)).toBe(true)
  })

  test('explains unsupported files', async ({ page }) => {
    await openConvert(page)
    const ole = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.alloc(1024),
    ])
    await page
      .getByTestId('file-input')
      .setInputFiles({ name: 'old.doc', mimeType: 'application/msword', buffer: ole })
    await expect(page.getByTestId('unsupported')).toContainText('.docx')
  })
})

test.describe('Preview & compare', () => {
  test('Word → PDF shows the Word document and the rendered PDF side by side', async ({ page }) => {
    await openConvert(page)
    await page.getByTestId('file-input').setInputFiles({
      name: 'brief.docx',
      mimeType: 'application/octet-stream',
      buffer: await makeDocx(),
    })
    const card = page.getByTestId('convert-card')

    // Before converting: the original is already previewable.
    await card.getByTestId('compare-toggle').click()
    const panes = card.getByTestId('compare-panes')
    await expect(panes.getByText('Convert the file to see the result here.')).toBeVisible()
    const original = panes.getByTestId('file-preview').first()
    await expect(original).toHaveAttribute('data-kind', 'docx')
    await expect(
      original.frameLocator('iframe').getByRole('heading', { name: 'Project brief' }),
    ).toBeVisible()

    await card.getByTestId('convert').click()
    await expect(card).toHaveAttribute('data-status', 'done', { timeout: 45_000 })
    await expect(card.getByTestId('compare-toggle')).toHaveText('Hide preview')
    const result = panes.getByTestId('file-preview').nth(1)
    await expect(result).toHaveAttribute('data-kind', 'pdf')
    const canvas = result.getByTestId('pdf-canvas')
    await expect(canvas).toBeVisible({ timeout: 15_000 })
    // The page really was drawn: some pixels are not white.
    await expect
      .poll(() =>
        canvas.evaluate((c: HTMLCanvasElement) => {
          const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
          let dark = 0
          for (let i = 0; i < d.length; i += 4) if (d[i]! < 128) dark++
          return dark
        }),
      )
      .toBeGreaterThan(50)
  })

  test('CSV → Excel compares both as tables; images compare as images', async ({ page }) => {
    await openConvert(page)
    await page.getByTestId('file-input').setInputFiles([
      {
        name: 'data.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('city,people\nLagos,15400000\n'),
      },
      { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: makeJpeg(64, 48) },
    ])
    const [csv, photo] = [
      page.getByTestId('convert-card').nth(0),
      page.getByTestId('convert-card').nth(1),
    ]
    await csv.getByTestId('convert').click()
    await expect(csv).toHaveAttribute('data-status', 'done')
    await csv.getByTestId('compare-toggle').click()
    const tables = csv.getByTestId('compare-panes').getByRole('table')
    await expect(tables).toHaveCount(2)
    await expect(tables.nth(1)).toContainText('Lagos')

    await photo.getByTestId('target-select').selectOption('webp')
    await photo.getByTestId('convert').click()
    await expect(photo).toHaveAttribute('data-status', 'done')
    await photo.getByTestId('compare-toggle').click()
    const imgs = photo.getByTestId('compare-panes').getByRole('img')
    await expect(imgs).toHaveCount(2)
    await expect.poll(() => imgs.nth(1).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(64)
  })

  test('PDF → PNG pages can be picked in the result pane', async ({ page }) => {
    await openConvert(page)
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    for (const t of ['One', 'Two'])
      doc.addPage([200, 200]).drawText(t, { x: 20, y: 100, size: 30, font })
    await page.getByTestId('file-input').setInputFiles({
      name: 'two.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(await doc.save()),
    })
    const card = page.getByTestId('convert-card')
    await card.getByTestId('target-select').selectOption('png')
    await card.getByTestId('convert').click()
    await expect(card).toHaveAttribute('data-status', 'done', { timeout: 45_000 })
    await card.getByTestId('compare-toggle').click()
    const panes = card.getByTestId('compare-panes')
    await expect(panes.getByTestId('pdf-page')).toHaveText('Page 1 of 2')
    const pick = panes.getByTestId('compare-output')
    await expect(pick.locator('option')).toHaveCount(2)
    await pick.selectOption({ index: 1 })
    await expect(pick).toHaveValue('1')
  })
})
