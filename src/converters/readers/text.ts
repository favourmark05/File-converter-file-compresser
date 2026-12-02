import type { Block, DocModel, TextRun } from '@/types/convert'
import { htmlToDoc } from './html'

export function decodeTextFile(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '').replace(/\r\n?/g, '\n')
}

/** Plain text: blank lines separate paragraphs, single newlines are kept as line breaks. */
export function textToDoc(text: string): DocModel {
  const blocks: Block[] = []
  for (const para of text.split(/\n[ \t]*\n+/)) {
    const lines = para.replace(/^\n+|\n+$/g, '').split('\n')
    if (lines.every((l) => !l.trim())) continue
    const runs: TextRun[] = lines.map((l, i) => ({ text: l, br: i < lines.length - 1 }))
    blocks.push({ type: 'paragraph', runs })
  }
  return { type: 'document', blocks }
}

export async function markdownToDoc(md: string): Promise<DocModel> {
  const { marked } = await import('marked')
  const html = marked.parse(md, { async: false, gfm: true })
  return htmlToDoc(html)
}
