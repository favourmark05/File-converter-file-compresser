import { DEFAULT_OPTIONS, SkipError, type OptimizeOptions, type Optimizer } from '@/types'
import { toArrayBuffer } from '@/utils/bytes'

/**
 * SVG: SVGO restricted to plugins that cannot change rendering – removing comments,
 * <metadata>, editor namespaces (Inkscape, Illustrator, Sketch…), the XML declaration,
 * redundant whitespace, and newlines inside attribute values. Geometry, numbers, styles,
 * IDs, titles and descriptions are never touched.
 */
export const svgOptimizer: Optimizer = {
  id: 'svg',
  verification: 'Both files parsed; the rendered element tree, attributes and text are identical',

  supports: (mime) => mime === 'image/svg+xml',

  async optimize(input: ArrayBuffer, options: OptimizeOptions) {
    const source = decodeUtf8(input)
    const { optimize } = await import('svgo/browser')
    const plugins = options.stripMetadata
      ? ([
          'removeComments',
          'removeMetadata',
          'removeEditorsNSData',
          'removeXMLProcInst',
          'cleanupAttrs',
        ] as const)
      : (['cleanupAttrs'] as const)
    const { data } = optimize(source, {
      multipass: false,
      plugins: [...plugins],
      js2svg: { pretty: false, eol: 'lf' },
    })
    return toArrayBuffer(new TextEncoder().encode(data))
  },

  async verify(
    original: ArrayBuffer,
    output: ArrayBuffer,
    _options: OptimizeOptions = DEFAULT_OPTIONS,
  ) {
    try {
      const [a, b] = await Promise.all([
        canonicalSvg(decodeUtf8(original)),
        canonicalSvg(decodeUtf8(output)),
      ])
      return a === b
    } catch {
      return false
    }
  },
}

function decodeUtf8(buf: ArrayBuffer): string {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    throw new SkipError(
      'This SVG is not UTF-8 encoded; it is left untouched to avoid breaking its text.',
    )
  }
  const decl = /^\uFEFF?\s*<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(text)
  if (decl && !/^utf-?8$/i.test(decl[1] ?? '')) {
    throw new SkipError(
      `This SVG declares ${decl[1]} encoding; it is left untouched to avoid breaking its text.`,
    )
  }
  return text
}

const SVG_NS = 'http://www.w3.org/2000/svg'
/** Elements whose character data is rendered or interpreted. */
const TEXT_ELEMENTS = new Set([
  'text',
  'tspan',
  'textPath',
  'tref',
  'altGlyph',
  'title',
  'desc',
  'style',
  'script',
  'a',
])

type XmlNode = {
  nodeType: number
  nodeValue: string | null
  namespaceURI?: string | null
  localName?: string | null
  childNodes: ArrayLike<XmlNode>
  attributes?: ArrayLike<{
    name: string
    namespaceURI: string | null
    localName: string | null
    value: string
  }>
}

/**
 * Serializes the parts of an SVG document that can affect rendering into a canonical string.
 * Ignored: comments, processing instructions, <metadata>, editor-namespace elements and
 * attributes, namespace declarations (namespaces are compared resolved), attribute order,
 * insignificant whitespace.
 */
export async function canonicalSvg(source: string): Promise<string> {
  const [{ DOMParser }, { _collections }] = await Promise.all([
    import('@xmldom/xmldom'),
    import('svgo/browser'),
  ])
  const editorNs: ReadonlySet<string> = _collections.editorNamespaces
  const doc = new DOMParser({
    onError: (level: string, msg: string) => {
      if (level !== 'warning') throw new Error(msg)
    },
  }).parseFromString(source, 'image/svg+xml') as unknown as { documentElement: XmlNode | null }
  const root = doc.documentElement
  if (!root || root.localName !== 'svg') throw new Error('not an SVG document')

  const out: string[] = []
  const walk = (el: XmlNode, inText: boolean) => {
    const ns = el.namespaceURI ?? ''
    const name = el.localName ?? ''
    if (editorNs.has(ns) || (ns === SVG_NS && name === 'metadata')) return
    const attrs = Array.from(el.attributes ?? [])
      .filter(
        (a) =>
          a.name !== 'xmlns' && !a.name.startsWith('xmlns:') && !editorNs.has(a.namespaceURI ?? ''),
      )
      .map(
        (a) =>
          `{${a.namespaceURI ?? ''}}${a.localName ?? a.name}=${JSON.stringify(a.value.replace(/\s+/g, ' ').trim())}`,
      )
      .sort()
    out.push(`<{${ns}}${name} ${attrs.join(' ')}>`)
    const textContext = inText || TEXT_ELEMENTS.has(name)
    let text = ''
    const flush = () => {
      if (!text) return
      if (textContext) out.push(JSON.stringify(text))
      else if (text.trim()) out.push(JSON.stringify(text.trim()))
      text = ''
    }
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 3 || child.nodeType === 4) text += child.nodeValue ?? ''
      else if (child.nodeType === 1) {
        flush()
        walk(child, textContext)
      }
    }
    flush()
    out.push('</>')
  }
  walk(root, false)
  return out.join('')
}
