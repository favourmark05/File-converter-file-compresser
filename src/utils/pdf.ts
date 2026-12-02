import { unzlibSync, zlibSync } from 'fflate'
import { readU32BE } from './bytes'
import type * as PdfLib from 'pdf-lib'

export type PdfLibModule = typeof PdfLib

export function adler32(data: Uint8Array): number {
  let a = 1
  let b = 0
  const n = data.length
  for (let i = 0; i < n;) {
    const end = Math.min(n, i + 5552)
    for (; i < end; i++) {
      a += data[i] ?? 0
      b += a
    }
    a %= 65521
    b %= 65521
  }
  return ((b << 16) | a) >>> 0
}

/**
 * Inflates a zlib stream only if it is complete and its Adler-32 checksum matches – so we
 * never "recompress" a stream that a PDF reader might decode differently.
 */
export function strictInflate(data: Uint8Array): Uint8Array | undefined {
  let end = data.length
  while (end > 0 && (data[end - 1] === 0x0a || data[end - 1] === 0x0d || data[end - 1] === 0x20))
    end--
  if (end < 6) return undefined
  try {
    const out = unzlibSync(data.subarray(0, end))
    return adler32(out) === readU32BE(data, end - 4) ? out : undefined
  } catch {
    return undefined
  }
}

export function deflate(data: Uint8Array): Uint8Array {
  return zlibSync(data, { level: 9, mem: 12 })
}

/** Returns the stream's filter names (Filter may be a name or an array of names). */
export function filtersOf(lib: PdfLibModule, dict: PdfLib.PDFDict): string[] | undefined {
  const f = dict.lookup(lib.PDFName.of('Filter'))
  if (f === undefined) return []
  if (f instanceof lib.PDFName) return [f.asString()]
  if (f instanceof lib.PDFArray) {
    const names = f.asArray().map((x) => (x instanceof lib.PDFName ? x.asString() : undefined))
    return names.every((n) => n !== undefined) ? (names as string[]) : undefined
  }
  return undefined
}

/**
 * The stream's content with an outer FlateDecode layer removed (if any) – the canonical form we
 * compare. Returns undefined if the Flate data is not strictly valid.
 */
export function decodedContent(
  lib: PdfLibModule,
  stream: PdfLib.PDFRawStream,
): { filters: string[]; data: Uint8Array } | undefined {
  const filters = filtersOf(lib, stream.dict)
  if (!filters) return undefined
  if (filters[0] === '/FlateDecode') {
    const data = strictInflate(stream.contents)
    return data ? { filters: filters.slice(1), data } : undefined
  }
  return { filters, data: stream.contents }
}
