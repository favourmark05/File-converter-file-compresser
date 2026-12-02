import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { DOMParser } from '@xmldom/xmldom'
import type { Cell, Sheet, SheetModel } from '@/types/convert'

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

type XEl = {
  getAttribute(n: string): string | null
  getAttributeNS(ns: string, n: string): string | null
  getElementsByTagNameNS(ns: string, n: string): ArrayLike<XEl>
  childNodes: ArrayLike<XEl & { nodeType: number; localName?: string; textContent: string | null }>
  textContent: string | null
  localName?: string
}

function xml(text: string): XEl {
  return new DOMParser().parseFromString(text, 'application/xml').documentElement as unknown as XEl
}

const each = <T>(list: ArrayLike<T>): T[] => Array.from(list)

/** "AB12" → 27 (0-based column index). */
function colIndex(ref: string): number {
  let n = 0
  for (const ch of ref) {
    const c = ch.charCodeAt(0)
    if (c < 65 || c > 90) break
    n = n * 26 + (c - 64)
  }
  return n - 1
}

function colName(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

function serialToIso(serial: number, date1904: boolean): string {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
  const ms = Math.round(serial * 86400000)
  const d = new Date(epoch + ms)
  const iso = d.toISOString()
  return serial % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ')
}

/** Reads every worksheet's cell values. Formulas yield their cached results. */
export function readXlsx(bytes: Uint8Array): SheetModel {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    throw new Error('This Excel file is damaged (not a valid ZIP).')
  }
  const read = (p: string) => (files[p] ? strFromU8(files[p]) : undefined)
  const workbook = read('xl/workbook.xml')
  if (!workbook) throw new Error('This Excel file has no workbook.')
  const wb = xml(workbook)
  const date1904 = each(wb.getElementsByTagNameNS(NS_MAIN, 'workbookPr')).some((e) =>
    /^(1|true)$/.test(e.getAttribute('date1904') ?? ''),
  )

  const rels = new Map<string, string>()
  const relXml = read('xl/_rels/workbook.xml.rels')
  if (relXml) {
    for (const r of each(
      xml(relXml).getElementsByTagNameNS(
        'http://schemas.openxmlformats.org/package/2006/relationships',
        'Relationship',
      ),
    )) {
      const target = r.getAttribute('Target') ?? ''
      rels.set(
        r.getAttribute('Id') ?? '',
        target.startsWith('/') ? target.slice(1) : `xl/${target}`,
      )
    }
  }

  const shared: string[] = []
  const sst = read('xl/sharedStrings.xml')
  if (sst)
    for (const si of each(xml(sst).getElementsByTagNameNS(NS_MAIN, 'si'))) shared.push(richText(si))

  // Which cell styles are dates?
  const dateStyles = new Set<number>()
  const stylesXml = read('xl/styles.xml')
  if (stylesXml) {
    const st = xml(stylesXml)
    const custom = new Map<number, string>()
    for (const f of each(st.getElementsByTagNameNS(NS_MAIN, 'numFmt')))
      custom.set(Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '')
    const cellXfs = each(st.getElementsByTagNameNS(NS_MAIN, 'cellXfs'))[0]
    if (cellXfs) {
      each(cellXfs.getElementsByTagNameNS(NS_MAIN, 'xf')).forEach((xf, i) => {
        const id = Number(xf.getAttribute('numFmtId') ?? 0)
        const code = (custom.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]/g, '')
        if (BUILTIN_DATE_FORMATS.has(id) || /[dy]|m{3,}|h.*m|m.*s/i.test(code)) dateStyles.add(i)
      })
    }
  }

  const sheets: Sheet[] = []
  for (const s of each(wb.getElementsByTagNameNS(NS_MAIN, 'sheet'))) {
    const path = rels.get(s.getAttributeNS(NS_REL, 'id') ?? '') ?? ''
    const sheetXml = read(path)
    if (!sheetXml) continue
    const rows: Cell[][] = []
    for (const row of each(xml(sheetXml).getElementsByTagNameNS(NS_MAIN, 'row'))) {
      const r = Number(row.getAttribute('r') ?? rows.length + 1) - 1
      const cells: Cell[] = []
      let next = 0
      for (const c of each(row.getElementsByTagNameNS(NS_MAIN, 'c'))) {
        const ref = c.getAttribute('r')
        const col = ref ? colIndex(ref) : next
        next = col + 1
        cells[col] = cellValue(c, shared, dateStyles, date1904)
      }
      rows[r] = Array.from(cells, (v) => v ?? null)
    }
    const dense = Array.from(rows, (r) => r ?? [])
    while (dense.length && dense.at(-1)!.every((c) => c === null)) dense.pop()
    sheets.push({ name: s.getAttribute('name') ?? `Sheet${sheets.length + 1}`, rows: dense })
  }
  if (!sheets.length) throw new Error('This Excel file contains no worksheets.')
  for (const sh of sheets)
    sh.header =
      sh.rows.length > 1 &&
      (sh.rows[0] ?? []).length > 0 &&
      (sh.rows[0] ?? []).every((c) => typeof c === 'string')
  return { type: 'sheet', sheets }
}

function richText(si: XEl): string {
  // Plain <t> plus rich-text runs <r><t>…</t></r>; phonetic runs (<rPh>) are ignored.
  return each(si.getElementsByTagNameNS(NS_MAIN, 't'))
    .filter(
      (t) =>
        (t as unknown as { parentNode?: { localName?: string } }).parentNode?.localName !== 'rPh',
    )
    .map((t) => t.textContent ?? '')
    .join('')
}

function cellValue(c: XEl, shared: string[], dateStyles: Set<number>, date1904: boolean): Cell {
  const t = c.getAttribute('t') ?? 'n'
  const v = each(c.getElementsByTagNameNS(NS_MAIN, 'v'))[0]?.textContent ?? null
  switch (t) {
    case 's':
      return v === null ? null : (shared[Number(v)] ?? null)
    case 'inlineStr': {
      const is = each(c.getElementsByTagNameNS(NS_MAIN, 'is'))[0]
      return is ? richText(is) : null
    }
    case 'b':
      return v === null ? null : v === '1'
    case 'str':
    case 'e':
      return v
    default: {
      if (v === null || v === '') return null
      const n = Number(v)
      if (!Number.isFinite(n)) return v
      return dateStyles.has(Number(c.getAttribute('s') ?? -1)) ? serialToIso(n, date1904) : n
    }
  }
}

// ─── Writer ───────────────────────────────────────────────────────────────────

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Characters that are illegal in XML 1.0.
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')

function safeSheetNames(sheets: Sheet[]): string[] {
  const used = new Set<string>()
  return sheets.map((s, i) => {
    const base = (s.name.replace(/[[\]:*?/\\]/g, ' ').trim() || `Sheet${i + 1}`).slice(0, 31)
    let name = base
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 28)} (${n})`
    used.add(name.toLowerCase())
    return name
  })
}

/** Writes a standards-compliant .xlsx (numbers, text, booleans; bold header row; sized columns). */
export function writeXlsx(model: SheetModel): Uint8Array {
  const names = safeSheetNames(model.sheets)
  const files: Record<string, Uint8Array> = {}
  const put = (p: string, s: string) => (files[p] = strToU8(s))
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

  put(
    '[Content_Types].xml',
    head +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      names
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('') +
      '</Types>',
  )
  put(
    '_rels/.rels',
    head +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>',
  )
  put(
    'xl/workbook.xml',
    head +
      `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets>` +
      names
        .map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('') +
      '</sheets></workbook>',
  )
  put(
    'xl/_rels/workbook.xml.rels',
    head +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      names
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join('') +
      `<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>',
  )
  put(
    'xl/styles.xml',
    head +
      `<styleSheet xmlns="${NS_MAIN}">` +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      '</styleSheet>',
  )

  model.sheets.forEach((sheet, i) => {
    const widths: number[] = []
    const rowsXml = sheet.rows
      .map((row, r) => {
        const cells = row
          .map((cell, c) => {
            if (cell === null || cell === '') return ''
            const ref = `${colName(c)}${r + 1}`
            const style = sheet.header && r === 0 ? ' s="1"' : ''
            widths[c] = Math.max(widths[c] ?? 0, String(cell).length)
            if (typeof cell === 'number' && Number.isFinite(cell))
              return `<c r="${ref}"${style}><v>${cell}</v></c>`
            if (typeof cell === 'boolean')
              return `<c r="${ref}"${style} t="b"><v>${cell ? 1 : 0}</v></c>`
            return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(String(cell))}</t></is></c>`
          })
          .join('')
        return `<row r="${r + 1}">${cells}</row>`
      })
      .join('')
    const cols = widths.length
      ? '<cols>' +
        widths
          .map(
            (w, c) =>
              `<col min="${c + 1}" max="${c + 1}" width="${Math.min(60, Math.max(8, (w ?? 0) + 2))}" customWidth="1"/>`,
          )
          .join('') +
        '</cols>'
      : ''
    const freeze = sheet.header
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      : ''
    put(
      `xl/worksheets/sheet${i + 1}.xml`,
      head +
        `<worksheet xmlns="${NS_MAIN}">${freeze}${cols}<sheetData>${rowsXml}</sheetData></worksheet>`,
    )
  })
  return zipSync(files, { level: 6 })
}
