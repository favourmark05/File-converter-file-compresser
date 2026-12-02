/**
 * pdf.js v6 relies on ES2025 `Uint8Array.prototype.toHex`. Browsers older than ~mid 2025
 * (and Node < 25) lack it; this tiny polyfill keeps PDF conversion working there.
 */
export function ensureUint8ArrayToHex(): void {
  const proto = Uint8Array.prototype as Uint8Array & { toHex?: () => string }
  if (proto.toHex) return
  Object.defineProperty(Uint8Array.prototype, 'toHex', {
    configurable: true,
    writable: true,
    value(this: Uint8Array) {
      let s = ''
      for (const b of this) s += b.toString(16).padStart(2, '0')
      return s
    },
  })
}
