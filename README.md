<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo.svg" width="340" alt="printxiv">
  </picture>
</h1>

<p align="center"><em>Print any arXiv paper with room for notes.</em></p>

<p align="center">
  <img src="docs/images/demo.gif" width="800" alt="Demo: the address arxiv.org becomes printxiv.org, the page moves left to make room for a notes column and a slider sets its width, the notes paper switches between blank, lined and dot grid, then color charts (lines, bars, heat map, stacked area, pie, and eight more at once) turn into black-and-white dashes, grays and hatching.">
</p>

<p align="center">
  <img src="docs/images/before-after.png" width="880" alt="A paper page as it comes from arXiv, with wide white margins and a vertical stamp on the left, next to the same page from printxiv: text scaled up and moved left, the stamp laid flat at the bottom, and a lined notes column on the right.">
</p>

<p align="center">
  <sub>Sample pages and charts made for this README, not real papers.</sub>
</p>

---

## The trick

On any arXiv paper, change the **ar** in the address to **print**:

```
arxiv.org/abs/2611.09501   →   printxiv.org/abs/2611.09501
```

You get the same paper with every page on a real Letter or A4 sheet, ready to print or download.

## What it does to a page

arXiv papers have wide white margins and a sideways stamp down the left edge. printxiv trims the margins, scales the text to fit, and gives the free space to a notes column on the right: blank, lined or dot grid. The stamp is laid flat under the text, where it is out of the way.

The page is not turned into a picture. Text stays sharp and selectable, and links still work.

## Black & white printing

<p align="center">
  <img src="docs/images/black-and-white.png" width="880" alt="The same page in color and in black and white. In black and white the three chart lines are solid, dashed and dotted, the bars are hatched, the colored words in the caption print black, and a key in the notes column says which color became which pattern.">
</p>

<p align="center">Colored pages and charts become unreadable on a black-and-white printer.</p>

printxiv turns each chart color into a pattern that prints in black and white:

- **Lines** get their own dash pattern: solid, dashed, dotted.
- **Bars and filled areas** get their own hatch pattern.
- **One style per color:** a color keeps the same pattern everywhere in the paper.
- **A key** at the bottom of the notes column says which colored words go with which pattern.

Heat maps, contour maps and shaded tables show amounts with shades of color, so they get gray instead of patterns:

- **Light to dark:** each shade prints as the gray of the same lightness, so the order is kept.
- **Red-white-blue scales:** the red side also gets light hatching, so dark red and dark blue, which would print as the same gray, stay apart.

<p align="center">
  <img src="docs/images/heat-map.png" width="880" alt="A red-white-blue heat map in color and in black and white. In black and white the shades become grays from light to dark, the red regions also get light diagonal hatching, and the color bar matches.">
</p>

Matching colors to words is a best guess, so every changed page is marked "Altered copy, not the original". Photos, and heat maps stored as pictures, are left as they are; the printer prints them in gray.

## How it works

<p align="center">
  <img src="docs/images/how-it-works.png" width="880" alt="Flowchart: printxiv.org/abs/ID, then your browser downloads the PDF from arXiv, then pdf.js finds where the text is, then pdf-lib moves each page onto the sheet, then Print or Download.">
</p>

Everything happens in your browser. arXiv lets other websites download its PDFs, so the paper comes straight from arXiv to you. Nothing is uploaded, and the site is only static files, so free hosting is enough.

The text is read once per paper. After that, moving the notes slider or changing the paper style only redoes the layout, which takes a moment.

## Something looks wrong?

"Report a problem" on the paper page opens a new GitHub issue with the paper ID and settings already filled in. The issue address is in [config.js](config.js).

## Run it on your computer

```
node dev-server.mjs
```

Then open http://localhost:8080/abs/2611.09501. The code is in three folders: [app/](app/) for the page, [layout/](layout/) for the print layout and [bw/](bw/) for black & white. [CHANGELOG.md](CHANGELOG.md) explains the bigger decisions.

---

<sub>© 2026 OscSanto. All rights reserved; see [LICENSE](LICENSE). Issues and pull requests are welcome.</sub><br>
<sub>Built with [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0) and [pdf-lib](https://pdf-lib.js.org/) (MIT); their licenses are in [lib/](lib/). Not affiliated with arXiv.</sub>
