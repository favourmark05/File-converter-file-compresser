import { describe, expect, it } from 'vitest'
import { extensionOf, savingsBucket, sizeBucket, track } from '@/utils/analytics'

describe('analytics helpers', () => {
  it('buckets sizes coarsely', () => {
    expect(sizeBucket(10)).toBe('<100 KB')
    expect(sizeBucket(500 * 1024)).toBe('100 KB–1 MB')
    expect(sizeBucket(5 * 1024 * 1024)).toBe('1–10 MB')
    expect(sizeBucket(50 * 1024 * 1024)).toBe('10–100 MB')
    expect(sizeBucket(200 * 1024 * 1024)).toBe('>100 MB')
  })

  it('buckets savings in 10% steps', () => {
    expect(savingsBucket(100, 100)).toBe('0%')
    expect(savingsBucket(100, 120)).toBe('0%')
    expect(savingsBucket(100, 56)).toBe('40–50%')
    expect(savingsBucket(100, 0)).toBe('90–100%')
    expect(savingsBucket(0, 0)).toBe('0%')
  })

  it('reports only the extension, never the name', () => {
    expect(extensionOf('My Tax Return.PDF')).toBe('pdf')
    expect(extensionOf('archive')).toBe('none')
    expect(extensionOf('.bashrc')).toBe('none')
    expect(extensionOf('weird.secret-name here')).toBe('other')
  })

  it('track is a silent no-op when analytics are disabled', () => {
    expect(() => track('Compress', { format: 'png' })).not.toThrow()
  })
})
