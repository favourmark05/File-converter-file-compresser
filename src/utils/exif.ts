import { readU16BE, readU16LE, readU32BE, readU32LE } from './bytes'

/**
 * Reads the Orientation tag (0x0112) from a TIFF/EXIF block that starts at the
 * TIFF header ("II*\0" / "MM\0*"). Returns undefined if absent or malformed.
 */
export function readTiffOrientation(tiff: Uint8Array): number | undefined {
  if (tiff.length < 8) return undefined
  const le = tiff[0] === 0x49 && tiff[1] === 0x49
  const be = tiff[0] === 0x4d && tiff[1] === 0x4d
  if (!le && !be) return undefined
  const u16 = (o: number) => (le ? readU16LE(tiff, o) : readU16BE(tiff, o))
  const u32 = (o: number) => (le ? readU32LE(tiff, o) : readU32BE(tiff, o))
  if (u16(2) !== 42) return undefined
  const ifd = u32(4)
  if (ifd + 2 > tiff.length) return undefined
  const count = u16(ifd)
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12
    if (e + 12 > tiff.length) return undefined
    if (u16(e) === 0x0112) {
      const v = u16(e + 8)
      return v >= 1 && v <= 8 ? v : undefined
    }
  }
  return undefined
}

/** Builds a minimal big-endian TIFF block containing only the Orientation tag. */
export function buildOrientationTiff(orientation: number): Uint8Array {
  return new Uint8Array([
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08, // header, IFD0 at offset 8
    0x00,
    0x01, // 1 entry
    0x01,
    0x12,
    0x00,
    0x03,
    0x00,
    0x00,
    0x00,
    0x01, // tag 0x0112, SHORT, count 1
    0x00,
    orientation & 0xff,
    0x00,
    0x00, // value
    0x00,
    0x00,
    0x00,
    0x00, // next IFD: none
  ])
}
