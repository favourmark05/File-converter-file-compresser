import { ascii, asciiBytes, bytesEqual, concatBytes, readU32LE, writeU32LE } from './bytes'
import { readTiffOrientation } from './exif'

export class WebpFormatError extends Error {
  constructor(message: string) {
    super(`Corrupt WebP: ${message}`)
    this.name = 'WebpFormatError'
  }
}

export interface RiffChunk {
  fourcc: string
  data: Uint8Array
}

export function parseWebp(b: Uint8Array): RiffChunk[] {
  if (ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP')
    throw new WebpFormatError('bad RIFF header')
  const riffEnd = Math.min(b.length, 8 + readU32LE(b, 4))
  const chunks: RiffChunk[] = []
  let o = 12
  while (o + 8 <= riffEnd) {
    const fourcc = ascii(b, o, 4)
    const size = readU32LE(b, o + 4)
    if (o + 8 + size > riffEnd) throw new WebpFormatError(`truncated ${fourcc.trim()} chunk`)
    chunks.push({ fourcc, data: b.subarray(o + 8, o + 8 + size) })
    o += 8 + size + (size & 1)
  }
  if (!chunks.some((c) => IMAGE_FOURCCS.has(c.fourcc))) throw new WebpFormatError('no image data')
  return chunks
}

export function serializeWebp(chunks: readonly RiffChunk[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = []
  for (const c of chunks) {
    const head = new Uint8Array(8)
    head.set(asciiBytes(c.fourcc))
    writeU32LE(head, 4, c.data.length)
    parts.push(head, c.data)
    if (c.data.length & 1) parts.push(new Uint8Array(1))
  }
  const body = concatBytes(parts)
  const header = new Uint8Array(12)
  header.set(asciiBytes('RIFF'))
  writeU32LE(header, 4, body.length + 4)
  header.set(asciiBytes('WEBP'), 8)
  return concatBytes([header, body])
}

/** Chunks holding pixels or animation. */
export const IMAGE_FOURCCS = new Set(['VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF'])

export const VP8X_FLAGS = { ICC: 0x20, ALPHA: 0x10, EXIF: 0x08, XMP: 0x04, ANIM: 0x02 } as const

/** EXIF chunk payloads are TIFF data, sometimes (incorrectly) prefixed with "Exif\0\0". */
export function webpExifOrientation(chunks: readonly RiffChunk[]): number {
  const exif = chunks.find((c) => c.fourcc === 'EXIF')
  if (!exif) return 1
  const tiff = ascii(exif.data, 0, 6) === 'Exif\0\0' ? exif.data.subarray(6) : exif.data
  return readTiffOrientation(tiff) ?? 1
}

export function imageChunksEqual(a: readonly RiffChunk[], b: readonly RiffChunk[]): boolean {
  const ia = a.filter((c) => IMAGE_FOURCCS.has(c.fourcc))
  const ib = b.filter((c) => IMAGE_FOURCCS.has(c.fourcc))
  return (
    ia.length === ib.length &&
    ia.every((c, i) => c.fourcc === ib[i]!.fourcc && bytesEqual(c.data, ib[i]!.data))
  )
}

export function isAnimated(chunks: readonly RiffChunk[]): boolean {
  return chunks.some((c) => c.fourcc === 'ANIM' || c.fourcc === 'ANMF')
}
