import { concatBytes } from '../bytes'
import { JpegFormatError, M, findFrame, type Frame, type JpegItem } from './parse'

/**
 * Lossless re-encoding of sequential (baseline / extended) Huffman JPEGs.
 *
 * The entropy-coded data is decoded down to quantized DCT coefficients – no inverse DCT,
 * no colour conversion, so nothing can be rounded – and re-encoded with Huffman tables
 * built from the image's actual symbol statistics (ITU T.81 Annex K.2, as in libjpeg's
 * `jpeg_gen_optimal_table`). The coefficients, and therefore the decoded pixels, are
 * exactly the same. This is what `jpegtran -optimize` does.
 */

export interface HuffTable {
  /** counts[i] = number of codes of length i + 1 (16 entries). */
  counts: Uint8Array
  values: Uint8Array
}

/** Key for a table slot: class (0 = DC, 1 = AC) and destination id (0–3). */
const slot = (tc: number, th: number) => tc * 4 + th

export function parseDht(data: Uint8Array, into: Map<number, HuffTable>): void {
  let o = 0
  while (o < data.length) {
    const tcth = data[o] ?? 0
    const counts = data.subarray(o + 1, o + 17)
    if (counts.length !== 16) throw new JpegFormatError('truncated DHT')
    const total = counts.reduce((a, b) => a + b, 0)
    const values = data.subarray(o + 17, o + 17 + total)
    if (values.length !== total || total > 256) throw new JpegFormatError('bad DHT')
    into.set(slot(tcth >> 4, tcth & 15), { counts: counts.slice(), values: values.slice() })
    o += 17 + total
  }
}

/** 16-bit lookahead table: entry = (codeLength << 8) | symbol; 0 = invalid code. */
function buildLookup(t: HuffTable): Uint32Array {
  const lut = new Uint32Array(65536)
  let code = 0
  let k = 0
  for (let len = 1; len <= 16; len++) {
    const n = t.counts[len - 1] ?? 0
    for (let i = 0; i < n; i++) {
      if (code >= 1 << len) throw new JpegFormatError('invalid Huffman table')
      const sym = t.values[k++] ?? 0
      const shift = 16 - len
      lut.fill((len << 8) | sym, code << shift, (code + 1) << shift)
      code++
    }
    code <<= 1
  }
  return lut
}

interface EncTable {
  code: Uint16Array
  size: Uint8Array
}

function buildEncoder(t: HuffTable): EncTable {
  const code = new Uint16Array(256)
  const size = new Uint8Array(256)
  let c = 0
  let k = 0
  for (let len = 1; len <= 16; len++) {
    const n = t.counts[len - 1] ?? 0
    for (let i = 0; i < n; i++) {
      const sym = t.values[k++] ?? 0
      code[sym] = c++
      size[sym] = len
    }
    c <<= 1
  }
  return { code, size }
}

/** Optimal length-limited Huffman table from symbol frequencies (T.81 K.2 / libjpeg). */
export function optimalTable(freqIn: Uint32Array): HuffTable {
  const freq = new Float64Array(257)
  for (let i = 0; i < 256; i++) freq[i] = freqIn[i] ?? 0
  freq[256] = 1 // reserves the all-ones code point
  const codesize = new Int32Array(257)
  const others = new Int32Array(257).fill(-1)

  for (;;) {
    let c1 = -1
    let v = Infinity
    for (let i = 0; i <= 256; i++) {
      const f = freq[i] ?? 0
      if (f && f <= v) {
        v = f
        c1 = i
      }
    }
    let c2 = -1
    v = Infinity
    for (let i = 0; i <= 256; i++) {
      const f = freq[i] ?? 0
      if (f && f <= v && i !== c1) {
        v = f
        c2 = i
      }
    }
    if (c2 < 0) break
    freq[c1] = (freq[c1] ?? 0) + (freq[c2] ?? 0)
    freq[c2] = 0
    codesize[c1] = (codesize[c1] ?? 0) + 1
    while ((others[c1] ?? -1) >= 0) {
      c1 = others[c1]!
      codesize[c1] = (codesize[c1] ?? 0) + 1
    }
    others[c1] = c2
    codesize[c2] = (codesize[c2] ?? 0) + 1
    while ((others[c2] ?? -1) >= 0) {
      c2 = others[c2]!
      codesize[c2] = (codesize[c2] ?? 0) + 1
    }
  }

  const bits = new Int32Array(33)
  for (let i = 0; i <= 256; i++) {
    const cs = codesize[i] ?? 0
    if (cs) {
      if (cs > 32) throw new Error('Huffman code length overflow')
      bits[cs] = (bits[cs] ?? 0) + 1
    }
  }
  // Limit code lengths to 16 bits (K.3).
  for (let i = 32; i > 16; i--) {
    while ((bits[i] ?? 0) > 0) {
      let j = i - 2
      while ((bits[j] ?? 0) === 0) j--
      bits[i] = (bits[i] ?? 0) - 2
      bits[i - 1] = (bits[i - 1] ?? 0) + 1
      bits[j + 1] = (bits[j + 1] ?? 0) + 2
      bits[j] = (bits[j] ?? 0) - 1
    }
  }
  // Remove the reserved code point from the longest length.
  let i = 16
  while ((bits[i] ?? 0) === 0) i--
  bits[i] = (bits[i] ?? 0) - 1

  const counts = new Uint8Array(16)
  for (let l = 1; l <= 16; l++) counts[l - 1] = bits[l] ?? 0
  const values: number[] = []
  for (let l = 1; l <= 32; l++) for (let s = 0; s < 256; s++) if (codesize[s] === l) values.push(s)
  return { counts, values: new Uint8Array(values) }
}

// ─── Bit I/O ──────────────────────────────────────────────────────────────────

class BitReader {
  private pos = 0
  private buf = 0
  private bits = 0
  private padBytes = 0
  private markerHit = false

  constructor(private readonly data: Uint8Array) {}

  private fill(): void {
    while (this.bits <= 24) {
      let byte = 0
      if (!this.markerHit && this.pos < this.data.length) {
        byte = this.data[this.pos] ?? 0
        if (byte === 0xff) {
          const next = this.data[this.pos + 1] ?? 0
          if (next === 0x00) this.pos += 2
          else {
            this.markerHit = true
            byte = 0
            this.padBytes++
          }
        } else this.pos++
      } else this.padBytes++
      this.buf = ((this.buf << 8) | byte) >>> 0
      this.bits += 8
    }
  }

  decode(lut: Uint32Array): number {
    this.fill()
    const e = lut[(this.buf >>> (this.bits - 16)) & 0xffff] ?? 0
    if (e === 0) throw new JpegFormatError('invalid Huffman code')
    this.bits -= e >>> 8
    this.checkOverrun()
    return e & 0xff
  }

  receive(n: number): number {
    if (n === 0) return 0
    this.fill()
    const v = (this.buf >>> (this.bits - n)) & ((1 << n) - 1)
    this.bits -= n
    this.checkOverrun()
    return v
  }

  /** Consuming padding means the data ended early (truncated / corrupt). */
  private checkOverrun(): void {
    if (this.bits < this.padBytes * 8) throw new JpegFormatError('image data ended unexpectedly')
  }

  /** Byte-aligns and consumes the expected RSTn marker. */
  restart(expected: number): void {
    this.bits = 0
    this.buf = 0
    this.padBytes = 0
    this.markerHit = false
    while (this.data[this.pos] === 0xff && this.data[this.pos + 1] === 0xff) this.pos++
    if (this.data[this.pos] !== 0xff || this.data[this.pos + 1] !== 0xd0 + expected) {
      throw new JpegFormatError('missing restart marker')
    }
    this.pos += 2
  }
}

class BitWriter {
  private chunks: Uint8Array[] = []
  private out = new Uint8Array(1 << 16)
  private len = 0
  private acc = 0
  private n = 0

  private byte(b: number): void {
    if (this.len === this.out.length) {
      this.chunks.push(this.out)
      this.out = new Uint8Array(this.out.length * 2)
      this.len = 0
    }
    this.out[this.len++] = b
  }

  put(value: number, size: number): void {
    if (size === 0) return
    this.acc = ((this.acc << size) | (value & ((1 << size) - 1))) >>> 0
    this.n += size
    while (this.n >= 8) {
      const b = (this.acc >>> (this.n - 8)) & 0xff
      this.byte(b)
      if (b === 0xff) this.byte(0)
      this.n -= 8
    }
    this.acc &= (1 << this.n) - 1
  }

  /** Pads the final partial byte with 1-bits (T.81 F.1.2.3). */
  flush(): void {
    if (this.n > 0) this.put(0x7f, 8 - this.n)
  }

  marker(m: number): void {
    this.byte(0xff)
    this.byte(m)
  }

  result(): Uint8Array {
    return concatBytes([...this.chunks, this.out.subarray(0, this.len)])
  }
}

// ─── Coefficient model ────────────────────────────────────────────────────────

export interface Coefficients {
  frame: Frame
  /** Per frame component: zig-zag ordered quantized coefficients, 64 per block, padded to whole MCUs. */
  blocks: (Int16Array | Int32Array)[]
  blocksPerLine: number[]
}

interface ScanComponent {
  index: number
  td: number
  ta: number
}

interface ScanInfo {
  comps: ScanComponent[]
  ss: number
  se: number
  ah: number
  al: number
}

function parseScanHeader(h: Uint8Array, frame: Frame): ScanInfo {
  const ns = h[0] ?? 0
  const comps: ScanComponent[] = []
  for (let i = 0; i < ns; i++) {
    const id = h[1 + i * 2] ?? 0
    const t = h[2 + i * 2] ?? 0
    const index = frame.components.findIndex((c) => c.id === id)
    if (index < 0) throw new JpegFormatError('scan references unknown component')
    comps.push({ index, td: t >> 4, ta: t & 15 })
  }
  const p = 1 + ns * 2
  return {
    comps,
    ss: h[p] ?? 0,
    se: h[p + 1] ?? 0,
    ah: (h[p + 2] ?? 0) >> 4,
    al: (h[p + 2] ?? 0) & 15,
  }
}

/** Calls `fn(component, blockOffset)` for every block of a scan, in coding order. */
function walkScan(
  frame: Frame,
  scan: ScanInfo,
  blocksPerLine: readonly number[],
  restartInterval: number,
  fn: (c: ScanComponent, offset: number) => void,
  onRestart: (n: number) => void,
): void {
  const mcusX = Math.ceil(frame.width / (8 * frame.hmax))
  const mcusY = Math.ceil(frame.height / (8 * frame.vmax))
  let mcu = 0
  const tick = () => {
    if (restartInterval > 0 && mcu > 0 && mcu % restartInterval === 0)
      onRestart((mcu / restartInterval - 1) & 7)
    mcu++
  }
  if (scan.comps.length === 1) {
    const sc = scan.comps[0]!
    const fc = frame.components[sc.index]!
    const bw = Math.ceil(Math.ceil((frame.width * fc.h) / frame.hmax) / 8)
    const bh = Math.ceil(Math.ceil((frame.height * fc.v) / frame.vmax) / 8)
    const line = blocksPerLine[sc.index]!
    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        tick()
        fn(sc, (by * line + bx) * 64)
      }
    }
    return
  }
  for (let my = 0; my < mcusY; my++) {
    for (let mx = 0; mx < mcusX; mx++) {
      tick()
      for (const sc of scan.comps) {
        const fc = frame.components[sc.index]!
        const line = blocksPerLine[sc.index]!
        for (let v = 0; v < fc.v; v++) {
          for (let h = 0; h < fc.h; h++) {
            fn(sc, ((my * fc.v + v) * line + mx * fc.h + h) * 64)
          }
        }
      }
    }
  }
}

function extend(v: number, s: number): number {
  return v < 1 << (s - 1) ? v - (1 << s) + 1 : v
}

function magnitude(v: number): number {
  let a = v < 0 ? -v : v
  let n = 0
  while (a) {
    n++
    a >>= 1
  }
  return n
}

/** True if this file uses sequential Huffman coding that we can losslessly re-encode. */
export function isSequentialHuffman(items: readonly JpegItem[]): boolean {
  const frame = findFrame(items)
  return (
    (frame.marker === 0xc0 || frame.marker === 0xc1) &&
    (frame.precision === 8 || frame.precision === 12) &&
    frame.height > 0
  )
}

/** Decodes all scans of a sequential Huffman JPEG to quantized coefficients. */
export function decodeCoefficients(items: readonly JpegItem[]): Coefficients {
  if (!isSequentialHuffman(items)) throw new JpegFormatError('not a sequential Huffman JPEG')
  const frame = findFrame(items)
  const mcusX = Math.ceil(frame.width / (8 * frame.hmax))
  const mcusY = Math.ceil(frame.height / (8 * frame.vmax))
  const blocksPerLine = frame.components.map((c) => mcusX * c.h)
  const Arr = frame.precision === 8 ? Int16Array : Int32Array
  const blocks = frame.components.map((c) => new Arr(mcusX * c.h * mcusY * c.v * 64))

  const tables = new Map<number, HuffTable>()
  const luts = new Map<HuffTable, Uint32Array>()
  const lut = (tc: number, th: number) => {
    const t = tables.get(slot(tc, th))
    if (!t) throw new JpegFormatError('scan uses an undefined Huffman table')
    let l = luts.get(t)
    if (!l) luts.set(t, (l = buildLookup(t)))
    return l
  }
  let restartInterval = 0

  for (const it of items) {
    if (it.kind === 'segment' && it.marker === M.DHT) parseDht(it.data, tables)
    else if (it.kind === 'segment' && it.marker === M.DRI)
      restartInterval = ((it.data[0] ?? 0) << 8) | (it.data[1] ?? 0)
    else if (it.kind === 'scan') {
      const scan = parseScanHeader(it.header, frame)
      if (scan.ss !== 0 || scan.se !== 63 || scan.ah !== 0 || scan.al !== 0)
        throw new JpegFormatError('unexpected spectral selection')
      const reader = new BitReader(it.entropy)
      const pred = new Int32Array(frame.components.length)
      const dcL = scan.comps.map((c) => lut(0, c.td))
      const acL = scan.comps.map((c) => lut(1, c.ta))
      walkScan(
        frame,
        scan,
        blocksPerLine,
        restartInterval,
        (c, off) => {
          const k0 = scan.comps.indexOf(c)
          const out = blocks[c.index]!
          const s = reader.decode(dcL[k0]!)
          const diff = s ? extend(reader.receive(s), s) : 0
          pred[c.index] = (pred[c.index] ?? 0) + diff
          out[off] = pred[c.index]!
          const ac = acL[k0]!
          for (let k = 1; k < 64;) {
            const rs = reader.decode(ac)
            const r = rs >> 4
            const sz = rs & 15
            if (sz === 0) {
              if (r !== 15) break
              k += 16
              continue
            }
            k += r
            if (k > 63) throw new JpegFormatError('coefficient index out of range')
            out[off + k] = extend(reader.receive(sz), sz)
            k++
          }
        },
        (n) => {
          reader.restart(n)
          pred.fill(0)
        },
      )
    }
  }
  return { frame, blocks, blocksPerLine }
}

/**
 * Re-encodes every scan with optimal Huffman tables. Original DHT segments are dropped and a
 * DHT holding the optimized tables is emitted immediately before each SOS.
 */
export function optimizeHuffman(
  items: readonly JpegItem[],
  coef: Coefficients = decodeCoefficients(items),
): JpegItem[] {
  const { frame, blocks, blocksPerLine } = coef
  const out: JpegItem[] = []
  let restartInterval = 0

  for (const it of items) {
    if (it.kind === 'segment' && it.marker === M.DHT) continue
    if (it.kind === 'segment' && it.marker === M.DRI)
      restartInterval = ((it.data[0] ?? 0) << 8) | (it.data[1] ?? 0)
    if (it.kind !== 'scan') {
      out.push(it)
      continue
    }
    const scan = parseScanHeader(it.header, frame)

    // Pass 1: gather symbol statistics per table slot.
    const freq = new Map<number, Uint32Array>()
    const f = (key: number) => {
      let a = freq.get(key)
      if (!a) freq.set(key, (a = new Uint32Array(256)))
      return a
    }
    for (const c of scan.comps) {
      f(slot(0, c.td))
      f(slot(1, c.ta))
    }
    const pred = new Int32Array(frame.components.length)
    walkScan(
      frame,
      scan,
      blocksPerLine,
      restartInterval,
      (c, off) => {
        const b = blocks[c.index]!
        const dc = b[off]!
        const dcF = freq.get(slot(0, c.td))!
        const acF = freq.get(slot(1, c.ta))!
        const m = magnitude(dc - pred[c.index]!)
        dcF[m] = (dcF[m] ?? 0) + 1
        pred[c.index] = dc
        let run = 0
        for (let k = 1; k < 64; k++) {
          const v = b[off + k]!
          if (v === 0) {
            run++
            continue
          }
          while (run > 15) {
            acF[0xf0] = (acF[0xf0] ?? 0) + 1
            run -= 16
          }
          const sym = (run << 4) | magnitude(v)
          acF[sym] = (acF[sym] ?? 0) + 1
          run = 0
        }
        if (run > 0) acF[0] = (acF[0] ?? 0) + 1
      },
      () => pred.fill(0),
    )

    // Build tables and the DHT segment.
    const enc = new Map<number, EncTable>()
    const dht: Uint8Array[] = []
    for (const [key, fr] of [...freq.entries()].sort((a, b) => a[0] - b[0])) {
      const t = optimalTable(fr)
      enc.set(key, buildEncoder(t))
      dht.push(new Uint8Array([((key >> 2) << 4) | (key & 3)]), t.counts, t.values)
    }
    out.push({ kind: 'segment', marker: M.DHT, data: concatBytes(dht) })

    // Pass 2: encode.
    const w = new BitWriter()
    pred.fill(0)
    const emit = (t: EncTable, sym: number) => {
      const size = t.size[sym] ?? 0
      if (!size) throw new Error('symbol missing from optimized table')
      w.put(t.code[sym] ?? 0, size)
    }
    walkScan(
      frame,
      scan,
      blocksPerLine,
      restartInterval,
      (c, off) => {
        const b = blocks[c.index]!
        const dcT = enc.get(slot(0, c.td))!
        const acT = enc.get(slot(1, c.ta))!
        const dc = b[off]!
        const diff = dc - pred[c.index]!
        pred[c.index] = dc
        const m = magnitude(diff)
        emit(dcT, m)
        if (m) w.put(diff < 0 ? diff - 1 : diff, m)
        let run = 0
        for (let k = 1; k < 64; k++) {
          const v = b[off + k]!
          if (v === 0) {
            run++
            continue
          }
          while (run > 15) {
            emit(acT, 0xf0)
            run -= 16
          }
          const s = magnitude(v)
          emit(acT, (run << 4) | s)
          w.put(v < 0 ? v - 1 : v, s)
          run = 0
        }
        if (run > 0) emit(acT, 0)
      },
      (n) => {
        w.flush()
        w.marker(0xd0 + n)
        pred.fill(0)
      },
    )
    w.flush()
    out.push({ kind: 'scan', header: it.header, entropy: w.result() })
  }
  return out
}

/** True if both coefficient sets are identical (same frame geometry and every coefficient). */
export function coefficientsEqual(a: Coefficients, b: Coefficients): boolean {
  if (a.frame.width !== b.frame.width || a.frame.height !== b.frame.height) return false
  if (a.blocks.length !== b.blocks.length) return false
  for (let i = 0; i < a.blocks.length; i++) {
    const x = a.blocks[i]!
    const y = b.blocks[i]!
    if (x.length !== y.length) return false
    for (let j = 0; j < x.length; j++) if (x[j] !== y[j]) return false
  }
  return true
}
