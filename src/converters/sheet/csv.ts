import type { Cell, Sheet } from '@/types/convert'

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/

/** Picks the most consistent delimiter among , ; tab | in the first lines. */
export function sniffDelimiter(text: string): string {
  const sample = text.split('\n', 20).filter((l) => l.trim())
  let best = ','
  let bestScore = 0
  for (const d of [',', ';', '\t', '|']) {
    const counts = sample.map((l) => splitLine(l, d).length)
    const first = counts[0] ?? 0
    if (first < 2) continue
    const consistent = counts.filter((c) => c === first).length
    const score = consistent * first
    if (score > bestScore) {
      best = d
      bestScore = score
    }
  }
  return best
}

function splitLine(line: string, d: string): string[] {
  return parseCsv(line, d)[0] ?? []
}

/** RFC 4180 parser: quoted fields, escaped quotes, newlines inside quotes. */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
    } else if (c === '"' && field === '') {
      quoted = true
    } else if (c === delimiter) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

/** Numbers become numeric cells; values like "007" or "1,5" stay text so nothing is altered. */
export function typedCell(s: string): Cell {
  if (s === '') return null
  return NUMBER.test(s) && s.length < 16 ? Number(s) : s
}

export function csvToSheet(text: string, name = 'Sheet1'): Sheet {
  const clean = text.replace(/^﻿/, '')
  const rows = parseCsv(clean, sniffDelimiter(clean)).map((r) => r.map(typedCell))
  return {
    name,
    rows,
    header: rows.length > 1 && (rows[0] ?? []).every((c) => typeof c === 'string'),
  }
}

function escapeField(c: Cell, d: string): string {
  if (c === null) return ''
  const s = String(c)
  return /["\n\r]/.test(s) || s.includes(d) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function sheetToCsv(sheet: Sheet, delimiter = ','): string {
  return (
    sheet.rows.map((r) => r.map((c) => escapeField(c, delimiter)).join(delimiter)).join('\r\n') +
    '\r\n'
  )
}
