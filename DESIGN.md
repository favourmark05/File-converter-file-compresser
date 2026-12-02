---
name: SlimFile
description: On-device file compression and conversion, reported as a certificate of analysis.
colors:
  paper: "#fbfbf9"
  sheet: "#ffffff"
  wash: "#f2f2ed"
  ink: "#141414"
  ink-2: "#3a3a37"
  muted: "#5f5f5a"
  rule: "#dcdcd6"
  verified: "#1d6b46"
  verified-wash: "#e5efe8"
  lossy: "#855000"
  lossy-wash: "#f6ecd9"
  fail: "#a3311f"
  fail-wash: "#f8e6e1"
  dark-paper: "#121311"
  dark-sheet: "#191a18"
  dark-wash: "#20211e"
  dark-ink: "#ecebe5"
  dark-ink-2: "#cfcec7"
  dark-muted: "#a09f97"
  dark-rule: "#31322e"
  dark-verified: "#7ccb9f"
  dark-lossy: "#e3b366"
  dark-fail: "#f2917f"
typography:
  display:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.125rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  figure:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.75rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.035em"
    fontFeature: "'ss01' on, 'tnum' on"
  headline:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.625
  caption:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.625
  label:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    letterSpacing: "0.09em"
  stamp:
    fontFamily: "Hanken Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 700
    lineHeight: 1rem
    letterSpacing: "0.1em"
rounded:
  none: "0px"
  stamp: "3px"
  segment: "5px"
  control: "6px"
  pill: "9999px"
spacing:
  hairline: "2px"
  xs: "6px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "40px"
  rail-gap: "56px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.ink-2}"
  button-outline:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "40px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "40px"
  button-ghost-hover:
    backgroundColor: "{colors.wash}"
  select-field:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "6px 36px 6px 12px"
    height: "40px"
  stamp-verified:
    textColor: "{colors.verified}"
    typography: "{typography.stamp}"
    rounded: "{rounded.stamp}"
    padding: "2px 8px"
  stamp-neutral:
    textColor: "{colors.ink-2}"
    typography: "{typography.stamp}"
    rounded: "{rounded.stamp}"
    padding: "2px 8px"
  badge-exact:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    rounded: "{rounded.stamp}"
    padding: "2px 6px"
  badge-high:
    backgroundColor: "{colors.wash}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.stamp}"
    padding: "2px 6px"
  badge-lossy:
    backgroundColor: "{colors.lossy-wash}"
    textColor: "{colors.lossy}"
    rounded: "{rounded.stamp}"
    padding: "2px 6px"
  file-type-tile:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.control}"
    size: "40px"
---

# Design System: SlimFile

## Overview

**Creative North Star: "The Certificate of Analysis"**

Every file comes back as a lab finding: measured, compared, stamped. The page is a report sheet, not a marketing surface. Paper ground, iron ink, one-pixel rules, and a 2px ink rule that opens every section. Results sit in a fixed-column ledger (File, Original, Result, Saved, Finding) with tabular numerals so figures line up like a printed report. A right rail carries the totals, the method settings and the privacy note.

The one moment of theatre is the signature: when a file's comparison passes, a small outlined Verified stamp presses onto its row in stamp green. Everything else is quiet, ink-on-paper, and dense enough for professionals without frightening a casual user. Dark mode is the same sheet laid on a lightbox: ink ground, paper type, the same rules and the same three status hues lifted for contrast.

Motion is state, not choreography: 150 to 220ms ease-out changes, rows that rise 6px into the ledger, panels that open by grid-row reveal. There is no page-load sequence. Reduced motion removes the stamp press and collapses every transition.

**Key Characteristics:**
- One family (Hanken Grotesk, self-hosted variable) at every size, stylistic set 1 on, tabular numerals for every figure.
- Ink and paper carry the whole interface; colour appears only as a status claim.
- Rules, not boxes: hairline dividers and 2px ink section rules define structure.
- Square containers; 6px radius belongs to controls only.
- The pressed Verified stamp is the single signature device.

## Colors

A monochrome report sheet with three status inks, each meaning exactly one thing.

### Primary
- **Iron Ink** (#141414): text, primary buttons, section rules, the header rule, progress fills, focus outlines, active tab underline, radio and toggle fills. The interface's only "brand" colour.
- **Report Paper** (#fbfbf9): the page ground and the type colour on ink buttons.

### Secondary (status inks)
- **Stamp Green** (#1d6b46, wash #e5efe8): verified findings only. The Verified stamp, the shield beside a verification proof line, the dot beside "Pixel-identical", the check in the logo mark, and the text-selection tint.
- **Lossy Ochre** (#855000, wash #f6ecd9): anything lossy or approximate. Strong/visually-lossless labels, the header method chip when lossy is on, the strong-settings panel, Approximate layout badges, conversion warnings.
- **Brick** (#a3311f, wash #f8e6e1): failures and error text.

### Neutral
- **Sheet White** (#ffffff): raised fields inside the page: the drop field, outline buttons, selects, file-type tiles, the active segment.
- **Wash** (#f2f2ed): hover fills on ghost controls, segmented-control troughs, preview pane headers, notice blocks.
- **Second Ink** (#3a3a37): secondary values (Original size), proof lines, neutral stamps.
- **Muted Grey** (#5f5f5a): ledes, hints, column labels, pending states.
- **Hairline Rule** (#dcdcd6): every one-pixel divider, input borders, the progress track.

Dark mode remaps the same roles (frontmatter `dark-*` keys): paper #121311, sheet #191a18, ink #ecebe5, rule #31322e, with green, ochre and brick lifted to #7ccb9f, #e3b366 and #f2917f.

### Named Rules
**The Stamp Green Rule.** Green means "verified by comparison" and nothing else. No green buttons, links, savings figures, progress bars or success toasts. The Saved % column is ink.

**The Honest Label Rule.** Ochre always accompanies a lossy or approximate result, and appears nowhere else. If a mode changes pixels, the label says so in ochre.

## Typography

**Display Font:** Hanken Grotesk (with ui-sans-serif, system-ui fallback)
**Body Font:** Hanken Grotesk
**Label/Mono Font:** Hanken Grotesk for labels; the platform monospace only inside text/code previews.

**Character:** A single neutral grotesk set like a lab report: hierarchy comes from weight, case and tracking, not from a second family. Figures are always tabular.

### Hierarchy
- **Display** (600, 1.75rem rising to 2.125rem at sm, line-height 1.15, -0.02em): the one page heading above the work area, balanced.
- **Figure** (600, 2.75rem, line-height 1, -0.035em, tabular): the Total saved number. One per view.
- **Headline** (600, 1.125rem, tight tracking): ledger titles ("Files", converted list).
- **Title** (600, 1rem, tight tracking): rail section titles (Settings, Convert options, How each file is handled). The drop field's own prompt is 1rem to 1.0625rem.
- **Body** (400 to 600, 0.875rem, relaxed): file names, values, form labels. The lede runs 0.9375rem to 1rem, muted, capped at 62ch.
- **Caption** (400, 0.75rem, relaxed): hints, proof lines, progress stage, footer.
- **Label** (600, 0.6875rem, 0.09em, uppercase, muted): ledger column labels and the rail figure label.
- **Saved figure** (700, 1rem, tight, ink): the per-row Saved percentage, the loudest number in a row.

### Named Rules
**The Tabular Rule.** Every byte count, percentage and count uses tabular numerals so columns align.

**The Rank-by-Case Rule.** Small labels rank by uppercase and weight, never by shrinking below 0.6875rem.

## Layout

A max-width 1440px page with 16px side padding (24px at sm, 40px at lg). At lg the work area splits into a fluid ledger column and a 21rem (336px) right rail with a 56px gap (64px at xl); the rail is sticky 96px from the top. Below lg everything stacks: drop field, ledger, then rail content.

Sections are stacked 40px apart and each opens with a 2px ink rule and 14px of space before its title. The ledger header is a 2px ink rule, then a hairline row of uppercase column labels on a fixed grid (fluid name, 6.5rem, 6.5rem, 5.5rem, 9rem). Rows are separated by hairlines with 16px (20px at sm) vertical padding; a row's detail line (progress, proof, actions) indents 52px to align under the file name. On small screens the grid collapses to three columns, the Finding sits beside the name, and each value gets its own inline column label.

The header is a sticky 60px band with a 1px ink bottom rule and translucent paper backdrop.

## Elevation & Depth

Flat. Depth is expressed by rules and by the paper / sheet / wash tonal steps, never by cards floating on shadows. A handful of small functional shadows exist only where a physical affordance needs separating from what it sits on.

### Shadow Vocabulary
- **Segment lift** (`box-shadow: 0 1px 2px rgb(0 0 0 / 0.08)`): the selected segment in a segmented control or preview tab.
- **Knob** (`box-shadow: 0 1px 2px rgb(0 0 0 / 0.25)`): the toggle switch thumb.
- **Handle** (`box-shadow: 0 2px 6px rgb(0 0 0 / 0.18)`): the comparison slider grip.
- **Page** (`box-shadow: 0 2px 10px rgb(0 0 0 / 0.12)`): a rendered PDF page inside a preview.

### Named Rules
**The Ruled Sheet Rule.** Structure comes from a 1px rule or a 2px ink rule, not from shadowed cards. If a new surface needs a shadow to read as separate, it should be a rule instead.

## Shapes

Square sheet, softened controls. Containers (sections, ledger rows, notice blocks, preview frames) have square corners. Interactive controls (buttons, selects, the drop field, segmented troughs, file-type tiles) carry a 6px radius; the selected segment inside a trough sits at 5px. Stamps and badges use a tight 3px corner. Pills are reserved for toggle tracks, radio dots, progress bars and numbered step circles. The logo mark is a 7px-cornered ink tile with a page and a green check.

## Components

### Buttons
Compact and typographic: ink slabs and bare ink text.
- **Shape:** gently softened (6px), minimum 40px tall (36px at sm), 14px horizontal padding, 0.875rem semibold, 6px icon gap.
- **Primary:** ink fill, paper text; hover steps to second ink. Used for Choose files, Download, Download all as ZIP (full width, 44px tall in the rail).
- **Outline:** sheet fill, hairline border, ink text; hover turns the border ink.
- **Ghost:** no fill, ink text; hover fills with wash. Row actions (Compare, Retry, Remove) and header icon buttons.
- **Press / Disabled:** all buttons drop 1px on press; disabled is 45% opacity with a not-allowed cursor. Transitions run 150ms ease-out.

### Chips (badges and stamps)
- **Verified stamp:** 1.5px outline in current colour, 3px corner, 0.6875rem bold uppercase at 0.1em, rotated -2deg, stamp green with a check. Presses in on arrival: 260ms from 1.4 scale to 0.95 and settle.
- **Neutral stamp:** the same form in second ink for completions that make no verification claim (Converted, Combined). It never presses.
- **Fidelity badges:** 3px corner, 1px border, 0.6875rem bold uppercase. Exact is ink-outlined on sheet; High quality is wash with a hairline; Approximate layout is ochre on ochre wash.
- **Lossy badge:** ochre text on ochre wash, sentence case, beside a verified finding made in a lossy mode.

### Cards / Containers
- **Corner Style:** square.
- **Background:** the page paper; notice blocks and preview headers use wash.
- **Shadow Strategy:** none (see Elevation).
- **Border:** hairline dividers between rows; 2px ink rule to open a section.
- **Internal Padding:** rows 16 to 20px vertical; rail sections need no inset, the rule is the edge.

### Inputs / Fields
- **Select:** sheet fill, hairline border, 6px corner, custom ink chevron, 40px tall (36px at sm); hover turns the border ink.
- **Radio list:** rows divided by hairlines; a 16px ring in muted that turns ink with an ink dot when checked; the label goes from second ink medium to ink semibold.
- **Toggle:** 38 by 22px pill; off is wash with a hairline, on is ink (ochre when it switches a lossy option), thumb slides 200ms ease-out.
- **Range:** native slider with ink accent.
- **Segmented control:** wash trough with hairline and 6px corner, 2px inset; selected segment is sheet with the segment lift.
- **Focus:** a 2px ink outline offset 2px everywhere.

### Navigation
The header carries the wordmark, Compress / Convert tabs, the current method and the theme toggle. Tabs are 0.875rem semibold muted text that turn ink on hover; the selected tab grows a 2px ink underline from the centre (200ms) that sits on the header's ink rule. The method readout is a 0.75rem uppercase label with a 6px dot: muted with an ink dot when lossless, ochre when lossy.

### Drop Field (signature control)
A full-width ink-outlined sheet field with a 6px corner, an upload glyph in a hairline tile, a semibold prompt, a muted hint and an ink Choose files button on the right. Hover washes it; dragging fills it with wash and doubles the ink outline. It is a control, which is why it carries the control radius.

### Results Ledger (signature component)
Fixed columns: File (type tile + name + detected kind), Original (second ink), Result (semibold), Saved (bold ink, minus sign), Finding (status text or stamp). Pending rows show a 2px ink progress line on a hairline track with the real stage and percent; a verified row shows a green-shield proof line stating exactly what was compared.

## Do's and Don'ts

### Do:
- **Do** open every section with a 2px ink rule and separate rows with 1px hairlines (#dcdcd6).
- **Do** keep containers square and give controls the 6px radius.
- **Do** set every figure in tabular numerals and keep Saved % in ink.
- **Do** reserve stamp green (#1d6b46) for a verified comparison and ochre (#855000) for anything lossy or approximate.
- **Do** use the stamp form in second ink for neutral completions that make no verification claim.
- **Do** keep state changes between 150 and 220ms ease-out, and remove the stamp press under reduced motion.
- **Do** keep Hanken Grotesk self-hosted; nothing may be fetched from a font CDN.

### Don't:
- **Don't** colour savings, buttons, links or progress in green; green is a verification claim.
- **Don't** wrap content in shadowed or rounded cards; structure is ruled, not boxed.
- **Don't** add a second typeface or a decorative display face.
- **Don't** add page-load choreography; motion responds to state only.
- **Don't** fake progress; bars reflect real worker progress or use the indeterminate sweep.
- **Don't** centre a hero over a giant dashed drop zone with floating result cards.
