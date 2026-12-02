import type { SourceInfo, UnsupportedSource } from '@/types/convert'
import { ascii } from '@/utils/bytes'
import { detectType } from '@/utils/detect'
import { SOURCE_LABELS } from './formats'

const TAIL = 1 << 20 // the ZIP central directory lives at the end of the file

/** Detects what a file is for conversion purposes. Reads only the head and tail of the file. */
export async function detectSource(
  file: Blob,
  name: string,
): Promise<SourceInfo | UnsupportedSource> {
  const head = new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer())
  const tail =
    file.size > head.length
      ? new Uint8Array(await file.slice(Math.max(0, file.size - TAIL)).arrayBuffer())
      : head
  return classifySource(head, tail, name)
}

const unsupported = (label: string, reason: string): UnsupportedSource => ({
  kind: 'unsupported',
  label,
  reason,
})
const source = (kind: SourceInfo['kind']): SourceInfo => ({ kind, label: SOURCE_LABELS[kind] })

/** Pure classification from the first bytes (≥ 4 KB), the last bytes and the file name. */
export function classifySource(
  head: Uint8Array,
  tail: Uint8Array,
  name: string,
): SourceInfo | UnsupportedSource {
  const known = detectType(head)
  switch (known.kind) {
    case 'png':
    case 'jpeg':
    case 'webp':
    case 'gif':
    case 'svg':
    case 'pdf':
      return source(known.kind)
  }

  if (head[0] === 0x42 && head[1] === 0x4d && head.length > 14) return source('bmp')
  if (known.mime === 'image/avif') return source('avif')
  if (known.mime === 'image/heic') {
    return unsupported(
      'HEIC image',
      'HEIC/HEIF photos cannot be decoded in this browser. Export them as JPEG first.',
    )
  }

  if (known.mime === 'application/zip') {
    const dir = ascii(tail, 0, tail.length)
    if (dir.includes('word/document.xml')) return source('docx')
    if (dir.includes('xl/workbook.xml')) return source('xlsx')
    if (dir.includes('ppt/presentation.xml')) {
      return unsupported(
        'PowerPoint presentation',
        'PowerPoint (PPTX) conversion is not supported yet.',
      )
    }
    return unsupported('ZIP archive', 'ZIP archives cannot be converted.')
  }

  // Legacy Office (OLE compound file): .doc, .xls, .ppt
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) {
    return unsupported(
      'Legacy Office file',
      'Old binary Office formats (.doc, .xls, .ppt) are not supported. Open the file in Word/Excel and save it as .docx/.xlsx first.',
    )
  }

  if (known.alreadyCompressed) {
    return unsupported(known.label, `${known.label} files cannot be converted here.`)
  }

  const text = decodeText(head)
  if (text === undefined)
    return unsupported('Binary file', 'This file type is not supported for conversion.')
  return source(classifyText(text, name))
}

function decodeText(head: Uint8Array): string | undefined {
  // The sample may end in the middle of a multi-byte UTF-8 character: cut it off.
  let end = head.length
  for (let i = 1; i <= Math.min(3, head.length); i++) {
    const b = head[head.length - i] ?? 0
    if ((b & 0xc0) === 0x80) continue
    if (b >= 0xc0) {
      const need = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : 2
      if (need > i) end = head.length - i
    }
    break
  }
  const slice = head.subarray(0, end)
  if (slice.includes(0)) return undefined
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(slice)
  } catch {
    return undefined
  }
}

function classifyText(text: string, name: string): SourceInfo['kind'] {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  const trimmed = text.replace(/^\uFEFF/, '').trimStart()
  if (/^<!doctype html|^<html[\s>]/i.test(trimmed) || ext === 'html' || ext === 'htm') return 'html'
  // .json is trusted (the sample may be a truncated prefix); otherwise the text must parse.
  if (ext === 'json') return 'json'
  if (/^[[{]/.test(trimmed)) {
    try {
      JSON.parse(trimmed)
      return 'json'
    } catch {
      /* not JSON */
    }
  }
  if (ext === 'md' || ext === 'markdown') return 'markdown'
  if (ext === 'csv' || ext === 'tsv') return 'csv'
  return 'text'
}
