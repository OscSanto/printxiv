# Changelog

Major changes and features of printxiv, newest first. Each entry says what changed and, for
decisions, why. Format based on [Keep a Changelog](https://keepachangelog.com/).

## Unreleased

### 2026-12-18

#### Fixed: coarse heat maps and scales with a pale middle were missed

Two gaps in the color-scale finder (`bw/scales.js`, entry below). A red-white-blue scale needed
16+ shades and a one-sided one 8+, because the step limit was set from finely shaded papers;
common 11-level maps came out as a hatch patchwork. And the palest middle shades of a
red-white-blue scale are nearly gray, so they are not counted as colors: the scale split into
two halves, each found alone or not at all, and the red side never got its hatching (2612.23445
page 12, 2612.24901 page 36). A blue-gray-yellow scale (2612.14460 page 2) split the same way.

The step limit now fits 11-level red-white-blue (7-level one-hue) scales. Shades are sorted into
hue families instead of following the paths out from the palest shade, which broke when that
shade belonged to the other side. A found scale is joined with a run of opposite-hue shades that
also starts near white (two-sided) or carries on where it ends (through gray). Near-white red
tints are not hatched, so the pale middle stays plain.

Fewer than 11 levels of red-white-blue is still not found: each side then has 3 to 4 shades, the
same as a corner plot with one red and one blue model. Checked on 48 papers: 5 pages change
(the 3 split scales, 2612.12087 page 8 whose orange cells are now found, and icon tints on
2612.11425 page 3 that print gray instead of hatched); every other page is unchanged.

#### Added: black & white prints color scales as gray

Heat maps, contour maps and shaded tables use many shades of one or two colors to show amounts.
Black & white gave each shade its own unrelated hatch, so a contour map became a patchwork
(2612.24901 page 33) and shaded table cells were hatched through their numbers. `bw/scales.js`
now finds these scales from the colors on each page: shades that get darker in small, even steps,
with smoothly drifting hue. On that page they print as gray of the same lightness, so the order
from light to dark survives. On a red-white-blue scale, dark red and dark blue have the same
lightness, so the red side also gets light hatching, which keeps the sign visible.

Decided per page, because a color can be part of a scale on one page and a category on another
(2612.24901 page 26 uses two of a scale's blues as line colors). Scale colors keep their place in
the style order, so no other color changes style and pages without a scale print exactly as before.
Category colors with light tints of their own (corner plots, 2612.25082 pages 3 and 13) are not a
scale: their hue jumps between models, or two models are different but not opposite hues.

Checked on 38 papers: 10 scale pages found, no false positives, every other page unchanged.
Known misses, which print as before: scales whose middle is plain gray (2612.14460 page 2: only
the yellow half is found), the red half of 2612.24901 page 36, and orange table cells on
2612.12087 page 8. Heat maps stored as pictures are not touched, as before.

### 2026-12-16

#### Fixed: dotted black & white fills were blank in Firefox

One of the 8 black & white styles fills areas with dots. Each dot was a zero-length line with
round caps; the PDF spec says that paints a dot, and Poppler draws it, but pdf.js (Firefox's PDF
viewer) draws nothing. Bars and areas with that style came out empty, losing the data: on
2612.25082 page 15 the blue bars and violins vanished. Each dot is now a small filled square,
which every viewer draws. Found on 6 of 18 test papers, e.g. 1706.03762 pages 13 to 15.

#### Fixed: hidden text in a trimmed figure shrank the whole paper

Found on 2612.25145, page 3: Figure 2 was trimmed from a bigger PDF and its cut-off labels are
still in the file, hidden by a clip, some past the page edge. They counted as text, so the width
kept ran from x 0.7 to 614 (wider than the page) and every page printed smaller: 10 pt text at
5.8 pt on A4. `layout/drawing-bounds.js` now also follows where text is drawn and reports the
pieces fully outside the clip; the scan drops the text items they cover. Each hidden piece
matches one item (same baseline and height), so a shown copy of a label drawn on the same spot
as a hidden one is kept. Now 6.7 pt.

Also fixed: drawings inside a form with no bounding box (pdf.js gives none for transparency
groups) were treated as clipped away. Checked on 18 papers: only 2612.25145 changed width; text
dropped as hidden is in 5 papers, all of it checked by eye to be on empty space or under a
shown copy.

### 2026-12-15

#### Added: colored notes print gray; links and citations print black

Authors color text to say something: red and green numbers in a table (worse, better), a red
permission notice. In black & white that text printed black like everything else, so the hint
was lost. Now colored text prints in 45% gray, except:

- links and citations, which print black. A color counts as a link color when most of its text
  sits inside clickable link boxes (hyperref). Papers with no clickable links fall back to the
  old rule: a color used on over 30% of pages (at least 3) is a link color, since links run
  through the whole paper and notes appear on a few pages.
- text in a color that a chart on the same page is drawn in (axis labels, caption words), which
  stays black and is explained by the color key.

Pages with gray notes get the "Altered copy" notice. Checked on 8 papers: link colors were
found in all 4 papers that color their links, with 100% of their text inside link boxes;
gray notes appeared only on 2611.09501 pages 1 and 5 (Table 1's percentages) and 1706.03762
page 1 (the red permission notice). Color output is unchanged.

#### Changed: colored text alone no longer counts as an altered page

In black & white, colored text (links, citations, colored numbers) prints black. That counted
as a change, so a page whose only color was its links got the "Altered copy" notice: 110 of
128 pages in 2612.14032 and 40 of 42 in 2612.23124, with no chart touched. The notice now
appears only where colored drawings (lines, areas, markers) were restyled, which is what it
warns about. The color key follows the same rule: on 2611.09501 page 5, red numbers in a table
were listed in the key with the dash style of a red chart line from another page.

Why: almost every paper has colored links, so the notice was on nearly every page and said
nothing. Turning a link black loses nothing a reader needs on paper. Checked on 8 papers:
notice pages went from 236 to 49, all of them pages with restyled charts, and no page has a
key without the notice.

#### Fixed: table borders and figure edges past the text were cut off

Found on 2612.23153, Table S2: its right border sits 3 pt past the text, and the layout keeps
only the width of the text (plus 8 pt), so the border was clipped away. The width kept now also
covers lines, shapes and images (`layout/drawing-bounds.js`, from pdf.js's operator list). It
skips what never shows or is not content: parts hidden by a clip, white boxes, and shapes almost
as wide as the page (backgrounds and frames). Without the clip rule, chart lines drawn past the
page edge in 2611.09501 made its text 27% smaller.

Checked on 8 papers: only 2612.23153 changed (text 2% smaller, border kept). Reading a paper
takes about 1.5 to 2 times as long (0.7 s became 1.4 s for 29 pages).

#### Fixed: two chart colors on one page could get the same black & white style

Found on 2612.22651, Fig. 3: "NV" (blue) and "CDEX-10" (green) both printed as solid black
lines, with the same sample in the key. There are 8 styles, handed out in turn across the
paper, so the 9th color got the 1st color's style. Now a color takes the next style in turn
unless a color it shares a page with already has it; then it takes the first style free on all
its pages. Colors still keep one style for the whole paper. Checked on 8 papers: papers with
8 colors or fewer are byte-for-byte the same; the only pages left with a shared style have
more than 8 colors drawn.

### 2026-12-14

#### Changed: code split into app/, layout/ and bw/ folders, with comments

`app.js`, `layout.js` and `bw.js` (183, 386 and 524 lines) are now small files, one topic each,
in three folders. Everything about black & white (including the color key and the "Altered
copy" notice, which were in `layout.js`) is in `bw/`.

Why: black & white may be left out of the deployment (it is meant to become a paid feature on a
server). Before, `layout.js` imported `bw.js`, so deleting it broke the whole site. Now only
`app.js` loads `bw/`, with a dynamic import: without the folder the site prints in color and
hides the Printer choice. Checked on 3 papers, both sheet sizes, all notes styles, color and
black & white: the output PDFs are byte-for-byte the same as before.

#### Fixed: color key showed "red: ? ?"

Found on 2612.03887: the red words in Fig. 1 are a math symbol (p-hat) whose font gives no
readable text, so the key printed question marks. Key words without any letter or digit are
now skipped. Checked on 8 papers: only that page changed.

#### Fixed: lines drawn over dot clouds disappeared in black & white

Found on 2612.00250, Fig. 2: a red dashed circle drawn over thousands of blue dots. The dots
were the most used color, so they got black, and the circle got dark gray on top of them:
invisible. Now colors drawn as lines or areas get the darkest styles first, and colors drawn
only as dots print in a lighter gray (0.5 to 0.83). Checked on 7 papers: only 5 pages changed,
all with dot clouds or line-and-dot plots, and lines over dots are now easier to see.

#### Changed: the site picks A4 or Letter itself (no setting)

The "Paper size" switch is gone. Browsers set to the US, Canada, Mexico and the other
countries that use Letter get Letter; everyone else gets A4.

Why: on screen the two look almost the same. Laid out for 2612.18019 with a 25% notes column:

| | Sheet | Text prints at |
|---|---|---|
| A4 | 210 × 297 mm | 76% |
| Letter | 216 × 279 mm | 79% |

Letter is only 6 mm wider and 18 mm shorter, and the PDF viewer stretches both to the window
width. A mismatch still costs a little when printed with "fit to page": an A4 file on Letter
paper shrinks about 6% (text about 72% instead of 79%); a Letter file on A4 barely changes.
Picking by region keeps that gain without a button.

The panel shows the chosen size under the notes width ("Sized for Letter paper") with an info
icon that gives both sizes in inches and millimeters, where each is standard, and the
"Fit to page" tip for printers with the other size.

Known limit: a US-English browser in Europe gets Letter, which prints about 3% smaller on A4.
Add a choice back if people report it.

#### Added: icons on the Print and Download PDF buttons

#### Changed: black & white shows photos and gradients in gray

A gray layer in "Saturation" blend mode over each sheet removes color but keeps lightness, so
the preview looks like what a black-and-white printer prints. Images get no patterns (their
colors cannot be told apart), and pages where only images turned gray get no "Altered copy"
notice, because a printer does the same.

#### Fixed: black & white problems found on 2612.18019

- Small round shapes (number badges) were hatched, which hid white numbers on them. Round
  shapes under 20 pt now get a solid fill.
- Near-gray colors (such as dark slate gray citation links) counted as colors, so every page
  got the "Altered copy" notice. Near-grays now count as gray.

#### Removed: Pro and free-trial code

Everything is free and advertised as free until there are more users. Paid features, when
they come, will be checked on a server, so the browser-side lock was dropped.

#### Changed: code cleanup

Shared helpers replaced repeated code, unused code and stale comments were removed. Output
was checked page by page against the previous version: identical.

### 2026-12-13

#### Added: first version

Print-ready arXiv papers with a notes column, the arXiv stamp moved under the text,
blank / lined / dot-grid notes, black-and-white mode with patterns and a color key,
an "Altered copy" notice on changed pages, and problem reports through GitHub issues.
