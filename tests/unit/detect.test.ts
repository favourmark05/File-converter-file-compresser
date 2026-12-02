import { describe, expect, it } from 'vitest'
import { detectType } from '@/utils/detect'
import { formatBytes, formatPercentSaved } from '@/utils/format'
import { uniqueNames } from '@/utils/download'

const bytes = (...xs: (number | string)[]) =>
  new Uint8Array(
    xs.flatMap((x) => (typeof x === 'string' ? Array.from(x, (c) => c.charCodeAt(0)) : [x])),
  )

describe('detectType (magic bytes)', () => {
  it.each([
    ['png', bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a)],
    ['jpeg', bytes(0xff, 0xd8, 0xff, 0xe0)],
    ['webp', bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8 ')],
    ['gif', bytes('GIF89a')],
    ['pdf', bytes('%PDF-1.7')],
    ['svg', bytes('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    [
      'svg',
      bytes(
        '<?xml version="1.0"?>\n<!-- c -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">\n<svg>',
      ),
    ],
    ['generic', bytes('hello world')],
    ['generic', bytes('<html><svg></svg></html>')],
  ])('detects %s', (kind, head) => {
    expect(detectType(head).kind).toBe(kind)
  })

  it('flags already-compressed containers', () => {
    expect(detectType(bytes('PK', 3, 4)).alreadyCompressed).toBe(true)
    expect(detectType(bytes(0, 0, 0, 0x18, 'ftypmp42')).alreadyCompressed).toBe(true)
    expect(detectType(bytes('plain text')).alreadyCompressed).toBeUndefined()
  })
})

describe('formatting helpers', () => {
  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')
  })
  it('formats savings and never goes negative', () => {
    expect(formatPercentSaved(1000, 750)).toBe('25.0%')
    expect(formatPercentSaved(1000, 1200)).toBe('0.0%')
  })
  it('deduplicates ZIP entry names', () => {
    expect(uniqueNames(['a.png', 'A.png', 'b', 'b'])).toEqual(['a.png', 'A (2).png', 'b', 'b (2)'])
  })
})
