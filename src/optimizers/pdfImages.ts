/**
 * Strong (lossy) mode for PDFs: re-encodes embedded raster images as JPEG at the chosen quality
 * and downsamples images whose resolution exceeds what any page of the document could show at
 * `pdfImageDpi`. Text, vector graphics and fonts are untouched.
 *
 * Only images we can decode exactly are touched: 8-bit DeviceGray / DeviceRGB / ICCBased (1 or 3
 * components) / Indexed images stored as FlateDecode (with or without PNG predictors) or DCTDecode.
 * CMYK, 16-bit, JPEG 2000, JBIG2/CCITT, colour-key masked and /Decode-remapped images are kept.
 */
import type * as PdfLib from 'pdf-lib'
import type { OptimizeOptions } from '@/types'
import type { RgbaImage } from '@/utils/codecs'
import { filtersOf, strictInflate, type PdfLibModule } from '@/utils/pdf'
import { findFrame, parseJpeg } from '@/utils/jpeg/parse'

/** Images smaller than this (in stored bytes) are not worth touching. */
const MIN_BYTES = 8 * 1024
/** A replacement must save at least this fraction to be used. */
const MIN_GAIN = 0.1

interface Space {
  /** Components of the decoded (base) colour. */
  comps: 1 | 3
  /** The colour space to write on the new image (the base space for Indexed images). */
  object: PdfLib.PDFObject
  /** Indexed palette expanded to base components, if any. */
  palette?: Uint8Array
}

export interface ImagePassResult {
  replaced: number
  savedBytes: number
}

export async function recompressPdfImages(
  lib: PdfLibModule,
  doc: PdfLib.PDFDocument,
  o: OptimizeOptions,
  progress: (p: number) => void = () => {},
): Promise<ImagePassResult> {
  const context = doc.context
  const N = (n: string) => lib.PDFName.of(n)
  const [{ loadMozjpeg }, { fitWithin, resizeRgba, isGrayscale }] = await Promise.all([
    import('@/utils/codecs'),
    import('@/utils/lossy'),
  ])
  const codec = await loadMozjpeg()

  // Largest page side in inches: no image can usefully have more pixels than that × DPI.
  let pageInches = 0
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize()
    pageInches = Math.max(pageInches, Math.abs(width) / 72, Math.abs(height) / 72)
  }
  const maxSide = Math.max(256, Math.round((pageInches || 11.7) * o.pdfImageDpi))

  const candidates = context
    .enumerateIndirectObjects()
    .filter(([, obj]) => obj instanceof lib.PDFRawStream && isImage(obj.dict))
  const result: ImagePassResult = { replaced: 0, savedBytes: 0 }

  for (const [i, [ref, obj]] of candidates.entries()) {
    progress(i / candidates.length)
    const stream = obj as PdfLib.PDFRawStream
    if (stream.contents.length < MIN_BYTES) continue
    try {
      const decoded = await decodeImage(stream)
      if (!decoded) continue
      const { image, space } = decoded
      const size = fitWithin(image.width, image.height, maxSide)
      const scaled = resizeRgba(image, size.width, size.height)
      const gray = space.comps === 1 || isGrayscale(scaled)
      const jpeg = new Uint8Array(
        await codec.encode(scaled, o.quality, { chroma: '420', grayscale: gray }),
      )
      if (jpeg.length > stream.contents.length * (1 - MIN_GAIN)) continue

      const dict = stream.dict.clone(context)
      for (const k of [
        'Filter',
        'DecodeParms',
        'Length',
        'Width',
        'Height',
        'ColorSpace',
        'BitsPerComponent',
      ])
        dict.delete(N(k))
      dict.set(N('Filter'), N('DCTDecode'))
      dict.set(N('Width'), lib.PDFNumber.of(scaled.width))
      dict.set(N('Height'), lib.PDFNumber.of(scaled.height))
      dict.set(N('BitsPerComponent'), lib.PDFNumber.of(8))
      // An ICC profile stays valid only if the component count is unchanged.
      dict.set(N('ColorSpace'), gray && space.comps === 3 ? N('DeviceGray') : space.object)
      context.assign(ref, lib.PDFRawStream.of(dict, jpeg))
      result.replaced++
      result.savedBytes += stream.contents.length - jpeg.length
    } catch {
      // Anything unexpected: leave this image exactly as it was.
    }
  }
  progress(1)
  return result

  function isImage(dict: PdfLib.PDFDict): boolean {
    const sub = dict.lookup(N('Subtype'))
    return sub instanceof lib.PDFName && sub.asString() === '/Image'
  }

  function num(dict: PdfLib.PDFDict, key: string): number | undefined {
    const v = dict.lookup(N(key))
    return v instanceof lib.PDFNumber ? v.asNumber() : undefined
  }

  function resolveSpace(cs: PdfLib.PDFObject | undefined, allowIndexed = true): Space | undefined {
    if (cs instanceof lib.PDFRef) cs = context.lookup(cs)
    if (cs instanceof lib.PDFName) {
      const n = cs.asString()
      if (n === '/DeviceRGB' || n === '/RGB') return { comps: 3, object: N('DeviceRGB') }
      if (n === '/DeviceGray' || n === '/G') return { comps: 1, object: N('DeviceGray') }
      return undefined
    }
    if (!(cs instanceof lib.PDFArray) || cs.size() < 2) return undefined
    const kind = cs.lookup(0)
    if (!(kind instanceof lib.PDFName)) return undefined
    if (kind.asString() === '/ICCBased') {
      const profile = cs.lookup(1)
      if (!(profile instanceof lib.PDFStream)) return undefined
      const n = profile.dict.lookup(N('N'))
      const comps = n instanceof lib.PDFNumber ? n.asNumber() : 0
      return comps === 1 || comps === 3 ? { comps, object: cs } : undefined
    }
    if (
      (kind.asString() === '/Indexed' || kind.asString() === '/I') &&
      allowIndexed &&
      cs.size() === 4
    ) {
      const base = resolveSpace(cs.get(1), false)
      const lookup = cs.lookup(2)
      if (!base) return undefined
      let table: Uint8Array | undefined
      if (lookup instanceof lib.PDFString || lookup instanceof lib.PDFHexString)
        table = lookup.asBytes()
      else if (lookup instanceof lib.PDFRawStream) {
        const f = filtersOf(lib, lookup.dict)
        if (f?.length === 0) table = lookup.contents
        else if (f?.length === 1 && f[0] === '/FlateDecode') table = strictInflate(lookup.contents)
      }
      if (!table) return undefined
      return { comps: base.comps, object: base.object, palette: table }
    }
    return undefined
  }

  async function decodeImage(
    stream: PdfLib.PDFRawStream,
  ): Promise<{ image: RgbaImage; space: Space } | undefined> {
    const d = stream.dict
    if (d.lookup(N('ImageMask')) instanceof lib.PDFBool) {
      if ((d.lookup(N('ImageMask')) as PdfLib.PDFBool).asBoolean()) return undefined
    }
    if (d.has(N('Decode'))) return undefined
    if (d.lookup(N('Mask')) instanceof lib.PDFArray) return undefined // colour-key masking
    const width = num(d, 'Width')
    const height = num(d, 'Height')
    if (!width || !height || num(d, 'BitsPerComponent') !== 8) return undefined
    const space = resolveSpace(d.get(N('ColorSpace')))
    if (!space) return undefined
    const filters = filtersOf(lib, d)
    if (!filters || filters.length !== 1) return undefined

    if (filters[0] === '/DCTDecode') {
      if (space.palette || d.has(N('DecodeParms'))) return undefined
      const frame = findFrame(parseJpeg(stream.contents).items)
      if (frame.components.length !== space.comps) return undefined
      const buf = stream.contents.slice().buffer
      const image = await codec.decode(buf)
      if (image.width !== width || image.height !== height) return undefined
      return { image, space }
    }

    if (filters[0] !== '/FlateDecode') return undefined
    let raw = strictInflate(stream.contents)
    if (!raw) return undefined
    const bpp = space.palette ? 1 : space.comps
    const parms = d.lookup(N('DecodeParms'))
    if (parms instanceof lib.PDFDict) {
      const predictor = num(parms, 'Predictor') ?? 1
      const colors = num(parms, 'Colors') ?? 1
      const bits = num(parms, 'BitsPerComponent') ?? 8
      const columns = num(parms, 'Columns') ?? 1
      if (predictor >= 10) {
        if (colors !== bpp || bits !== 8 || columns !== width) return undefined
        raw = unpredictPng(raw, width * bpp, height, bpp)
        if (!raw) return undefined
      } else if (predictor !== 1) return undefined
    } else if (parms !== undefined) return undefined
    if (raw.length < width * height * bpp) return undefined

    const data = new Uint8ClampedArray(width * height * 4)
    const pal = space.palette
    for (let p = 0; p < width * height; p++) {
      const o = p * 4
      if (pal) {
        const at = raw[p]! * space.comps
        if (space.comps === 3) {
          data[o] = pal[at] ?? 0
          data[o + 1] = pal[at + 1] ?? 0
          data[o + 2] = pal[at + 2] ?? 0
        } else data[o] = data[o + 1] = data[o + 2] = pal[at] ?? 0
      } else if (space.comps === 3) {
        data[o] = raw[p * 3]!
        data[o + 1] = raw[p * 3 + 1]!
        data[o + 2] = raw[p * 3 + 2]!
      } else data[o] = data[o + 1] = data[o + 2] = raw[p]!
      data[o + 3] = 255
    }
    return { image: { width, height, data }, space }
  }
}

/** Reverses PNG row predictors (PDF Predictor ≥ 10). */
export function unpredictPng(
  src: Uint8Array,
  rowBytes: number,
  rows: number,
  bpp: number,
): Uint8Array | undefined {
  if (src.length < (rowBytes + 1) * rows) return undefined
  const out = new Uint8Array(rowBytes * rows)
  for (let y = 0; y < rows; y++) {
    const type = src[y * (rowBytes + 1)]!
    const s = y * (rowBytes + 1) + 1
    const o = y * rowBytes
    for (let x = 0; x < rowBytes; x++) {
      const a = x >= bpp ? out[o + x - bpp]! : 0
      const b = y > 0 ? out[o - rowBytes + x]! : 0
      const c = x >= bpp && y > 0 ? out[o - rowBytes + x - bpp]! : 0
      let v = src[s + x]!
      switch (type) {
        case 0:
          break
        case 1:
          v += a
          break
        case 2:
          v += b
          break
        case 3:
          v += (a + b) >> 1
          break
        case 4: {
          const p = a + b - c
          const pa = Math.abs(p - a)
          const pb = Math.abs(p - b)
          const pc = Math.abs(p - c)
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
          break
        }
        default:
          return undefined
      }
      out[o + x] = v & 0xff
    }
  }
  return out
}
