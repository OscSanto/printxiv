// Print layout: put each page of a paper on a real Letter or A4 sheet with a notes
// column on the right. This file only lists what the layout offers to the rest of the site.
//
//   scan.js          read text positions once per paper (pdf.js)
//   text-geometry.js text boxes, the body's left edge, the vertical side stamp
//   drawing-bounds.js where lines, shapes and images are drawn (so wide tables are not clipped),
//                     and text a clip hides (so it does not widen the column)
//   print-layout.js  move each page onto the sheet (pdf-lib)
//   notes-paper.js   draw the notes column (blank, lined or dot grid)
//   pdf-helpers.js   small helpers for pdf-lib objects
//
// Nothing here imports black & white (bw/): it is passed in to layoutForPrint, so the
// layout keeps working when the bw/ folder is not deployed.

export { scanPdf } from "./scan.js";
export { layoutForPrint, PAPER, DEFAULTS } from "./print-layout.js";
