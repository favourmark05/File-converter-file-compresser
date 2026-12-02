// Generates e2e/fixtures/lossless-fast.webp: a lossless WebP encoded at the lowest effort,
// which SlimFile can losslessly re-encode smaller. Run: node scripts/make-webp-fixture.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const dir = dirname(require.resolve('@jsquash/webp/package.json'))
globalThis.ImageData ??= class {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height })
  }
}
const enc = await import('@jsquash/webp/encode.js')
await enc.init(await WebAssembly.compile(readFileSync(join(dir, 'codec/enc/webp_enc_simd.wasm'))))
const w = 96
const h = 64
const px = new Uint8ClampedArray(w * h * 4)
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    px.set([x * 2, y * 3, (x ^ y) & 0xff, 255], i)
  }
const out = await enc.default(new ImageData(px, w, h), { lossless: 1, method: 0, quality: 0, exact: 1 })
writeFileSync(new URL('../e2e/fixtures/lossless-fast.webp', import.meta.url), new Uint8Array(out))
console.log('wrote', out.byteLength, 'bytes')
