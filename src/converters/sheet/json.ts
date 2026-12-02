import type { Cell, Sheet, SheetModel } from '@/types/convert'

const toCell = (v: unknown): Cell =>
  v === null || v === undefined
    ? null
    : typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
      ? v
      : JSON.stringify(v)

function arrayToSheet(arr: unknown[], name: string): Sheet {
  if (arr.every((r) => Array.isArray(r))) {
    return { name, rows: (arr as unknown[][]).map((r) => r.map(toCell)) }
  }
  if (arr.every((r) => r !== null && typeof r === 'object' && !Array.isArray(r))) {
    const keys: string[] = []
    const seen = new Set<string>()
    for (const obj of arr as Record<string, unknown>[]) {
      for (const k of Object.keys(obj)) {
        if (seen.has(k)) continue
        seen.add(k)
        keys.push(k)
      }
    }
    const rows: Cell[][] = [
      keys,
      ...(arr as Record<string, unknown>[]).map((o) => keys.map((k) => toCell(o[k]))),
    ]
    return { name, rows, header: true }
  }
  return { name, rows: [['value'], ...arr.map((v) => [toCell(v)])], header: true }
}

/**
 * JSON → sheets:
 *  - array of objects → one table with a header row (union of keys)
 *  - array of arrays → rows as-is
 *  - object whose values are all arrays → one sheet per key
 *  - any other object → key/value table
 */
export function jsonToSheets(text: string): SheetModel {
  let data: unknown
  try {
    data = JSON.parse(text.replace(/^﻿/, ''))
  } catch (err) {
    throw new Error(`Invalid JSON: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (Array.isArray(data)) return { type: 'sheet', sheets: [arrayToSheet(data, 'Sheet1')] }
  if (data !== null && typeof data === 'object') {
    const entries = Object.entries(data as Record<string, unknown>)
    if (entries.length && entries.every(([, v]) => Array.isArray(v))) {
      return { type: 'sheet', sheets: entries.map(([k, v]) => arrayToSheet(v as unknown[], k)) }
    }
    return {
      type: 'sheet',
      sheets: [
        {
          name: 'Sheet1',
          rows: [['key', 'value'], ...entries.map(([k, v]) => [k, toCell(v)])],
          header: true,
        },
      ],
    }
  }
  return { type: 'sheet', sheets: [{ name: 'Sheet1', rows: [[toCell(data)]] }] }
}

function sheetToJsonValue(sheet: Sheet): unknown {
  const [first, ...rest] = sheet.rows
  if (sheet.header && first) {
    const keys = first.map((k, i) => (k === null || k === '' ? `column${i + 1}` : String(k)))
    return rest.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? null])))
  }
  return sheet.rows
}

export function sheetsToJson(model: SheetModel): string {
  const value =
    model.sheets.length === 1
      ? sheetToJsonValue(model.sheets[0]!)
      : Object.fromEntries(model.sheets.map((s) => [s.name, sheetToJsonValue(s)]))
  return JSON.stringify(value, null, 2) + '\n'
}
