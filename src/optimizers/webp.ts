import {
  DEFAULT_OPTIONS,
  type OptimizeContext,
  type OptimizeOptions,
  type Optimizer,
} from '@/types'
import { bytesEqual, toArrayBuffer } from '@/utils/bytes'
import { buildOrientationTiff } from '@/utils/exif'
import {
  IMAGE_FOURCCS,
  VP8X_FLAGS,
  imageChunksEqual,
  isAnimated,
  parseWebp,
  serializeWebp,
  webpExifOrientation,
  type RiffChunk,
} from '@/utils/webp'

/**
 * WebP:
 *  - removes EXIF/XMP/unknown chunks (keeping ICC and orientation per settings), and drops the
 *    extended header when it is no longer needed;
 *  - re-encodes *lossless* (VP8L) still images with libwebp at maximum effort, keeping exact
 *    RGB values even under transparent pixels.
 * Lossy (VP8) image data is never re-encoded – only its metadata is removed.
 */
export const webpOptimizer: Optimizer = {
  id: 'webp',
  verification:
    'Lossless images decoded and every RGBA pixel compared; lossy image data compared byte-for-byte',

  supports: (mime) => mime === 'image/webp',

  async optimize(input: ArrayBuffer, options: OptimizeOptions, ctx?: OptimizeContext) {
    const chunks = parseWebp(new Uint8Array(input))
    const meta = keptMetadata(chunks, options)
    const image = chunks.filter((c) => IMAGE_FOURCCS.has(c.fourcc))
    let best = assemble(chunks, image, meta)

    const vp8l = image.length === 1 && image[0]!.fourcc === 'VP8L' ? image[0] : undefined
    if (vp8l && !isAnimated(chunks)) {
      ctx?.progress(0.1, 'Loading WebP encoder')
      const { loadWebp } = await import('@/utils/codecs')
      const codec = await loadWebp()
      ctx?.progress(0.2, 'Re-encoding losslessly')
      const pixels = await codec.decode(input)
      const encoded = parseWebp(new Uint8Array(await codec.encodeLossless(pixels, 6)))
      const newImage = encoded.filter((c) => c.fourcc === 'VP8L')
      if (newImage.length === 1) {
        const candidate = assemble(chunks, newImage, meta)
        if (candidate.length < best.length) best = candidate
      }
    }
    if (options.mode === 'strong' && !isAnimated(chunks)) {
      ctx?.progress(0.5, `Re-encoding at quality ${options.quality}`)
      const [{ loadWebp }, { fitWithin, resizeRgba }] = await Promise.all([
        import('@/utils/codecs'),
        import('@/utils/lossy'),
      ])
      const codec = await loadWebp()
      let pixels = await codec.decode(input)
      const size = fitWithin(pixels.width, pixels.height, options.maxDimension)
      pixels = resizeRgba(pixels, size.width, size.height)
      const encoded = parseWebp(new Uint8Array(await codec.encodeLossy(pixels, options.quality)))
      const newImage = encoded.filter((c) => IMAGE_FOURCCS.has(c.fourcc))
      // Drop the old VP8X so the canvas size is rebuilt from the (possibly smaller) bitstream.
      const candidate = assemble(
        chunks.filter((c) => c.fourcc !== 'VP8X'),
        newImage,
        meta,
      )
      if (candidate.length < best.length) best = candidate
    }
    return toArrayBuffer(best)
  },

  async verify(
    original: ArrayBuffer,
    output: ArrayBuffer,
    options: OptimizeOptions = DEFAULT_OPTIONS,
  ) {
    try {
      const a = parseWebp(new Uint8Array(original))
      const b = parseWebp(new Uint8Array(output))
      const iccA = a.find((c) => c.fourcc === 'ICCP')?.data
      const iccB = b.find((c) => c.fourcc === 'ICCP')?.data
      if (iccB && !(iccA && bytesEqual(iccA, iccB))) return false
      if ((options.keepColorProfile || !options.stripMetadata) && !!iccA !== !!iccB) return false
      if (
        (options.keepOrientation || !options.stripMetadata) &&
        webpExifOrientation(a) !== webpExifOrientation(b)
      )
        return false
      if (imageChunksEqual(a, b)) return true
      if (isAnimated(a) || isAnimated(b)) return false
      const { loadWebp } = await import('@/utils/codecs')
      const codec = await loadWebp()
      const [x, y] = await Promise.all([codec.decode(original), codec.decode(output)])
      if (options.mode === 'strong') {
        const { similarEnough } = await import('@/utils/lossy')
        return similarEnough(x, y)
      }
      if (x.width !== y.width || x.height !== y.height || x.data.length !== y.data.length)
        return false
      for (let i = 0; i < x.data.length; i++) if (x.data[i] !== y.data[i]) return false
      return true
    } catch {
      return false
    }
  },
}

interface Metadata {
  icc?: RiffChunk
  exif?: RiffChunk
  xmp?: RiffChunk
  unknown: RiffChunk[]
}

function keptMetadata(chunks: readonly RiffChunk[], o: OptimizeOptions): Metadata {
  const find = (f: string) => chunks.find((c) => c.fourcc === f)
  const unknown = chunks.filter(
    (c) => !IMAGE_FOURCCS.has(c.fourcc) && !['VP8X', 'ICCP', 'EXIF', 'XMP '].includes(c.fourcc),
  )
  if (!o.stripMetadata) return { icc: find('ICCP'), exif: find('EXIF'), xmp: find('XMP '), unknown }
  const orientation = webpExifOrientation(chunks)
  return {
    icc: o.keepColorProfile ? find('ICCP') : undefined,
    exif:
      o.keepOrientation && orientation !== 1
        ? { fourcc: 'EXIF', data: buildOrientationTiff(orientation) }
        : undefined,
    unknown: [],
  }
}

function assemble(
  original: readonly RiffChunk[],
  image: readonly RiffChunk[],
  meta: Metadata,
): Uint8Array<ArrayBuffer> {
  const oldX = original.find((c) => c.fourcc === 'VP8X')
  const needsExtended =
    !!(meta.icc || meta.exif || meta.xmp || meta.unknown.length) || image.length > 1
  if (!needsExtended) return serializeWebp(image) // simple format: just VP8 or VP8L

  const x = new Uint8Array(10)
  if (oldX && oldX.data.length >= 10) {
    x.set(oldX.data.subarray(0, 10))
  } else {
    // Build VP8X canvas size from the bitstream header.
    const { width, height, alpha } = bitstreamInfo(image)
    x[0] = alpha ? VP8X_FLAGS.ALPHA : 0
    x[4] = (width - 1) & 0xff
    x[5] = ((width - 1) >> 8) & 0xff
    x[6] = ((width - 1) >> 16) & 0xff
    x[7] = (height - 1) & 0xff
    x[8] = ((height - 1) >> 8) & 0xff
    x[9] = ((height - 1) >> 16) & 0xff
  }
  let flags = (x[0] ?? 0) & (VP8X_FLAGS.ALPHA | VP8X_FLAGS.ANIM)
  if (meta.icc) flags |= VP8X_FLAGS.ICC
  if (meta.exif) flags |= VP8X_FLAGS.EXIF
  if (meta.xmp) flags |= VP8X_FLAGS.XMP
  x[0] = flags
  return serializeWebp([
    { fourcc: 'VP8X', data: x },
    ...(meta.icc ? [meta.icc] : []),
    ...image,
    ...(meta.exif ? [meta.exif] : []),
    ...(meta.xmp ? [meta.xmp] : []),
    ...meta.unknown,
  ])
}

function bitstreamInfo(image: readonly RiffChunk[]): {
  width: number
  height: number
  alpha: boolean
} {
  const vp8l = image.find((c) => c.fourcc === 'VP8L')
  if (vp8l) {
    const d = vp8l.data
    const bits = (d[1] ?? 0) | ((d[2] ?? 0) << 8) | ((d[3] ?? 0) << 16) | ((d[4] ?? 0) << 24)
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >>> 14) & 0x3fff) + 1,
      alpha: ((bits >>> 28) & 1) === 1,
    }
  }
  const vp8 = image.find((c) => c.fourcc === 'VP8 ')
  const d = vp8?.data ?? new Uint8Array(10)
  return {
    width: ((d[6] ?? 0) | ((d[7] ?? 0) << 8)) & 0x3fff,
    height: ((d[8] ?? 0) | ((d[9] ?? 0) << 8)) & 0x3fff,
    alpha: image.some((c) => c.fourcc === 'ALPH'),
  }
}
