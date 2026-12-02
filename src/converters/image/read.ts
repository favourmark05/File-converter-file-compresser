import type { ImageModel, SourceKind } from '@/types/convert'
import { canonicalRow, decodePng } from '@/utils/png'
import { decodeGifFirstFrame } from '@/utils/gif'
import { findFrame, isExif, parseJpeg } from '@/utils/jpeg/parse'
import { readTiffOrientation } from '@/utils/exif'
import { isAnimated, parseWebp } from '@/utils/webp'

/** Decodes any supported raster image to RGBA8 with EXIF orientation applied. */
export async function readImage(kind: SourceKind, buffer: ArrayBuffer): Promise<ImageModel> {
  const bytes = new Uint8Array(buffer)
  switch (kind) {
    case 'png': {
      const png = decodePng(bytes)
      const { width, height } = png.header
      const data = new Uint8ClampedArray(width * height * 4)
      const row = new Uint16Array(width * 4)
      for (let y = 0; y < height; y++) {
        canonicalRow(png, y, row)
        for (let i = 0; i < row.length; i++) data[y * width * 4 + i] = (row[i] ?? 0) >> 8
      }
      const warnings =
        png.header.bitDepth === 16 ? ['16-bit colour depth is reduced to 8 bits.'] : undefined
      return {
        type: 'image',
        width,
        height,
        data,
        passthrough: { mime: 'image/png', bytes },
        warnings,
      }
    }
    case 'jpeg': {
      const { loadMozjpeg } = await import('@/utils/codecs')
      const items = parseJpeg(bytes).items
      const frame = findFrame(items)
      let img
      try {
        img = await (await loadMozjpeg()).decode(buffer, true)
      } catch {
        img = await decodeWithBrowser(bytes, 'image/jpeg') // e.g. CMYK JPEGs
      }
      // The original JPEG can be embedded unchanged (no recompression) when no rotation was
      // applied and its colours are RGB/grey.
      const exif = items.find((it) => it.kind === 'segment' && isExif(it.marker, it.data))
      const orientation =
        exif?.kind === 'segment' ? (readTiffOrientation(exif.data.subarray(6)) ?? 1) : 1
      const embeddable = orientation === 1 && frame.components.length !== 4
      return {
        type: 'image',
        width: img.width,
        height: img.height,
        data: img.data,
        passthrough: embeddable ? { mime: 'image/jpeg', bytes } : undefined,
      }
    }
    case 'webp': {
      const animated = isAnimated(parseWebp(bytes))
      let img
      if (animated) img = await decodeWithBrowser(bytes, 'image/webp')
      else {
        const { loadWebp } = await import('@/utils/codecs')
        img = await (await loadWebp()).decode(buffer)
      }
      return {
        type: 'image',
        width: img.width,
        height: img.height,
        data: img.data,
        warnings: animated ? ['Animated WebP: only the first frame was converted.'] : undefined,
      }
    }
    case 'gif': {
      const f = decodeGifFirstFrame(bytes)
      return {
        type: 'image',
        width: f.width,
        height: f.height,
        data: f.rgba,
        warnings:
          f.frameCount > 1
            ? [`Animated GIF (${f.frameCount} frames): only the first frame was converted.`]
            : undefined,
      }
    }
    case 'avif': {
      try {
        const { loadAvif } = await import('@/utils/codecs')
        const img = await (await loadAvif()).decode(buffer)
        return { type: 'image', width: img.width, height: img.height, data: img.data }
      } catch {
        const img = await decodeWithBrowser(bytes, 'image/avif')
        return { type: 'image', width: img.width, height: img.height, data: img.data }
      }
    }
    default: {
      const img = await decodeWithBrowser(bytes, kind === 'bmp' ? 'image/bmp' : `image/${kind}`)
      return { type: 'image', width: img.width, height: img.height, data: img.data }
    }
  }
}

/** Browser decoder fallback (BMP, CMYK JPEG, animated WebP, …) – available in windows and workers. */
export async function decodeWithBrowser(
  bytes: Uint8Array,
  mime: string,
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  if (typeof createImageBitmap === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    throw new Error(`This browser cannot decode ${mime} images.`)
  }
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }), {
      premultiplyAlpha: 'none',
    })
  } catch {
    throw new Error(
      `The image could not be decoded – it may be corrupt or use an unsupported variant of ${mime}.`,
    )
  }
  const canvas = new OffscreenCanvas(bmp.width, bmp.height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available.')
  ctx.drawImage(bmp, 0, 0)
  bmp.close()
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return { width: canvas.width, height: canvas.height, data }
}
