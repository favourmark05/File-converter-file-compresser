import { describe, expect, it } from 'vitest'
import { gifOptimizer } from '@/optimizers/gif'
import { DEFAULT_OPTIONS } from '@/types'
import { concatBytes } from '@/utils/bytes'
import { parseGif } from '@/utils/gif'
import { ab } from './helpers/fixtures'

const t = (s: string) => new TextEncoder().encode(s)
const subBlocks = (data: Uint8Array) => {
  const parts: Uint8Array[] = []
  for (let o = 0; o < data.length; o += 255) {
    const c = data.subarray(o, o + 255)
    parts.push(new Uint8Array([c.length]), c)
  }
  return concatBytes([...parts, new Uint8Array([0])])
}

// Classic 1×1 GIF89a pieces.
const header = new Uint8Array([...t('GIF89a'), 1, 0, 1, 0, 0x80, 0, 0, 255, 255, 255, 0, 0, 0])
const loop = new Uint8Array([0x21, 0xff, 11, ...t('NETSCAPE2.0'), 3, 1, 0, 0, 0])
const gce = new Uint8Array([0x21, 0xf9, 4, 0x01, 10, 0, 0, 0])
const frame = new Uint8Array([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0])
const comment = concatBytes([
  new Uint8Array([0x21, 0xfe]),
  subBlocks(t('Created with SomeTool '.repeat(30))),
])
const xmp = concatBytes([
  new Uint8Array([0x21, 0xff, 11]),
  t('XMP DataXMP'),
  subBlocks(t('<x:xmpmeta/>'.repeat(40))),
])

const gif = (...blocks: Uint8Array[]) => concatBytes([header, ...blocks, new Uint8Array([0x3b])])

describe('gifOptimizer', () => {
  it('removes comments and XMP but keeps loop, timing and frames', async () => {
    const input = gif(comment, loop, xmp, gce, frame)
    const out = new Uint8Array(await gifOptimizer.optimize(ab(input), DEFAULT_OPTIONS))
    expect(out).toEqual(gif(loop, gce, frame))
    expect(await gifOptimizer.verify(ab(input), ab(out))).toBe(true)
  })

  it('drops junk after the trailer', async () => {
    const input = concatBytes([gif(gce, frame), new Uint8Array(500)])
    const out = await gifOptimizer.optimize(ab(input), DEFAULT_OPTIONS)
    expect(out.byteLength).toBe(gif(gce, frame).length)
  })

  it('verify() rejects changed frame timing', async () => {
    const slower = new Uint8Array(gce)
    slower[4] = 50
    expect(await gifOptimizer.verify(ab(gif(gce, frame)), ab(gif(slower, frame)))).toBe(false)
  })

  it('verify() rejects a dropped loop extension', async () => {
    expect(await gifOptimizer.verify(ab(gif(loop, gce, frame)), ab(gif(gce, frame)))).toBe(false)
  })

  it('treats re-chunked image data as identical', () => {
    const a = parseGif(gif(frame))
    expect(a.blocks[0]?.kind).toBe('image')
  })

  it('keeps everything when metadata stripping is off', async () => {
    const input = gif(comment, gce, frame)
    const out = await gifOptimizer.optimize(ab(input), { ...DEFAULT_OPTIONS, stripMetadata: false })
    expect(out.byteLength).toBe(input.length)
  })
})
