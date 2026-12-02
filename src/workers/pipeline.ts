import {
  MAX_FILE_SIZE,
  SkipError,
  type OptimizeOptions,
  type Optimizer,
  type ProcessResult,
  type ProgressReporter,
} from '@/types'
import { detectType } from '@/utils/detect'
import { formatBytes } from '@/utils/format'
import { findOptimizer, optimizers } from '@/optimizers'

/** Formats that strong (lossy) mode can shrink substantially. */
const LOSSY_CAPABLE = new Set(['jpeg', 'png', 'webp', 'pdf'])

/**
 * Runs one file through detection → optimization → size check → verification.
 *
 * Guarantees, regardless of which optimizer runs:
 *  - the result is never larger than (or equal to) the input – otherwise status is 'no-gain'
 *    and no output is returned, so the caller keeps the original file;
 *  - every output is verified; if verification fails or throws, it is discarded.
 *
 * Pure function of its inputs (no worker APIs), so it is unit-testable in Node.
 */
export async function processBuffer(
  input: ArrayBuffer,
  name: string,
  options: OptimizeOptions,
  onProgress: ProgressReporter = () => {},
  registry: readonly Optimizer[] = optimizers,
): Promise<ProcessResult> {
  const started = performance.now()
  const originalSize = input.byteLength
  const detected = detectType(new Uint8Array(input, 0, Math.min(4096, input.byteLength)))
  const base = { detected, originalSize, mode: options.mode }
  const done = (
    r: Omit<ProcessResult, 'detected' | 'originalSize' | 'mode' | 'durationMs'>,
  ): ProcessResult => ({
    ...base,
    ...r,
    durationMs: Math.round(performance.now() - started),
  })

  if (originalSize > MAX_FILE_SIZE) {
    return done({
      status: 'failed',
      message: `File is larger than the ${formatBytes(MAX_FILE_SIZE, 0)} limit.`,
    })
  }
  if (originalSize === 0) return done({ status: 'no-gain', message: 'The file is empty.' })
  if (detected.alreadyCompressed) {
    return done({
      status: 'no-gain',
      message: `${detected.label} is already compressed; lossless recompression cannot make it smaller.`,
    })
  }

  const optimizer = findOptimizer(detected.mime, registry)
  if (!optimizer)
    return done({ status: 'failed', message: `Unsupported file type (${detected.label}).` })

  onProgress(0.05, 'Analysing')
  let output: ArrayBuffer
  const notes: string[] = []
  try {
    output = await optimizer.optimize(input, options, {
      fileName: name,
      note: (text) => notes.push(text),
      progress: (p, stage) => onProgress(0.05 + Math.min(1, Math.max(0, p)) * 0.75, stage),
    })
  } catch (err) {
    if (err instanceof SkipError) return done({ status: 'no-gain', message: err.message })
    return done({ status: 'failed', message: describeError(err, detected.label) })
  }

  if (output.byteLength >= originalSize) {
    const hint =
      options.mode !== 'strong' && LOSSY_CAPABLE.has(detected.kind)
        ? ' For much smaller files, choose “Strong compression” in Settings.'
        : ''
    return done({
      status: 'no-gain',
      message: `Already optimal – the original is kept unchanged.${hint}`,
    })
  }

  onProgress(0.82, 'Verifying')
  let ok = false
  try {
    ok = await optimizer.verify(input, output, options)
  } catch {
    ok = false
  }
  if (!ok) {
    return done({
      status: 'failed',
      message: 'Verification failed – the optimized result was discarded and the original is kept.',
    })
  }

  onProgress(1, 'Verified')
  return done({
    status: 'verified',
    output,
    message: notes.length ? notes.join(' ') : undefined,
    outputName: optimizer.outputName?.(name) ?? name,
    outputMime: optimizer.outputMime?.(detected.mime) ?? detected.mime,
    verification: optimizer.verification,
  })
}

function describeError(err: unknown, label: string): string {
  if (
    err instanceof RangeError ||
    (err instanceof Error && /memory|allocation/i.test(err.message))
  ) {
    return 'Not enough memory to process this file in the browser.'
  }
  const msg = err instanceof Error ? err.message : String(err)
  if (/corrupt|invalid|truncated|unexpected|bad /i.test(msg))
    return `The ${label} appears to be corrupt: ${msg}`
  return `Could not process this ${label}: ${msg}`
}
