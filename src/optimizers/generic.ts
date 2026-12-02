import { Gzip, gunzipSync } from 'fflate'
import type { OptimizeContext, OptimizeOptions, Optimizer } from '@/types'
import { bytesEqual, toArrayBuffer } from '@/utils/bytes'
import { sha256Hex } from '@/utils/hash'

const CHUNK = 1 << 20

/**
 * Any other file: wraps it in a GZIP archive (DEFLATE, maximum effort). Extracting the
 * `.gz` returns the exact original bytes – verified by decompressing and comparing hashes.
 */
export const genericOptimizer: Optimizer = {
  id: 'gzip',
  verification: 'Archive decompressed; SHA-256 matches the original exactly',

  supports: () => true,
  outputName: (name) => `${name}.gz`,
  outputMime: () => 'application/gzip',

  async optimize(input: ArrayBuffer, _options: OptimizeOptions, ctx?: OptimizeContext) {
    const parts: Uint8Array[] = []
    const gz = new Gzip(
      { level: 9, mem: 12, filename: ctx?.fileName ? latin1(ctx.fileName) : undefined },
      (chunk) => {
        parts.push(chunk)
      },
    )
    const bytes = new Uint8Array(input)
    for (let o = 0; o < bytes.length; o += CHUNK) {
      const end = Math.min(bytes.length, o + CHUNK)
      gz.push(bytes.subarray(o, end), end === bytes.length)
      ctx?.progress(end / bytes.length, 'Compressing')
    }
    let total = 0
    for (const p of parts) total += p.length
    const out = new Uint8Array(total)
    let o = 0
    for (const p of parts) {
      out.set(p, o)
      o += p.length
    }
    return toArrayBuffer(out)
  },

  async verify(original: ArrayBuffer, output: ArrayBuffer) {
    try {
      const restored = gunzipSync(new Uint8Array(output))
      const a = new Uint8Array(original)
      if (!bytesEqual(a, restored)) return false
      return (await sha256Hex(a)) === (await sha256Hex(restored))
    } catch {
      return false
    }
  },
}

/** GZIP stores the original name in ISO-8859-1; replace anything else. */
function latin1(name: string): string {
  return name.replace(/[^\x20-\x7e\xa0-\xff]/g, '_')
}
