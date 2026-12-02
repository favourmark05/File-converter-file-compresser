import type { ConvertOptions, DocImage, DocModel, ImageModel, SourceKind } from '@/types/convert'

export type ImageTarget = 'png' | 'jpeg' | 'webp' | 'avif'

/** RGBA composited onto white – for formats without transparency (JPEG). */
export function flattenOnWhite(img: ImageModel): ImageModel {
  const data = new Uint8ClampedArray(img.data.length)
  for (let i = 0; i < data.length; i += 4) {
    const a = (img.data[i + 3] ?? 255) / 255
    data[i] = Math.round((img.data[i] ?? 0) * a + 255 * (1 - a))
    data[i + 1] = Math.round((img.data[i + 1] ?? 0) * a + 255 * (1 - a))
    data[i + 2] = Math.round((img.data[i + 2] ?? 0) * a + 255 * (1 - a))
    data[i + 3] = 255
  }
  return { ...img, data }
}

function hasAlpha(img: ImageModel): boolean {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] !== 255) return true
  return false
}

export async function encodeImage(
  img: ImageModel,
  target: ImageTarget,
  o: ConvertOptions,
): Promise<Uint8Array> {
  const codecs = await import('@/utils/codecs')
  switch (target) {
    case 'png': {
      const oxipng = await codecs.loadOxipng()
      // Level 2 keeps conversion fast; the "Compress" mode can squeeze further.
      return oxipng.optimiseRaw(img.data, img.width, img.height, 2, false, false)
    }
    case 'jpeg': {
      const src = hasAlpha(img) ? flattenOnWhite(img) : img
      return new Uint8Array(await (await codecs.loadMozjpeg()).encode(src, o.quality))
    }
    case 'webp': {
      const webp = await codecs.loadWebp()
      return new Uint8Array(
        o.webpLossless ? await webp.encodeLossless(img, 4) : await webp.encodeLossy(img, o.quality),
      )
    }
    case 'avif':
      return new Uint8Array(await (await codecs.loadAvif()).encode(img, o.quality))
  }
}

/** An image ready to embed in a document: the original JPEG/PNG when possible, else lossless PNG. */
export async function toDocImage(
  img: ImageModel,
  o: ConvertOptions,
  alt?: string,
): Promise<DocImage> {
  if (img.passthrough) return { ...img.passthrough, width: img.width, height: img.height, alt }
  return {
    mime: 'image/png',
    bytes: await encodeImage(img, 'png', o),
    width: img.width,
    height: img.height,
    alt,
  }
}

/** Ensures every image in a document is PNG or JPEG (what PDF/DOCX writers can embed). */
export async function normalizeDocImages(doc: DocModel, o: ConvertOptions): Promise<DocModel> {
  const { readImage } = await import('./read')
  const kinds: Record<string, SourceKind> = {
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/bmp': 'bmp',
    'image/avif': 'avif',
  }
  const blocks = []
  for (const b of doc.blocks) {
    if (b.type !== 'image' || b.image.mime === 'image/png' || b.image.mime === 'image/jpeg') {
      blocks.push(b)
      continue
    }
    const kind = kinds[b.image.mime]
    try {
      if (!kind) throw new Error('unsupported')
      const model = await readImage(kind, b.image.bytes.slice().buffer)
      blocks.push({
        type: 'image' as const,
        image: await toDocImage({ ...model, passthrough: undefined }, o, b.image.alt),
      })
    } catch {
      doc.warnings = [
        ...(doc.warnings ?? []),
        `An embedded ${b.image.mime} image could not be converted and was skipped.`,
      ]
    }
  }
  return { ...doc, blocks }
}
