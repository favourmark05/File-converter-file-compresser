import { zip, type Zippable } from 'fflate'
import { extensionOf, track } from './analytics'

/** Triggers a browser download for a Blob. */
export function saveBlob(blob: Blob, name: string): void {
  track('Download', { type: extensionOf(name) })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Give the browser time to start the download before releasing the URL.
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** Makes names unique: "a.png", "a (2).png", … */
export function uniqueNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>()
  return names.map((n) => {
    const key = n.toLowerCase()
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    if (count === 1) return n
    const dot = n.lastIndexOf('.')
    return dot > 0 ? `${n.slice(0, dot)} (${count})${n.slice(dot)}` : `${n} (${count})`
  })
}

/**
 * Packs files into a ZIP. Entries are stored, not deflated: they are already as small as
 * they can losslessly get, so deflating again would only waste time.
 */
export async function buildZip(files: readonly { name: string; blob: Blob }[]): Promise<Blob> {
  const names = uniqueNames(files.map((f) => f.name))
  const entries: Zippable = {}
  for (const [i, f] of files.entries()) {
    entries[names[i]!] = [new Uint8Array(await f.blob.arrayBuffer()), { level: 0 }]
  }
  const data = await new Promise<Uint8Array>((resolve, reject) =>
    zip(entries, { level: 0 }, (err, out) => (err ? reject(err) : resolve(out))),
  )
  return new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}
