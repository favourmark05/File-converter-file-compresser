import { describe, expect, it } from 'vitest'
import { gunzipSync } from 'fflate'
import { genericOptimizer } from '@/optimizers/generic'
import { DEFAULT_OPTIONS } from '@/types'
import { processBuffer } from '@/workers/pipeline'
import { ab, noise } from './helpers/fixtures'

const csv = new TextEncoder().encode(
  'id,name,value\n' +
    Array.from({ length: 2000 }, (_, i) => `${i},item ${i},${i * 3.5}`).join('\n'),
)

describe('genericOptimizer (gzip)', () => {
  it('compresses text and round-trips exactly', async () => {
    const out = await genericOptimizer.optimize(ab(csv), DEFAULT_OPTIONS, {
      fileName: 'data.csv',
      progress: () => {},
    })
    expect(out.byteLength).toBeLessThan(csv.length / 2)
    expect(gunzipSync(new Uint8Array(out))).toEqual(csv)
    expect(await genericOptimizer.verify(ab(csv), out)).toBe(true)
    expect(genericOptimizer.outputName!('data.csv')).toBe('data.csv.gz')
  })

  it('verify() rejects an archive of different content', async () => {
    const other = csv.slice()
    other[100] = 0x41
    const out = await genericOptimizer.optimize(ab(other), DEFAULT_OPTIONS)
    expect(await genericOptimizer.verify(ab(csv), out)).toBe(false)
  })

  it('pipeline: random data reports no-gain and returns no output', async () => {
    const r = await processBuffer(ab(noise(50_000)), 'random.bin', DEFAULT_OPTIONS)
    expect(r.status).toBe('no-gain')
    expect(r.output).toBeUndefined()
  })

  it('pipeline: already-compressed formats are skipped', async () => {
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...noise(1000)])
    const r = await processBuffer(ab(zip), 'a.docx', DEFAULT_OPTIONS)
    expect(r.status).toBe('no-gain')
    expect(r.message).toMatch(/already compressed/)
  })

  it('pipeline: names the output .gz', async () => {
    const r = await processBuffer(ab(csv), 'data.csv', DEFAULT_OPTIONS)
    expect(r.status).toBe('verified')
    expect(r.outputName).toBe('data.csv.gz')
    expect(r.outputMime).toBe('application/gzip')
  })
})
