// Black-and-white printing, for people with only a black-and-white printer.
//
// This folder may be left out of a deployment. Nothing outside it imports these files:
// app.js loads this one with a dynamic import and hands it to the layout, which calls
// startBlackAndWhite when black & white is on. Delete the folder and the site prints in color only.
//
//   color.js       color math and color names
//   styles.js      the dash / gray / hatch styles, and grouping near-identical colors
//   scales.js      finds color scales (heat maps, shaded tables) on a page; they print as gray
//   tokenizer.js   reads PDF drawing instructions into tokens
//   walker.js      walks drawing instructions, tracking colors, and rewrites them
//   convert.js     the two passes over a document: collect colors, then rewrite
//   color-words.js which words are printed in which color (pdf.js)
//   key.js         the color key in the notes column
//   notice.js      the "ALTERED COPY" notice
//   text.js        text wrapping for the key and the notice

import { convertToBlackAndWhite } from "./convert.js";
import { keyEntries, drawKey } from "./key.js";
import { drawAlteredNotice } from "./notice.js";
import { f } from "../layout/pdf-helpers.js";

export { scanColorWords } from "./color-words.js";

// Called by layout/print-layout.js before it moves the pages: rewrites the document's colors
// (convert.js), then returns what the layout calls for each page.
// colorWords: from scanColorWords. source: the arXiv link, for the notice.
export async function startBlackAndWhite(doc, PDFLib, contentRefsOf, { colorWords, source }) {
  const { PDFName, PDFDict } = PDFLib;
  const ctx = doc.context;
  const N = PDFName.of;
  const bw = convertToBlackAndWhite(doc, PDFLib, contentRefsOf, colorWords);
  const fonts = {
    regular: await doc.embedFont(PDFLib.StandardFonts.Helvetica),
    bold: await doc.embedFont(PDFLib.StandardFonts.HelveticaBold),
  };

  return {
    // Show the whole sheet in gray, as a black-and-white printer prints it, so photos and
    // gradients also preview gray. A gray fill in "Saturation" blend mode over the sheet keeps
    // each spot's lightness and drops its color. The sheet is painted white first: blending over
    // unpainted paper would give the fill's own gray.
    // parts: the page's new content streams, which this adds to (white first, gray layer last).
    addGrayLayer(page, parts, stream, PW, PH) {
      const res = page.node.Resources();
      let gs = ctx.lookup(res.get(N("ExtGState")));
      if (!(gs instanceof PDFDict)) { gs = ctx.obj({}); res.set(N("ExtGState"), gs); }
      gs.set(N("PXGray"), ctx.obj({ Type: "ExtGState", BM: "Saturation" }));
      parts.unshift(stream(`q 1 g 0 0 ${f(PW)} ${f(PH)} re f Q\n`));
      parts.push(stream(`q /PXGray gs 0 g 0 0 ${f(PW)} ${f(PH)} re f Q\n`));
    },

    // Draw the notice (on changed pages) and the color key at the bottom of the notes column,
    // starting at y0, at x, w wide; the key is at most maxH tall.
    // Returns the y where the notes paper should start.
    drawNotesFooter(page, i, x, y0, w, maxH) {
      let bottom = y0;
      if (bw.changed[i]) bottom = drawAlteredNotice(page, x, bottom, w, source, fonts, PDFLib) + 6;
      const entries = keyEntries(bw, i, colorWords);
      if (entries.length) bottom = drawKey(page, x, bottom, w, maxH, entries, bw, fonts, PDFLib) + 8;
      return bottom;
    },
  };
}
