# printxiv

A website that makes any arXiv paper ready to print with room for notes.
On an arXiv page, change the "ar" in the address to **print**:

    arxiv.org/abs/2611.09501   →   printxiv.org/abs/2611.09501

Each page goes on a real A4 (default) or Letter sheet. The paper's wide white side margins
are trimmed, the text is scaled to fit, a notes column fills the right side, and the
vertical arXiv stamp is laid flat under the text. Then the visitor clicks Print or Download.

## How it works (no server needed)

- arXiv allows other websites to download its PDFs (it sends `Access-Control-Allow-Origin: *`).
  The visitor's browser downloads the paper straight from arXiv. The site never stores or
  sends out papers, and arXiv sees normal visits from each reader.
- `layout.js` does the layout in the browser, with pdf.js to find the text and pdf-lib to
  edit the pages. Text stays sharp and selectable, and links keep working.
- The site is static files, so free hosting is enough (Cloudflare Pages or Netlify).
  `_redirects` sends every `/abs/...` and `/pdf/...` address to `index.html`.

## Black-and-white printing

For people with only a black-and-white printer. `bw.js` rewrites the paper's own drawing
instructions (it does not turn pages into pictures):

- Each chart color (near-identical shades grouped) gets one style for the whole paper.
- Lines in that color get a dash pattern and a gray (solid, dashed, dotted, dash-dot, ...).
  Chart legends get the same dashes, so they still match.
- Bars and filled areas get a hatch pattern; small marker dots get a solid gray.
- Colored text prints black. A key at the bottom of the notes column lists the colored words
  on that page with their line/hatch style ("teal: 18-layer" next to a dotted line).
  Link colors (used on many pages) and URLs are left out of the key.
- Raster images (photos, heatmaps) and gradients are left to the printer's grayscale.
- Small rectangles (legend boxes for bars) get a finer version of their bars' hatching.
- Every page that black & white changed gets an "ALTERED COPY, NOT THE ORIGINAL" notice with a
  short no-warranty statement and the arXiv link, at the bottom of the notes column. The website
  shows a short warning with an info icon next to the Black & white option.

## Free and Pro

| Feature | Free | Pro |
|---|---|---|
| Letter / A4, notes width, blank notes column, stamp moved | yes | yes |
| Lined and dot-grid notes paper | locked, "coming soon" | yes |
| Black-and-white printing | first 3 different papers (counted in the browser) | yes |

**Right now Pro is switched off** (`PRO_ENABLED = false` in `config.js`): every feature is free
and no Pro or trial labels show. Set it to `true` to bring the tiers back.

There are no payments yet. With Pro on, the Pro options are a test to see whether people want them:
they show as locked, and clicking one shows "coming soon". To try Pro in your own browser,
open any page once with `?pro=1` at the end of the address.

## Problem reports

"Report a problem" opens a new GitHub issue with the paper ID and settings filled in.
Set the address in `config.js` (`REPORT_URL`) and create that repository first.

## Run it on your computer

    node dev-server.mjs

Then open http://localhost:8080/abs/2611.09501

## Files

- `index.html`, `styles.css`, `app.js`: the page (home page and paper view)
- `layout.js`: the print layout and the black-and-white key
- `bw.js`: black-and-white conversion
- `config.js`: site name, report link, which options are Pro, number of free black-and-white papers
- `lib/`: pdf.js 6.5.438 (Apache-2.0) and pdf-lib 1.17.1 (MIT)

## Open decisions

- **Domain**: printxiv.org (and printxiv.com) were unregistered on 2026-12-13. Not bought yet.
- **Payments** for Pro (for example Stripe Payment Links or Lemon Squeezy).
