const UNITS = ['B', 'KB', 'MB', 'GB'] as const

/** Human-readable size using binary multiples (1 KB = 1024 B). */
export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(decimals)} ${UNITS[unit]}`
}

/** Percentage saved, e.g. 0.237 → "23.7%". Never negative. */
export function formatPercentSaved(original: number, optimized: number): string {
  if (original <= 0) return '0%'
  const saved = Math.max(0, (original - optimized) / original)
  return `${(saved * 100).toFixed(saved > 0 && saved < 0.001 ? 2 : 1)}%`
}
