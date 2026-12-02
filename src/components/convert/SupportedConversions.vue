<template>
  <section class="card p-5 text-sm" aria-labelledby="supported-title">
    <h2 id="supported-title" class="text-base font-semibold">What converts to what</h2>
    <dl class="mt-3 space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
      <div>
        <dt class="font-semibold">Images (PNG, JPEG, WebP, GIF, AVIF, BMP, SVG)</dt>
        <dd>→ PNG, JPEG, WebP, AVIF, PDF, Word, HTML</dd>
      </div>
      <div>
        <dt class="font-semibold">PDF</dt>
        <dd>→ Word, text, Markdown, HTML, PNG/JPEG per page</dd>
      </div>
      <div>
        <dt class="font-semibold">Word (.docx), Markdown, HTML, text</dt>
        <dd>→ PDF, Word, HTML, Markdown, text</dd>
      </div>
      <div>
        <dt class="font-semibold">Excel (.xlsx), CSV, JSON</dt>
        <dd>→ Excel, CSV, JSON, PDF, Word, HTML, Markdown</dd>
      </div>
    </dl>
    <p class="mt-3 text-xs text-slate-600 dark:text-slate-400">
      Several files with the same target can be combined into one PDF, Word or text file. Old
      .doc/.xls/.ppt, PowerPoint and HEIC aren't supported yet. Scanned PDFs have no text to
      extract.
    </p>
  </section>
</template>
