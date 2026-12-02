import { unzlibSync } from 'fflate'
import { ascii, asciiBytes, bytesEqual, concatBytes, crc32, readU32BE, writeU32BE } from './bytes'

export const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export interface PngChunk {
  type: string
  data: Uint8Array
}

export class PngFormatError extends Error {
  constructor(message: string) {
    super(`Corrupt PNG: ${message}`)
    this.name = 'PngFormatError'
  }
}

/** Splits a PNG into chunks, validating signature, lengths and CRCs. Data after IEND is ignored. */
export function parsePngChunks(bytes: Uint8Array): PngChunk[] {
  if (!bytesEqual(bytes.subarray(0, 8), PNG_SIGNATURE)) throw new PngFormatError('bad signature')
  const chunks: PngChunk[] = []
  let o = 8
  while (o + 12 <= bytes.length) {
    const len = readU32BE(bytes, o)
    const type = ascii(bytes, o + 4, 4)
    if (!/^[A-Za-z]{4}$/.test(type)) throw new PngFormatError(`invalid chunk type at ${o}`)
    if (o + 12 + len > bytes.length) throw new PngFormatError(`truncated ${type} chunk`)
    const crc = readU32BE(bytes, o + 8 + len)
    if (crc32(bytes, o + 4, o + 8 + len) !== crc)
      throw new PngFormatError(`CRC mismatch in ${type}`)
    chunks.push({ type, data: bytes.subarray(o + 8, o + 8 + len) })
    o += 12 + len
    if (type === 'IEND') return chunks
  }
  throw new PngFormatError('missing IEND')
}

export function serializePng(chunks: readonly PngChunk[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [PNG_SIGNATURE]
  for (const c of chunks) {
    const head = new Uint8Array(8)
    writeU32BE(head, 0, c.data.length)
    head.set(asciiBytes(c.type), 4)
    const tail = new Uint8Array(4)
    const crc = crc32(concatBytes([head.subarray(4), c.data]))
    writeU32BE(tail, 0, crc)
    parts.push(head, c.data, tail)
  }
  return concatBytes(parts)
}

// ─── Metadata policy ──────────────────────────────────────────────────────────

/** Chunks that describe colour interpretation. Removing them can change how the image looks. */
export const PNG_COLOR_CHUNKS = new Set(['iCCP', 'sRGB', 'gAMA', 'cHRM', 'cICP', 'mDCv', 'cLLI'])
/** Chunks that hold the actual image (and animation). Never removed. */
export const PNG_IMAGE_CHUNKS = new Set([
  'IHDR',
  'PLTE',
  'tRNS',
  'IDAT',
  'IEND',
  'acTL',
  'fcTL',
  'fdAT',
])

export interface PngMetadataPolicy {
  stripMetadata: boolean
  keepColorProfile: boolean
  keepOrientation: boolean
}

/** Decides whether an ancillary chunk survives optimization. */
export function keepPngChunk(type: string, policy: PngMetadataPolicy): boolean {
  if (PNG_IMAGE_CHUNKS.has(type)) return true
  if (PNG_COLOR_CHUNKS.has(type)) return policy.keepColorProfile || !policy.stripMetadata
  if (!policy.stripMetadata) return true
  // Physical pixel size: tiny and used by print / some viewers to choose display size.
  if (type === 'pHYs') return true
  if (type === 'eXIf') return policy.keepOrientation
  // Everything else (tEXt, zTXt, iTXt, tIME, bKGD, hIST, sPLT, sBIT, private chunks…)
  // does not affect how browsers and viewers render the pixels.
  return false
}

// ─── Decoder ──────────────────────────────────────────────────────────────────

export interface PngHeader {
  width: number
  height: number
  bitDepth: number
  colorType: number
  interlace: number
}

export function readIhdr(chunks: readonly PngChunk[]): PngHeader {
  const ihdr = chunks[0]
  if (!ihdr || ihdr.type !== 'IHDR' || ihdr.data.length !== 13)
    throw new PngFormatError('missing IHDR')
  const d = ihdr.data
  const h: PngHeader = {
    width: readU32BE(d, 0),
    height: readU32BE(d, 4),
    bitDepth: d[8] ?? 0,
    colorType: d[9] ?? 0,
    interlace: d[12] ?? 0,
  }
  const validDepths: Record<number, number[]> = {
    0: [1, 2, 4, 8, 16],
    2: [8, 16],
    3: [1, 2, 4, 8],
    4: [8, 16],
    6: [8, 16],
  }
  if (!validDepths[h.colorType]?.includes(h.bitDepth))
    throw new PngFormatError('invalid colour type / bit depth')
  if (h.width === 0 || h.height === 0) throw new PngFormatError('zero dimension')
  if (h.interlace > 1) throw new PngFormatError('unknown interlace method')
  return h
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/** A decoded PNG: unpacked samples (one array element per sample) in raster order. */
export interface DecodedPng {
  header: PngHeader
  channels: number
  samples: Uint8Array | Uint16Array
  palette?: Uint8Array
  trns?: Uint8Array
}

const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const

export function decodePng(bytes: Uint8Array): DecodedPng {
  const chunks = parsePngChunks(bytes)
  const header = readIhdr(chunks)
  const { width, height, bitDepth, colorType, interlace } = header
  const channels = CHANNELS[colorType] ?? 1

  const idat = concatBytes(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data))
  if (idat.length === 0) throw new PngFormatError('no IDAT')
  let raw: Uint8Array
  try {
    raw = unzlibSync(idat)
  } catch {
    throw new PngFormatError('invalid zlib stream')
  }

  const palette = chunks.find((c) => c.type === 'PLTE')?.data
  const trns = chunks.find((c) => c.type === 'tRNS')?.data
  if (colorType === 3 && !palette) throw new PngFormatError('palette image without PLTE')

  const total = width * height * channels
  const samples = bitDepth === 16 ? new Uint16Array(total) : new Uint8Array(total)
  const bitsPerPixel = channels * bitDepth
  const bpp = Math.max(1, bitsPerPixel >> 3)

  let pos = 0
  const decodePass = (x0: number, y0: number, dx: number, dy: number) => {
    const pw = Math.ceil((width - x0) / dx)
    const ph = Math.ceil((height - y0) / dy)
    if (pw <= 0 || ph <= 0) return
    const rowBytes = Math.ceil((pw * bitsPerPixel) / 8)
    let prev = new Uint8Array(rowBytes)
    let cur = new Uint8Array(rowBytes)
    for (let py = 0; py < ph; py++) {
      if (pos + 1 + rowBytes > raw.length) throw new PngFormatError('image data too short')
      const filter = raw[pos++] ?? 0
      cur.set(raw.subarray(pos, pos + rowBytes))
      pos += rowBytes
      unfilter(filter, cur, prev, bpp)
      const y = y0 + py * dy
      for (let px = 0; px < pw; px++) {
        const x = x0 + px * dx
        const outBase = (y * width + x) * channels
        for (let c = 0; c < channels; c++) {
          samples[outBase + c] = readSample(cur, px * channels + c, bitDepth)
        }
      }
      const t = prev
      prev = cur
      cur = t
    }
  }

  if (interlace === 1) {
    for (const [x0, y0, dx, dy] of ADAM7) decodePass(x0, y0, dx, dy)
  } else {
    decodePass(0, 0, 1, 1)
  }

  return { header, channels, samples, palette, trns }
}

function unfilter(filter: number, cur: Uint8Array, prev: Uint8Array, bpp: number): void {
  const n = cur.length
  switch (filter) {
    case 0:
      return
    case 1:
      for (let i = bpp; i < n; i++) cur[i] = ((cur[i] ?? 0) + (cur[i - bpp] ?? 0)) & 0xff
      return
    case 2:
      for (let i = 0; i < n; i++) cur[i] = ((cur[i] ?? 0) + (prev[i] ?? 0)) & 0xff
      return
    case 3:
      for (let i = 0; i < n; i++) {
        const left = i >= bpp ? (cur[i - bpp] ?? 0) : 0
        cur[i] = ((cur[i] ?? 0) + ((left + (prev[i] ?? 0)) >> 1)) & 0xff
      }
      return
    case 4:
      for (let i = 0; i < n; i++) {
        const a = i >= bpp ? (cur[i - bpp] ?? 0) : 0
        const b = prev[i] ?? 0
        const c = i >= bpp ? (prev[i - bpp] ?? 0) : 0
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
        cur[i] = ((cur[i] ?? 0) + pred) & 0xff
      }
      return
    default:
      throw new PngFormatError(`unknown filter type ${filter}`)
  }
}

function readSample(row: Uint8Array, index: number, bitDepth: number): number {
  switch (bitDepth) {
    case 16:
      return ((row[index * 2] ?? 0) << 8) | (row[index * 2 + 1] ?? 0)
    case 8:
      return row[index] ?? 0
    default: {
      const bitPos = index * bitDepth
      const byte = row[bitPos >> 3] ?? 0
      const shift = 8 - bitDepth - (bitPos & 7)
      return (byte >> shift) & ((1 << bitDepth) - 1)
    }
  }
}

/**
 * Writes one row of the image into `out` as canonical RGBA with 16 bits per channel,
 * independent of the PNG's colour type, bit depth, palette or interlacing.
 * Two PNGs are pixel-identical iff every canonical row is identical.
 */
export function canonicalRow(img: DecodedPng, y: number, out: Uint16Array): void {
  const { width, bitDepth, colorType } = img.header
  const ch = img.channels
  const s = img.samples
  const maxVal = (1 << bitDepth) - 1
  const scale = bitDepth === 16 ? 1 : 65535 / maxVal // exact integer for 1/2/4/8-bit
  const base = y * width * ch
  const trns = img.trns

  for (let x = 0; x < width; x++) {
    const i = base + x * ch
    const o = x * 4
    let r: number, g: number, b: number, a: number
    switch (colorType) {
      case 0: {
        const v = s[i] ?? 0
        r = g = b = v * scale
        a = trns && trns.length >= 2 && v === (((trns[0] ?? 0) << 8) | (trns[1] ?? 0)) ? 0 : 65535
        break
      }
      case 2: {
        const vr = s[i] ?? 0
        const vg = s[i + 1] ?? 0
        const vb = s[i + 2] ?? 0
        r = vr * scale
        g = vg * scale
        b = vb * scale
        const isKey =
          trns &&
          trns.length >= 6 &&
          vr === (((trns[0] ?? 0) << 8) | (trns[1] ?? 0)) &&
          vg === (((trns[2] ?? 0) << 8) | (trns[3] ?? 0)) &&
          vb === (((trns[4] ?? 0) << 8) | (trns[5] ?? 0))
        a = isKey ? 0 : 65535
        break
      }
      case 3: {
        const idx = s[i] ?? 0
        const pal = img.palette!
        if (idx * 3 + 2 >= pal.length) throw new PngFormatError('palette index out of range')
        r = (pal[idx * 3] ?? 0) * 257
        g = (pal[idx * 3 + 1] ?? 0) * 257
        b = (pal[idx * 3 + 2] ?? 0) * 257
        a = trns && idx < trns.length ? (trns[idx] ?? 255) * 257 : 65535
        break
      }
      case 4:
        r = g = b = (s[i] ?? 0) * scale
        a = (s[i + 1] ?? 0) * scale
        break
      default:
        r = (s[i] ?? 0) * scale
        g = (s[i + 1] ?? 0) * scale
        b = (s[i + 2] ?? 0) * scale
        a = (s[i + 3] ?? 0) * scale
    }
    out[o] = r
    out[o + 1] = g
    out[o + 2] = b
    out[o + 3] = a
  }
}

/** True if both PNGs decode to exactly the same RGBA pixels. Throws if either is corrupt. */
export function pngPixelsEqual(a: Uint8Array, b: Uint8Array): boolean {
  const da = decodePng(a)
  const db = decodePng(b)
  if (da.header.width !== db.header.width || da.header.height !== db.header.height) return false
  const rowA = new Uint16Array(da.header.width * 4)
  const rowB = new Uint16Array(db.header.width * 4)
  for (let y = 0; y < da.header.height; y++) {
    canonicalRow(da, y, rowA)
    canonicalRow(db, y, rowB)
    for (let i = 0; i < rowA.length; i++) if (rowA[i] !== rowB[i]) return false
  }
  return true
}

/** True if the colour type stores grey (0, 4) vs colour (2, 3, 6) samples. */
export function isGreyColorType(colorType: number): boolean {
  return colorType === 0 || colorType === 4
}
