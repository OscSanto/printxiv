# printxiv

A website that makes any arXiv paper ready to print with room for notes.
On an arXiv page, change the "ar" in the address to **print**:

    arxiv.org/abs/2611.09501   →   printxiv.org/abs/2611.09501

Each page goes on a real sheet: Letter for browsers set to the US, Canada and other countries
that use Letter, A4 everywhere else (no setting to choose). The paper's wide white side margins
are trimmed, the text is scaled to fit, a notes column fills the right side, and the
vertical arXiv stamp is laid flat under the text. Then the visitor clicks Print or Download.

## How it works (no server needed)

- arXiv allows other websites to download its PDFs (it sends `Access-Control-Allow-Origin: *`).
  The visitor's browser downloads the paper straight from arXiv. The site never stores or
  sends out papers, and arXiv sees normal visits from each reader.
- `layout/` does the layout in the browser, with pdf.js to find the text and pdf-lib to
  edit the pages. Text stays sharp and selectable, and links keep working.
- The site is static files, so free hosting is enough (Cloudflare Pages or Netlify).
  `_redirects` sends every `/abs/...` and `/pdf/...` address to `index.html`.

## Black-and-white printing

For people with only a black-and-white printer. `bw/` rewrites the paper's own drawing
instructions (it does not turn pages into pictures):

- Each chart color (near-identical shades grouped) gets one style for the whole paper.
- Lines in that color get a dash pattern and a gray (solid, dashed, dotted, dash-dot, ...).
  Chart legends get the same dashes, so they still match.
- Bars and filled areas get a hatch pattern; small marker dots get a solid gray.
- Colored text prints black. A key at the bottom of the notes column lists the colored words
  on that page with their line/hatch style ("teal: 18-layer" next to a dotted line).
  Link colors (used on many pages) and URLs are left out of the key.
- Raster images (photos, heatmaps) and gradients get no patterns, only shown in gray (a
  "Saturation" blend layer over each sheet), so the preview looks like the printout.
- Small rectangles (legend boxes for bars) get a finer version of their bars' hatching.
- Every page that black & white changed gets an "ALTERED COPY, NOT THE ORIGINAL" notice with a
  short no-warranty statement and the arXiv link, at the bottom of the notes column. The website
  shows a short warning with an info icon next to the Black & white option.

## Free for now

Every feature is free. The plan for later: margin layout stays free and runs in the browser;
black & white, lined and dot-grid paper become paid and run on a server, so the paywall is
enforced there and that code is not shipped to the browser. The browser would download the
paper from arXiv and upload it to that server.

## Problem reports

"Report a problem" opens a new GitHub issue with the paper ID and settings filled in.
Set the address in `config.js` (`REPORT_URL`) and create that repository first.

## Run it on your computer

    node dev-server.mjs

Then open http://localhost:8080/abs/2611.09501

## Files

- `CHANGELOG.md`: major changes and features, with the reasons for decisions
- `index.html`, `styles.css`: the page (home page and paper view)
- `app.js`: entry point; shows the home page or the paper page, and loads `bw/` if it is there
- `app/`: the page's code: arXiv IDs, saved settings, home page, paper page, problem reports
- `layout/`: the print layout (read text positions, move pages onto the sheet, notes paper)
- `bw/`: black-and-white conversion, color key and "Altered copy" notice. Nothing else imports
  it, so it can be left out of a deployment: the site then prints in color only.
  `layout/index.js` and `bw/index.js` list what each file does.
- `config.js`: site name and report link
- `lib/`: pdf.js 6.5.438 (Apache-2.0) and pdf-lib 1.17.1 (MIT)

## Open decisions

- **Domain**: printxiv.org (and printxiv.com) were unregistered on 2026-12-13. Not bought yet.
- **Payments** and the server for paid features (for example Stripe Payment Links or Lemon Squeezy).
