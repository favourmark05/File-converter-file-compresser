import type { DetectedType } from '@/types'
import { ascii, readU32BE } from './bytes'

/**
 * Detects the file type from its leading bytes. File extensions are never trusted.
 * `head` should contain at least the first 4 KB of the file (SVG sniffing needs some text).
 */
export function detectType(head: Uint8Array): DetectedType {
  const b = head
  const starts = (sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v)

  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { kind: 'png', mime: 'image/png', label: 'PNG image' }
  }
  if (starts([0xff, 0xd8, 0xff])) {
    return { kind: 'jpeg', mime: 'image/jpeg', label: 'JPEG image' }
  }
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    return { kind: 'webp', mime: 'image/webp', label: 'WebP image' }
  }
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') {
    return { kind: 'gif', mime: 'image/gif', label: 'GIF image' }
  }
  if (ascii(b, 0, 5) === '%PDF-') {
    return { kind: 'pdf', mime: 'application/pdf', label: 'PDF document' }
  }
  if (looksLikeSvg(b)) {
    return { kind: 'svg', mime: 'image/svg+xml', label: 'SVG image' }
  }

  const compressed = detectCompressedContainer(b)
  if (compressed) {
    return {
      kind: 'generic',
      mime: compressed.mime,
      label: compressed.label,
      alreadyCompressed: true,
    }
  }
  return { kind: 'generic', mime: 'application/octet-stream', label: 'File' }
}

function looksLikeSvg(b: Uint8Array): boolean {
  // UTF-8 text only (optionally with BOM). Look for an <svg root element near the start,
  // skipping the XML declaration, comments and doctype.
  let start = 0
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) start = 3
  const len = Math.min(b.length, 4096)
  let text = ''
  for (let i = start; i < len; i++) {
    const c = b[i] ?? 0
    if (c === 0) return false // binary
    text += String.fromCharCode(c)
  }
  const stripped = text
    .replace(/^\s+/, '')
    .replace(/<\?xml[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[\s\S]*?(\[[\s\S]*?\])?\s*>/i, '')
    .trimStart()
  return /^<svg[\s>:]/i.test(stripped)
}

interface Container {
  mime: string
  label: string
}

/** Formats that are already entropy-coded – a generic GZIP pass will not shrink them. */
function detectCompressedContainer(b: Uint8Array): Container | undefined {
  const starts = (sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v)
  if (starts([0x50, 0x4b, 0x03, 0x04]) || starts([0x50, 0x4b, 0x05, 0x06])) {
    return { mime: 'application/zip', label: 'ZIP-based file (zip/docx/xlsx/apk…)' }
  }
  if (starts([0x1f, 0x8b])) return { mime: 'application/gzip', label: 'GZIP archive' }
  if (starts([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]))
    return { mime: 'application/x-7z-compressed', label: '7-Zip archive' }
  if (ascii(b, 0, 4) === 'Rar!') return { mime: 'application/vnd.rar', label: 'RAR archive' }
  if (starts([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]))
    return { mime: 'application/x-xz', label: 'XZ archive' }
  if (ascii(b, 0, 3) === 'BZh') return { mime: 'application/x-bzip2', label: 'BZIP2 archive' }
  if (starts([0x28, 0xb5, 0x2f, 0xfd]))
    return { mime: 'application/zstd', label: 'Zstandard archive' }
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4)
    if (/^(avif|avis)/.test(brand)) return { mime: 'image/avif', label: 'AVIF image' }
    if (/^(heic|heix|mif1|msf1)/.test(brand)) return { mime: 'image/heic', label: 'HEIC image' }
    return { mime: 'video/mp4', label: 'MP4/MOV media' }
  }
  if (readU32BE(b, 0) === 0x1a45dfa3) return { mime: 'video/webm', label: 'WebM/Matroska media' }
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0)) {
    return { mime: 'audio/mpeg', label: 'MP3 audio' }
  }
  if (ascii(b, 0, 4) === 'OggS') return { mime: 'audio/ogg', label: 'Ogg media' }
  if (ascii(b, 0, 4) === 'fLaC') return { mime: 'audio/flac', label: 'FLAC audio' }
  if (ascii(b, 0, 4) === 'wOF2' || ascii(b, 0, 4) === 'wOFF')
    return { mime: 'font/woff2', label: 'WOFF font' }
  if (starts([0x00, 0x00, 0x00, 0x0c, 0x6a, 0x58, 0x4c, 0x20]) || starts([0xff, 0x0a])) {
    return { mime: 'image/jxl', label: 'JPEG XL image' }
  }
  return undefined
}
