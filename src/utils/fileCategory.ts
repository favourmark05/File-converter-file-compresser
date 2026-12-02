/** Visual category of a file, used only to tint its type tag (the tag text still names the type). */
export type FileCategory = 'image' | 'doc' | 'data' | 'other'

const IMAGE = new Set(['png', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif'])
const DOC = new Set(['pdf', 'docx', 'markdown', 'html', 'text', 'md', 'txt', 'doc', 'htm'])
const DATA = new Set(['xlsx', 'csv', 'json', 'tsv', 'xml', 'xls'])

export function fileCategory(kind: string | undefined, name = ''): FileCategory {
  const k = kind && kind !== 'generic' ? kind.toLowerCase() : extensionOf(name)
  if (IMAGE.has(k) || k === 'jpg') return 'image'
  if (DOC.has(k)) return 'doc'
  if (DATA.has(k)) return 'data'
  return 'other'
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** Tailwind classes for a type tag in each category. */
export const CATEGORY_TAG: Record<FileCategory, string> = {
  image: 'border-cat-image/25 bg-cat-image-wash text-cat-image',
  doc: 'border-cat-doc/25 bg-cat-doc-wash text-cat-doc',
  data: 'border-cat-data/25 bg-cat-data-wash text-cat-data',
  other: 'border-rule bg-wash text-ink-2',
}
