import { deflateSync } from 'node:zlib'
import { serializePng, type PngChunk } from '@/utils/png'

export interface PngSpec {
  width: number
  height: number
  colorType?: 0 | 2 | 3 | 4 | 6
  bitDepth?: number
  /** Raw (unfiltered, packed) sample bytes for each row, excluding the filter byte. */
  rows: Uint8Array[]
  palette?: Uint8Array
  trns?: Uint8Array
  extra?: PngChunk[]
  /** zlib level used for IDAT (0 = stored, i.e. very compressible). */
  level?: number
}

const text = (s: string) => new TextEncoder().encode(s)

export function textChunk(keyword: string, value: string): PngChunk {
  return { type: 'tEXt', data: new Uint8Array([...text(keyword), 0, ...text(value)]) }
}

/** Builds a (non-interlaced) PNG with filter type 0 on every row. */
export function makePng(spec: PngSpec): Uint8Array {
  const { width, height, colorType = 6, bitDepth = 8, level = 0 } = spec
  const ihdr = new Uint8Array(13)
  const dv = new DataView(ihdr.buffer)
  dv.setUint32(0, width)
  dv.setUint32(4, height)
  ihdr[8] = bitDepth
  ihdr[9] = colorType
  const raw = new Uint8Array(spec.rows.reduce((n, r) => n + r.length + 1, 0))
  let o = 0
  for (const r of spec.rows) {
    raw[o++] = 0
    raw.set(r, o)
    o += r.length
  }
  const chunks: PngChunk[] = [{ type: 'IHDR', data: ihdr }]
  if (spec.palette) chunks.push({ type: 'PLTE', data: spec.palette })
  if (spec.trns) chunks.push({ type: 'tRNS', data: spec.trns })
  chunks.push(...(spec.extra ?? []))
  chunks.push({ type: 'IDAT', data: new Uint8Array(deflateSync(raw, { level })) })
  chunks.push({ type: 'IEND', data: new Uint8Array(0) })
  return serializePng(chunks)
}

/** A smooth RGBA gradient with a few distinct colours – compresses well. */
export function gradientRgba(width: number, height: number): Uint8Array[] {
  const rows: Uint8Array[] = []
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(width * 4)
    for (let x = 0; x < width; x++) {
      row[x * 4] = (x * 4) & 0xff
      row[x * 4 + 1] = (y * 4) & 0xff
      row[x * 4 + 2] = 128
      row[x * 4 + 3] = 255
    }
    rows.push(row)
  }
  return rows
}

/** Pseudo-random noise – essentially incompressible. */
export function noise(len: number, seed = 1): Uint8Array {
  const out = new Uint8Array(len)
  let s = seed >>> 0
  for (let i = 0; i < len; i++) {
    s = (s * 1664525 + 1013904223) >>> 0
    out[i] = s >>> 24
  }
  return out
}

export function ab(u8: Uint8Array): ArrayBuffer {
  return u8.slice().buffer
}
