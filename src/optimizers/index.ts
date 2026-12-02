import type { Optimizer } from '@/types'
import { pngOptimizer } from './png'
import { jpegOptimizer } from './jpeg'
import { webpOptimizer } from './webp'
import { gifOptimizer } from './gif'
import { svgOptimizer } from './svg'
import { pdfOptimizer } from './pdf'
import { genericOptimizer } from './generic'

/**
 * Registered optimizers, in priority order. To support a new format, implement
 * `Optimizer` in its own module and add it here – nothing else needs to change.
 * The generic optimizer must stay last: it accepts any MIME type.
 *
 * These modules are small; each one loads its heavy codec (WASM, pdf-lib, SVGO) with a
 * dynamic import only when a file of its type is actually processed.
 */
export const optimizers: readonly Optimizer[] = [
  pngOptimizer,
  jpegOptimizer,
  webpOptimizer,
  gifOptimizer,
  svgOptimizer,
  pdfOptimizer,
  genericOptimizer,
]

export function findOptimizer(
  mime: string,
  registry: readonly Optimizer[] = optimizers,
): Optimizer | undefined {
  return registry.find((o) => o.supports(mime))
}
