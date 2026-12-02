import type {
  ConvertedFile,
  ConvertInput,
  ConvertJob,
  ConvertOptions,
  ConvertResult,
  DocModel,
  ImageModel,
  Model,
  SheetModel,
  SourceKind,
  TargetFormat,
} from '@/types/convert'
import { toArrayBuffer } from '@/utils/bytes'
import { COMBINABLE, TARGETS, baseName, modelFor } from './formats'
import { concatDocs, imagesToDoc, sheetsToDoc } from './doc/bridges'
import { encodeImage, normalizeDocImages, type ImageTarget } from './image/write'

type Progress = (progress: number, stage: string) => void

/** A source as loaded: intermediate models, or (PDF → PDF merging) the untouched PDF. */
type Loaded =
  | { name: string; models: Model[]; rawPdf?: undefined }
  | { name: string; rawPdf: Uint8Array; models?: undefined }

const IMAGE_TARGETS = new Set<TargetFormat>(['png', 'jpeg', 'webp', 'avif'])

/**
 * Runs a conversion job. Environment-agnostic (no DOM), so it runs in the worker and in tests.
 * Sources that need the DOM (SVG, rendering PDF pages) arrive already prepared as models.
 */
export async function runConversion(
  job: ConvertJob,
  onProgress: Progress = () => {},
): Promise<ConvertResult> {
  const started = performance.now()
  const { inputs, target, options } = job
  const loaded: Loaded[] = []

  for (const [i, input] of inputs.entries()) {
    onProgress((i / inputs.length) * 0.5, inputs.length > 1 ? `Reading ${input.name}` : 'Reading')
    loaded.push(
      await load(input, target, (p) =>
        onProgress(((i + p) / inputs.length) * 0.5, `Reading page ${Math.round(p * 100)}%`),
      ),
    )
  }

  onProgress(0.55, `Writing ${TARGETS[target].label}`)
  const outputs: ConvertedFile[] = []
  const combine = options.combine && inputs.length > 1 && COMBINABLE.has(target)

  if (combine) {
    const title = job.outputBaseName
    let bytes: Uint8Array
    if (target === 'pdf') {
      const pdfs: Uint8Array[] = []
      for (const [i, l] of loaded.entries()) {
        onProgress(0.55 + (i / loaded.length) * 0.4, `Writing ${l.name}`)
        pdfs.push(l.rawPdf ?? (await toPdf(l.models!, options, baseName(l.name))))
      }
      const { mergePdfs } = await import('./doc/pdf')
      bytes = await mergePdfs(pdfs, title)
    } else {
      const docs: DocModel[] = []
      for (const l of loaded) docs.push(await toDoc(l.models!, options, baseName(l.name)))
      bytes = await writeDoc(concatDocs(docs, title), target, options)
    }
    outputs.push(file(`${job.outputBaseName}.${TARGETS[target].ext}`, target, bytes))
  } else {
    for (const [i, l] of loaded.entries()) {
      onProgress(
        0.55 + (i / loaded.length) * 0.4,
        inputs.length > 1 ? `Writing ${l.name}` : `Writing ${TARGETS[target].label}`,
      )
      if (l.rawPdf) throw new Error('This PDF is already a PDF.')
      outputs.push(...(await write(l.models, target, options, baseName(l.name))))
    }
  }

  const warnings = new Set<string>()
  for (const l of loaded)
    for (const m of l.models ?? []) for (const w of m.warnings ?? []) warnings.add(w)
  onProgress(1, 'Done')
  return { outputs, warnings: [...warnings], durationMs: Math.round(performance.now() - started) }
}

function file(name: string, target: TargetFormat, bytes: Uint8Array): ConvertedFile {
  return { name, mime: TARGETS[target].mime, buffer: toArrayBuffer(bytes) }
}

async function load(
  input: ConvertInput,
  target: TargetFormat,
  progress: (p: number) => void,
): Promise<Loaded> {
  if (input.models) return { name: input.name, models: input.models }
  if (!input.buffer) throw new Error('No file data.')
  if (input.kind === 'pdf' && target === 'pdf')
    return { name: input.name, rawPdf: new Uint8Array(input.buffer) }
  return {
    name: input.name,
    models: [await readSource(input.kind, input.buffer, target, progress)],
  }
}

const decodeText = async (buffer: ArrayBuffer) =>
  (await import('./readers/text')).decodeTextFile(new Uint8Array(buffer))

/** Reads a source file into the model the target needs. */
export async function readSource(
  kind: SourceKind,
  buffer: ArrayBuffer,
  target: TargetFormat,
  progress: (p: number) => void = () => {},
): Promise<Model> {
  const model = modelFor(kind, target)
  if (model === 'image') {
    if (kind === 'svg' || kind === 'pdf')
      throw new Error('This file must be rendered by the browser first.')
    const { readImage } = await import('./image/read')
    return readImage(kind, buffer)
  }
  if (model === 'sheet') {
    if (kind === 'xlsx') return (await import('./sheet/xlsx')).readXlsx(new Uint8Array(buffer))
    if (kind === 'json')
      return (await import('./sheet/json')).jsonToSheets(await decodeText(buffer))
    const { csvToSheet } = await import('./sheet/csv')
    return { type: 'sheet', sheets: [csvToSheet(await decodeText(buffer))] }
  }
  switch (kind) {
    case 'pdf':
      return (await import('./readers/pdfText')).pdfToDoc(buffer, (p, total) => progress(p / total))
    case 'docx':
      return (await import('./readers/docx')).docxToDoc(buffer)
    case 'markdown':
      return (await import('./readers/text')).markdownToDoc(await decodeText(buffer))
    case 'html':
      return (await import('./readers/html')).htmlToDoc(await decodeText(buffer))
    default:
      return (await import('./readers/text')).textToDoc(await decodeText(buffer))
  }
}

async function toDoc(models: Model[], o: ConvertOptions, title: string): Promise<DocModel> {
  if (models.every((m): m is ImageModel => m.type === 'image')) return imagesToDoc(models, o, title)
  const docs = models
    .map((m) =>
      m.type === 'document' ? m : m.type === 'sheet' ? sheetsToDoc(m, title) : undefined,
    )
    .filter((d): d is DocModel => !!d)
  const doc = docs.length === 1 ? docs[0]! : concatDocs(docs, title)
  return { ...doc, title: doc.title ?? title }
}

async function toPdf(models: Model[], o: ConvertOptions, title: string): Promise<Uint8Array> {
  const { docToPdf, imagesToPdf } = await import('./doc/pdf')
  if (models.every((m): m is ImageModel => m.type === 'image')) return imagesToPdf(models, o, title)
  return docToPdf(await normalizeDocImages(await toDoc(models, o, title), o))
}

async function writeDoc(
  doc: DocModel,
  target: TargetFormat,
  o: ConvertOptions,
): Promise<Uint8Array> {
  const enc = (s: string) => new TextEncoder().encode(s)
  switch (target) {
    case 'pdf':
      return (await import('./doc/pdf')).docToPdf(await normalizeDocImages(doc, o))
    case 'docx':
      return (await import('./doc/docx')).docToDocx(await normalizeDocImages(doc, o))
    case 'html':
      return enc((await import('./doc/text')).docToHtml(doc))
    case 'md':
      return enc((await import('./doc/text')).docToMarkdown(doc))
    case 'txt':
      return enc((await import('./doc/text')).docToText(doc))
    default:
      throw new Error(`Cannot write a document as ${TARGETS[target].label}.`)
  }
}

async function write(
  models: Model[],
  target: TargetFormat,
  o: ConvertOptions,
  base: string,
): Promise<ConvertedFile[]> {
  if (IMAGE_TARGETS.has(target)) {
    const images = models.filter((m): m is ImageModel => m.type === 'image')
    if (!images.length) throw new Error(`Cannot convert this file to ${TARGETS[target].label}.`)
    const out: ConvertedFile[] = []
    for (const [i, img] of images.entries()) {
      const name =
        images.length > 1
          ? `${base}-page-${String(i + 1).padStart(String(images.length).length, '0')}`
          : base
      out.push(
        file(
          `${name}.${TARGETS[target].ext}`,
          target,
          await encodeImage(img, target as ImageTarget, o),
        ),
      )
    }
    return out
  }
  if (target === 'csv' || target === 'xlsx' || target === 'json') {
    const sheet = models.find((m): m is SheetModel => m.type === 'sheet')
    if (!sheet) throw new Error(`Cannot convert this file to ${TARGETS[target].label}.`)
    if (target === 'xlsx')
      return [file(`${base}.xlsx`, target, (await import('./sheet/xlsx')).writeXlsx(sheet))]
    if (target === 'json')
      return [
        file(
          `${base}.json`,
          target,
          new TextEncoder().encode((await import('./sheet/json')).sheetsToJson(sheet)),
        ),
      ]
    const { sheetToCsv } = await import('./sheet/csv')
    return sheet.sheets.map((s) =>
      file(
        sheet.sheets.length > 1
          ? `${base}-${s.name.replace(/[\\/:*?"<>|]+/g, '_')}.csv`
          : `${base}.csv`,
        target,
        new TextEncoder().encode('﻿' + sheetToCsv(s)),
      ),
    )
  }
  if (target === 'pdf') return [file(`${base}.pdf`, target, await toPdf(models, o, base))]
  return [
    file(
      `${base}.${TARGETS[target].ext}`,
      target,
      await writeDoc(await toDoc(models, o, base), target, o),
    ),
  ]
}
