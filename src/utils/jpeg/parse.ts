import { ascii, concatBytes, readU16BE } from '../bytes'

export class JpegFormatError extends Error {
  constructor(message: string) {
    super(`Corrupt JPEG: ${message}`)
    this.name = 'JpegFormatError'
  }
}

export const M = {
  SOI: 0xd8,
  EOI: 0xd9,
  SOS: 0xda,
  DQT: 0xdb,
  DNL: 0xdc,
  DRI: 0xdd,
  DHT: 0xc4,
  DAC: 0xcc,
  COM: 0xfe,
  APP0: 0xe0,
  APP1: 0xe1,
  APP2: 0xe2,
  APP14: 0xee,
} as const

/** SOFn markers: C0–CF except DHT (C4), JPG (C8) and DAC (CC). */
export function isSof(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
}

export function isRst(marker: number): boolean {
  return marker >= 0xd0 && marker <= 0xd7
}

export type JpegItem =
  | { kind: 'segment'; marker: number; data: Uint8Array }
  /** A marker without payload (TEM, stray RSTn). */
  | { kind: 'standalone'; marker: number }
  /** SOS header + its entropy-coded data (including any RST markers). */
  | { kind: 'scan'; header: Uint8Array; entropy: Uint8Array }

export interface ParsedJpeg {
  items: JpegItem[]
  /** Bytes after EOI (camera trailers, appended images…). */
  trailing: Uint8Array
}

export function parseJpeg(b: Uint8Array): ParsedJpeg {
  if (b[0] !== 0xff || b[1] !== M.SOI) throw new JpegFormatError('missing SOI marker')
  const items: JpegItem[] = []
  let o = 2
  for (;;) {
    if (o >= b.length) throw new JpegFormatError('file is truncated (no EOI marker)')
    if (b[o] !== 0xff) throw new JpegFormatError(`expected marker at offset ${o}`)
    while (b[o] === 0xff) o++ // fill bytes
    const marker = b[o++] ?? 0
    if (marker === M.EOI) return { items, trailing: b.subarray(o) }
    if (marker === 0x01 || isRst(marker)) {
      items.push({ kind: 'standalone', marker })
      continue
    }
    if (o + 2 > b.length) throw new JpegFormatError('truncated segment header')
    const len = readU16BE(b, o)
    if (len < 2 || o + len > b.length)
      throw new JpegFormatError(`bad segment length for marker 0x${marker.toString(16)}`)
    const data = b.subarray(o + 2, o + len)
    o += len
    if (marker !== M.SOS) {
      items.push({ kind: 'segment', marker, data })
      continue
    }
    // Entropy-coded data runs until a marker other than a stuffed 0xFF00 or an RSTn.
    const start = o
    while (o < b.length) {
      if (b[o] === 0xff) {
        const next = b[o + 1] ?? 0
        if (next === 0x00 || isRst(next)) {
          o += 2
          continue
        }
        if (next === 0xff) {
          // Fill byte(s) before a marker – look ahead.
          let p = o + 1
          while (b[p] === 0xff) p++
          if (isRst(b[p] ?? 0)) {
            o = p + 1
            continue
          }
        }
        break
      }
      o++
    }
    if (o >= b.length) throw new JpegFormatError('file is truncated inside image data')
    items.push({ kind: 'scan', header: data, entropy: b.subarray(start, o) })
  }
}

export function serializeJpeg(
  items: readonly JpegItem[],
  trailing?: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [new Uint8Array([0xff, M.SOI])]
  for (const it of items) {
    if (it.kind === 'standalone') {
      parts.push(new Uint8Array([0xff, it.marker]))
    } else if (it.kind === 'segment') {
      parts.push(segmentHeader(it.marker, it.data.length), it.data)
    } else {
      parts.push(segmentHeader(M.SOS, it.header.length), it.header, it.entropy)
    }
  }
  parts.push(new Uint8Array([0xff, M.EOI]))
  if (trailing?.length) parts.push(trailing)
  return concatBytes(parts)
}

function segmentHeader(marker: number, payloadLength: number): Uint8Array {
  const len = payloadLength + 2
  if (len > 0xffff) throw new JpegFormatError('segment too large')
  return new Uint8Array([0xff, marker, len >> 8, len & 0xff])
}

// ─── Frame ────────────────────────────────────────────────────────────────────

export interface FrameComponent {
  id: number
  h: number
  v: number
  tq: number
}

export interface Frame {
  marker: number
  precision: number
  width: number
  height: number
  components: FrameComponent[]
  hmax: number
  vmax: number
}

export function parseFrame(marker: number, d: Uint8Array): Frame {
  const n = d[5] ?? 0
  if (d.length < 6 + n * 3 || n === 0) throw new JpegFormatError('bad frame header')
  const components: FrameComponent[] = []
  for (let i = 0; i < n; i++) {
    const s = d[7 + i * 3] ?? 0
    components.push({ id: d[6 + i * 3] ?? 0, h: s >> 4, v: s & 15, tq: d[8 + i * 3] ?? 0 })
  }
  if (components.some((c) => c.h < 1 || c.h > 4 || c.v < 1 || c.v > 4))
    throw new JpegFormatError('bad sampling factors')
  return {
    marker,
    precision: d[0] ?? 8,
    height: readU16BE(d, 1),
    width: readU16BE(d, 3),
    components,
    hmax: Math.max(...components.map((c) => c.h)),
    vmax: Math.max(...components.map((c) => c.v)),
  }
}

export function findFrame(items: readonly JpegItem[]): Frame {
  const sof = items.find(
    (i): i is Extract<JpegItem, { kind: 'segment' }> => i.kind === 'segment' && isSof(i.marker),
  )
  if (!sof) throw new JpegFormatError('no frame header (SOF)')
  return parseFrame(sof.marker, sof.data)
}

// ─── APP segment identification ───────────────────────────────────────────────

export function appIdentifier(data: Uint8Array): string {
  const end = Math.min(data.length, 40)
  let s = ''
  for (let i = 0; i < end; i++) {
    const c = data[i] ?? 0
    if (c === 0) break
    s += String.fromCharCode(c)
  }
  return s
}

export const isExif = (marker: number, d: Uint8Array) =>
  marker === M.APP1 && ascii(d, 0, 6) === 'Exif\0\0'
export const isIcc = (marker: number, d: Uint8Array) =>
  marker === M.APP2 && appIdentifier(d) === 'ICC_PROFILE'
export const isMpf = (marker: number, d: Uint8Array) =>
  marker === M.APP2 && appIdentifier(d) === 'MPF'
export const isAdobe = (marker: number, d: Uint8Array) =>
  marker === M.APP14 && appIdentifier(d).startsWith('Adobe')
export const isJfif = (marker: number, d: Uint8Array) =>
  marker === M.APP0 && appIdentifier(d) === 'JFIF'
