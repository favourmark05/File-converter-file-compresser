/**
 * Vitest setup: in Node there is no `fetch` for file:// URLs, so WASM codecs are
 * initialised from bytes on disk before any optimizer asks for them. The codec modules
 * cache their instance, so the optimizers' own lazy `init()` calls then resolve instantly.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const pkgDir = (name: string) => dirname(require.resolve(`${name}/package.json`))

// Minimal ImageData for Node (used by the WebP / mozjpeg wrappers).
if (typeof globalThis.ImageData === 'undefined') {
  class NodeImageData {
    readonly colorSpace = 'srgb'
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {}
  }
  ;(globalThis as Record<string, unknown>).ImageData = NodeImageData
}

const oxipng = await import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js')
await oxipng.default(
  readFileSync(join(pkgDir('@jsquash/oxipng'), 'codec/pkg/squoosh_oxipng_bg.wasm')),
)

// Emscripten codecs (WebP, mozjpeg): hand them precompiled modules.
const compile = (pkg: string, file: string) =>
  WebAssembly.compile(readFileSync(join(pkgDir(pkg), file)))
const [webpDec, webpEnc, webpEncSimd, jpegDec, jpegEnc] = await Promise.all([
  import('@jsquash/webp/decode.js'),
  import('@jsquash/webp/encode.js'),
  compile('@jsquash/webp', 'codec/enc/webp_enc_simd.wasm'),
  import('@jsquash/jpeg/decode.js'),
  import('@jsquash/jpeg/encode.js'),
])
await webpDec.init(await compile('@jsquash/webp', 'codec/dec/webp_dec.wasm'))
await (webpEnc.init as (m: WebAssembly.Module) => Promise<unknown>)(webpEncSimd)
await (jpegDec.init as (m: WebAssembly.Module) => Promise<void>)(
  await compile('@jsquash/jpeg', 'codec/dec/mozjpeg_dec.wasm'),
)
await (jpegEnc.init as (m: WebAssembly.Module) => Promise<void>)(
  await compile('@jsquash/jpeg', 'codec/enc/mozjpeg_enc.wasm'),
)

// AVIF (used by image conversion).
const [avifDec, avifEnc] = await Promise.all([
  import('@jsquash/avif/decode.js'),
  import('@jsquash/avif/encode.js'),
])
await (avifDec.init as (m: WebAssembly.Module) => Promise<void>)(
  await compile('@jsquash/avif', 'codec/dec/avif_dec.wasm'),
)
await (avifEnc.init as (m: WebAssembly.Module) => Promise<void>)(
  await compile('@jsquash/avif', 'codec/enc/avif_enc.wasm'),
)

// pdf.js v6 uses ES2025 Uint8Array#toHex; the app polyfills it in its pdf.js loaders.
const { ensureUint8ArrayToHex } = await import('@/utils/polyfills')
ensureUint8ArrayToHex()
