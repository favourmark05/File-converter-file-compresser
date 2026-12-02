import { DEFAULT_OPTIONS, type OptimizeOptions, type Optimizer } from '@/types'
import { toArrayBuffer } from '@/utils/bytes'
import { gifRenderingEqual, isRenderingBlock, parseGif, serializeGif } from '@/utils/gif'

/**
 * GIF: removes comment blocks, non-playback application data (XMP, editor data) and any
 * junk after the trailer. Frames, palettes, timing and loop settings are kept byte-for-byte.
 */
export const gifOptimizer: Optimizer = {
  id: 'gif',
  verification: 'Palettes, frame timing and compressed image data compared byte-for-byte',

  supports: (mime) => mime === 'image/gif',

  async optimize(input: ArrayBuffer, options: OptimizeOptions) {
    const gif = parseGif(new Uint8Array(input))
    const blocks = options.stripMetadata ? gif.blocks.filter(isRenderingBlock) : gif.blocks
    return toArrayBuffer(serializeGif({ head: gif.head, blocks }))
  },

  async verify(
    original: ArrayBuffer,
    output: ArrayBuffer,
    options: OptimizeOptions = DEFAULT_OPTIONS,
  ) {
    try {
      const a = parseGif(new Uint8Array(original))
      const b = parseGif(new Uint8Array(output))
      if (!gifRenderingEqual(a, b)) return false
      // With metadata kept, nothing at all may be dropped.
      return options.stripMetadata || a.blocks.length === b.blocks.length
    } catch {
      return false
    }
  },
}
