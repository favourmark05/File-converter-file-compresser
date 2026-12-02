import type { Block, DocModel, ListItem, TextRun } from '@/types/convert'

const MAX_IMAGE_WIDTH = 600 // px – fits the default page content width

/** Builds a real Word document: styles for headings, numbered/bulleted lists, tables, images, links. */
export async function docToDocx(doc: DocModel): Promise<Uint8Array> {
  const d = await import('docx')
  const {
    AlignmentType,
    BorderStyle,
    ExternalHyperlink,
    HeadingLevel,
    ImageRun,
    LevelFormat,
    Packer,
    PageBreak,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun: Run,
    WidthType,
  } = d

  const runs = (rs: TextRun[], extra: { bold?: boolean } = {}) =>
    rs.flatMap((r) => {
      const base = {
        text: r.text,
        bold: r.bold || extra.bold || undefined,
        italics: r.italic || undefined,
        underline: r.underline ? {} : undefined,
        strike: r.strike || undefined,
        font: r.code ? 'Consolas' : undefined,
        shading: r.code ? { type: ShadingType.CLEAR, fill: 'EEF2F6', color: 'auto' } : undefined,
      }
      const parts: (InstanceType<typeof Run> | InstanceType<typeof ExternalHyperlink>)[] = []
      parts.push(
        r.link
          ? new ExternalHyperlink({
              link: r.link,
              children: [new Run({ ...base, style: 'Hyperlink' })],
            })
          : new Run(base),
      )
      if (r.br) parts.push(new Run({ break: 1 }))
      return parts
    })

  const HEADINGS = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
    HeadingLevel.HEADING_6,
  ] as const
  let listInstance = 0
  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = []

  const addList = (l: { ordered: boolean; items: ListItem[] }, level: number, instance: number) => {
    for (const it of l.items) {
      children.push(
        new Paragraph({
          children: runs(it.runs),
          ...(l.ordered
            ? { numbering: { reference: 'numbers', level, instance } }
            : { bullet: { level } }),
        }),
      )
      if (it.children)
        addList(
          it.children,
          Math.min(level + 1, 8),
          it.children.ordered ? ++listInstance : instance,
        )
    }
  }

  const add = (b: Block) => {
    switch (b.type) {
      case 'heading':
        children.push(new Paragraph({ heading: HEADINGS[b.level - 1], children: runs(b.runs) }))
        break
      case 'paragraph':
        children.push(new Paragraph({ children: runs(b.runs), spacing: { after: 120 } }))
        break
      case 'quote':
        children.push(
          new Paragraph({
            children: runs(b.runs.map((r) => ({ ...r, italic: true }))),
            indent: { left: 567 },
            border: { left: { style: BorderStyle.SINGLE, size: 12, color: 'CBD5E1', space: 8 } },
          }),
        )
        break
      case 'code':
        for (const line of b.text.split('\n')) {
          children.push(
            new Paragraph({
              children: [new Run({ text: line, font: 'Consolas', size: 18 })],
              shading: { type: ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' },
              spacing: { after: 0 },
            }),
          )
        }
        children.push(new Paragraph({ children: [] }))
        break
      case 'list':
        addList(b, 0, ++listInstance)
        break
      case 'table': {
        const width = Math.max(1, ...b.rows.map((r) => r.length))
        if (!b.rows.length) break
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: b.rows.map(
              (r, i) =>
                new TableRow({
                  tableHeader: b.header && i === 0,
                  children: Array.from(
                    { length: width },
                    (_, c) =>
                      new TableCell({
                        children: [
                          new Paragraph({
                            children: runs(r[c] ?? [], { bold: b.header && i === 0 }),
                          }),
                        ],
                        shading:
                          b.header && i === 0
                            ? { type: ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' }
                            : undefined,
                      }),
                  ),
                }),
            ),
          }),
        )
        children.push(new Paragraph({ children: [] }))
        break
      }
      case 'image': {
        const scale = Math.min(1, MAX_IMAGE_WIDTH / Math.max(1, b.image.width))
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new ImageRun({
                type: b.image.mime === 'image/jpeg' ? 'jpg' : 'png',
                data: b.image.bytes,
                transformation: {
                  width: Math.round(b.image.width * scale),
                  height: Math.round(b.image.height * scale),
                },
                altText: b.image.alt
                  ? { name: b.image.alt, description: b.image.alt, title: b.image.alt }
                  : undefined,
              }),
            ],
          }),
        )
        break
      }
      case 'rule':
        children.push(
          new Paragraph({
            children: [],
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1', space: 1 } },
          }),
        )
        break
      case 'pageBreak':
        children.push(new Paragraph({ children: [new PageBreak()] }))
        break
    }
  }
  doc.blocks.forEach(add)
  if (children.at(-1) instanceof Paragraph && doc.blocks.at(-1)?.type === 'pageBreak')
    children.pop()

  const numberLevels = Array.from({ length: 9 }, (_, level) => ({
    level,
    format: LevelFormat.DECIMAL,
    text: `%${level + 1}.`,
    alignment: AlignmentType.START,
    style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
  }))

  const file = new d.Document({
    creator: 'SlimFile',
    title: doc.title,
    numbering: { config: [{ reference: 'numbers', levels: numberLevels }] },
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [{ children: children.length ? children : [new Paragraph({ children: [] })] }],
  })
  return new Uint8Array(await Packer.toArrayBuffer(file))
}
