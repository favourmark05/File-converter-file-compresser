import { describe, expect, it } from 'vitest'
import { svgOptimizer, canonicalSvg } from '@/optimizers/svg'
import { DEFAULT_OPTIONS } from '@/types'
import { processBuffer } from '@/workers/pipeline'

const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer
const dec = (b: ArrayBuffer) => new TextDecoder().decode(b)

const inkscapeSvg = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape (http://www.inkscape.org/) -->
<svg
   width="100"
   height="100"
   viewBox="0 0 100 100"
   version="1.1"
   id="svg1"
   inkscape:version="1.3 (0e150ed6c4, 2023-07-21)"
   sodipodi:docname="drawing.svg"
   xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
   xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
   xmlns:xlink="http://www.w3.org/1999/xlink"
   xmlns="http://www.w3.org/2000/svg"
   xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
   xmlns:cc="http://creativecommons.org/ns#"
   xmlns:dc="http://purl.org/dc/elements/1.1/">
  <sodipodi:namedview id="namedview1" pagecolor="#ffffff" inkscape:zoom="2.1" inkscape:cx="50" inkscape:cy="50" />
  <metadata id="metadata1">
    <rdf:RDF><cc:Work rdf:about=""><dc:format>image/svg+xml</dc:format></cc:Work></rdf:RDF>
  </metadata>
  <defs id="defs1"><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs>
  <g inkscape:label="Layer 1" inkscape:groupmode="layer" id="layer1">
    <!-- the circle -->
    <circle cx="50" cy="50" r="40.123456" fill="url(#g)" id="c1" />
    <use xlink:href="#c1" x="5" />
    <text x="10" y="90" xml:space="preserve">Hello   <tspan font-weight="bold">world</tspan> !</text>
  </g>
</svg>
`

describe('svgOptimizer', () => {
  it('removes editor data and comments, keeps geometry exactly', async () => {
    const out = dec(await svgOptimizer.optimize(enc(inkscapeSvg), DEFAULT_OPTIONS))
    expect(out.length).toBeLessThan(inkscapeSvg.length * 0.7)
    expect(out).not.toMatch(/inkscape|sodipodi|<!--|metadata/)
    expect(out).toContain('r="40.123456"') // no precision loss
    expect(out).toContain('Hello   ') // text whitespace preserved
    expect(await svgOptimizer.verify(enc(inkscapeSvg), enc(out))).toBe(true)
  })

  it('verify() rejects changed geometry', async () => {
    const changed = inkscapeSvg.replace('r="40.123456"', 'r="40.12"')
    expect(await svgOptimizer.verify(enc(inkscapeSvg), enc(changed))).toBe(false)
  })

  it('verify() rejects changed text whitespace', async () => {
    const changed = inkscapeSvg.replace('Hello   ', 'Hello ')
    expect(await svgOptimizer.verify(enc(inkscapeSvg), enc(changed))).toBe(false)
  })

  it('verify() rejects a broken xlink namespace', async () => {
    const out = dec(await svgOptimizer.optimize(enc(inkscapeSvg), DEFAULT_OPTIONS))
    const broken = out.replace(/ xmlns:xlink="[^"]+"/, '')
    expect(await svgOptimizer.verify(enc(inkscapeSvg), enc(broken))).toBe(false)
  })

  it('canonical form ignores attribute order and namespace prefixes', async () => {
    const a = await canonicalSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="2"/></svg>',
    )
    const b = await canonicalSvg(
      '<s:svg xmlns:s="http://www.w3.org/2000/svg"><s:rect height="2" width="1"/></s:svg>',
    )
    expect(a).toBe(b)
  })

  it('leaves non-UTF-8 SVGs untouched', async () => {
    const latin =
      '<?xml version="1.0" encoding="ISO-8859-1"?><svg xmlns="http://www.w3.org/2000/svg"><!-- x --></svg>'
    const r = await processBuffer(enc(latin), 'a.svg', DEFAULT_OPTIONS)
    expect(r.status).toBe('no-gain')
    expect(r.message).toMatch(/ISO-8859-1/)
  })
})
