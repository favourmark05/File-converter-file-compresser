import { ascii, readU16BE, readU16LE, readU32BE, readU32LE } from './bytes'
import { M, isSof } from './jpeg/parse'

export interface ImageInfo {
  mime: string
  width: number
  height: number
}

/** Reads the type and pixel size of common image formats from their headers (no decoding). */
export function imageInfo(b: Uint8Array): ImageInfo | undefined {
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') {
    return { mime: 'image/png', width: readU32BE(b, 16), height: readU32BE(b, 20) }
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let o = 2
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) return undefined
      const marker = b[o + 1] ?? 0
      if (marker === 0xff) {
        o++
        continue
      }
      if (marker === M.EOI || marker === M.SOS) return undefined
      const len = readU16BE(b, o + 2)
      if (isSof(marker))
        return { mime: 'image/jpeg', height: readU16BE(b, o + 5), width: readU16BE(b, o + 7) }
      o += 2 + len
    }
    return undefined
  }
  if (ascii(b, 0, 3) === 'GIF')
    return { mime: 'image/gif', width: readU16LE(b, 6), height: readU16LE(b, 8) }
  if (ascii(b, 0, 2) === 'BM') {
    return { mime: 'image/bmp', width: readU32LE(b, 18), height: Math.abs(readU32LE(b, 22) | 0) }
  }
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    const chunk = ascii(b, 12, 4)
    if (chunk === 'VP8X') {
      const w = 1 + ((b[24] ?? 0) | ((b[25] ?? 0) << 8) | ((b[26] ?? 0) << 16))
      const h = 1 + ((b[27] ?? 0) | ((b[28] ?? 0) << 8) | ((b[29] ?? 0) << 16))
      return { mime: 'image/webp', width: w, height: h }
    }
    if (chunk === 'VP8L') {
      const bits = readU32LE(b, 21)
      return {
        mime: 'image/webp',
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      }
    }
    return {
      mime: 'image/webp',
      width: readU16LE(b, 26) & 0x3fff,
      height: readU16LE(b, 28) & 0x3fff,
    }
  }
  return undefined
}
