/**
 * Privacy-friendly usage analytics via Umami Cloud (cookieless, no personal data).
 *
 * Only coarse, anonymous facts are ever sent: file *types*, size *ranges*, savings *ranges*,
 * modes and outcomes. File names, contents and exact sizes never leave the device.
 *
 * Analytics are off unless VITE_UMAMI_WEBSITE_ID is set at build time, and they never run
 * in development.
 */

type Props = Record<string, string>

declare global {
  interface Window {
    umami?: { track: (event: string, data?: Props) => void }
  }
}

const WEBSITE_ID = import.meta.env.VITE_UMAMI_WEBSITE_ID
const SCRIPT = import.meta.env.VITE_UMAMI_SCRIPT || 'https://cloud.umami.is/script.js'

let enabled = false
/** Events sent before the tracker script has loaded. */
const queue: [string, Props | undefined][] = []

/** Loads the Umami tracker. Call once at startup. */
export function initAnalytics(): void {
  if (enabled || !import.meta.env.PROD || !WEBSITE_ID) return
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  enabled = true
  const s = document.createElement('script')
  s.defer = true
  s.src = SCRIPT
  s.dataset.websiteId = WEBSITE_ID
  s.onload = () => {
    for (const [event, props] of queue.splice(0)) send(event, props)
  }
  document.head.appendChild(s)
}

function send(event: string, props?: Props): void {
  try {
    window.umami?.track(event, props)
  } catch {
    /* analytics must never break the app */
  }
}

/** Sends a custom event. A no-op when analytics are disabled; never throws. */
export function track(event: string, props?: Props): void {
  if (!enabled) return
  if (window.umami) send(event, props)
  else if (queue.length < 100) queue.push([event, props])
}

/** Coarse size range, so exact file sizes are never reported. */
export function sizeBucket(bytes: number): string {
  const MB = 1024 * 1024
  if (bytes < 100 * 1024) return '<100 KB'
  if (bytes < MB) return '100 KB–1 MB'
  if (bytes < 10 * MB) return '1–10 MB'
  if (bytes < 100 * MB) return '10–100 MB'
  return '>100 MB'
}

/** Savings rounded down to 10 % steps, e.g. 0.437 → "40–50%". */
export function savingsBucket(original: number, optimized: number): string {
  if (original <= 0 || optimized >= original) return '0%'
  const pct = Math.min(99, Math.floor(((original - optimized) / original) * 100))
  const low = Math.floor(pct / 10) * 10
  return `${low}–${low + 10}%`
}

/** Lower-case extension of a file name, or "none". Never returns the name itself. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return 'none'
  const ext = name.slice(dot + 1).toLowerCase()
  return /^[a-z0-9]{1,8}$/.test(ext) ? ext : 'other'
}
