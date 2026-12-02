import type { DocModel } from '@/types/convert'
import { htmlToDoc } from './html'

/** Word (.docx) → DocModel via mammoth's semantic HTML (headings, lists, tables, images, links). */
export async function docxToDoc(bytes: ArrayBuffer): Promise<DocModel> {
  const mammoth = (await import('mammoth/mammoth.browser.js')).default
  let result: { value: string; messages: { type: string; message: string }[] }
  try {
    result = await mammoth.convertToHtml({ arrayBuffer: bytes })
  } catch (err) {
    throw new Error(
      `Could not read this Word document: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
  const doc = htmlToDoc(result.value)
  const unsupported = result.messages.filter((m) => m.type === 'warning').length
  if (unsupported > 0) {
    doc.warnings = [
      ...(doc.warnings ?? []),
      `${unsupported} Word feature(s) could not be converted (e.g. text boxes, custom styles).`,
    ]
  }
  if (doc.blocks.length === 0) throw new Error('This Word document contains no readable content.')
  return doc
}
