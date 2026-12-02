/**
 * Lazy loaders for WASM codecs. Each codec is downloaded and compiled only the first time a
 * file that needs it is processed, then cached for the lifetime of the worker.
 */

export interface OxipngCodec {
  optimise(data: Uint8Array, level: number, interlace: boolean, optimiseAlpha: boolean): Uint8Array
  /** Encodes raw RGBA8 pixels to an optimized PNG (lossless). */
  optimiseRaw(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    level: number,
    interlace: boolean,
    optimiseAlpha: boolean,
  ): Uint8Array
}

export interface RgbaImage {
  data: Uint8ClampedArray
  width: number
  height: number
}

export interface WebpCodec {
  decode(data: ArrayBuffer): Promise<RgbaImage>
  encodeLossless(image: RgbaImage, effort: number): Promise<ArrayBuffer>
  encodeLossy(image: RgbaImage, quality: number): Promise<ArrayBuffer>
}

export interface JpegCodec {
  /**
   * Decodes to RGBA. With `applyOrientation`, the EXIF orientation is applied to the pixels
   * (for conversion); without it, pixels are returned exactly as stored (for re-encoding with
   * the orientation tag carried over).
   */
  decode(data: ArrayBuffer, applyOrientation?: boolean): Promise<RgbaImage>
  /**
   * Encodes RGBA. By default chroma is kept at full resolution (4:4:4); `chroma: '420'` halves it
   * (standard for photos, much smaller). `grayscale` writes a single-channel JPEG.
   */
  encode(image: RgbaImage, quality: number, opts?: JpegEncodeOptions): Promise<ArrayBuffer>
}

export interface JpegEncodeOptions {
  chroma?: '444' | '420'
  grayscale?: boolean
}

export interface AvifCodec {
  decode(data: ArrayBuffer): Promise<RgbaImage>
  encode(image: RgbaImage, quality: number): Promise<ArrayBuffer>
}

let oxipng: Promise<OxipngCodec> | undefined
let webp: Promise<WebpCodec> | undefined
let jpeg: Promise<JpegCodec> | undefined
let avif: Promise<AvifCodec> | undefined

export function loadOxipng(): Promise<OxipngCodec> {
  oxipng ??= (async () => {
    // The single-threaded build: parallelism comes from SlimFile's own worker pool.
    const mod = await import('@jsquash/oxipng/codec/pkg/squoosh_oxipng.js')
    await mod.default()
    return { optimise: mod.optimise, optimiseRaw: mod.optimise_raw }
  })()
  oxipng.catch(() => (oxipng = undefined))
  return oxipng
}

function toImageData(img: RgbaImage): ImageData {
  if (typeof ImageData !== 'undefined' && img instanceof ImageData) return img
  return new ImageData(new Uint8ClampedArray(img.data), img.width, img.height)
}

export function loadWebp(): Promise<WebpCodec> {
  webp ??= (async () => {
    const [dec, enc] = await Promise.all([
      import('@jsquash/webp/decode.js'),
      import('@jsquash/webp/encode.js'),
    ])
    return {
      decode: (data) => dec.default(data),
      encodeLossless: (image, effort) =>
        enc.default(toImageData(image), {
          lossless: 1,
          // In lossless mode `quality` controls compression effort (0‥100).
          quality: 100,
          method: effort,
          // Preserve RGB values under fully transparent pixels – required for bit-exactness.
          exact: 1,
        }),
      encodeLossy: (image, quality) =>
        enc.default(toImageData(image), { quality, method: 6, use_sharp_yuv: 1 }),
    }
  })()
  webp.catch(() => (webp = undefined))
  return webp
}

export function loadMozjpeg(): Promise<JpegCodec> {
  jpeg ??= (async () => {
    const [dec, enc] = await Promise.all([
      import('@jsquash/jpeg/decode.js'),
      import('@jsquash/jpeg/encode.js'),
    ])
    return {
      // jsquash's `preserveOrientation: true` means "rotate the pixels per the EXIF tag".
      decode: (data, applyOrientation = false) =>
        dec.default(data, { preserveOrientation: applyOrientation }),
      encode: (image, quality, opts = {}) =>
        enc.default(toImageData(image), {
          quality,
          progressive: true,
          optimize_coding: true,
          // 4:4:4 chroma (default) keeps colour edges intact – part of keeping changes invisible.
          auto_subsample: false,
          chroma_subsample: opts.chroma === '420' ? 2 : 1,
          trellis_multipass: true,
          // MozJpegColorSpace: 1 = grayscale, 3 = YCbCr
          color_space: opts.grayscale ? 1 : 3,
        }),
    }
  })()
  jpeg.catch(() => (jpeg = undefined))
  return jpeg
}

export function loadAvif(): Promise<AvifCodec> {
  avif ??= (async () => {
    const [dec, enc] = await Promise.all([
      import('@jsquash/avif/decode.js'),
      import('@jsquash/avif/encode.js'),
    ])
    return {
      decode: async (data) => {
        const img = await dec.default(data)
        if (!img) throw new Error('Could not decode AVIF image')
        return img
      },
      encode: (image, quality) => enc.default(toImageData(image), { quality, speed: 6 }),
    }
  })()
  avif.catch(() => (avif = undefined))
  return avif
}
