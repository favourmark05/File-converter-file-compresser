import { SkipError, type OptimizeContext, type OptimizeOptions, type Optimizer } from '@/types'
import { bytesEqual, toArrayBuffer } from '@/utils/bytes'
import { decodedContent, deflate, filtersOf, strictInflate, type PdfLibModule } from '@/utils/pdf'
import type * as PdfLib from 'pdf-lib'
import { findFrame, parseJpeg } from '@/utils/jpeg/parse'

/** Streams smaller than this are not worth recompressing. */
const MIN_STREAM = 64

/**
 * PDF (lossless):
 *  - removes objects that nothing references (left over from edits / incremental saves);
 *  - recompresses Flate streams at maximum effort and compresses uncompressed streams;
 *  - packs objects into compressed object streams with a compact cross-reference stream.
 * Images are never downsampled or re-encoded; text, vector content and fonts stay identical.
 */
export const pdfOptimizer: Optimizer = {
  id: 'pdf',
  verification:
    'Full object graph compared from the document root: every object and decoded stream identical',

  supports: (mime) => mime === 'application/pdf',

  async optimize(input: ArrayBuffer, options: OptimizeOptions, ctx?: OptimizeContext) {
    const bytes = new Uint8Array(input)
    if (containsAscii(bytes, '/ByteRange')) {
      throw new SkipError(
        'Digitally signed PDF: rewriting it would invalidate the signature, so it is left untouched.',
      )
    }
    ctx?.progress(0.05, 'Loading PDF engine')
    const lib = await import('pdf-lib')
    ctx?.progress(0.15, 'Parsing document')
    const doc = await load(lib, bytes)
    const context = doc.context
    if (hasSignature(lib, context)) {
      throw new SkipError(
        'Digitally signed PDF: rewriting it would invalidate the signature, so it is left untouched.',
      )
    }

    if (options.mode === 'strong') {
      ctx?.progress(0.2, 'Compressing images')
      const { recompressPdfImages } = await import('./pdfImages')
      await recompressPdfImages(lib, doc, options, (p) =>
        ctx?.progress(0.2 + p * 0.1, 'Compressing images'),
      )
    }

    ctx?.progress(0.3, 'Removing unused objects')
    const reachable = reachableRefs(lib, context)
    for (const [ref] of context.enumerateIndirectObjects()) {
      if (!reachable.has(ref.tag)) context.delete(ref)
    }

    ctx?.progress(0.4, 'Recompressing streams')
    const objects = context.enumerateIndirectObjects()
    let i = 0
    for (const [ref, obj] of objects) {
      i++
      if (i % 50 === 0) ctx?.progress(0.4 + 0.4 * (i / objects.length), 'Recompressing streams')
      if (!(obj instanceof lib.PDFRawStream) || obj.contents.length < MIN_STREAM) continue
      const recompressed = recompress(lib, obj)
      if (recompressed) context.assign(ref, recompressed)
    }

    ctx?.progress(0.85, 'Writing optimized PDF')
    const out = await doc.save({
      useObjectStreams: true,
      addDefaultPage: false,
      updateFieldAppearances: false,
    })
    return toArrayBuffer(out)
  },

  async verify(original: ArrayBuffer, output: ArrayBuffer, options?: OptimizeOptions) {
    try {
      const lib = await import('pdf-lib')
      const [a, b] = await Promise.all([
        load(lib, new Uint8Array(original)),
        load(lib, new Uint8Array(output)),
      ])
      if (a.getPageCount() !== b.getPageCount()) return false
      const ta = a.context.trailerInfo
      const tb = b.context.trailerInfo
      return graphsEqual(
        lib,
        a.context,
        b.context,
        [
          [ta.Root, tb.Root],
          [ta.Info, tb.Info],
        ],
        options?.mode === 'strong',
      )
    } catch {
      return false
    }
  },
}

async function load(lib: PdfLibModule, bytes: Uint8Array): Promise<PdfLib.PDFDocument> {
  let doc: PdfLib.PDFDocument
  try {
    doc = await lib.PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true })
  } catch (err) {
    if (err instanceof Error && /encrypt/i.test(err.message)) {
      throw new SkipError(
        'Encrypted PDF: it cannot be optimized without the password, so it is left untouched.',
      )
    }
    throw err
  }
  // pdf-lib is lenient: make sure there is an actual document behind the header.
  if (!(doc.context.lookup(doc.context.trailerInfo.Root) instanceof lib.PDFDict)) {
    throw new Error('corrupt PDF: no document catalog found')
  }
  return doc
}

function containsAscii(haystack: Uint8Array, needle: string): boolean {
  const n = Array.from(needle, (c) => c.charCodeAt(0))
  const first = n[0]
  outer: for (
    let i = haystack.indexOf(first ?? 0);
    i !== -1 && i <= haystack.length - n.length;
    i = haystack.indexOf(first ?? 0, i + 1)
  ) {
    for (let j = 1; j < n.length; j++) if (haystack[i + j] !== n[j]) continue outer
    return true
  }
  return false
}

/** True if any dictionary (top-level or nested) carries a signature /ByteRange. */
function hasSignature(lib: PdfLibModule, context: PdfLib.PDFContext): boolean {
  const byteRange = lib.PDFName.of('ByteRange')
  const stack: PdfLib.PDFObject[] = context.enumerateIndirectObjects().map(([, o]) => o)
  while (stack.length) {
    const obj = stack.pop()!
    if (obj instanceof lib.PDFDict) {
      if (obj.has(byteRange)) return true
      for (const [, v] of obj.entries()) if (!(v instanceof lib.PDFRef)) stack.push(v)
    } else if (obj instanceof lib.PDFArray) {
      for (const v of obj.asArray()) if (!(v instanceof lib.PDFRef)) stack.push(v)
    }
  }
  return false
}

function reachableRefs(lib: PdfLibModule, context: PdfLib.PDFContext): Set<string> {
  const seen = new Set<string>()
  const stack: PdfLib.PDFObject[] = []
  const t = context.trailerInfo
  for (const o of [t.Root, t.Info, t.Encrypt, t.ID]) if (o) stack.push(o)
  while (stack.length) {
    const obj = stack.pop()!
    if (obj instanceof lib.PDFRef) {
      if (seen.has(obj.tag)) continue
      seen.add(obj.tag)
      const target = context.lookup(obj)
      if (target) stack.push(target)
    } else if (obj instanceof lib.PDFDict) {
      for (const [, v] of obj.entries()) stack.push(v)
    } else if (obj instanceof lib.PDFArray) {
      stack.push(...obj.asArray())
    } else if (obj instanceof lib.PDFStream) {
      stack.push(obj.dict)
    }
  }
  return seen
}

function recompress(
  lib: PdfLibModule,
  stream: PdfLib.PDFRawStream,
): PdfLib.PDFRawStream | undefined {
  const dict = stream.dict
  const type = dict.lookup(lib.PDFName.of('Type'))
  // XMP metadata is often expected uncompressed (PDF/A); leave it alone.
  if (type instanceof lib.PDFName && type.asString() === '/Metadata') return undefined
  const filters = filtersOf(lib, dict)
  if (!filters) return undefined

  if (filters.length === 1 && filters[0] === '/FlateDecode') {
    const raw = strictInflate(stream.contents)
    if (!raw) return undefined
    const packed = deflate(raw)
    if (packed.length >= stream.contents.length) return undefined
    return lib.PDFRawStream.of(dict.clone(), packed)
  }
  if (filters.length === 0 && !dict.has(lib.PDFName.of('DecodeParms'))) {
    const packed = deflate(stream.contents)
    if (packed.length + 20 >= stream.contents.length) return undefined
    const d = dict.clone()
    d.set(lib.PDFName.of('Filter'), lib.PDFName.of('FlateDecode'))
    return lib.PDFRawStream.of(d, packed)
  }
  return undefined
}

const IGNORED_STREAM_KEYS = new Set(['/Length', '/Filter'])
/** Keys a strong-mode image replacement may change. */
const RECOMPRESSED_IMAGE_KEYS = new Set([
  ...IGNORED_STREAM_KEYS,
  '/DecodeParms',
  '/Width',
  '/Height',
  '/ColorSpace',
  '/BitsPerComponent',
])

/**
 * True when `y` is a valid JPEG re-encoding of image `x`: same aspect ratio, not larger in
 * pixels, and a structurally valid baseline/progressive JPEG with 1 or 3 components.
 */
function isRecompressedImage(
  lib: PdfLibModule,
  x: PdfLib.PDFRawStream,
  y: PdfLib.PDFRawStream,
): boolean {
  const name = (d: PdfLib.PDFDict, k: string) => {
    const v = d.lookup(lib.PDFName.of(k))
    return v instanceof lib.PDFName ? v.asString() : undefined
  }
  const num = (d: PdfLib.PDFDict, k: string) => {
    const v = d.lookup(lib.PDFName.of(k))
    return v instanceof lib.PDFNumber ? v.asNumber() : 0
  }
  if (name(x.dict, 'Subtype') !== '/Image' || name(y.dict, 'Subtype') !== '/Image') return false
  if ((filtersOf(lib, y.dict) ?? []).join() !== '/DCTDecode') return false
  if (bytesEqual(x.contents, y.contents)) return false
  const [xw, xh, yw, yh] = [
    num(x.dict, 'Width'),
    num(x.dict, 'Height'),
    num(y.dict, 'Width'),
    num(y.dict, 'Height'),
  ]
  if (!xw || !xh || !yw || !yh || yw > xw || yh > xh) return false
  if (Math.abs(yw - (yh * xw) / xh) > 1.5 && Math.abs(yh - (yw * xh) / xw) > 1.5) return false
  try {
    const frame = findFrame(parseJpeg(y.contents).items)
    return frame.width === yw && frame.height === yh && [1, 3].includes(frame.components.length)
  } catch {
    return false
  }
}

/**
 * Compares two object graphs in lock-step (iteratively, so long chains cannot overflow the stack).
 * References are matched structurally; a reference in A must always correspond to the same one in B.
 */
function graphsEqual(
  lib: PdfLibModule,
  ca: PdfLib.PDFContext,
  cb: PdfLib.PDFContext,
  roots: [PdfLib.PDFObject | undefined, PdfLib.PDFObject | undefined][],
  allowRecompressedImages = false,
): boolean {
  const mapping = new Map<string, string>()
  const stack = [...roots]
  while (stack.length) {
    const [x, y] = stack.pop()!
    if (x === undefined || y === undefined) {
      if (x !== y) return false
      continue
    }
    if (x instanceof lib.PDFRef || y instanceof lib.PDFRef) {
      if (!(x instanceof lib.PDFRef && y instanceof lib.PDFRef)) {
        // A direct object may legitimately be compared with an indirect one.
        stack.push([
          x instanceof lib.PDFRef ? ca.lookup(x) : x,
          y instanceof lib.PDFRef ? cb.lookup(y) : y,
        ])
        continue
      }
      const prev = mapping.get(x.tag)
      if (prev !== undefined) {
        if (prev !== y.tag) return false
        continue
      }
      mapping.set(x.tag, y.tag)
      stack.push([ca.lookup(x), cb.lookup(y)])
      continue
    }
    if (
      x.constructor !== y.constructor &&
      !(x instanceof lib.PDFStream && y instanceof lib.PDFStream)
    ) {
      // PDFString vs PDFHexString encode the same thing differently.
      const sx = x instanceof lib.PDFString || x instanceof lib.PDFHexString
      const sy = y instanceof lib.PDFString || y instanceof lib.PDFHexString
      if (!(sx && sy && bytesEqual(x.asBytes(), y.asBytes()))) return false
      continue
    }
    if (x instanceof lib.PDFStream && y instanceof lib.PDFStream) {
      if (!(x instanceof lib.PDFRawStream && y instanceof lib.PDFRawStream)) return false
      if (allowRecompressedImages && isRecompressedImage(lib, x, y)) {
        // Strong mode: the pixels changed on purpose; everything else in the dictionary must not.
        if (!pushDict(x.dict, y.dict, stack, RECOMPRESSED_IMAGE_KEYS)) return false
        continue
      }
      const dx = decodedContent(lib, x)
      const dy = decodedContent(lib, y)
      if (!dx || !dy) {
        if (!bytesEqual(x.contents, y.contents)) return false
        if (!sameFilters(lib, x.dict, y.dict)) return false
      } else if (dx.filters.join() !== dy.filters.join() || !bytesEqual(dx.data, dy.data)) {
        return false
      }
      if (!pushDict(x.dict, y.dict, stack, IGNORED_STREAM_KEYS)) return false
      continue
    }
    if (x instanceof lib.PDFDict && y instanceof lib.PDFDict) {
      if (!pushDict(x, y, stack)) return false
    } else if (x instanceof lib.PDFArray && y instanceof lib.PDFArray) {
      if (x.size() !== y.size()) return false
      for (let i = 0; i < x.size(); i++) stack.push([x.get(i), y.get(i)])
    } else if (x instanceof lib.PDFNumber && y instanceof lib.PDFNumber) {
      if (x.asNumber() !== y.asNumber()) return false
    } else if (x instanceof lib.PDFName && y instanceof lib.PDFName) {
      if (x.asString() !== y.asString()) return false
    } else if (
      (x instanceof lib.PDFString || x instanceof lib.PDFHexString) &&
      (y instanceof lib.PDFString || y instanceof lib.PDFHexString)
    ) {
      if (!bytesEqual(x.asBytes(), y.asBytes())) return false
    } else if (x instanceof lib.PDFBool && y instanceof lib.PDFBool) {
      if (x.asBoolean() !== y.asBoolean()) return false
    } else if (x.toString() !== y.toString()) {
      // PDFNull, PDFInvalidObject and anything else: compare serialized form.
      return false
    }
  }
  return true

  function sameFilters(l: PdfLibModule, a: PdfLib.PDFDict, b: PdfLib.PDFDict): boolean {
    return (filtersOf(l, a) ?? ['?']).join() === (filtersOf(l, b) ?? ['!']).join()
  }
}

/** Queues the values of two dictionaries for comparison; false if their key sets differ. */
function pushDict(
  a: PdfLib.PDFDict,
  b: PdfLib.PDFDict,
  stack: [PdfLib.PDFObject | undefined, PdfLib.PDFObject | undefined][],
  ignore?: ReadonlySet<string>,
): boolean {
  const keys = (d: PdfLib.PDFDict) =>
    d
      .keys()
      .map((k) => k.asString())
      .filter((k) => !ignore?.has(k))
      .sort()
      .join('\n')
  if (keys(a) !== keys(b)) return false
  for (const key of a.keys()) {
    if (ignore?.has(key.asString())) continue
    stack.push([a.get(key), b.get(key)])
  }
  return true
}
