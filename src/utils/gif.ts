import { ascii, bytesEqual, concatBytes } from './bytes'

export class GifFormatError extends Error {
  constructor(message: string) {
    super(`Corrupt GIF: ${message}`)
    this.name = 'GifFormatError'
  }
}

export type GifBlock =
  | { kind: 'extension'; label: number; raw: Uint8Array; appId?: string }
  | { kind: 'image'; raw: Uint8Array; data: Uint8Array }

export interface ParsedGif {
  /** Header + logical screen descriptor + global colour table. */
  head: Uint8Array
  blocks: GifBlock[]
}

/** Reads a chain of data sub-blocks starting at `o`; returns the end offset (after the terminator). */
function skipSubBlocks(b: Uint8Array, o: number): number {
  for (;;) {
    if (o >= b.length) throw new GifFormatError('truncated data sub-blocks')
    const n = b[o] ?? 0
    o += 1
    if (n === 0) return o
    o += n
  }
}

function subBlockPayload(b: Uint8Array, start: number, end: number): Uint8Array {
  const parts: Uint8Array[] = []
  let o = start
  while (o < end) {
    const n = b[o] ?? 0
    if (n === 0) break
    parts.push(b.subarray(o + 1, o + 1 + n))
    o += 1 + n
  }
  return concatBytes(parts)
}

export function parseGif(b: Uint8Array): ParsedGif {
  const sig = ascii(b, 0, 6)
  if (sig !== 'GIF87a' && sig !== 'GIF89a') throw new GifFormatError('bad signature')
  if (b.length < 13) throw new GifFormatError('truncated header')
  const flags = b[10] ?? 0
  let o = 13
  if (flags & 0x80) o += 3 * (1 << ((flags & 7) + 1))
  if (o > b.length) throw new GifFormatError('truncated colour table')
  const head = b.subarray(0, o)
  const blocks: GifBlock[] = []
  for (;;) {
    if (o >= b.length) throw new GifFormatError('missing trailer')
    const intro = b[o]
    if (intro === 0x3b) return { head, blocks }
    if (intro === 0x21) {
      const label = b[o + 1] ?? 0
      const start = o
      const end = skipSubBlocks(b, o + 2)
      let appId: string | undefined
      if (label === 0xff && b[o + 2] === 11) appId = ascii(b, o + 3, 11)
      blocks.push({ kind: 'extension', label, raw: b.subarray(start, end), appId })
      o = end
    } else if (intro === 0x2c) {
      const start = o
      if (o + 10 > b.length) throw new GifFormatError('truncated image descriptor')
      const iflags = b[o + 9] ?? 0
      o += 10
      if (iflags & 0x80) o += 3 * (1 << ((iflags & 7) + 1))
      o += 1 // LZW minimum code size
      const dataStart = o
      const end = skipSubBlocks(b, o)
      blocks.push({
        kind: 'image',
        raw: b.subarray(start, end),
        data: subBlockPayload(b, dataStart, end),
      })
      o = end
    } else {
      throw new GifFormatError(`unexpected block 0x${(intro ?? 0).toString(16)}`)
    }
  }
}

export function serializeGif(gif: ParsedGif): Uint8Array<ArrayBuffer> {
  return concatBytes([gif.head, ...gif.blocks.map((b) => b.raw), new Uint8Array([0x3b])])
}

/** Application extensions that change playback (loop count). */
export const LOOP_APP_IDS = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0'])

/** Blocks that affect rendering: everything except comments and non-loop application data. */
export function isRenderingBlock(b: GifBlock): boolean {
  if (b.kind === 'image') return true
  if (b.label === 0xfe) return false // comment
  if (b.label === 0xff) return LOOP_APP_IDS.has(b.appId ?? '')
  return true // graphic control (0xF9), plain text (0x01), unknown
}

/** True if both GIFs contain identical rendering data (screen, palettes, timing, LZW image data). */
export function gifRenderingEqual(a: ParsedGif, b: ParsedGif): boolean {
  if (!bytesEqual(a.head.subarray(6), b.head.subarray(6))) return false
  const ra = a.blocks.filter(isRenderingBlock)
  const rb = b.blocks.filter(isRenderingBlock)
  if (ra.length !== rb.length) return false
  return ra.every((x, i) => {
    const y = rb[i]!
    if (x.kind !== y.kind) return false
    if (x.kind === 'image' && y.kind === 'image') {
      // Descriptor + colour table + code size must match; image data compared without sub-block framing.
      return bytesEqual(descriptor(x.raw), descriptor(y.raw)) && bytesEqual(x.data, y.data)
    }
    return bytesEqual(x.raw, y.raw)
  })
}

function descriptor(raw: Uint8Array): Uint8Array {
  const flags = raw[9] ?? 0
  const len = 10 + (flags & 0x80 ? 3 * (1 << ((flags & 7) + 1)) : 0) + 1
  return raw.subarray(0, len)
}

// ─── First-frame decoder (for conversion) ─────────────────────────────────────

export interface GifFrame {
  width: number
  height: number
  rgba: Uint8ClampedArray
  frameCount: number
}

/** Decodes a GIF's LZW image data into palette indices. */
function lzwDecode(minCodeSize: number, data: Uint8Array, pixelCount: number): Uint8Array {
  const out = new Uint8Array(pixelCount)
  const clear = 1 << minCodeSize
  const eoi = clear + 1
  const prefix = new Int16Array(4096)
  const suffix = new Uint8Array(4096)
  const stack = new Uint8Array(4097)
  let codeSize = minCodeSize + 1
  let next = clear + 2
  let prev = -1
  let first = 0
  let bits = 0
  let acc = 0
  let o = 0
  for (let i = 0; i < data.length && o < pixelCount;) {
    while (bits < codeSize && i < data.length) {
      acc |= (data[i++] ?? 0) << bits
      bits += 8
    }
    if (bits < codeSize) break
    const code = acc & ((1 << codeSize) - 1)
    acc >>>= codeSize
    bits -= codeSize
    if (code === clear) {
      codeSize = minCodeSize + 1
      next = clear + 2
      prev = -1
      continue
    }
    if (code === eoi) break
    let sp = 0
    let c = code
    if (prev === -1) {
      out[o++] = code & 0xff
      first = code & 0xff
      prev = code
      continue
    }
    if (code >= next) {
      stack[sp++] = first
      c = prev
    }
    while (c >= clear) {
      stack[sp++] = suffix[c] ?? 0
      c = prefix[c] ?? 0
    }
    first = c
    stack[sp++] = c
    while (sp > 0 && o < pixelCount) out[o++] = stack[--sp] ?? 0
    if (next < 4096) {
      prefix[next] = prev
      suffix[next] = first
      next++
      if (next === 1 << codeSize && codeSize < 12) codeSize++
    }
    prev = code
  }
  return out
}

/** Decodes the first frame of a GIF onto a transparent canvas of the logical screen size. */
export function decodeGifFirstFrame(bytes: Uint8Array): GifFrame {
  const gif = parseGif(bytes)
  const h = gif.head
  const width = (h[6] ?? 0) | ((h[7] ?? 0) << 8)
  const height = (h[8] ?? 0) | ((h[9] ?? 0) << 8)
  const gct = (h[10] ?? 0) & 0x80 ? h.subarray(13) : undefined
  const frames = gif.blocks.filter((b) => b.kind === 'image')
  const idx = gif.blocks.findIndex((b) => b.kind === 'image')
  const img = gif.blocks[idx]
  if (!img || img.kind !== 'image') throw new GifFormatError('no image data')

  let transparent = -1
  for (let i = idx - 1; i >= 0; i--) {
    const b = gif.blocks[i]!
    if (b.kind === 'extension' && b.label === 0xf9) {
      if ((b.raw[3] ?? 0) & 1) transparent = b.raw[6] ?? -1
      break
    }
    if (b.kind === 'image') break
  }

  const d = img.raw
  const left = (d[1] ?? 0) | ((d[2] ?? 0) << 8)
  const top = (d[3] ?? 0) | ((d[4] ?? 0) << 8)
  const fw = (d[5] ?? 0) | ((d[6] ?? 0) << 8)
  const fh = (d[7] ?? 0) | ((d[8] ?? 0) << 8)
  const flags = d[9] ?? 0
  const lctSize = flags & 0x80 ? 3 * (1 << ((flags & 7) + 1)) : 0
  const palette = lctSize ? d.subarray(10, 10 + lctSize) : gct
  if (!palette) throw new GifFormatError('no colour table')
  const minCode = d[10 + lctSize] ?? 2
  const indices = lzwDecode(minCode, img.data, fw * fh)

  // De-interlace row order if needed.
  const rowOrder: number[] = []
  if (flags & 0x40) {
    for (const [start, step] of [
      [0, 8],
      [4, 8],
      [2, 4],
      [1, 2],
    ] as const)
      for (let y = start; y < fh; y += step) rowOrder.push(y)
  } else for (let y = 0; y < fh; y++) rowOrder.push(y)

  const rgba = new Uint8ClampedArray(width * height * 4)
  rowOrder.forEach((fy, srcRow) => {
    const y = top + fy
    if (y >= height) return
    for (let fx = 0; fx < fw; fx++) {
      const x = left + fx
      if (x >= width) continue
      const ci = indices[srcRow * fw + fx] ?? 0
      if (ci === transparent) continue
      const o = (y * width + x) * 4
      rgba[o] = palette[ci * 3] ?? 0
      rgba[o + 1] = palette[ci * 3 + 1] ?? 0
      rgba[o + 2] = palette[ci * 3 + 2] ?? 0
      rgba[o + 3] = 255
    }
  })
  return { width, height, rgba, frameCount: frames.length }
}
