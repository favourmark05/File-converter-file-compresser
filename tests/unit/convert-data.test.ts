import { describe, expect, it } from 'vitest'
import { csvToSheet, parseCsv, sheetToCsv, sniffDelimiter } from '@/converters/sheet/csv'
import { jsonToSheets, sheetsToJson } from '@/converters/sheet/json'
import { readXlsx, writeXlsx } from '@/converters/sheet/xlsx'
import { htmlToDoc } from '@/converters/readers/html'
import { markdownToDoc, textToDoc } from '@/converters/readers/text'
import { docToHtml, docToMarkdown, docToText } from '@/converters/doc/text'
import { classifySource } from '@/converters/detect'
import { defaultTarget, fidelityOf, targetsFor } from '@/converters/formats'
import { DEFAULT_CONVERT_OPTIONS, type SheetModel } from '@/types/convert'
import { zipSync, strToU8 } from 'fflate'

const enc = (s: string) => new TextEncoder().encode(s)

describe('CSV', () => {
  it('parses quotes, embedded newlines and sniffs the delimiter', () => {
    const text = 'name;note\r\n"Smith; J";"line1\nline2"\r\nAnn;"say ""hi"""\r\n'
    expect(sniffDelimiter(text)).toBe(';')
    expect(parseCsv(text, ';')).toEqual([
      ['name', 'note'],
      ['Smith; J', 'line1\nline2'],
      ['Ann', 'say "hi"'],
    ])
  })

  it('round-trips and keeps leading zeros as text', () => {
    const sheet = csvToSheet('id,zip,amount\n1,02134,3.5\n2,90210,-4\n')
    expect(sheet.header).toBe(true)
    expect(sheet.rows[1]).toEqual([1, '02134', 3.5])
    const back = csvToSheet(sheetToCsv(sheet))
    expect(back.rows).toEqual(sheet.rows)
  })
})

describe('JSON ↔ sheets', () => {
  it('turns an array of objects into a table with the union of keys', () => {
    const m = jsonToSheets(
      JSON.stringify([
        { a: 1, b: 'x' },
        { a: 2, c: true },
      ]),
    )
    expect(m.sheets[0]!.rows).toEqual([
      ['a', 'b', 'c'],
      [1, 'x', null],
      [2, null, true],
    ])
    expect(JSON.parse(sheetsToJson(m))).toEqual([
      { a: 1, b: 'x', c: null },
      { a: 2, b: null, c: true },
    ])
  })
})

describe('XLSX', () => {
  it('round-trips strings, numbers, booleans and multiple sheets', () => {
    const model: SheetModel = {
      type: 'sheet',
      sheets: [
        {
          name: 'People',
          header: true,
          rows: [
            ['Name', 'Age', 'Active'],
            ['Ana', 31, true],
            ['Bo <&>', 4.25, false],
          ],
        },
        { name: 'Other', rows: [['x']] },
      ],
    }
    const back = readXlsx(writeXlsx(model))
    expect(back.sheets.map((s) => s.name)).toEqual(['People', 'Other'])
    expect(back.sheets[0]!.rows).toEqual(model.sheets[0]!.rows)
    expect(back.sheets[1]!.rows).toEqual([['x']])
  })

  it('reads shared strings and cached formula values from a hand-made workbook', () => {
    const files = {
      '[Content_Types].xml': strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
      ),
      'xl/workbook.xml': strToU8(
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      'xl/sharedStrings.xml': strToU8(
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Total</t></si></sst>',
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>',
      ),
    }
    const m = readXlsx(zipSync(files))
    expect(m.sheets[0]!.rows[0]).toEqual(['Total', null, 2])
  })
})

describe('HTML / Markdown → document', () => {
  it('keeps headings, inline styles, links, lists and tables', () => {
    const doc = htmlToDoc(
      '<title>T</title><h1>Hello</h1><p>A <b>bold</b> and <a href="https://x.org">link</a><p>unclosed<ul><li>one<ul><li>nested</li></ul></li><li>two</li></ul><table><tr><th>k</th><th>v</th></tr><tr><td>a</td><td>1</td></tr></table><img src="https://evil.example/x.png">',
    )
    expect(doc.title).toBe('T')
    expect(doc.blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'paragraph',
      'list',
      'table',
    ])
    const p = doc.blocks[1]!
    expect(p.type === 'paragraph' && p.runs).toEqual([
      { text: 'A ' },
      { text: 'bold', bold: true },
      { text: ' and ' },
      { text: 'link', link: 'https://x.org' },
    ])
    const l = doc.blocks[3]!
    expect(l.type === 'list' && l.items[0]!.children?.items[0]!.runs[0]!.text).toBe('nested')
    const t = doc.blocks[4]!
    expect(t.type === 'table' && t.header).toBe(true)
    expect(doc.warnings?.[0]).toMatch(/never downloads/)
  })

  it('round-trips Markdown through the document model', async () => {
    const md =
      '# Title\n\nSome *emphasis* and `code`.\n\n- a\n- b\n\n| x | y |\n| - | - |\n| 1 | 2 |\n'
    const doc = await markdownToDoc(md)
    const out = docToMarkdown(doc)
    expect(out).toContain('# Title')
    expect(out).toContain('*emphasis*')
    expect(out).toContain('`code`')
    expect(out).toMatch(/- a\n- b/)
    expect(out).toMatch(/\| x \| y \|/)
    expect(docToText(doc)).toContain('Some emphasis and code.')
    expect(docToHtml(doc)).toContain('<h1>Title</h1>')
  })

  it('escapes HTML output', () => {
    const html = docToHtml(textToDoc('<script>alert(1)</script>'))
    expect(html).not.toContain('<script>alert')
    expect(html).toContain('&lt;script&gt;')
  })
})

describe('detection & formats', () => {
  const zip = (files: Record<string, string>) =>
    zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))
  const classify = (bytes: Uint8Array, name: string) =>
    classifySource(
      bytes.subarray(0, 65536),
      bytes.subarray(Math.max(0, bytes.length - (1 << 20))),
      name,
    )

  it('sniffs Office containers by content, not by name', () => {
    expect(
      classify(zip({ '[Content_Types].xml': '', 'word/document.xml': '' }), 'x.bin'),
    ).toMatchObject({ kind: 'docx' })
    expect(
      classify(zip({ '[Content_Types].xml': '', 'xl/workbook.xml': '' }), 'x.zip'),
    ).toMatchObject({ kind: 'xlsx' })
    expect(
      classify(zip({ '[Content_Types].xml': '', 'ppt/presentation.xml': '' }), 'x.pptx'),
    ).toMatchObject({ kind: 'unsupported' })
    const ole = new Uint8Array([
      0xd0,
      0xcf,
      0x11,
      0xe0,
      0xa1,
      0xb1,
      0x1a,
      0xe1,
      ...Array.from({ length: 600 }, () => 0),
    ])
    expect(classify(ole, 'old.doc')).toMatchObject({ kind: 'unsupported' })
  })

  it('classifies text formats', () => {
    expect(classify(enc('a,b\n1,2\n3,4\n'), 'data.csv')).toMatchObject({ kind: 'csv' })
    expect(classify(enc('[{"a":1}]'), 'data.json')).toMatchObject({ kind: 'json' })
    expect(classify(enc('# Hi\n\ntext'), 'readme.md')).toMatchObject({ kind: 'markdown' })
    expect(classify(enc('<!doctype html><p>x'), 'page.html')).toMatchObject({ kind: 'html' })
    expect(classify(enc('just words'), 'notes.txt')).toMatchObject({ kind: 'text' })
  })

  it('offers sensible targets and honest fidelity labels', () => {
    expect(defaultTarget('pdf')).toBe('docx')
    expect(defaultTarget('docx')).toBe('pdf')
    expect(targetsFor('jpeg')).toContain('pdf')
    expect(targetsFor('jpeg')).not.toContain('jpeg')
    expect(fidelityOf('pdf', 'docx', DEFAULT_CONVERT_OPTIONS).level).toBe('approximate')
    expect(fidelityOf('jpeg', 'pdf', DEFAULT_CONVERT_OPTIONS).level).toBe('exact')
    expect(fidelityOf('png', 'webp', DEFAULT_CONVERT_OPTIONS).level).toBe('exact')
    expect(
      fidelityOf('png', 'webp', { ...DEFAULT_CONVERT_OPTIONS, webpLossless: false }).level,
    ).not.toBe('exact')
    expect(fidelityOf('csv', 'xlsx', DEFAULT_CONVERT_OPTIONS).level).toBe('exact')
  })
})
