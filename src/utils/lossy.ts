/**
 * Building blocks for the opt-in "strong" (lossy) compression mode: high-quality downscaling,
 * a perceptual-ish sanity check (PSNR), and palette quantization for PNGs.
 * Pure TypeScript, no DOM – runs in workers and in Node tests.
 */
import type { RgbaImage } from './codecs'
import { canonicalRow, decodePng } from './png'

/**
 * Lowest PSNR a strong-mode result may have against the original. It is a safety net against
 * broken output (wrong orientation, garbage, colour shifts), not a quality target: normal
 * quality-75 JPEGs and dithered 256-colour PNGs score well above it.
 */
export const STRONG_MIN_PSNR = 24

/** Size that fits inside `max × max` keeping the aspect ratio (never upscales; 0 = no limit). */
export function fitWithin(
  width: number,
  height: number,
  max: number,
): { width: number; height: number } {
  if (!max || (width <= max && height <= max)) return { width, height }
  const s = max / Math.max(width, height)
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) }
}

interface Plan {
  off: Int32Array
  idx: Int32Array
  wt: Float32Array
}

/** Area-averaging weights for shrinking `src` samples to `dst` samples. */
function plan(src: number, dst: number): Plan {
  const scale = src / dst
  const idx: number[] = []
  const wt: number[] = []
  const off = new Int32Array(dst + 1)
  for (let d = 0; d < dst; d++) {
    const a = d * scale
    const b = a + scale
    off[d] = idx.length
    for (let s = Math.floor(a); s < Math.min(src, Math.ceil(b)); s++) {
      const w = Math.min(b, s + 1) - Math.max(a, s)
      if (w > 1e-6) {
        idx.push(s)
        wt.push(w / scale)
      }
    }
  }
  off[dst] = idx.length
  return { off, idx: Int32Array.from(idx), wt: Float32Array.from(wt) }
}

/**
 * Downscales with area averaging (box filter over exact pixel coverage) in premultiplied alpha,
 * so transparent pixels never bleed dark fringes. Streams source rows: memory ≈ output size.
 */
export function resizeRgba(img: RgbaImage, dw: number, dh: number): RgbaImage {
  const { width: sw, height: sh, data: src } = img
  if (dw === sw && dh === sh) return img
  if (dw > sw || dh > sh) throw new Error('resizeRgba only shrinks')
  const hp = plan(sw, dw)
  const vp = plan(sh, dh)
  const out = new Uint8ClampedArray(dw * dh * 4)
  const cache = new Map<number, Float32Array>()

  const hrow = (s: number): Float32Array => {
    const hit = cache.get(s)
    if (hit) return hit
    const r = new Float32Array(dw * 4)
    const base = s * sw * 4
    for (let d = 0; d < dw; d++) {
      let R = 0
      let G = 0
      let B = 0
      let A = 0
      for (let k = hp.off[d]!; k < hp.off[d + 1]!; k++) {
        const i = base + hp.idx[k]! * 4
        const a = src[i + 3]! * hp.wt[k]!
        R += src[i]! * a
        G += src[i + 1]! * a
        B += src[i + 2]! * a
        A += a
      }
      r[d * 4] = R
      r[d * 4 + 1] = G
      r[d * 4 + 2] = B
      r[d * 4 + 3] = A
    }
    if (cache.size >= 4) cache.delete(cache.keys().next().value!)
    cache.set(s, r)
    return r
  }

  const acc = new Float32Array(dw * 4)
  for (let y = 0; y < dh; y++) {
    acc.fill(0)
    for (let k = vp.off[y]!; k < vp.off[y + 1]!; k++) {
      const row = hrow(vp.idx[k]!)
      const w = vp.wt[k]!
      for (let i = 0; i < acc.length; i++) acc[i]! += row[i]! * w
    }
    const o = y * dw * 4
    for (let x = 0; x < dw; x++) {
      const A = acc[x * 4 + 3]!
      if (A > 0) {
        out[o + x * 4] = acc[x * 4]! / A
        out[o + x * 4 + 1] = acc[x * 4 + 1]! / A
        out[o + x * 4 + 2] = acc[x * 4 + 2]! / A
      }
      out[o + x * 4 + 3] = A
    }
  }
  return { width: dw, height: dh, data: out }
}

/** PSNR over RGBA; colour differences under pixels that are fully transparent in both are ignored. */
export function psnrRgba(x: RgbaImage, y: RgbaImage): number {
  if (x.width !== y.width || x.height !== y.height) return 0
  let se = 0
  let n = 0
  const a = x.data
  const b = y.data
  for (let i = 0; i < a.length; i += 4) {
    const da = a[i + 3]! - b[i + 3]!
    se += da * da
    n++
    if (a[i + 3] === 0 && b[i + 3] === 0) continue
    for (let c = 0; c < 3; c++) {
      const d = a[i + c]! - b[i + c]!
      se += d * d
    }
    n += 3
  }
  return se === 0 ? Infinity : 10 * Math.log10((255 * 255) / (se / n))
}

/**
 * Strong-mode verification: the output must not be larger than the original, must keep its
 * aspect ratio, and must stay recognisably the same picture (PSNR against the original, resized
 * to the output's size, at or above `STRONG_MIN_PSNR`).
 */
export function similarEnough(
  original: RgbaImage,
  output: RgbaImage,
  minPsnr = STRONG_MIN_PSNR,
): boolean {
  const { width: ow, height: oh } = original
  const { width: w, height: h } = output
  if (w < 1 || h < 1 || w > ow || h > oh) return false
  // Aspect ratio may differ only by rounding to whole pixels.
  if (Math.abs(w - (h * ow) / oh) > 1.5 && Math.abs(h - (w * oh) / ow) > 1.5) return false
  const ref = w === ow && h === oh ? original : resizeRgba(original, w, h)
  return psnrRgba(ref, output) >= minPsnr
}

export function isGrayscale(img: RgbaImage): boolean {
  const d = img.data
  for (let i = 0; i < d.length; i += 4) if (d[i] !== d[i + 1] || d[i] !== d[i + 2]) return false
  return true
}

/** Decodes any PNG to RGBA8 (16-bit samples are rounded down to 8 bits). */
export function pngToRgba8(bytes: Uint8Array): RgbaImage {
  const png = decodePng(bytes)
  const { width, height } = png.header
  const data = new Uint8ClampedArray(width * height * 4)
  const row = new Uint16Array(width * 4)
  for (let y = 0; y < height; y++) {
    canonicalRow(png, y, row)
    const o = y * width * 4
    for (let i = 0; i < row.length; i++) data[o + i] = row[i]! >> 8
  }
  return { width, height, data }
}

// ─── Palette quantization (median cut + k-means, Floyd–Steinberg dithering) ──────────────

const BINS = 1 << 19 // 5 bits R, G, B + 4 bits A

const binOf = (r: number, g: number, b: number, a: number) =>
  ((r >> 3) << 14) | ((g >> 3) << 9) | ((b >> 3) << 4) | (a >> 4)

interface Entry {
  c: [number, number, number, number]
  n: number
}

/** Counts distinct colours, giving up past `limit`. */
function countColors(data: Uint8ClampedArray, limit: number): number {
  const seen = new Set<number>()
  const u32 = new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2)
  for (let i = 0; i < u32.length; i++) {
    seen.add(u32[i]!)
    if (seen.size > limit) return seen.size
  }
  return seen.size
}

function dist(p: ArrayLike<number>, i: number, r: number, g: number, b: number, a: number): number {
  const dr = p[i]! - r
  const dg = p[i + 1]! - g
  const db = p[i + 2]! - b
  const da = p[i + 3]! - a
  return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11 + da * da
}

function buildPalette(entries: Entry[], maxColors: number): Float64Array {
  // Median cut on the colour histogram.
  type Box = { items: Entry[]; score: number; axis: number }
  const makeBox = (items: Entry[]): Box => {
    const lo = [255, 255, 255, 255]
    const hi = [0, 0, 0, 0]
    let n = 0
    for (const e of items) {
      n += e.n
      for (let c = 0; c < 4; c++) {
        lo[c] = Math.min(lo[c]!, e.c[c]!)
        hi[c] = Math.max(hi[c]!, e.c[c]!)
      }
    }
    const weights = [0.3, 0.59, 0.11, 1]
    let axis = 0
    let range = -1
    for (let c = 0; c < 4; c++) {
      const r = (hi[c]! - lo[c]!) * weights[c]!
      if (r > range) {
        range = r
        axis = c
      }
    }
    return { items, axis, score: items.length > 1 ? range * Math.sqrt(n) : -1 }
  }
  const boxes: Box[] = [makeBox(entries)]
  while (boxes.length < maxColors) {
    let bi = 0
    for (let i = 1; i < boxes.length; i++) if (boxes[i]!.score > boxes[bi]!.score) bi = i
    const box = boxes[bi]!
    if (box.score <= 0) break
    const items = [...box.items].sort((x, y) => x.c[box.axis]! - y.c[box.axis]!)
    const total = items.reduce((s, e) => s + e.n, 0)
    let acc = 0
    let cut = 1
    for (; cut < items.length - 1; cut++) {
      acc += items[cut - 1]!.n
      if (acc >= total / 2) break
    }
    boxes.splice(bi, 1, makeBox(items.slice(0, cut)), makeBox(items.slice(cut)))
  }

  const pal = new Float64Array(boxes.length * 4)
  boxes.forEach((box, k) => {
    let n = 0
    const s = [0, 0, 0, 0]
    for (const e of box.items) {
      n += e.n
      for (let c = 0; c < 4; c++) s[c]! += e.c[c]! * e.n
    }
    for (let c = 0; c < 4; c++) pal[k * 4 + c] = s[c]! / Math.max(1, n)
  })

  // A few rounds of k-means on the histogram sharpen the palette noticeably.
  const k = boxes.length
  for (let iter = 0; iter < 3; iter++) {
    const sums = new Float64Array(k * 4)
    const counts = new Float64Array(k)
    for (const e of entries) {
      let best = 0
      let bd = Infinity
      for (let j = 0; j < k; j++) {
        const d = dist(pal, j * 4, e.c[0], e.c[1], e.c[2], e.c[3])
        if (d < bd) {
          bd = d
          best = j
        }
      }
      counts[best]! += e.n
      for (let c = 0; c < 4; c++) sums[best * 4 + c]! += e.c[c]! * e.n
    }
    for (let j = 0; j < k; j++) {
      if (!counts[j]) continue
      for (let c = 0; c < 4; c++) pal[j * 4 + c] = sums[j * 4 + c]! / counts[j]!
    }
  }
  for (let i = 0; i < pal.length; i++) pal[i] = Math.round(pal[i]!)
  return pal
}

/**
 * Reduces an image to at most `maxColors` colours (like pngquant), returning new RGBA pixels that
 * oxipng then stores as a compact palette PNG. Returns undefined if the image already has few
 * enough colours (then lossless palette reduction does the job without any change).
 */
export function quantizeRgba(
  img: RgbaImage,
  maxColors = 256,
  dither = true,
): Uint8ClampedArray | undefined {
  const { width, height, data } = img
  if (countColors(data, maxColors) <= maxColors) return undefined

  // Histogram of reduced-precision colours, with exact averages per bin.
  const count = new Uint32Array(BINS)
  const sum = new Float64Array(BINS * 4)
  for (let i = 0; i < data.length; i += 4) {
    const bin = binOf(data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!)
    count[bin]!++
    sum[bin * 4]! += data[i]!
    sum[bin * 4 + 1]! += data[i + 1]!
    sum[bin * 4 + 2]! += data[i + 2]!
    sum[bin * 4 + 3]! += data[i + 3]!
  }
  const entries: Entry[] = []
  for (let b = 0; b < BINS; b++) {
    const n = count[b]!
    if (!n) continue
    entries.push({
      c: [sum[b * 4]! / n, sum[b * 4 + 1]! / n, sum[b * 4 + 2]! / n, sum[b * 4 + 3]! / n],
      n,
    })
  }
  const pal = buildPalette(entries, maxColors)
  const k = pal.length / 4

  // Nearest-colour lookup cached per histogram bin.
  const cache = new Int16Array(BINS).fill(-1)
  const nearest = (r: number, g: number, b: number, a: number): number => {
    const bin = binOf(r, g, b, a)
    let j = cache[bin]!
    if (j >= 0) return j
    let bd = Infinity
    for (let t = 0; t < k; t++) {
      const d = dist(pal, t * 4, r, g, b, a)
      if (d < bd) {
        bd = d
        j = t
      }
    }
    cache[bin] = j
    return j
  }

  const out = new Uint8ClampedArray(data.length)
  // Floyd–Steinberg on RGB, damped (0.75) to avoid noisy-looking, poorly compressing output.
  const DAMP = 0.75
  let cur = new Float32Array((width + 2) * 3)
  let next = new Float32Array((width + 2) * 3)
  const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const e = (x + 1) * 3
      const a = data[i + 3]!
      const useErr = dither && a > 128
      const r = clamp(data[i]! + (useErr ? cur[e]! : 0))
      const g = clamp(data[i + 1]! + (useErr ? cur[e + 1]! : 0))
      const b = clamp(data[i + 2]! + (useErr ? cur[e + 2]! : 0))
      const j = nearest(r | 0, g | 0, b | 0, a) * 4
      out[i] = pal[j]!
      out[i + 1] = pal[j + 1]!
      out[i + 2] = pal[j + 2]!
      out[i + 3] = pal[j + 3]!
      if (!useErr) continue
      const er = (r - pal[j]!) * DAMP
      const eg = (g - pal[j + 1]!) * DAMP
      const eb = (b - pal[j + 2]!) * DAMP
      const spread = (arr: Float32Array, at: number, f: number) => {
        arr[at]! += er * f
        arr[at + 1]! += eg * f
        arr[at + 2]! += eb * f
      }
      spread(cur, e + 3, 7 / 16)
      spread(next, e - 3, 3 / 16)
      spread(next, e, 5 / 16)
      spread(next, e + 3, 1 / 16)
    }
    ;[cur, next] = [next, cur]
    next.fill(0)
  }
  return out
}
