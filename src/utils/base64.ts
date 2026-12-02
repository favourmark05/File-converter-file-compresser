/** Base64 helpers that work in windows, workers and Node, without per-byte string concatenation blowups. */
export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64.replace(/\s+/g, ''))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(bin)
}

/** Parses `data:<mime>;base64,<data>` URLs. Returns undefined for anything else (remote URLs are never fetched). */
export function parseDataUrl(
  url: string,
): { mime: string; bytes: Uint8Array<ArrayBuffer> } | undefined {
  const m = /^data:([^;,]+)?(;[^,]*)?,(.*)$/s.exec(url.trim())
  if (!m) return undefined
  const mime = (m[1] ?? 'text/plain').toLowerCase()
  const isBase64 = /;base64/i.test(m[2] ?? '')
  try {
    const bytes = isBase64
      ? base64ToBytes(m[3] ?? '')
      : new TextEncoder().encode(decodeURIComponent(m[3] ?? ''))
    return { mime, bytes }
  } catch {
    return undefined
  }
}
