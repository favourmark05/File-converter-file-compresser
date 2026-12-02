import {
  DEFAULT_OPTIONS,
  SkipError,
  type OptimizeContext,
  type OptimizeOptions,
  type Optimizer,
} from '@/types'
import { bytesEqual, concatBytes, toArrayBuffer } from '@/utils/bytes'
import { buildOrientationTiff, readTiffOrientation } from '@/utils/exif'
import {
  M,
  findFrame,
  isAdobe,
  isExif,
  isIcc,
  isJfif,
  isMpf,
  isSof,
  parseJpeg,
  serializeJpeg,
  type JpegItem,
} from '@/utils/jpeg/parse'
import type { RgbaImage } from '@/utils/codecs'
import {
  coefficientsEqual,
  decodeCoefficients,
  isSequentialHuffman,
  optimizeHuffman,
} from '@/utils/jpeg/huffman'

/** Minimum PSNR accepted in the opt-in visually-lossless mode. */
export const VISUALLY_LOSSLESS_MIN_PSNR = 42
/** Qualities tried in order; the first that meets the PSNR bar and is smaller wins. */
const VISUALLY_LOSSLESS_QUALITIES = [90, 95]

/**
 * JPEG:
 *  1. removes non-visual APP/COM segments, embedded thumbnails and trailing data;
 *  2. for sequential (baseline) JPEGs, rebuilds optimal Huffman tables while keeping every
 *     DCT coefficient identical (like `jpegtran -optimize -copy none`).
 * Progressive / arithmetic JPEGs get step 1 only; their image data is copied byte-for-byte.
 */
export const jpegOptimizer: Optimizer = {
  id: 'jpeg',
  verification: 'Every DCT coefficient compared – decoded pixels are identical',

  supports: (mime) => mime === 'image/jpeg',

  async optimize(input: ArrayBuffer, options: OptimizeOptions, ctx?: OptimizeContext) {
    const parsed = parseJpeg(new Uint8Array(input))
    const multiPicture = parsed.items.some((i) => i.kind === 'segment' && isMpf(i.marker, i.data))
    if (multiPicture && options.mode !== 'strong') {
      throw new SkipError(
        `Multi-picture JPEG: ${formatShare(parsed.trailing?.length ?? 0, input.byteLength)}is a second, hidden image (HDR gain map, depth map or large preview). Lossless mode keeps it, so the file can't shrink. Choose “Strong compression” to remove it and recompress the photo.`,
      )
    }
    findFrame(parsed.items) // validates SOF

    ctx?.progress(0.1, 'Removing metadata')
    let items = applyMetadataPolicy(parsed.items, options)
    let trailing = options.stripMetadata ? undefined : parsed.trailing
    if (multiPicture) {
      // Strong mode: the extra images live after the main image; their index (MPF) goes too.
      items = items.filter((i) => !(i.kind === 'segment' && isMpf(i.marker, i.data)))
      trailing = undefined
      ctx?.note?.(
        'This was a multi-picture JPEG: the hidden extra image (HDR gain map, depth map or preview) was removed. The photo itself looks the same on normal screens.',
      )
    }
    let best: Uint8Array = serializeJpeg(items, trailing)

    if (isSequentialHuffman(items)) {
      ctx?.progress(0.3, 'Optimizing Huffman tables')
      try {
        const optimized = serializeJpeg(optimizeHuffman(items), trailing)
        if (optimized.length < best.length) best = optimized
      } catch (err) {
        // Undecodable entropy data: fall back to metadata-only, but a truncated file is an error.
        if (err instanceof Error && /ended unexpectedly/.test(err.message)) throw err
      }
    }

    if (options.mode === 'visually-lossless') {
      ctx?.progress(0.6, 'Re-encoding (visually lossless)')
      const lossy = await visuallyLossless(input, items, best.length)
      if (lossy) best = lossy
    } else if (options.mode === 'strong') {
      ctx?.progress(0.5, `Re-encoding at quality ${options.quality}`)
      const lossy = await strongReencode(input, items, options)
      if (lossy && lossy.length < best.length) best = lossy
    }
    return toArrayBuffer(best)
  },

  async verify(
    original: ArrayBuffer,
    output: ArrayBuffer,
    options: OptimizeOptions = DEFAULT_OPTIONS,
  ) {
    try {
      const a = parseJpeg(new Uint8Array(original))
      const b = parseJpeg(new Uint8Array(output))
      if (!metadataPreserved(a.items, b.items, options)) return false
      if (sameImageData(a.items, b.items)) return true
      if (options.mode === 'visually-lossless')
        return await psnrAtLeast(original, output, VISUALLY_LOSSLESS_MIN_PSNR)
      if (options.mode === 'strong') {
        const { loadMozjpeg } = await import('@/utils/codecs')
        const { similarEnough } = await import('@/utils/lossy')
        const codec = await loadMozjpeg()
        const [x, y] = await Promise.all([codec.decode(original), codec.decode(output)])
        return similarEnough(x, y)
      }
      return false
    } catch {
      return false
    }
  },
}

function formatShare(part: number, total: number): string {
  if (!part || !total) return ''
  const mb = (part / 1024 / 1024).toFixed(1)
  return `${mb} MB (${Math.round((part / total) * 100)}% of the file) `
}

// ─── Metadata ─────────────────────────────────────────────────────────────────

function orientationOf(items: readonly JpegItem[]): number {
  for (const it of items) {
    if (it.kind === 'segment' && isExif(it.marker, it.data))
      return readTiffOrientation(it.data.subarray(6)) ?? 1
  }
  return 1
}

function iccOf(items: readonly JpegItem[]): Uint8Array {
  return concatBytes(
    items.flatMap((it) => (it.kind === 'segment' && isIcc(it.marker, it.data) ? [it.data] : [])),
  )
}

function applyMetadataPolicy(items: readonly JpegItem[], o: OptimizeOptions): JpegItem[] {
  if (!o.stripMetadata) return [...items]
  const out: JpegItem[] = []
  for (const it of items) {
    if (it.kind !== 'segment') {
      out.push(it)
      continue
    }
    const { marker, data } = it
    const isApp = marker >= 0xe0 && marker <= 0xef
    if (!isApp && marker !== M.COM) {
      out.push(it)
      continue
    }
    if (isJfif(marker, data)) {
      // Keep JFIF (colour-space hint) but drop its embedded thumbnail.
      const hasThumb = (data[12] ?? 0) * (data[13] ?? 0) > 0
      out.push(
        hasThumb
          ? { ...it, data: concatBytes([data.subarray(0, 12), new Uint8Array([0, 0])]) }
          : it,
      )
    } else if (isAdobe(marker, data)) {
      out.push(it) // colour transform flag – affects decoding
    } else if (isIcc(marker, data)) {
      if (o.keepColorProfile) out.push(it)
    } else if (isExif(marker, data) && o.keepOrientation) {
      const orientation = readTiffOrientation(data.subarray(6)) ?? 1
      if (orientation !== 1) {
        const exif = concatBytes([
          new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0]),
          buildOrientationTiff(orientation),
        ])
        out.push({ kind: 'segment', marker: M.APP1, data: exif })
      }
    }
    // Everything else – EXIF, XMP, Photoshop IRB, comments, vendor APPn – is non-visual.
  }
  return out
}

function metadataPreserved(
  a: readonly JpegItem[],
  b: readonly JpegItem[],
  o: OptimizeOptions,
): boolean {
  const iccA = iccOf(a)
  const iccB = iccOf(b)
  if (iccB.length > 0 && !bytesEqual(iccA, iccB)) return false
  if ((o.keepColorProfile || !o.stripMetadata) && !bytesEqual(iccA, iccB)) return false
  if ((o.keepOrientation || !o.stripMetadata) && orientationOf(a) !== orientationOf(b)) return false
  return true
}

// ─── Image data equivalence ───────────────────────────────────────────────────

/** Segments that define how coefficients become pixels, in order. Must match exactly. */
function decodingStructure(items: readonly JpegItem[]): Uint8Array[] {
  const out: Uint8Array[] = []
  for (const it of items) {
    if (it.kind === 'scan') out.push(concatBytes([new Uint8Array([M.SOS]), it.header]))
    else if (
      it.kind === 'segment' &&
      (it.marker === M.DQT ||
        it.marker === M.DRI ||
        it.marker === M.DNL ||
        isSof(it.marker) ||
        isAdobe(it.marker, it.data))
    ) {
      out.push(concatBytes([new Uint8Array([it.marker]), it.data]))
    }
  }
  return out
}

function entropyLayer(items: readonly JpegItem[]): Uint8Array[] {
  return items.flatMap((it) =>
    it.kind === 'scan'
      ? [it.entropy]
      : it.kind === 'segment' && (it.marker === M.DHT || it.marker === M.DAC)
        ? [it.data]
        : [],
  )
}

function sameList(a: readonly Uint8Array[], b: readonly Uint8Array[]): boolean {
  return a.length === b.length && a.every((x, i) => bytesEqual(x, b[i]!))
}

/**
 * True when both files decode to identical pixels: same quantization/frame/scan structure, and
 * either byte-identical entropy data or (for re-encoded sequential JPEGs) identical coefficients.
 */
function sameImageData(a: readonly JpegItem[], b: readonly JpegItem[]): boolean {
  if (!sameList(decodingStructure(a), decodingStructure(b))) return false
  if (sameList(entropyLayer(a), entropyLayer(b))) return true
  if (!isSequentialHuffman(a) || !isSequentialHuffman(b)) return false
  return coefficientsEqual(decodeCoefficients(a), decodeCoefficients(b))
}

// ─── Opt-in visually-lossless mode ────────────────────────────────────────────

async function visuallyLossless(
  input: ArrayBuffer,
  keptItems: readonly JpegItem[],
  sizeToBeat: number,
): Promise<Uint8Array | undefined> {
  const frame = findFrame(keptItems)
  if (frame.components.length !== 3 && frame.components.length !== 1) return undefined // CMYK etc.
  const { loadMozjpeg } = await import('@/utils/codecs')
  const codec = await loadMozjpeg()
  const image = await codec.decode(input)
  // Carry over the metadata the user chose to keep (ICC profile, orientation).
  const kept = keptItems.filter(
    (it) => it.kind === 'segment' && (isIcc(it.marker, it.data) || isExif(it.marker, it.data)),
  )
  for (const quality of VISUALLY_LOSSLESS_QUALITIES) {
    const encoded = await codec.encode(image, quality)
    if (encoded.byteLength >= sizeToBeat) return undefined // higher qualities only get bigger
    if (psnr(image, await codec.decode(encoded)) < VISUALLY_LOSSLESS_MIN_PSNR) continue
    const fresh = parseJpeg(new Uint8Array(encoded)).items
    const jfifEnd = fresh.findIndex((it) => !(it.kind === 'segment' && isJfif(it.marker, it.data)))
    const result = serializeJpeg([...fresh.slice(0, jfifEnd), ...kept, ...fresh.slice(jfifEnd)])
    return result.length < sizeToBeat ? result : undefined
  }
  return undefined
}

// ─── Opt-in strong (lossy) mode ───────────────────────────────────────────────

/** Segments carried into a re-encoded JPEG: the ICC profile and orientation the user kept. */
function withKeptMetadata(encoded: ArrayBuffer, keptItems: readonly JpegItem[]): Uint8Array {
  const kept = keptItems.filter(
    (it) => it.kind === 'segment' && (isIcc(it.marker, it.data) || isExif(it.marker, it.data)),
  )
  const fresh = parseJpeg(new Uint8Array(encoded)).items
  const jfifEnd = fresh.findIndex((it) => !(it.kind === 'segment' && isJfif(it.marker, it.data)))
  return serializeJpeg([...fresh.slice(0, jfifEnd), ...kept, ...fresh.slice(jfifEnd)])
}

/**
 * Re-encodes at the chosen quality with standard 4:2:0 chroma, optionally downscaling.
 * Pixels stay in stored orientation; the orientation tag (if kept) still applies to them.
 */
async function strongReencode(
  input: ArrayBuffer,
  keptItems: readonly JpegItem[],
  o: OptimizeOptions,
): Promise<Uint8Array | undefined> {
  const frame = findFrame(keptItems)
  if (frame.components.length !== 3 && frame.components.length !== 1) return undefined // CMYK etc.
  const [{ loadMozjpeg }, { fitWithin, resizeRgba }] = await Promise.all([
    import('@/utils/codecs'),
    import('@/utils/lossy'),
  ])
  const codec = await loadMozjpeg()
  let image = await codec.decode(input)
  const size = fitWithin(image.width, image.height, o.maxDimension)
  image = resizeRgba(image, size.width, size.height)
  const encoded = await codec.encode(image, o.quality, {
    chroma: '420',
    grayscale: frame.components.length === 1,
  })
  return withKeptMetadata(encoded, keptItems)
}

function psnr(x: RgbaImage, y: RgbaImage): number {
  if (x.width !== y.width || x.height !== y.height) return 0
  let se = 0
  let n = 0
  for (let i = 0; i < x.data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const d = (x.data[i + c] ?? 0) - (y.data[i + c] ?? 0)
      se += d * d
      n++
    }
  }
  return se === 0 ? Infinity : 10 * Math.log10((255 * 255) / (se / n))
}

async function psnrAtLeast(a: ArrayBuffer, b: ArrayBuffer, minDb: number): Promise<boolean> {
  const { loadMozjpeg } = await import('@/utils/codecs')
  const codec = await loadMozjpeg()
  const [x, y] = await Promise.all([codec.decode(a), codec.decode(b)])
  return psnr(x, y) >= minDb
}
