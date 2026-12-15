// The "ALTERED COPY" notice, printed at the bottom of the notes column on every page
// that black-and-white mode changed.

import { safe, wrap } from "./text.js";

const ALTERED_HEADING = "ALTERED COPY, NOT THE ORIGINAL";
const ALTERED_NOTICE = "Colors on this page were automatically replaced with patterns, grays and black "
  + "text for black-and-white printing, and may be wrong. Provided “as is”, without warranty of any kind. "
  + "Check every chart, legend and colored word against the original";

// Draw it from y0 (bottom) up, at x, w wide. source: the arXiv link, added to the last sentence.
// Returns the y of its top edge.
export function drawAlteredNotice(page, x, y0, w, source, fonts, PDFLib) {
  const { rgb } = PDFLib;
  const size = 5, lead = 6;
  const lines = wrap(safe(ALTERED_NOTICE + (source ? ": " + source + "." : ".")), fonts.regular, size, w, 8);
  const top = y0 + (lines.length + 1) * lead + 5;
  page.drawLine({ start: { x, y: top }, end: { x: x + w, y: top }, thickness: 0.4, color: rgb(0.6, 0.6, 0.6) });
  page.drawText(ALTERED_HEADING, { x, y: top - 7, size: 5.5, font: fonts.bold, color: rgb(0, 0, 0) });
  lines.forEach((line, k) => page.drawText(line, { x, y: top - 7 - (k + 1) * lead, size, font: fonts.regular, color: rgb(0.2, 0.2, 0.2) }));
  return top;
}
