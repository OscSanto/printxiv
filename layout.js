// Print layout: put each page of a paper on a real Letter or A4 sheet with a notes
// column on the right. The paper's own white side margins are trimmed, the text is
// scaled to fit, and vertical side-margin text (the arXiv stamp) is laid flat under the page.
//
// Pages are edited in place (only a transform and a clip are added around the
// original content), so text stays vector and selectable, fonts are not copied,
// and link annotations move with the text.
//
// pdfjsLib and PDFLib are passed in so this file runs in the browser and in Node.

import { convertToBlackAndWhite, hexToRgb, hueOf, lightness, dist } from "./bw.js";

export const PAPER = { letter: [612, 792], a4: [595.28, 841.89] };

export const DEFAULTS = {
  paper: "a4",         // "a4" | "letter"
  notesWidth: 0.3,     // notes column width, as a fraction of the sheet width
  notesStyle: "blank", // "blank" | "lined" | "dots"
  bw: false,           // black-and-white mode; the color key also needs scan.colorWords (bw.js scanColorWords)
};

const PAGE_MARGIN = 22; // white edge printers need, in points
const GAP = 10;         // space between the paper text and the notes column
const PAD = 8;          // extra room kept around the detected text column

// Axis-aligned box of a pdf.js text item, in PDF user space.
function itemBox(it) {
  const [a, b, , , e, f] = it.transform;
  const s = Math.hypot(a, b) || 1;
  const ux = a / s, uy = b / s; // reading direction
  const nx = -uy, ny = ux;      // "up" for the glyphs
  const w = it.width, h = it.height || s;
  const pts = [[e, f], [e + ux * w, f + uy * w], [e + nx * h, f + ny * h], [e + ux * w + nx * h, f + uy * w + ny * h]];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  let dir = "h";
  if (Math.abs(ux) < 0.3) dir = uy > 0 ? "up" : "down";
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), dir, chars: it.str.trim().length };
}

const textBoxes = items => items.filter(it => it.str && it.str.trim()).map(itemBox);

// Leftmost start of a long horizontal line. Short items (line numbers, axis ticks) do not count.
function pageTextLeft(boxes, view) {
  const W = view[2] - view[0];
  const xs = boxes.filter(b => b.dir === "h" && b.chars >= 15 && b.x0 < view[0] + W / 2).map(b => b.x0);
  return xs.length ? Math.min(...xs) : null;
}

// Text fully left of the body text = side-margin text. Returns null when there is none.
function findMargin(boxes, view, docLeft) {
  const [vx0, , vx1] = view;
  const W = vx1 - vx0;
  const pageLeft = pageTextLeft(boxes, view);
  const bodyLeft = Math.min(docLeft ?? Infinity, pageLeft ?? Infinity);
  if (!isFinite(bodyLeft)) return null;
  const items = boxes.filter(b => b.x1 < bodyLeft - 4 && b.x1 < vx0 + W * 0.2);
  if (!items.length) return null;
  const vertical = items.filter(b => b.dir !== "h");
  const up = vertical.filter(b => b.dir === "up").length;
  const mx0 = Math.min(...items.map(b => b.x0));
  const mx1 = Math.max(...items.map(b => b.x1));
  return {
    items,
    vertical: vertical.length >= items.length / 2,
    dir: up >= vertical.length - up ? "up" : "down",
    left: Math.max(vx0, mx0 - 3),
    cut: Math.min(mx1 + 6, (mx1 + bodyLeft) / 2), // x where the body starts on this page
    bottom: Math.min(...items.map(b => b.y0)) - 3,
    top: Math.max(...items.map(b => b.y1)) + 3,
  };
}

function drawNotes(page, x, y0, w, y1, style, PDFLib) {
  const { rgb, LineCapStyle } = PDFLib;
  const line = rgb(0.8, 0.8, 0.84);
  page.drawLine({ start: { x, y: y0 }, end: { x, y: y1 }, thickness: 0.6, color: line });
  if (style === "lined") {
    for (let y = y1 - 20; y > y0 + 4; y -= 18)
      page.drawLine({ start: { x: x + 10, y }, end: { x: x + w, y }, thickness: 0.35, color: line });
  } else if (style === "dots") {
    // each row is one dashed line with round caps and near-zero dashes, so it prints as dots
    for (let y = y1 - 12; y > y0 + 4; y -= 14)
      page.drawLine({ start: { x: x + 12, y }, end: { x: x + w, y }, thickness: 1.3, color: line,
        dashArray: [0.01, 14], lineCap: LineCapStyle.Round });
  }
}

const f = n => +n.toFixed(3);

// Read text positions once per file. Keep the result and pass it back in as `scan`
// when only the settings change.
export async function scanPdf(bytes, pdfjsLib, onProgress = () => {}) {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)), isEvalSupported: false });
  const js = await task.promise;
  const pages = [];
  for (let i = 1; i <= js.numPages; i++) {
    onProgress(i, js.numPages);
    const p = await js.getPage(i);
    const boxes = textBoxes((await p.getTextContent()).items);
    pages.push({ view: p.view, boxes, left: pageTextLeft(boxes, p.view) });
    p.cleanup();
  }
  const meta = await js.getMetadata().catch(() => null);
  await task.destroy();

  const lefts = pages.map(p => p.left).filter(x => x != null).sort((a, b) => a - b);
  const docLeft = lefts.length ? lefts[Math.floor(lefts.length / 2)] : null;

  // Text column for the whole paper: all text except side-margin text, plus a little room.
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
  }
  let title = (meta?.info?.Title || "").trim();
  if (/^arxiv:/i.test(title)) title = ""; // some PDFs carry the stamp text as their title
  return { pages, docLeft, cropL, cropR, title };
}

export async function layoutForPrint(bytes, scan, PDFLib, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const { PDFDocument, PDFName, PDFArray, PDFRef, PDFDict } = PDFLib;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const ctx = doc.context;
  const N = PDFName.of;
  const pages = doc.getPages();
  if (pages.length !== scan.pages.length) throw new Error("page count mismatch");

  const contentRefs = node => {
    let c = node.get(N("Contents"));
    if (c instanceof PDFRef) {
      const obj = ctx.lookup(c);
      if (!(obj instanceof PDFArray)) return [c];
      c = obj;
    }
    if (c instanceof PDFArray) return c.asArray().map(x => (x instanceof PDFRef ? x : ctx.register(x)));
    return c ? [ctx.register(c)] : [];
  };
  // Black and white first: it rewrites the page drawing instructions that the layout then reuses.
  const bw = o.bw ? convertToBlackAndWhite(doc, PDFLib, contentRefs) : null;
  const fonts = bw ? {
    regular: await doc.embedFont(PDFLib.StandardFonts.Helvetica),
    bold: await doc.embedFont(PDFLib.StandardFonts.HelveticaBold),
  } : null;

  const [PW, PH] = PAPER[o.paper] || PAPER.letter;
  const notesW = PW * o.notesWidth;

  // One scale for the whole paper, so every page prints at the same text size.
  const views = scan.pages.map(p => p.view);
  const H = Math.max(...views.map(v => v[3] - v[1]));
  const band = p => (p.margin ? p.margin.cut - p.margin.left + 6 : 0);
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

    // Body: old (cropL, vy1) goes to the top-left corner of the printable area.
    const ex = PAGE_MARGIN - s * cropL, ey = PH - PAGE_MARGIN - s * vy1;
    const left = m ? Math.max(cropL, m.cut) : cropL;
    const clipX = s * left + ex;
    const clipW = s * (cropR - left);
    const bodyH = s * (vy1 - vy0);
    const old = contentRefs(page.node);
    const parts = [
      stream(`q ${f(clipX)} ${f(PH - PAGE_MARGIN - bodyH)} ${f(clipW)} ${f(bodyH)} re W n ${f(s)} 0 0 ${f(s)} ${f(ex)} ${f(ey)} cm\n`),
      ...old,
      stream("\nQ\n"),
    ];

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

    if (bw) {
      // A gray fill in "Saturation" blend mode over the whole sheet keeps each spot's lightness and
      // drops its color, so photos and gradients also show gray, as a black-and-white printer prints them.
      // The sheet is painted white first: blending over unpainted paper would give the fill's own gray.
      const res = page.node.Resources();
      let gs = ctx.lookup(res.get(N("ExtGState")));
      if (!(gs instanceof PDFDict)) { gs = ctx.obj({}); res.set(N("ExtGState"), gs); }
      gs.set(N("PXGray"), ctx.obj({ Type: "ExtGState", BM: "Saturation" }));
      parts.unshift(stream(`q 1 g 0 0 ${f(PW)} ${f(PH)} re f Q\n`));
      parts.push(stream(`q /PXGray gs 0 g 0 0 ${f(PW)} ${f(PH)} re f Q\n`));
    }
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

    const notesX = PAGE_MARGIN + s * contentW + GAP / 2;
    const notesW2 = PW - PAGE_MARGIN - notesX;
    let notesBottom = PAGE_MARGIN;
    if (bw && bw.changed[i]) {
      notesBottom = drawAlteredNotice(page, notesX + 8, PAGE_MARGIN, notesW2 - 8, o.source, fonts, PDFLib) + 6;
    }
    if (bw) {
      const entries = keyEntries(bw, i, scan.colorWords);
      if (entries.length) notesBottom = drawKey(page, notesX + 8, notesBottom, notesW2 - 8, PH / 2, entries, bw, fonts, PDFLib) + 8;
    }
    drawNotes(page, notesX, notesBottom, notesW2, PH - PAGE_MARGIN, o.notesStyle, PDFLib);
  }
  if (o.title) doc.setTitle(o.title, { showInWindowTitleBar: true });
  return { bytes: await doc.save(), scale: s };
}

// ---------- black-and-white color key ----------

const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

// Text colors used on many pages are link or citation colors, not chart colors.
const linkColorCache = new WeakMap();
function linkColors(colorWords) {
  let set = linkColorCache.get(colorWords);
  if (set) return set;
  const pagesWith = new Map();
  for (const runs of colorWords) for (const hex of new Set(runs.map(r => r.hex))) pagesWith.set(hex, (pagesWith.get(hex) || 0) + 1);
  const limit = Math.max(3, colorWords.length * 0.3);
  set = new Set([...pagesWith].filter(([, n]) => n > limit).map(([hex]) => hex));
  linkColorCache.set(colorWords, set);
  return set;
}
const LINKISH = /(https?:\/\/|www\.|@[\w-]+\.|\.(com|org|io|edu|net)\b)/i;
// "2 2 . 8 ×" (each glyph placed on its own) becomes "22.8×"
const unspace = t => (/^(\S ){2,}\S$/.test(t) ? t.replace(/ /g, "") : t);

// Key rows for page i: chart colors whose words appear on this page in color.
// Authors often color a word in a slightly different shade than its line, so a word
// is matched to the chart color on the same page with the closest hue.
function keyEntries(bw, i, colorWords) {
  const onPage = bw.perPage[i];
  const words = new Map();
  const links = colorWords ? linkColors(colorWords) : new Set();
  for (const run of (colorWords && colorWords[i]) || []) {
    if (links.has(run.hex) || LINKISH.test(run.text)) continue;
    const rgb = hexToRgb(run.hex);
    let g = bw.groupOf(rgb);
    if (!g || !g.style || !onPage.includes(g)) {
      g = null;
      let best = Infinity;
      for (const c of onPage) {
        const gap = hueGap(hueOf(rgb), hueOf(c.rgb));
        if (gap > 25 || Math.abs(lightness(rgb) - lightness(c.rgb)) > 0.35) continue;
        const score = gap / 25 + dist(rgb, c.rgb);
        if (score < best) { best = score; g = c; }
      }
    }
    if (!g) continue;
    const list = words.get(g) || [];
    const t = unspace(run.text.replace(/\s+/g, " ").trim());
    // Skip words with no letter or digit, such as math symbols whose font gives no readable text ("?").
    if (t.length > 1 && /[\p{L}\p{N}]/u.test(safe(t).replace(/\?/g, "")) && !list.includes(t)) list.push(t);
    words.set(g, list);
  }
  return [...words.entries()].filter(([, w]) => w.length)
    .sort((a, b) => a[0].style.index - b[0].style.index).map(([g, w]) => ({ g, words: w }));
}

// Standard PDF fonts only cover Western European characters.
const safe = t => t.normalize("NFKC").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
  .replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "");

function wrap(text, font, size, width, maxLines) {
  const lines = [];
  let line = "";
  for (const w of text.split(" ")) {
    const next = line ? line + " " + w : w;
    if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
    if (line) lines.push(line);
    line = w;
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && font.widthOfTextAtSize(lines[maxLines - 1], size) > width - 6) lines[maxLines - 1] = lines[maxLines - 1].slice(0, -3);
  return lines;
}

// Draw the key from the bottom (y0) up. Returns the y of its top edge.
function drawKey(page, x, y0, w, maxH, entries, bw, fonts, PDFLib) {
  const { rgb, PDFOperator, PDFName, PDFNumber, LineCapStyle } = PDFLib;
  const size = 6, lead = 7.4, sampleW = 38;
  const textW = w - sampleW - 4;
  const rows = [];
  let total = 14;
  for (const { g, words } of entries) {
    const head = safe(g.name) + ": ";
    const lines = wrap(head + safe(words.join("; ")), fonts.regular, size, textW, 3);
    const h = Math.max(11, lines.length * lead + 3);
    if (total + h > maxH) break;
    rows.push({ g, head, lines, h });
    total += h;
  }
  let y = y0 + total;
  const top = y;
  page.drawLine({ start: { x, y: top }, end: { x: x + w, y: top }, thickness: 0.4, color: rgb(0.6, 0.6, 0.6) });
  page.drawText("Colors in black & white", { x, y: top - 9, size: 6.5, font: fonts.bold, color: rgb(0, 0, 0) });
  y = top - 14;
  const resources = page.node.Resources();
  for (const r of rows) {
    const st = r.g.style;
    const mid = y - 5;
    if (r.g.line + r.g.marker > 0) {
      page.drawLine({ start: { x, y: mid }, end: { x: x + 24, y: mid }, thickness: 1.1, color: rgb(st.gray, st.gray, st.gray),
        dashArray: st.dash || undefined, lineCap: LineCapStyle.Butt });
    }
    if (r.g.area > 0) {
      const name = bw.pattern(st, resources);
      const n = v => PDFNumber.of(+v.toFixed(3));
      page.pushOperators(
        PDFOperator.of("q"),
        PDFOperator.of("cs", [PDFName.of("Pattern")]),
        PDFOperator.of("scn", [PDFName.of(name)]),
        PDFOperator.of("re", [n(x + 28), n(mid - 4), n(8), n(8)]),
        PDFOperator.of("B"),
        PDFOperator.of("Q"),
      );
      page.drawRectangle({ x: x + 28, y: mid - 4, width: 8, height: 8, borderColor: rgb(0, 0, 0), borderWidth: 0.4 });
    }
    r.lines.forEach((line, k) => {
      const ty = y - 7 - k * lead;
      if (k === 0 && line.startsWith(r.head.trim())) {
        const headW = fonts.bold.widthOfTextAtSize(r.head, size);
        page.drawText(r.head, { x: x + sampleW + 4, y: ty, size, font: fonts.bold, color: rgb(0, 0, 0) });
        page.drawText(line.slice(r.head.length), { x: x + sampleW + 4 + headW, y: ty, size, font: fonts.regular, color: rgb(0.15, 0.15, 0.15) });
      } else {
        page.drawText(line, { x: x + sampleW + 4, y: ty, size, font: fonts.regular, color: rgb(0.15, 0.15, 0.15) });
      }
    });
    y -= r.h;
  }
  return top;
}

// Printed on every page that black-and-white mode changed. Returns the y of its top edge.
const ALTERED_HEADING = "ALTERED COPY, NOT THE ORIGINAL";
const ALTERED_NOTICE = "Colors on this page were automatically replaced with patterns, grays and black "
  + "text for black-and-white printing, and may be wrong. Provided \u201Cas is\u201D, without warranty of any kind. "
  + "Check every chart, legend and colored word against the original";

function drawAlteredNotice(page, x, y0, w, source, fonts, PDFLib) {
  const { rgb } = PDFLib;
  const size = 5, lead = 6;
  const lines = wrap(safe(ALTERED_NOTICE + (source ? ": " + source + "." : ".")), fonts.regular, size, w, 8);
  const top = y0 + (lines.length + 1) * lead + 5;
  page.drawLine({ start: { x, y: top }, end: { x: x + w, y: top }, thickness: 0.4, color: rgb(0.6, 0.6, 0.6) });
  page.drawText(ALTERED_HEADING, { x, y: top - 7, size: 5.5, font: fonts.bold, color: rgb(0, 0, 0) });
  lines.forEach((line, k) => page.drawText(line, { x, y: top - 7 - (k + 1) * lead, size, font: fonts.regular, color: rgb(0.2, 0.2, 0.2) }));
  return top;
}
