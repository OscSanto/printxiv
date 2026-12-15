# Changelog

Major changes and features of printxiv, newest first. Each entry says what changed and, for
decisions, why. Format based on [Keep a Changelog](https://keepachangelog.com/).

## Unreleased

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
