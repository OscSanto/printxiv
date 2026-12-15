// The color key at the bottom of the notes column: which colored words on this page go
// with which line or hatch style ("teal: 18-layer" next to a dotted line).

import { hexToRgb, hueOf, hueGap, lightness, dist } from "./color.js";
import { safe, wrap } from "./text.js";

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
// bw: the result of convertToBlackAndWhite. colorWords: from scanColorWords.
// Returns [{ g: color group, words: [...] }], in style order.
export function keyEntries(bw, i, colorWords) {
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

// Draw the key from the bottom (y0) up, at x, w wide, no taller than maxH; rows that do not
// fit are left out. Each row: a line sample and/or a hatch swatch, then "name: word; word".
// Returns the y of its top edge.
export function drawKey(page, x, y0, w, maxH, entries, bw, fonts, PDFLib) {
  const { rgb, PDFOperator, PDFName, PDFNumber, LineCapStyle } = PDFLib;
  const size = 6, lead = 7.4, sampleW = 38;
  const textW = w - sampleW - 4;

  // Measure the rows first, since the key is drawn from its top down.
  const rows = [];
  let total = 14; // heading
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
    // Line sample, for colors drawn as lines or markers.
    if (r.g.line + r.g.marker > 0) {
      page.drawLine({ start: { x, y: mid }, end: { x: x + 24, y: mid }, thickness: 1.1, color: rgb(st.gray, st.gray, st.gray),
        dashArray: st.dash || undefined, lineCap: LineCapStyle.Butt });
    }
    // Hatch swatch, for colors drawn as areas. pdf-lib has no pattern fill, so it is drawn with raw instructions.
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
    // The text: the color's name in bold, then its words.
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
