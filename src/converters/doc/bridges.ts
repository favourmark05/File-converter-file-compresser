import type {
  Block,
  ConvertOptions,
  DocModel,
  ImageModel,
  SheetModel,
  TextRun,
} from '@/types/convert'
import { toDocImage } from '../image/write'

/** Images (or rendered pages) as a document: one image per page. */
export async function imagesToDoc(
  images: ImageModel[],
  o: ConvertOptions,
  title?: string,
): Promise<DocModel> {
  const blocks: Block[] = []
  for (const [i, img] of images.entries()) {
    if (i > 0) blocks.push({ type: 'pageBreak' })
    blocks.push({ type: 'image', image: await toDocImage(img, o, title) })
  }
  return { type: 'document', title, blocks, warnings: images.flatMap((i) => i.warnings ?? []) }
}

const cellRuns = (c: unknown): TextRun[] =>
  c === null || c === undefined || c === '' ? [] : [{ text: String(c) }]

/** Spreadsheets as a document: a heading per sheet (when several) and a table. */
export function sheetsToDoc(model: SheetModel, title?: string): DocModel {
  const blocks: Block[] = []
  for (const sheet of model.sheets) {
    if (model.sheets.length > 1)
      blocks.push({ type: 'heading', level: 2, runs: [{ text: sheet.name }] })
    const width = Math.max(0, ...sheet.rows.map((r) => r.length))
    const rows = sheet.rows.map((r) => Array.from({ length: width }, (_, i) => cellRuns(r[i])))
    if (rows.length) blocks.push({ type: 'table', rows, header: !!sheet.header })
  }
  return { type: 'document', title, blocks, warnings: model.warnings }
}

/** Concatenates documents with page breaks in between (for "combine into one"). */
export function concatDocs(docs: DocModel[], title?: string): DocModel {
  const blocks: Block[] = []
  docs.forEach((d, i) => {
    if (i > 0) blocks.push({ type: 'pageBreak' })
    blocks.push(...d.blocks)
  })
  return { type: 'document', title, blocks, warnings: docs.flatMap((d) => d.warnings ?? []) }
}
