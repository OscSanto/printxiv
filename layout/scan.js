// Read text positions once per paper, with pdf.js. Keep the result and pass it back in
// to layoutForPrint as `scan` when only the settings change: reading is the slow part.

import { textBoxes, pageTextLeft, findMargin } from "./text-geometry.js";
import { drawingBoxes } from "./drawing-bounds.js";

// Drop the text a clip hides. pdf.js reports text as items; drawingBoxes reports the hidden
// pieces (an item can be several pieces, like "μ" then a subscript "z"). Each piece goes to the
// one item that matches it best: same baseline, about the same height, overlapping. An item is
// hidden when its pieces cover most of it. (Figures can draw a label twice, once hidden and once
// shown, on almost the same spot: matching each piece to one item keeps the shown copy.)
// Only normal (not turned) text is checked; turned text is always kept.
function dropHidden(boxes, hidden) {
  const spans = new Map(); // item → [[x0, x1], ...] covered by its hidden pieces
  for (const h of hidden) {
    const hh = h.y1 - h.y0, base = h.y0 + 0.2 * hh; // drawingBoxes puts the baseline 1/5 up
    let best = null, bestScore = Infinity;
    for (const b of boxes) {
      const bh = b.y1 - b.y0;
      if (b.dir !== "h" || b.x1 <= b.x0 || bh <= 0) continue;
      if (Math.abs(base - b.y0) > 0.4 * bh || hh > 1.6 * bh || hh < 0.6 * bh) continue;
      if (Math.min(h.x1, b.x1) <= Math.max(h.x0, b.x0)) continue;
      const score = Math.abs(base - b.y0) + Math.abs(Math.max(h.x0, b.x0) - h.x0) + Math.abs(hh - bh);
      if (score < bestScore) { best = b; bestScore = score; }
    }
    if (best) {
      if (!spans.has(best)) spans.set(best, []);
      spans.get(best).push([Math.max(h.x0, best.x0), Math.min(h.x1, best.x1)]);
    }
  }
  return boxes.filter(b => {
    const s = spans.get(b);
    if (!s) return true;
    s.sort((p, q) => p[0] - q[0]);
    let covered = 0, end = -Infinity;
    for (const [x0, x1] of s) { covered += Math.max(0, x1 - Math.max(x0, end)); end = Math.max(end, x1); }
    return covered < 0.7 * (b.x1 - b.x0);
  });
}

// Returns:
//   pages        one entry per page: view (page box), text boxes, left edge, side stamp (margin)
//   docLeft      the body's left edge for the whole paper (median over pages)
//   cropL, cropR the text column for the whole paper: all text except the side stamp
//   title        the PDF's own title, or "" when it has none
export async function scanPdf(bytes, pdfjsLib, onProgress = () => {}) {
  // pdf.js takes ownership of the buffer it is given, so it gets a copy.
  const task = pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)), isEvalSupported: false });
  const js = await task.promise;
  const pages = [];
  for (let i = 1; i <= js.numPages; i++) {
    onProgress(i, js.numPages);
    const p = await js.getPage(i);
    const { drawn, hidden } = await drawingBoxes(p, pdfjsLib.OPS);
    // Text a clip hides (cut-off labels of a trimmed figure) does not count.
    const boxes = dropHidden(textBoxes((await p.getTextContent()).items), hidden);
    pages.push({ view: p.view, boxes, drawn, left: pageTextLeft(boxes, p.view) });
    p.cleanup();
  }
  const meta = await js.getMetadata().catch(() => null);
  await task.destroy();

  const lefts = pages.map(p => p.left).filter(x => x != null).sort((a, b) => a - b);
  const docLeft = lefts.length ? lefts[Math.floor(lefts.length / 2)] : null;

  // Text column for the whole paper: all text except side-margin text.
  // (print-layout.js adds a little room around it.)
  let cropL = Infinity, cropR = -Infinity;
  for (const p of pages) {
    p.margin = findMargin(p.boxes, p.view, docLeft);
    if (p.margin && !p.margin.vertical) p.margin = null; // line numbers etc. stay where they are
    const skip = new Set(p.margin ? p.margin.items : []);
    for (const b of p.boxes) {
      if (skip.has(b)) continue;
      cropL = Math.min(cropL, b.x0);
      cropR = Math.max(cropR, b.x1);
    }
    // Table borders and figure frames can stick out past the text; keep them too.
    for (const b of p.drawn) {
      if (p.margin && b.x1 <= p.margin.cut) continue; // part of the side stamp
      cropL = Math.min(cropL, b.x0);
      cropR = Math.max(cropR, b.x1);
    }
  }
  let title = (meta?.info?.Title || "").trim();
  if (/^arxiv:/i.test(title)) title = ""; // some PDFs carry the stamp text as their title
  return { pages, docLeft, cropL, cropR, title };
}
