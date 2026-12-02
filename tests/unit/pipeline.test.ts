import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_OPTIONS, SkipError, type Optimizer } from '@/types'
import { processBuffer } from '@/workers/pipeline'
import { ab } from './helpers/fixtures'

const input = ab(new TextEncoder().encode('some plain text content that is long enough'))

function fake(overrides: Partial<Optimizer>): Optimizer {
  return {
    id: 'fake',
    verification: 'fake check',
    supports: () => true,
    optimize: async (buf) => buf.slice(0, buf.byteLength - 5),
    verify: async () => true,
    ...overrides,
  }
}

describe('processBuffer guarantees', () => {
  it('returns verified output when smaller and verified', async () => {
    const r = await processBuffer(input, 'a.txt', DEFAULT_OPTIONS, undefined, [fake({})])
    expect(r.status).toBe('verified')
    expect(r.output!.byteLength).toBe(input.byteLength - 5)
    expect(r.verification).toBe('fake check')
  })

  it('never returns a larger file', async () => {
    const opt = fake({ optimize: async (buf) => new Uint8Array(buf.byteLength + 10).buffer })
    const verify = vi.spyOn(opt, 'verify')
    const r = await processBuffer(input, 'a.txt', DEFAULT_OPTIONS, undefined, [opt])
    expect(r.status).toBe('no-gain')
    expect(r.output).toBeUndefined()
    expect(verify).not.toHaveBeenCalled()
  })

  it('never returns an equal-size file', async () => {
    const r = await processBuffer(input, 'a.txt', DEFAULT_OPTIONS, undefined, [
      fake({ optimize: async (b) => b.slice(0) }),
    ])
    expect(r.status).toBe('no-gain')
  })

  it('discards output that fails verification', async () => {
    const r = await processBuffer(input, 'a.txt', DEFAULT_OPTIONS, undefined, [
      fake({ verify: async () => false }),
    ])
    expect(r.status).toBe('failed')
    expect(r.output).toBeUndefined()
    expect(r.message).toMatch(/Verification failed/)
  })

  it('discards output when verification throws', async () => {
    const r = await processBuffer(input, 'a.txt', DEFAULT_OPTIONS, undefined, [
      fake({
        verify: async () => {
          throw new Error('boom')
        },
      }),
    ])
    expect(r.status).toBe('failed')
    expect(r.output).toBeUndefined()
  })

  it('treats SkipError as no-gain with its reason', async () => {
    const r = await processBuffer(input, 'a.txt', DEFAULT_OPTIONS, undefined, [
      fake({
        optimize: async () => {
          throw new SkipError('left alone on purpose')
        },
      }),
    ])
    expect(r).toMatchObject({ status: 'no-gain', message: 'left alone on purpose' })
  })

  it('reports optimizer errors as failed', async () => {
    const r = await processBuffer(input, 'a.txt', DEFAULT_OPTIONS, undefined, [
      fake({
        optimize: async () => {
          throw new Error('invalid header')
        },
      }),
    ])
    expect(r.status).toBe('failed')
  })

  it('reports progress monotonically up to 1', async () => {
    const seen: number[] = []
    await processBuffer(input, 'a.txt', DEFAULT_OPTIONS, (p) => seen.push(p), [fake({})])
    expect(seen.at(-1)).toBe(1)
    expect([...seen].sort((a, b) => a - b)).toEqual(seen)
  })

  it('handles empty files', async () => {
    const r = await processBuffer(new ArrayBuffer(0), 'empty', DEFAULT_OPTIONS)
    expect(r.status).toBe('no-gain')
  })
})
