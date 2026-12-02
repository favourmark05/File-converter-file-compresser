/**
 * Conversion model.
 *
 * Every conversion goes through one of three intermediate models:
 *
 *   source file ──reader──▶ ImageModel | DocModel | SheetModel ──writer──▶ target file
 *
 * so supporting a new format means writing one reader or one writer, not N×M converters.
 */

/** What an input file is, as far as conversion is concerned (detected from content). */
export type SourceKind =
  | 'png'
  | 'jpeg'
  | 'webp'
  | 'gif'
  | 'bmp'
  | 'avif'
  | 'svg'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'csv'
  | 'json'
  | 'markdown'
  | 'html'
  | 'text'

export type TargetFormat =
  | 'png'
  | 'jpeg'
  | 'webp'
  | 'avif'
  | 'pdf'
  | 'docx'
  | 'html'
  | 'md'
  | 'txt'
  | 'csv'
  | 'xlsx'
  | 'json'

export interface SourceInfo {
  kind: SourceKind
  label: string
}

/** Why a file cannot be converted (legacy Office formats, video, …). */
export interface UnsupportedSource {
  kind: 'unsupported'
  label: string
  reason: string
}

/**
 * Honest quality label for a conversion:
 * - exact: no information that affects appearance or content is lost
 * - high: a faithful rendering, but pixels or encoding change (lossy image codecs, rasterizing)
 * - approximate: content is kept, but layout/formatting is reconstructed (PDF ⇄ Word …)
 */
export type Fidelity = 'exact' | 'high' | 'approximate'

export type PageSize = 'fit' | 'a4' | 'letter'

export interface ConvertOptions {
  /** Quality for lossy image targets (JPEG, lossy WebP, AVIF), 1–100. */
  quality: number
  /** Encode WebP losslessly (exact pixels). */
  webpLossless: boolean
  /** Page size when turning images into a PDF. */
  pageSize: PageSize
  /** Resolution for rendering PDF pages / SVGs to images. */
  dpi: number
  /** Combine all selected files into one output (PDF / DOCX targets). */
  combine: boolean
}

export const DEFAULT_CONVERT_OPTIONS: Readonly<ConvertOptions> = Object.freeze({
  quality: 90,
  webpLossless: true,
  pageSize: 'fit',
  dpi: 150,
  combine: false,
})

// ─── Intermediate models ──────────────────────────────────────────────────────

export interface ImageModel {
  type: 'image'
  width: number
  height: number
  /** RGBA, 8 bits per channel, orientation already applied. */
  data: Uint8ClampedArray
  /** The untouched source file when it can be embedded as-is (JPEG/PNG into PDF or DOCX). */
  passthrough?: { mime: 'image/jpeg' | 'image/png'; bytes: Uint8Array }
  /** Notes about information that could not be carried over (e.g. "first frame only"). */
  warnings?: string[]
}

export interface TextRun {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  code?: boolean
  link?: string
  /** Hard line break *after* this run. */
  br?: boolean
}

export interface DocImage {
  /** Readers may produce any image type; `normalizeDocImages` turns them into PNG or JPEG. */
  mime: string
  bytes: Uint8Array
  width: number
  height: number
  alt?: string
}

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; runs: TextRun[] }
  | { type: 'paragraph'; runs: TextRun[] }
  | { type: 'quote'; runs: TextRun[] }
  | { type: 'code'; text: string }
  | { type: 'list'; ordered: boolean; items: ListItem[] }
  | { type: 'table'; rows: TextRun[][][]; header: boolean }
  | { type: 'image'; image: DocImage }
  | { type: 'rule' }
  | { type: 'pageBreak' }

export interface ListItem {
  runs: TextRun[]
  children?: { ordered: boolean; items: ListItem[] }
}

export interface DocModel {
  type: 'document'
  title?: string
  blocks: Block[]
  warnings?: string[]
}

export type Cell = string | number | boolean | null

export interface Sheet {
  name: string
  rows: Cell[][]
  /** True when the first row holds column names. */
  header?: boolean
}

export interface SheetModel {
  type: 'sheet'
  sheets: Sheet[]
  warnings?: string[]
}

export type Model = ImageModel | DocModel | SheetModel
export type ModelType = Model['type']

// ─── Jobs & results (main thread ⇄ worker) ────────────────────────────────────

export interface ConvertInput {
  name: string
  kind: SourceKind
  /** Raw file bytes – or, for sources prepared on the main thread (SVG, PDF pages), models. */
  buffer?: ArrayBuffer
  models?: Model[]
}

export interface ConvertJob {
  inputs: ConvertInput[]
  target: TargetFormat
  options: ConvertOptions
  /** Base name for a combined output. */
  outputBaseName: string
}

export interface ConvertedFile {
  name: string
  mime: string
  buffer: ArrayBuffer
}

export interface ConvertResult {
  outputs: ConvertedFile[]
  warnings: string[]
  durationMs: number
}
