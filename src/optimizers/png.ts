import {
  DEFAULT_OPTIONS,
  type OptimizeContext,
  type OptimizeOptions,
  type Optimizer,
} from '@/types'
import { bytesEqual, toArrayBuffer } from '@/utils/bytes'
import type { OxipngCodec } from '@/utils/codecs'
import {
  PNG_COLOR_CHUNKS,
  isGreyColorType,
  keepPngChunk,
  parsePngChunks,
  pngPixelsEqual,
  readIhdr,
  serializePng,
  type PngChunk,
} from '@/utils/png'

/** Ancillary chunks whose meaning depends on the colour type / bit depth. */
const TYPE_DEPENDENT = new Set(['sBIT', 'bKGD', 'hIST'])
/** Ancillary chunks that must appear before PLTE. */
const BEFORE_PLTE = new Set([...PNG_COLOR_CHUNKS, 'sBIT'])
const ANIMATION = new Set(['acTL', 'fcTL', 'fdAT'])

/**
 * PNG: removes non-visual chunks, then recompresses the image data with oxipng
 * (better filters, colour-type/bit-depth/palette reductions, optimal deflate).
 * oxipng only performs reductions that are mathematically lossless.
 */
export const pngOptimizer: Optimizer = {
  id: 'png',
  verification: 'Both files decoded to 16-bit RGBA; every pixel compared',

  supports: (mime) => mime === 'image/png',

  async optimize(input: ArrayBuffer, options: OptimizeOptions, ctx?: OptimizeContext) {
    const bytes = new Uint8Array(input)
    const chunks = parsePngChunks(bytes)
    readIhdr(chunks) // validates header

    const kept = chunks.filter((c) => keepPngChunk(c.type, options))
    const stripped = serializePng(kept)

    // Animated PNG: oxipng's APNG support is limited and we can only pixel-verify the
    // default image, so only metadata is removed; all frame data stays byte-identical.
    if (chunks.some((c) => c.type === 'acTL')) return toArrayBuffer(stripped)

    ctx?.progress(0.1, 'Loading PNG optimizer')
    const { loadOxipng } = await import('@/utils/codecs')
    const oxipng = await loadOxipng()
    ctx?.progress(0.25, 'Recompressing image data')
    const level = bytes.length > 8 * 1024 * 1024 ? 2 : 3
    const optimized = oxipng.optimise(stripped, level, false, false)
    ctx?.progress(0.9, 'Rebuilding file')

    let best: Uint8Array = stripped
    const rebuilt = rebuild(chunks, kept, parsePngChunks(optimized))
    if (rebuilt && rebuilt.length < best.length) best = rebuilt

    if (options.mode === 'strong') {
      ctx?.progress(0.6, 'Reducing colours')
      const lossy = await strongPng(bytes, chunks, kept, options, oxipng)
      if (lossy && lossy.length < best.length) best = lossy
    }
    return toArrayBuffer(best)
  },

  async verify(
    original: ArrayBuffer,
    output: ArrayBuffer,
    options: OptimizeOptions = DEFAULT_OPTIONS,
  ) {
    const a = new Uint8Array(original)
    const b = new Uint8Array(output)
    try {
      const ca = parsePngChunks(a)
      const cb = parsePngChunks(b)
      if (!colorChunksPreserved(ca, cb, options)) return false
      if (cb.some((c) => c.type === 'iCCP')) {
        // An RGB profile on a greyscale image (or vice versa) would be ignored by viewers.
        if (isGreyColorType(readIhdr(ca).colorType) !== isGreyColorType(readIhdr(cb).colorType))
          return false
      }
      if (!sameChunks(ca, cb, ANIMATION)) return false
      if (pngPixelsEqual(a, b)) return true
      if (options.mode !== 'strong' || ca.some((c) => c.type === 'acTL')) return false
      const { pngToRgba8, similarEnough } = await import('@/utils/lossy')
      return similarEnough(pngToRgba8(a), pngToRgba8(b))
    } catch {
      return false
    }
  },
}

/**
 * Strong mode: optional downscale, then reduction to a 256-colour palette with dithering
 * (pngquant-style); oxipng then stores it as an 8-bit palette PNG. Typically 60–80 % smaller
 * for screenshots and graphics with gradients.
 */
async function strongPng(
  bytes: Uint8Array,
  chunks: readonly PngChunk[],
  kept: readonly PngChunk[],
  o: OptimizeOptions,
  oxipng: OxipngCodec,
): Promise<Uint8Array | undefined> {
  const { fitWithin, pngToRgba8, quantizeRgba, resizeRgba } = await import('@/utils/lossy')
  const original = pngToRgba8(bytes)
  const size = fitWithin(original.width, original.height, o.maxDimension)
  const img = resizeRgba(original, size.width, size.height)
  const quantized = quantizeRgba(img)
  // Few colours and no resize: the lossless pass already found the best palette encoding.
  if (!quantized && img === original) return undefined
  const reduced = quantized ?? img.data
  const encoded = oxipng.optimiseRaw(reduced, img.width, img.height, 2, false, true)
  // Bit-depth/colour-type dependent chunks (sBIT, bKGD, hIST) no longer apply – drop them.
  const meta = kept.filter((c) => !TYPE_DEPENDENT.has(c.type))
  return rebuild(chunks, meta, parsePngChunks(encoded))
}

/**
 * Builds the final PNG from oxipng's image chunks (IHDR/PLTE/tRNS/IDAT) and the original's
 * kept ancillary chunks, so the metadata policy is enforced by us rather than by oxipng.
 * Returns undefined when the combination would not be valid.
 */
function rebuild(
  original: readonly PngChunk[],
  kept: readonly PngChunk[],
  optimized: readonly PngChunk[],
): Uint8Array | undefined {
  const origHdr = readIhdr(original)
  const newHdr = readIhdr(optimized)
  const formatChanged =
    origHdr.colorType !== newHdr.colorType || origHdr.bitDepth !== newHdr.bitDepth

  const ancillary = kept.filter((c) => !isImageChunk(c.type))
  if (formatChanged && ancillary.some((c) => TYPE_DEPENDENT.has(c.type))) return undefined
  if (
    ancillary.some((c) => c.type === 'iCCP') &&
    isGreyColorType(origHdr.colorType) !== isGreyColorType(newHdr.colorType)
  ) {
    return undefined
  }

  const firstIdat = original.findIndex((c) => c.type === 'IDAT')
  const afterIdat = new Set(original.slice(firstIdat + 1).filter((c) => c.type !== 'IDAT'))
  const pre = ancillary.filter((c) => BEFORE_PLTE.has(c.type))
  const mid = ancillary.filter((c) => !BEFORE_PLTE.has(c.type) && !afterIdat.has(c))
  const post = ancillary.filter((c) => !BEFORE_PLTE.has(c.type) && afterIdat.has(c))

  const pick = (type: string) => optimized.filter((c) => c.type === type)
  return serializePng([
    ...pick('IHDR'),
    ...pre,
    ...pick('PLTE'),
    ...pick('tRNS'),
    ...mid,
    ...pick('IDAT'),
    ...post,
    ...pick('IEND'),
  ])
}

function isImageChunk(type: string): boolean {
  return type === 'IHDR' || type === 'PLTE' || type === 'tRNS' || type === 'IDAT' || type === 'IEND'
}

function colorChunksPreserved(
  a: readonly PngChunk[],
  b: readonly PngChunk[],
  options: OptimizeOptions,
): boolean {
  const ca = a.filter((c) => PNG_COLOR_CHUNKS.has(c.type))
  const cb = b.filter((c) => PNG_COLOR_CHUNKS.has(c.type))
  // Output may never invent or alter colour information…
  if (!cb.every((x) => ca.some((y) => y.type === x.type && bytesEqual(x.data, y.data))))
    return false
  // …and must keep all of it when the user asked to keep colour profiles.
  if (options.keepColorProfile || !options.stripMetadata) return ca.length === cb.length
  return true
}

function sameChunks(
  a: readonly PngChunk[],
  b: readonly PngChunk[],
  types: ReadonlySet<string>,
): boolean {
  const fa = a.filter((c) => types.has(c.type))
  const fb = b.filter((c) => types.has(c.type))
  return (
    fa.length === fb.length &&
    fa.every((c, i) => c.type === fb[i]?.type && bytesEqual(c.data, fb[i].data))
  )
}
