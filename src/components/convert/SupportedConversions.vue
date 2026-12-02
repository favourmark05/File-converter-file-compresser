<template>
  <section class="section-rule text-sm" aria-labelledby="supported-title">
    <h2 id="supported-title" class="text-base font-semibold tracking-tight">
      What converts to what
    </h2>
    <dl class="mt-2">
      <div class="border-b border-rule py-2.5">
        <dt class="text-[0.8125rem] font-semibold">
          Images (PNG, JPEG, WebP, GIF, AVIF, BMP, SVG)
        </dt>
        <dd class="mt-0.5 text-xs text-muted">→ PNG, JPEG, WebP, AVIF, PDF, Word, HTML</dd>
      </div>
      <div class="border-b border-rule py-2.5">
        <dt class="text-[0.8125rem] font-semibold">PDF</dt>
        <dd class="mt-0.5 text-xs text-muted">→ Word, text, Markdown, HTML, PNG/JPEG per page</dd>
      </div>
      <div class="border-b border-rule py-2.5">
        <dt class="text-[0.8125rem] font-semibold">Word (.docx), Markdown, HTML, text</dt>
        <dd class="mt-0.5 text-xs text-muted">→ PDF, Word, HTML, Markdown, text</dd>
      </div>
      <div class="border-b border-rule py-2.5">
        <dt class="text-[0.8125rem] font-semibold">Excel (.xlsx), CSV, JSON</dt>
        <dd class="mt-0.5 text-xs text-muted">→ Excel, CSV, JSON, PDF, Word, HTML, Markdown</dd>
      </div>
    </dl>
    <p class="mt-3 text-xs leading-relaxed text-muted">
      Several files with the same target can be combined into one PDF, Word or text file. Old
      .doc/.xls/.ppt, PowerPoint and HEIC aren't supported yet. Scanned PDFs have no text to
      extract.
    </p>
  </section>
</template>
