// Put each page of a paper on a real Letter or A4 sheet with a notes column on the right.
// The paper's own white side margins are trimmed, the text is scaled to fit, and vertical
// side-margin text (the arXiv stamp) is laid flat under the page.
//
// Pages are edited in place (only a transform and a clip are added around the
// original content), so text stays vector and selectable, fonts are not copied,
// and link annotations move with the text.
//
// pdfjsLib and PDFLib are passed in so this code runs in the browser and in Node.

import { drawNotes } from "./notes-paper.js";
import { f, contentRefsFn } from "./pdf-helpers.js";

// Sheet sizes in points (1/72 inch).
export const PAPER = { letter: [612, 792], a4: [595.28, 841.89] };

export const DEFAULTS = {
  paper: "a4",         // "a4" | "letter"
  notesWidth: 0.3,     // notes column width, as a fraction of the sheet width
  notesStyle: "blank", // "blank" | "lined" | "dots"
  bw: false,           // black-and-white mode; needs the bw module passed to layoutForPrint
};

const PAGE_MARGIN = 22; // white edge printers need, in points
const GAP = 10;         // space between the paper text and the notes column
const PAD = 8;          // extra room kept around the detected text column

// bytes: the original PDF. scan: from scanPdf (scan.colorWords too, for black & white).
// opts: DEFAULTS plus title (for the PDF's title) and source (the arXiv link, for notices).
// bw: the bw/ module, or null. It is used only when opts.bw is on.
// Returns the new PDF's bytes and the scale the text prints at.
export async function layoutForPrint(bytes, scan, PDFLib, opts = {}, bw = null) {
  const o = { ...DEFAULTS, ...opts };
  const { PDFDocument, PDFName, PDFArray } = PDFLib;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const ctx = doc.context;
  const N = PDFName.of;
  const pages = doc.getPages();
  if (pages.length !== scan.pages.length) throw new Error("page count mismatch");
  const contentRefs = contentRefsFn(ctx, PDFLib);

  // Black and white first: it rewrites the page drawing instructions that the layout then reuses.
  const bwRun = o.bw && bw
    ? await bw.startBlackAndWhite(doc, PDFLib, contentRefs, { colorWords: scan.colorWords, source: o.source })
    : null;

  // ---------- one scale for the whole paper ----------
  // Every page prints at the same text size. The scale is the largest that fits both
  // the text column beside the notes and the tallest page (plus its flattened stamp) on the sheet.
  const [PW, PH] = PAPER[o.paper] || PAPER.letter;
  const notesW = PW * o.notesWidth;
  const views = scan.pages.map(p => p.view);
  const H = Math.max(...views.map(v => v[3] - v[1]));
  const band = p => (p.margin ? p.margin.cut - p.margin.left + 6 : 0); // height of the flattened stamp
  const maxBand = Math.max(0, ...scan.pages.map(band));
  const fallbackL = Math.min(...views.map(v => v[0])), fallbackR = Math.max(...views.map(v => v[2]));
  const cropL = isFinite(scan.cropL) ? Math.max(fallbackL, scan.cropL - PAD) : fallbackL;
  const cropR = isFinite(scan.cropR) ? Math.min(fallbackR, scan.cropR + PAD) : fallbackR;
  const contentW = cropR - cropL;
  const s = Math.min(1,
    (PW - 2 * PAGE_MARGIN - GAP - notesW) / contentW,
    (PH - 2 * PAGE_MARGIN) / (H + maxBand));

  const stream = str => ctx.register(ctx.stream(str));

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const { view, margin: m } = scan.pages[i];
    const [, vy0, , vy1] = view;
    // shortcut: rotated (landscape) pages print unchanged; handle them when a paper with one is reported
    if (page.getRotation().angle % 360 !== 0) continue;

    // ---------- body: scale, move to the top left, clip away the stamp ----------
    // Old (cropL, vy1) goes to the top-left corner of the printable area.
    const ex = PAGE_MARGIN - s * cropL, ey = PH - PAGE_MARGIN - s * vy1;
    const left = m ? Math.max(cropL, m.cut) : cropL;
    const clipX = s * left + ex;
    const clipW = s * (cropR - left);
    const bodyH = s * (vy1 - vy0);
    const old = contentRefs(page.node);
    // The page's new content: "save, clip, transform", the original streams, "restore".
    const parts = [
      stream(`q ${f(clipX)} ${f(PH - PAGE_MARGIN - bodyH)} ${f(clipW)} ${f(bodyH)} re W n ${f(s)} 0 0 ${f(s)} ${f(ex)} ${f(ey)} cm\n`),
      ...old,
      stream("\nQ\n"),
    ];

    // ---------- side stamp: draw the original streams again, turned and clipped to the stamp ----------
    if (m) {
      // Lay the vertical strip flat, under the page text, reading left to right.
      const sw = s * (m.cut - m.left), sh = s * (m.top - m.bottom);
      const top = PH - PAGE_MARGIN - bodyH - 4;
      const x0 = PAGE_MARGIN + Math.max(0, (s * contentW - sh) / 2);
      const mat = m.dir === "up"
        ? [0, -s, s, 0, x0 - s * m.bottom, top + s * m.left]
        : [0, s, -s, 0, x0 + sh + s * m.bottom, top - sw - s * m.left];
      parts.push(stream(`q ${f(x0)} ${f(top - sw)} ${f(sh)} ${f(sw)} re W n ${mat.map(f).join(" ")} cm\n`), ...old, stream("\nQ\n"));
    }

    if (bwRun) bwRun.addGrayLayer(page, parts, stream, PW, PH);

    // ---------- the new sheet ----------
    page.node.set(N("Contents"), ctx.obj(parts));
    page.node.set(N("MediaBox"), ctx.obj([0, 0, PW, PH].map(f)));
    for (const k of ["CropBox", "TrimBox", "BleedBox", "ArtBox"]) page.node.delete(N(k));

    // Move links with the text.
    const annots = page.node.lookupMaybe(N("Annots"), PDFArray);
    for (const a of annots ? annots.asArray() : []) {
      const d = ctx.lookup(a);
      for (const key of ["Rect", "QuadPoints"]) {
        const arr = d.lookupMaybe(N(key), PDFArray);
        if (!arr) continue;
        const v = arr.asArray().map(n => n.asNumber());
        d.set(N(key), ctx.obj(v.map((n, j) => f(j % 2 ? s * n + ey : s * n + ex))));
      }
    }

    // ---------- notes column ----------
    // Black & white puts its notice and color key at the bottom of the column; the notes paper fills the rest.
    const notesX = PAGE_MARGIN + s * contentW + GAP / 2;
    const notesW2 = PW - PAGE_MARGIN - notesX;
    let notesBottom = PAGE_MARGIN;
    if (bwRun) notesBottom = bwRun.drawNotesFooter(page, i, notesX + 8, notesBottom, notesW2 - 8, PH / 2);
    drawNotes(page, notesX, notesBottom, notesW2, PH - PAGE_MARGIN, o.notesStyle, PDFLib);
  }
  if (o.title) doc.setTitle(o.title, { showInWindowTitleBar: true });
  return { bytes: await doc.save(), scale: s };
}
