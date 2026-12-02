import type { ConvertJob, ConvertResult } from './convert'

/** File kinds SlimFile recognises by magic bytes. */
export type FileKind = 'png' | 'jpeg' | 'webp' | 'gif' | 'svg' | 'pdf' | 'generic'

export interface DetectedType {
  kind: FileKind
  mime: string
  /** Human-readable label, e.g. "PNG image". */
  label: string
  /** True when the format is already compressed (ZIP, MP4, …) so generic compression is pointless. */
  alreadyCompressed?: boolean
}

/**
 * - lossless: decoded output is identical (default).
 * - visually-lossless: JPEGs may be re-encoded if the change is imperceptible (PSNR ≥ 42 dB).
 * - strong: lossy – images are re-encoded at `quality` and may be downscaled. Much smaller files.
 */
export type OptimizeMode = 'lossless' | 'visually-lossless' | 'strong'

export interface OptimizeOptions {
  /** 'lossless' (default) guarantees identical decoded output. */
  mode: OptimizeMode
  /** Remove non-visual metadata (EXIF, XMP, comments, editor data, thumbnails…). */
  stripMetadata: boolean
  /** Keep embedded colour profiles (ICC / PNG gamma & chromaticity chunks). */
  keepColorProfile: boolean
  /** Keep the EXIF orientation tag so rotated photos keep displaying upright. */
  keepOrientation: boolean
  /** Strong mode: JPEG/WebP quality (1‥100). */
  quality: number
  /** Strong mode: longest image side in pixels; 0 keeps the original size. */
  maxDimension: number
  /** Strong mode: images inside PDFs are downsampled to at most this resolution. */
  pdfImageDpi: number
}

export const DEFAULT_OPTIONS: Readonly<OptimizeOptions> = Object.freeze({
  mode: 'lossless',
  stripMetadata: true,
  keepColorProfile: true,
  keepOrientation: true,
  quality: 75,
  maxDimension: 0,
  pdfImageDpi: 150,
})

export interface ProgressReporter {
  (progress: number, stage: string): void
}

export interface OptimizeContext {
  /** Reports progress in the range 0‥1 of the optimize step. */
  progress: ProgressReporter
  /** Original file name (used e.g. by the generic gzip optimizer). */
  fileName: string
  /** Records something the user should know about a successful result (shown on its card). */
  note?: (text: string) => void
}

/**
 * The pluggable optimizer contract. To add a format, implement this interface in
 * `src/optimizers/<format>.ts` and register it in `src/optimizers/index.ts` – nothing else
 * in the app needs to change.
 *
 * Heavy dependencies (WASM codecs, big libraries) must be loaded with dynamic `import()`
 * inside `optimize`/`verify` so they are only fetched when a file of that type is processed.
 */
export interface Optimizer {
  /** Stable identifier, e.g. "png". */
  readonly id: string
  /** Short description of how losslessness is verified – shown to the user. */
  readonly verification: string
  supports(mime: string): boolean
  optimize(
    input: ArrayBuffer,
    options: OptimizeOptions,
    ctx?: OptimizeContext,
  ): Promise<ArrayBuffer>
  /**
   * Returns true only if `output` is guaranteed to be equivalent to `original`
   * (pixel-identical for images, content-identical for documents/archives).
   * In visually-lossless mode it may instead check a perceptual threshold.
   */
  verify(original: ArrayBuffer, output: ArrayBuffer, options?: OptimizeOptions): Promise<boolean>
  /** Name of the produced file, if it differs from the input (e.g. `.gz` archives). */
  outputName?(inputName: string): string
  /** MIME type of the produced file, if it differs from the input. */
  outputMime?(inputMime: string): string
}

/**
 * Thrown by an optimizer when it deliberately leaves a file untouched
 * (encrypted PDF, signed PDF, multi-picture JPEG…). Not an error for the user.
 */
export class SkipError extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = 'SkipError'
  }
}

/** Final outcome of processing one file. */
export type ResultStatus = 'verified' | 'no-gain' | 'failed'

export type JobStatus = 'queued' | 'processing' | ResultStatus

export interface ProcessResult {
  status: ResultStatus
  detected: DetectedType
  originalSize: number
  /** Present only when status === 'verified'. Ownership is transferred from the worker. */
  output?: ArrayBuffer
  outputName?: string
  outputMime?: string
  /** User-facing explanation for 'no-gain' and 'failed', or a note on a 'verified' result. */
  message?: string
  /** How the result was verified. */
  verification?: string
  mode: OptimizeMode
  durationMs: number
}

// ─── Worker protocol ──────────────────────────────────────────────────────────

export type WorkerTask =
  | { type: 'process'; name: string; buffer: ArrayBuffer; options: OptimizeOptions }
  | { type: 'convert'; job: ConvertJob }

export type WorkerRequest = WorkerTask & { taskId: number }

export type WorkerResponse =
  | { type: 'progress'; taskId: number; progress: number; stage: string }
  | { type: 'result'; taskId: number; result: ProcessResult | ConvertResult }
  | { type: 'error'; taskId: number; message: string }

/** Hard per-file limit – browsers cannot reliably hold more in memory (input + output + decode buffers). */
export const MAX_FILE_SIZE = 500 * 1024 * 1024
