# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

A mixed audience, weighted equally:

- **Everyday users** who need a file to fit an email, form or upload limit, want it done quickly, and don't want to upload private files to a server.
- **Professionals and creators** (designers, developers, office workers) who shrink assets and documents regularly, care about exact quality, and use the advanced settings (strong compression, quality, resize, PDF image DPI, metadata controls).

Casual users should succeed with the defaults; the expert controls stay available without getting in the way.

## Product Purpose

SlimFile makes files smaller and converts between formats entirely in the browser. Files never leave the device. Success means a user drops a file, gets a smaller or converted file they can trust, and downloads it, with no account, no upload and no surprises.

## Positioning

- **Verified, not promised.** Every compression result is decoded and compared with the original (pixel by pixel, coefficient by coefficient, object by object, or by SHA-256) before it can be downloaded. If verification fails or the file can't get smaller, the original is kept and the reason is shown. A result is never larger than the input.
- **On-device.** All work runs in Web Workers (WASM + JS). Once loaded, the page works offline.
- **Honest labels.** Lossy modes are always labelled ("Strong (lossy)", "Visually lossless"); conversions carry a fidelity badge: Exact, High quality, or Approximate layout.

## Operating Context

Single-page app with two modes on hash routing: **Compress** (default, `/`) and **Convert** (`/#convert`). Users drag and drop files or pick them, optionally adjust settings, watch per-file progress, compare the original with the result (image slider / side by side; PDF, document, table and text previews), and download single files, per-file ZIPs or all results as one ZIP. Light and dark themes, with a manual toggle and the OS preference as the default.

## Capabilities and Constraints

- Compress: PNG, JPEG, WebP, GIF, SVG, PDF optimizers; other files are gzipped; already-compressed formats are reported, not processed. 500 MB per-file limit.
- Modes: Lossless (default), Visually lossless (JPEG only, never remembered between sessions), Strong compression (remembered; quality 30–95, max dimension, PDF image DPI). Metadata: remove metadata, keep colour profile, keep orientation. "Apply to files already added" re-runs the list.
- Convert: images ↔ image formats/PDF/Word/HTML; PDF → Word/text/Markdown/HTML/images; documents ↔ PDF/Word/HTML/Markdown/text; sheets ↔ Excel/CSV/JSON/PDF/Word/HTML/Markdown. Several files with the same target can be combined into one file. Options: quality, lossless WebP, image→PDF page size, render DPI.
- Progress values come from the real workers; they must never be faked.
- No backend, accounts, analytics or tracking. Static hosting.
- Stack: Vue 3, Pinia, Tailwind CSS 4, Vite. Playwright e2e tests rely on `data-testid` hooks and on several accessible names/texts (tab names, "Settings", "What converts to what", "Your files never leave your device.", radio labels, "Lossy mode is ON", "Pixel-identical", "Compare", "Convert the file to see the result here.").

## Brand Commitments

- Name: **SlimFile**. No other visual element (colour, logo, type) is binding.

## Evidence on Hand

- README.md documents formats, verification methods and honest typical savings. Don't add testimonials, user counts, benchmarks or claims beyond what it says.

## Product Principles

1. Trust is the product: show verification and lossy status plainly; never overstate a result.
2. Defaults win: a first-time user succeeds by dropping a file and pressing Download.
3. Power without clutter: expert settings stay available but don't crowd the main task.
4. Privacy is structural: say it once, clearly, and don't decorate it.
5. Speed you can see: real progress, instant feedback, nothing that blocks the work.

## Accessibility & Inclusion

Keyboard-operable throughout, visible focus, screen-reader announcements for finished files, reduced-motion support, WCAG AA contrast in both themes.
