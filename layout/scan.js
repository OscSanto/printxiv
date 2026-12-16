// Read text positions once per paper, with pdf.js. Keep the result and pass it back in
// to layoutForPrint as `scan` when only the settings change: reading is the slow part.

import { textBoxes, pageTextLeft, findMargin } from "./text-geometry.js";
import { drawingBoxes } from "./drawing-bounds.js";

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
    const boxes = textBoxes((await p.getTextContent()).items);
    const drawn = await drawingBoxes(p, pdfjsLib.OPS);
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
