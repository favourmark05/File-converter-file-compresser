# SlimFile

Make files smaller **without losing any quality**, entirely in the browser. Files are never uploaded:
all processing runs locally in Web Workers using WebAssembly and JavaScript.

Every result is **verified** before you can download it: images are decoded and compared
pixel by pixel, and documents and archives are compared object by object or byte by byte. If verification
fails, or the file can't get smaller, SlimFile keeps the original and tells you why. **It never returns a
file larger than the input.**

SlimFile also **converts** between formats (PDF → Word, Word → PDF, JPEG → PDF, CSV → Excel, …) in the same
private, on-device way. See [Converting files](#converting-files).

## Setup

Requires Node.js 22.18+ or 24.12+.

```sh
npm install                 # install dependencies
npm run dev                 # dev server at http://localhost:5173
npm run test                # unit tests (Vitest, uses the real WASM codecs)
npx playwright install chromium   # once, for E2E tests
npm run test:e2e            # E2E tests (Playwright, against the production build)
npm run build               # type-check + production build into dist/
npm run preview             # serve the production build
npm run lint                # oxlint + ESLint
npm run format              # Prettier
```

`dist/` is a static site. Host it anywhere; no server-side code is needed.

### Analytics (optional)

SlimFile can send anonymous usage stats to [Umami Cloud](https://cloud.umami.is) (free Hobby plan; cookieless,
no consent banner needed). It is off unless `VITE_UMAMI_WEBSITE_ID` is set at build time (see `.env.example`),
and it never runs in development. On Netlify, set it under *Site configuration → Environment variables* and
redeploy.

Besides page views, these custom events are sent. They appear under *Events* in Umami:

| Event | Properties |
|---|---|
| `Compress` | `format`, `result` (verified / no-gain / failed / error), `mode`, `size` range, `saved` range |
| `Convert` | `from`, `to`, `result`, `size` range |
| `Combine` | `to`, `files` (count), `result` |
| `Convert unsupported` | `ext` |
| `Download` | `type` (file extension) |

File names, file contents and exact sizes are never sent. Sizes and savings are reported only as coarse ranges.

## Supported formats (v1)

The file type is detected from **magic bytes**, never from the file extension.

| Format            | What SlimFile does (lossless mode)                                                                                                         | How it is verified                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| **PNG**           | Removes non-visual chunks; recompresses with **oxipng** (filters, deflate, lossless bit-depth, colour-type and palette reductions)         | Both files decoded to 16-bit RGBA; every pixel compared. Colour chunks and APNG frames checked |
| **JPEG**          | Removes EXIF/XMP/comments/thumbnails; rebuilds **optimal Huffman tables** for baseline JPEGs (like `jpegtran -optimize -copy none`)        | Every quantized DCT coefficient compared, plus quantization tables, frame and scan headers     |
| **WebP**          | Removes EXIF/XMP; re-encodes **lossless** (VP8L) images with libwebp at max effort (`exact` mode)                                          | Lossless images decoded and every RGBA pixel compared; lossy image data compared byte for byte |
| **GIF**           | Removes comments, XMP and editor application blocks, and junk after the trailer                                                            | Screen descriptor, palettes, timing, loop setting and LZW data compared byte for byte          |
| **SVG**           | **SVGO** limited to safe plugins: comments, `<metadata>`, editor namespaces, XML declaration, whitespace                                   | Both parsed; canonical element tree, resolved attributes and text compared                     |
| **PDF**           | Removes unreferenced objects, recompresses Flate streams at max effort, compresses uncompressed streams, packs objects into object streams | Full object graph walked from the catalog; every object and decoded stream compared            |
| **Anything else** | Wrapped in a `.gz` archive (DEFLATE level 9)                                                                                               | Archive decompressed; SHA-256 must match the original                                          |

Files that are already compressed (ZIP/DOCX/XLSX, MP4/MOV, MP3, 7z, RAR, AVIF/HEIC…) are recognised
and reported as "already compressed" rather than pointlessly gzipped.

### Settings

- **Remove metadata** (on): EXIF, XMP, comments, thumbnails, editor data.
  - **Keep colour profile** (on): ICC profiles and PNG gamma/chromaticity chunks. Removing them can shift colours.
  - **Keep orientation** (on): JPEG and WebP keep a minimal EXIF block holding only the rotation flag.
- **Visually lossless mode** (off, opt-in, never remembered between sessions): JPEG only. The image is re-encoded
  with mozjpeg (quality 90, then 95, with 4:4:4 chroma). The result is accepted only if it scores at least 42 dB PSNR
  against the original **and** is smaller than the lossless result; otherwise the lossless result is used. Results
  are labelled "Visually lossless" in the UI, and the comparison view says the pixels differ.
- **Strong compression** (off, opt-in, remembered once chosen): for when file size matters more than an exact
  copy. The header badge and every result card say "Strong (lossy)".
  - **JPEG**: re-encoded with mozjpeg at the chosen quality (default 75) with standard 4:2:0 chroma. The ICC profile and orientation are kept per the settings above.
  - **PNG**: reduced to a 256-colour palette (median cut + k-means, damped Floyd–Steinberg dithering), then oxipng. This is similar to pngquant.
  - **WebP**: lossy re-encode at the chosen quality. Animated WebPs are kept lossless.
  - **PDF**: embedded images (8-bit gray/RGB/ICC/indexed, Flate or JPEG) are re-encoded as JPEG and downsampled
    to the chosen DPI for the largest page. Text, fonts and vector graphics are untouched. CMYK, 16-bit,
    JPEG 2000, JBIG2/CCITT and colour-keyed images are left as they are.
  - **Optional resize**: the longest side can be capped (4K, 2560, 1920, 1280 px).
  - **Verification**: the output must decode, keep the aspect ratio, never be larger in pixels, and score at
    least 24 dB PSNR against the original (resized to match). That's a safety net against broken output, not a quality target. For PDFs,
    everything except the replaced image streams must be identical to the original. As always, a result that
    isn't smaller is discarded.
  - "Apply to all files already added" re-runs the list with the new settings.

### Deliberately left untouched

- **Signed PDFs**, because rewriting them would invalidate the signature.
- **Encrypted PDFs**, which can't be rewritten without the password.
- **Multi-picture JPEGs** (MPF: HDR gain maps, depth maps, large previews) in lossless mode, because their internal offsets would break. The hidden image is often half the file. **Strong compression** removes it, says so on the result, and recompresses the photo.
- **SVGs not encoded in UTF-8**.
- Files over **500 MB**, which the browser can't reliably hold in memory along with the output and decode buffers.

## Expected savings (honest numbers)

Lossless optimization can only remove redundancy that the original encoder left behind. Typical results:

| Input                                                  | Typical reduction                                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| PNG from screenshot tools / design apps                | 10–40% (more for un-optimized exports)                                               |
| PNG already run through oxipng/pngcrush                | 0–3%                                                                                 |
| JPEG straight from a camera or phone                   | 2–8% from Huffman tables, plus all of the metadata (EXIF, thumbnail: often 10–60 KB) |
| JPEG already optimized (mozjpeg, web exports)          | 0–2%                                                                                 |
| Progressive JPEG                                       | metadata only                                                                        |
| Lossless WebP saved at low effort                      | 5–25%                                                                                |
| Lossy WebP                                             | metadata only                                                                        |
| GIF                                                    | usually < 2% (comments and XMP only; LZW data is not re-encoded)                     |
| SVG from Inkscape / Illustrator / Figma                | 10–50%                                                                               |
| PDF from office suites or after many edits             | 5–40%; already-optimized PDFs often 0%                                               |
| Text, CSV, JSON, logs, uncompressed formats (as `.gz`) | 60–90%                                                                               |
| MP4, MP3, ZIP, DOCX, AVIF…                             | **0%**: already compressed, so they are kept as is                                   |

Big savings on photos and image-heavy PDFs need **lossy** compression. Choose **Strong compression** in
Settings. Typical results at the default quality 75:

| Input                                      | Typical reduction with Strong compression                                |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| Phone/camera JPEG (quality 90–98)          | 50–80%; more with resizing (a 12 MP photo at 1920 px: 85–95%)            |
| JPEG already saved at quality ≤ 80         | 0–20% (re-encoding can't gain much; the original is kept if not smaller) |
| Screenshot / graphic PNG with many colours | 60–80%                                                                   |
| Scanned or photo-heavy PDF                 | 50–90%, depending on the original image resolution                       |
| Text-only PDF                              | same as lossless (there are no images to compress)                       |
| Already-compressed MP4, MP3, ZIP, DOCX…    | 0%: SlimFile has no video/audio encoder                                  |

## Converting files

Open the **Convert** tab (or go to `/#convert`), drop files, pick a target per file (or "All to" for every
file), and convert. Several files with the same target can be **combined** into one PDF, Word, HTML, Markdown
or text file, for example many photos into one PDF or several PDFs merged into one. Nothing is uploaded: every
converter runs in a Web Worker or, when it needs the browser's renderer, on the page itself.

| From                                                       | To                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------- |
| Images: PNG, JPEG, WebP, GIF (first frame), AVIF, BMP, SVG | PNG, JPEG, WebP, AVIF, PDF, Word, HTML                          |
| PDF                                                        | Word, plain text, Markdown, HTML, PNG/JPEG (one image per page) |
| Word (.docx), Markdown, HTML, plain text                   | PDF, Word, HTML, Markdown, plain text                           |
| Excel (.xlsx), CSV/TSV, JSON                               | Excel, CSV, JSON, PDF, Word, HTML, Markdown                     |

The type is detected from the file's content, not its name (for example, a `.docx` is recognised by its
`word/document.xml`).

### Preview and compare

Every file card has a **Preview** button. After converting, it becomes **Compare** and shows the original
and the result side by side:

- **Images and PDFs** are drawn by the browser and pdf.js, page by page.
- **Word, HTML and Markdown** are shown as formatted documents.
- **CSV and Excel** are shown as tables (with sheet tabs).
- **JSON and text** are shown as text.
- When a conversion makes several files (for example one PNG per PDF page), you can pick which one to view.

Combined results have a preview too, and in the Compress tab PDFs can now be compared side by side like images.

Previews are built on the device like everything else. Untrusted HTML, Markdown and Word content is rebuilt
through SlimFile's own document model, which escapes all text and keeps only `data:` images. It's then shown in
an iframe with `sandbox=""` and a Content-Security-Policy of `default-src 'none'`, so a preview can never run
scripts or contact the network.

### Fidelity: what to expect

Each card shows a badge so you know what you'll get before converting:

- **Exact**: no information is lost. Examples: PNG → WebP (lossless), CSV ↔ Excel ↔ JSON (values), JPEG → PDF
  (the original JPEG bytes are embedded unchanged, so there's no re-compression), and PDF merging.
- **High quality**: content is fully kept, but pixels are re-encoded or rendered. Examples: → JPEG/AVIF/lossy
  WebP at your chosen quality, and PDF → PNG at the chosen DPI.
- **Approximate layout**: text and structure are kept, visual layout is not. This covers **PDF → Word** and
  **Word → PDF**. Headings, paragraphs, bold/italic/underline, links, lists, tables and embedded images carry
  over. Multi-column layouts, exact positioning, headers/footers, fonts and text boxes don't. A pixel-faithful
  Office ↔ PDF conversion needs a full layout engine such as LibreOffice or Word itself, which would mean
  uploading your file to a server. SlimFile chooses privacy and says so.

### Not supported (with a clear message in the app)

Old binary Office files (.doc/.xls/.ppt: re-save them as .docx/.xlsx), PowerPoint, HEIC photos, scanned PDFs
without a text layer (would need OCR, so PDF → image still works), password-protected PDFs, archives,
audio and video. Images in HTML/Markdown that link to the web are skipped; SlimFile never downloads anything.

### How conversion works

```
source ─► reader ─► ImageModel | DocModel | SheetModel ─► writer ─► target
```

Readers: own PNG/GIF decoders, mozjpeg, libwebp and libavif (WASM), mammoth (.docx), pdf.js (PDF text with
font-size/bold-based heading detection, lists and paragraph rebuilding), marked + parse5 (Markdown/HTML), and
a built-in XLSX reader (fflate + xmldom), CSV parser (RFC 4180, delimiter sniffing) and JSON reader. Writers:
oxipng/mozjpeg/libwebp/libavif, pdfmake (documents → PDF), pdf-lib (images → PDF, merging), docx (Word), and
built-in XLSX/CSV/JSON/HTML/Markdown/text writers. Every library loads lazily, only when a conversion
needs it. Code lives in `src/converters/` (`run.ts` orchestrates; `prepare.ts` does the main-thread SVG and
PDF-page rendering), and the UI lives in `src/components/convert/` with the `stores/convert.ts` Pinia store.

## Architecture

```
src/
├── types/           Optimizer interface, options, worker protocol, SkipError
├── optimizers/      One module per format + registry (index.ts)
├── workers/
│   ├── pipeline.ts          detect → optimize → never-larger check → verify (pure, unit-tested)
│   └── optimizer.worker.ts  thin Web Worker wrapper around the pipeline
├── utils/
│   ├── detect.ts            magic-byte detection
│   ├── png.ts, gif.ts, webp.ts, pdf.ts   container parsers / decoders used for optimizing and verifying
│   ├── jpeg/parse.ts        JPEG marker parser/serializer
│   ├── jpeg/huffman.ts      Huffman decode → coefficients → optimal tables → re-encode
│   ├── codecs.ts            lazy loaders for the WASM codecs (oxipng, libwebp, mozjpeg)
│   ├── workerPool.ts        fixed-size worker pool + FIFO queue
│   └── download.ts, format.ts, hash.ts, exif.ts, bytes.ts
├── composables/     useWorkerPool, useTheme, useObjectUrl
├── stores/          Pinia: files (queue, results, totals), settings (persisted)
└── components/      DropZone, FileList, FileCard, CompareView, SummaryPanel, SettingsPanel, …
```

**Pluggable optimizers.** Each format implements:

```ts
interface Optimizer {
  id: string
  verification: string // shown to the user
  supports(mime: string): boolean
  optimize(
    input: ArrayBuffer,
    options: OptimizeOptions,
    ctx?: OptimizeContext,
  ): Promise<ArrayBuffer>
  verify(original: ArrayBuffer, output: ArrayBuffer, options?: OptimizeOptions): Promise<boolean>
  outputName?(inputName: string): string
  outputMime?(inputMime: string): string
}
```

To add a format, write `src/optimizers/<format>.ts`, add a magic-byte rule in `utils/detect.ts`, and
register it in `src/optimizers/index.ts`. Nothing else changes. An optimizer can throw `SkipError(reason)`
to leave a file untouched on purpose.

**Guarantees live in one place.** `workers/pipeline.ts` enforces the core rules for every optimizer: an
output that is not strictly smaller becomes "no gain", and an output that fails verification, or whose
verification throws, is discarded. Optimizers can't bypass this.

**Concurrency.** `WorkerPool` creates up to `navigator.hardwareConcurrency` module workers on demand and
queues the remaining tasks. File buffers are **transferred** (not copied) to the workers, and the results
are transferred back. A crashed worker (for example, out of memory) is replaced, and only its task fails.

**Lazy loading.** Optimizer modules are small. Each one loads its heavy dependency with a dynamic `import()`
the first time a file of that type is processed: oxipng (164 KB WASM), libwebp (~480 KB WASM), mozjpeg
(visually lossless mode only), SVGO, pdf-lib. The initial page load is about 45 KB of gzipped JS.

## How each optimizer stays lossless

- **PNG.** oxipng tries different scanline filters and DEFLATE strategies, and makes only reversible reductions,
  for example RGB→palette when the image has ≤ 256 colours, or 16→8 bit when every low byte equals its high byte.
  Alpha optimization (changing colours under fully transparent pixels) is **disabled**. SlimFile then rebuilds
  the file from oxipng's image chunks and the original metadata chunks it decided to keep, so the metadata
  policy is always its own. Verification uses a separate TypeScript PNG decoder that handles every bit depth,
  colour type, palette, tRNS and Adam7 interlacing.
- **JPEG.** A JPEG stores quantized DCT coefficients, entropy-coded with Huffman tables. Most cameras use the
  generic tables from the JPEG standard. SlimFile decodes the entropy layer back to coefficients (no inverse
  DCT and no colour conversion, so nothing is rounded), counts how often each symbol occurs, builds optimal
  tables (ITU T.81 Annex K.2, the libjpeg algorithm, limited to 16-bit codes) and re-encodes the same
  coefficients, including restart markers. The quantization tables, frame and scan headers, Adobe colour
  transform and ICC profile are kept as they are.
- **WebP.** RIFF chunks are filtered and the extended header is rebuilt or dropped. Lossless (VP8L) images are
  decoded and re-encoded by libwebp at method 6 with `exact`, which preserves RGB under transparent pixels.
  Lossy (VP8) data is never re-encoded.
- **GIF.** Only comment blocks and application blocks other than NETSCAPE2.0/ANIMEXTS1.0 (the loop count)
  are removed. Graphic control blocks, palettes and LZW data are copied as they are.
- **SVG.** SVGO runs only plugins that can't affect rendering. No path or number rewriting, no ID cleanup,
  no style minification, and titles and descriptions are kept for accessibility. Whitespace inside text elements
  is preserved.
- **PDF.** Unreachable objects are dropped. A Flate stream is recompressed only if its zlib data is complete and
  its Adler-32 checksum matches, so a damaged stream is never reinterpreted. XMP metadata streams are not
  compressed (PDF/A friendliness). Images are never downsampled. Form appearances, document info and the
  trailer ID are preserved.
- **Generic.** GZIP is a lossless container: `gunzip file.gz` gives back the exact original bytes, and SlimFile
  checks this before offering the download.

## Known limitations

- PDF verification compares documents as parsed by pdf-lib. A PDF that pdf-lib misreads would be misread
  identically on both sides, so the comparison wouldn't catch it. PDFs also lose linearization ("fast web
  view"), which affects progressive loading, not content.
- Progressive JPEGs keep their Huffman tables (only metadata is removed).
- Animated PNGs and animated WebPs get metadata removal only.
- GIF LZW data and SVG geometry are not re-encoded or simplified. Doing so needs rendering-based verification
  to be safe.

## Testing

- **Unit tests** (`tests/unit/`, 107 tests) run the real WASM codecs in Node. Each optimizer is tested for size
  reduction, for its `verify()` step accepting genuine results and **rejecting tampered ones** (a changed pixel,
  coefficient, frame delay, path or PDF stream, or a dropped colour profile or orientation), and for the
  never-larger rule. The pipeline is tested with fake optimizers for each guarantee. The worker pool is tested
  with fake workers (concurrency, queueing, transfers, crash recovery).
- **E2E tests** (`e2e/`) build the production bundle and drive Chromium through: upload → optimize → verify →
  single download → ZIP download. They also run a batch with one file of every format (with misleading file
  names) and check that an incompressible file reports "no gain".
- **Conversion tests**: unit tests cover CSV/JSON/XLSX round-trips, HTML/Markdown parsing, Word write → read,
  PDF write → text read-back (with heading levels), JPEG bytes embedded unchanged in PDFs, PDF merging,
  lossless PNG → WebP pixel equality, AVIF, the GIF decoder, EXIF orientation (applied exactly once), content
  sniffing of Office files and the fidelity labels. E2E tests (`e2e/convert.spec.ts`) cover Word → PDF,
  PDF → Word, PDF → PNG (rendered in the browser), JPEG → PNG, CSV → Excel, two JPEGs → one combined PDF, and
  an unsupported legacy .doc.
