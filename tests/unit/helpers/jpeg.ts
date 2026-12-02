import jpeg from 'jpeg-js'
import { concatBytes } from '@/utils/bytes'
import { buildOrientationTiff } from '@/utils/exif'

/** A photo-like test image: gradients plus deterministic texture. */
export function photoRgba(width: number, height: number, noiseAmount = 64): Uint8Array {
  const data = new Uint8Array(width * height * 4)
  let s = 42
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      s = (s * 1103515245 + 12345) >>> 0
      const n = Math.round(((s >>> 24) / 255 - 0.5) * noiseAmount)
      const i = (y * width + x) * 4
      data[i] = Math.max(0, Math.min(255, x * 2 + n))
      data[i + 1] = Math.max(0, Math.min(255, y * 2 + n))
      data[i + 2] = Math.max(0, Math.min(255, 128 + Math.sin(x / 7) * 60 + n))
      data[i + 3] = 255
    }
  }
  return data
}

/** Baseline JPEG with standard (non-optimized) Huffman tables, as most cameras produce. */
export function makeJpeg(width = 96, height = 80, quality = 85, noiseAmount = 64): Uint8Array {
  const { data } = jpeg.encode(
    { data: photoRgba(width, height, noiseAmount), width, height },
    quality,
  )
  return new Uint8Array(data)
}

export function segment(marker: number, payload: Uint8Array): Uint8Array {
  const len = payload.length + 2
  return concatBytes([new Uint8Array([0xff, marker, len >> 8, len & 0xff]), payload])
}

/** Inserts segments right after SOI (and after JFIF APP0 if present). */
export function insertSegments(jpg: Uint8Array, ...segments: Uint8Array[]): Uint8Array {
  let at = 2
  if (jpg[2] === 0xff && jpg[3] === 0xe0) at = 4 + ((jpg[4]! << 8) | jpg[5]!)
  return concatBytes([jpg.subarray(0, at), ...segments, jpg.subarray(at)])
}

export const text = (s: string) => new TextEncoder().encode(s)

export function exifWithOrientation(orientation: number, padding = 2000): Uint8Array {
  return segment(
    0xe1,
    concatBytes([text('Exif\0\0'), buildOrientationTiff(orientation), new Uint8Array(padding)]),
  )
}

export function iccSegment(profile: Uint8Array): Uint8Array {
  return segment(0xe2, concatBytes([text('ICC_PROFILE\0'), new Uint8Array([1, 1]), profile]))
}

export function decodePixels(jpg: Uint8Array | ArrayBuffer): Uint8Array {
  return jpeg.decode(new Uint8Array(jpg), { useTArray: true, formatAsRGBA: true }).data
}
