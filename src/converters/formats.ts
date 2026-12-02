import type { ConvertOptions, Fidelity, ModelType, SourceKind, TargetFormat } from '@/types/convert'

export interface TargetInfo {
  label: string
  ext: string
  mime: string
  group: 'Images' | 'Documents' | 'Data'
}

export const TARGETS: Record<TargetFormat, TargetInfo> = {
  png: { label: 'PNG', ext: 'png', mime: 'image/png', group: 'Images' },
  jpeg: { label: 'JPEG', ext: 'jpg', mime: 'image/jpeg', group: 'Images' },
  webp: { label: 'WebP', ext: 'webp', mime: 'image/webp', group: 'Images' },
  avif: { label: 'AVIF', ext: 'avif', mime: 'image/avif', group: 'Images' },
  pdf: { label: 'PDF', ext: 'pdf', mime: 'application/pdf', group: 'Documents' },
  docx: {
    label: 'Word (DOCX)',
    ext: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    group: 'Documents',
  },
  html: { label: 'HTML', ext: 'html', mime: 'text/html', group: 'Documents' },
  md: { label: 'Markdown', ext: 'md', mime: 'text/markdown', group: 'Documents' },
  txt: { label: 'Plain text', ext: 'txt', mime: 'text/plain', group: 'Documents' },
  csv: { label: 'CSV', ext: 'csv', mime: 'text/csv', group: 'Data' },
  xlsx: {
    label: 'Excel (XLSX)',
    ext: 'xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    group: 'Data',
  },
  json: { label: 'JSON', ext: 'json', mime: 'application/json', group: 'Data' },
}

export const SOURCE_LABELS: Record<SourceKind, string> = {
  png: 'PNG image',
  jpeg: 'JPEG image',
  webp: 'WebP image',
  gif: 'GIF image',
  bmp: 'BMP image',
  avif: 'AVIF image',
  svg: 'SVG image',
  pdf: 'PDF document',
  docx: 'Word document',
  xlsx: 'Excel workbook',
  csv: 'CSV table',
  json: 'JSON data',
  markdown: 'Markdown',
  html: 'HTML page',
  text: 'Text file',
}

const RASTER: readonly SourceKind[] = ['png', 'jpeg', 'webp', 'gif', 'bmp', 'avif']
export const IMAGE_SOURCES: ReadonlySet<SourceKind> = new Set([...RASTER, 'svg'])
const DOC_SOURCES: ReadonlySet<SourceKind> = new Set(['docx', 'markdown', 'html', 'text'])
const SHEET_SOURCES: ReadonlySet<SourceKind> = new Set(['xlsx', 'csv', 'json'])

const IMAGE_TARGETS: TargetFormat[] = ['png', 'jpeg', 'webp', 'avif']
const DOC_TARGETS: TargetFormat[] = ['pdf', 'docx', 'html', 'md', 'txt']
const SHEET_TARGETS: TargetFormat[] = ['xlsx', 'csv', 'json']

/** The format a source kind would be called as a target (to exclude "convert X to X"). */
const SAME: Partial<Record<SourceKind, TargetFormat>> = {
  png: 'png',
  jpeg: 'jpeg',
  webp: 'webp',
  avif: 'avif',
  pdf: 'pdf',
  docx: 'docx',
  html: 'html',
  markdown: 'md',
  text: 'txt',
  csv: 'csv',
  xlsx: 'xlsx',
  json: 'json',
}

/** Every target a source can be converted to, in display order. */
export function targetsFor(kind: SourceKind): TargetFormat[] {
  let all: TargetFormat[]
  if (IMAGE_SOURCES.has(kind)) all = [...IMAGE_TARGETS, 'pdf', 'docx', 'html']
  else if (kind === 'pdf') all = ['docx', 'txt', 'html', 'md', 'png', 'jpeg']
  else if (DOC_SOURCES.has(kind)) all = DOC_TARGETS
  else all = [...SHEET_TARGETS, 'pdf', 'docx', 'html', 'md']
  return all.filter((t) => t !== SAME[kind])
}

/** A sensible default target for a freshly added file. */
export function defaultTarget(kind: SourceKind): TargetFormat {
  switch (kind) {
    case 'pdf':
      return 'docx'
    case 'docx':
    case 'markdown':
    case 'html':
    case 'text':
      return 'pdf'
    case 'csv':
    case 'json':
      return 'xlsx'
    case 'xlsx':
      return 'csv'
    case 'png':
      return 'jpeg'
    default:
      return IMAGE_SOURCES.has(kind) ? 'png' : 'pdf'
  }
}

/** Which intermediate model a source is read into for a given target. */
export function modelFor(kind: SourceKind, target: TargetFormat): ModelType {
  if (IMAGE_SOURCES.has(kind)) return 'image'
  if (kind === 'pdf') return IMAGE_TARGETS.includes(target) ? 'image' : 'document'
  if (SHEET_SOURCES.has(kind)) return 'sheet'
  return 'document'
}

/** Targets that can merge several inputs into a single file. */
export const COMBINABLE: ReadonlySet<TargetFormat> = new Set(['pdf', 'docx', 'html', 'md', 'txt'])

/** True when the source needs browser rendering (DOM) before the worker can take over. */
export function needsMainThread(kind: SourceKind, target: TargetFormat): boolean {
  return kind === 'svg' || (kind === 'pdf' && IMAGE_TARGETS.includes(target))
}

export interface FidelityInfo {
  level: Fidelity
  note: string
}

/** Honest description of what a conversion keeps and what it loses. */
export function fidelityOf(
  kind: SourceKind,
  target: TargetFormat,
  o: ConvertOptions,
): FidelityInfo {
  const lossyImage =
    target === 'jpeg' || target === 'avif' || (target === 'webp' && !o.webpLossless)

  if (IMAGE_SOURCES.has(kind)) {
    const firstFrame =
      kind === 'gif' || kind === 'webp' ? ' Animated images: first frame only.' : ''
    if (kind === 'svg') {
      return {
        level: 'high',
        note: `Vector drawing is rendered to pixels at ${o.dpi} DPI.${firstFrame}`,
      }
    }
    if (lossyImage) {
      return {
        level: 'high',
        note: `Lossy ${TARGETS[target].label} at quality ${o.quality}: smaller, with small invisible changes.${
          target === 'jpeg' ? ' Transparency becomes white.' : ''
        }${firstFrame}`,
      }
    }
    if (target === 'pdf' || target === 'docx' || target === 'html') {
      return {
        level: 'exact',
        note: `${kind === 'jpeg' && target !== 'html' ? 'The JPEG is embedded unchanged' : 'The image is embedded losslessly'}.${firstFrame}`,
      }
    }
    return { level: 'exact', note: `Every pixel is kept (lossless).${firstFrame}` }
  }

  if (kind === 'pdf') {
    if (target === 'png' || target === 'jpeg') {
      return {
        level: 'high',
        note: `Each page is rendered to an image at ${o.dpi} DPI${target === 'jpeg' ? ` (JPEG quality ${o.quality})` : ''}.`,
      }
    }
    return {
      level: 'approximate',
      note: 'Text, headings, paragraphs and lists are extracted and become editable. Exact layout, columns, tables, images and fonts are not kept. Scanned PDFs (no text layer) cannot be converted.',
    }
  }

  if (kind === 'docx') {
    return {
      level: 'approximate',
      note: 'Content and basic formatting (headings, bold/italic, lists, tables, images, links) are kept. Exact Word layout, fonts, headers/footers and comments are not.',
    }
  }

  if (SHEET_SOURCES.has(kind)) {
    if (SHEET_TARGETS.includes(target)) {
      return {
        level: 'exact',
        note:
          kind === 'xlsx'
            ? 'All cell values are kept. Formulas become their last computed values; formatting and charts are not kept.'
            : 'All values are kept.',
      }
    }
    return { level: 'high', note: 'Data is laid out as a table.' }
  }

  // Markdown / HTML / text → documents
  if (target === 'txt') return { level: 'high', note: 'All text is kept; formatting is removed.' }
  return {
    level: 'high',
    note:
      kind === 'html'
        ? 'Text and structure are kept. Page styling (CSS), scripts and remote images are not.'
        : 'Text and structure are kept and laid out cleanly.',
  }
}

export function replaceExtension(name: string, ext: string): string {
  const dot = name.lastIndexOf('.')
  return `${dot > 0 ? name.slice(0, dot) : name}.${ext}`
}

export function baseName(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}
