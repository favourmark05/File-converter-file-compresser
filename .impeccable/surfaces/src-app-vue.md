---
version: 1
slug: "src-app-vue"
primary_target: "src/App.vue"
related_targets: ["src/components"]
---

# SlimFile app (Compress + Convert)

Scope: the whole single-page app at `/` (Compress) and `/#convert` (Convert), including header, drop field, file sheets, totals, settings, compare/preview panes. Visitor mode: Operate.

Audience and job: everyday users fitting a file under a limit and professionals shrinking assets; drop, check the result, download. Proof is the real verification text each result carries. Constraints: every behaviour, data-testid and accessible name the e2e suite relies on stays; real worker progress only.

## Direction contract

THESIS: Every file comes back as a lab finding (measured, compared, stamped). Refuses the category default of a centred hero over a giant dashed blue drop zone with floating cards.

OWN-WORLD: Report paper (#fbfbf9) and iron ink (#141414), one-pixel rules (#d8d8d3), a 2px ink rule opening each section. One stamp green (#1d6b46) only for verified findings, ochre for lossy labels, brick red for failures. Hanken Grotesk at every size, tabular numerals. Square sheet, 6px radius on controls only. Dark theme is the same sheet under a lightbox: ink ground, paper type.

STORY: The visitor sees what SlimFile does, drops files, watches each row move from queued to comparing to a stamped finding, reads exactly what was verified, and downloads one file or all of them.

FIRST VIEWPORT: Ink-ruled header (wordmark, Compress/Convert tabs with underline, current method, theme). Left column: heading, one-line lede, ruled drop field with a Choose files button, then the results sheet with fixed columns: File, Original, Result, Saved, Finding. Right rail (340px): Total saved (big figure, before/after, Download all), then Method settings, then privacy note.

FORM: Certificate of Analysis, my top-ranked grounded candidate (position 1), chosen by the user as IMPECCABLE'S PICK. seed:e331115ce8568f2d. Signature move: the Verified stamp presses onto a row the moment its comparison passes. Motion grammar: 160–220ms ease-out state changes; no page-load choreography; reduced motion removes the press.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
