// Words printed in each color, per page, read with pdf.js (it resolves fonts to text,
// which reading the raw drawing instructions cannot). The color key uses them, and so does
// the choice of which colored text is a link (black) and which is a note (gray).
//
// Returns one list per page of runs: { hex: "#1f77b4", text: "18-layer", link: true }.
// A run is text shown in one color in a row; only colored (not gray) runs are kept.
// link: the run starts inside a clickable link on the page (a hyperref link or citation).
// The returned list also has hasLinks: whether the paper has any clickable links at all.

import { isColored, hexToRgb } from "./color.js";

const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const SLACK = 1; // points of room around a link's box

// Text that looks like a web or email address is a link, even with no clickable box.
export const LINKISH = /(https?:\/\/|www\.|@[\w-]+\.|\.(com|org|io|edu|net)\b)/i;

// The text colors of links and citations, as a Set of hex strings.
// Papers with clickable links (hyperref): a color is a link color when most of its text sits
// inside link boxes. Papers without any (many Word exports): a color used on many pages
// (over 30%, at least 3) counts as a link color, since links and citations run through the whole
// paper while colored notes in tables and captions appear on a few pages.
const linkColorCache = new WeakMap();
export function linkColors(colorWords) {
  let set = linkColorCache.get(colorWords);
  if (set) return set;
  const count = new Map(); // hex → { runs, links, pages }
  colorWords.forEach(runs => {
    for (const r of runs) {
      const c = count.get(r.hex) || { runs: 0, links: 0, pages: new Set() };
      c.runs++;
      if (r.link || LINKISH.test(r.text)) c.links++;
      c.pages.add(runs);
      count.set(r.hex, c);
    }
  });
  const limit = Math.max(3, colorWords.length * 0.3);
  set = new Set([...count].filter(([, c]) => colorWords.hasLinks ? c.links >= c.runs / 2 : c.pages.size > limit)
    .map(([hex]) => hex));
  linkColorCache.set(colorWords, set);
  return set;
}

export async function scanColorWords(bytes, pdfjsLib, onProgress = () => {}) {
  const OPS = pdfjsLib.OPS;
  const task = pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)), isEvalSupported: false });
  const js = await task.promise;
  const pages = [];
  let hasLinks = false;
  for (let i = 1; i <= js.numPages; i++) {
    onProgress(i, js.numPages);
    const page = await js.getPage(i);
    const links = (await page.getAnnotations().catch(() => []))
      .filter(a => a.subtype === "Link" && a.rect).map(a => a.rect);
    if (links.length) hasLinks = true;
    const inLink = ([x, y]) => links.some(r =>
      x >= Math.min(r[0], r[2]) - SLACK && x <= Math.max(r[0], r[2]) + SLACK &&
      y >= Math.min(r[1], r[3]) - SLACK && y <= Math.max(r[1], r[3]) + SLACK);

    const { fnArray, argsArray } = await page.getOperatorList();
    const runs = [];
    // Graphics state (fill, transform) and text state (where the next glyph goes).
    let fill = "#000000", ctm = [1, 0, 0, 1, 0, 0], stack = [], cur = null, moved = false;
    let tm = [1, 0, 0, 1, 0, 0], tlm = tm, size = 10, leading = 0, cs = 0, ws = 0, hs = 1, rise = 0;
    const lineTo = (tx, ty) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm; };
    // Where the next glyph starts, in page coordinates (the baseline; glyphs sit just above it).
    const here = () => {
      const m = mul(mul([1, 0, 0, 1, 0, rise], tm), ctm);
      return [m[4], m[5] + 0.3 * size * Math.hypot(m[2], m[3])];
    };
    for (let k = 0; k < fnArray.length; k++) {
      const fn = fnArray[k], a = argsArray[k];
      if (fn === OPS.save) stack.push([fill, ctm]);
      else if (fn === OPS.restore) [fill, ctm] = stack.pop() ?? [fill, ctm];
      else if (fn === OPS.transform) ctm = mul(a, ctm);
      else if (fn === OPS.paintFormXObjectBegin) { stack.push([fill, ctm]); if (a[0]) ctm = mul(a[0], ctm); }
      else if (fn === OPS.paintFormXObjectEnd) [fill, ctm] = stack.pop() ?? [fill, ctm];
      else if (fn === OPS.setFillRGBColor) fill = typeof a[0] === "string" ? a[0] : "#" + [...a].map(v => (+v).toString(16).padStart(2, "0")).join("");
      else if (fn === OPS.beginText) { tm = tlm = [1, 0, 0, 1, 0, 0]; }
      else if (fn === OPS.setFont) size = a[1];
      else if (fn === OPS.setLeading) leading = a[0];
      else if (fn === OPS.setCharSpacing) cs = a[0];
      else if (fn === OPS.setWordSpacing) ws = a[0];
      else if (fn === OPS.setHScale) hs = a[0] / 100;
      else if (fn === OPS.setTextRise) rise = a[0];
      // After the text position moves, the next text in the same color starts a new word.
      // (pdf.js passes the matrix either as six numbers or as one array of six)
      else if (fn === OPS.setTextMatrix) { tm = tlm = Array.from(a.length === 1 ? Object.values(a[0]) : a, Number); moved = true; }
      else if (fn === OPS.moveText) { lineTo(a[0], a[1]); moved = true; }
      else if (fn === OPS.setLeadingMoveText) { leading = -a[1]; lineTo(a[0], a[1]); moved = true; }
      else if (fn === OPS.nextLine) { lineTo(0, -leading); moved = true; }
      else if (fn === OPS.showText || fn === OPS.showSpacedText) {
        // Glyphs with their text; a large negative kerning number counts as a space.
        let text = "", dx = 0;
        for (const g of a[0] || []) {
          if (typeof g === "number") { dx -= (g / 1000) * size * hs; if (g < -200) text += " "; continue; }
          if (!g) continue;
          text += g.unicode || "";
          dx += ((g.width || 0) / 1000 * size + cs + (g.isSpace ? ws : 0)) * hs;
        }
        // The middle of this piece of text: its start can be a space just before a link's box.
        tm = mul([1, 0, 0, 1, dx / 2, 0], tm);
        const middle = here();
        tm = mul([1, 0, 0, 1, dx / 2, 0], tm);
        if (cur && cur.hex === fill) cur.text += (moved && !/\s$/.test(cur.text) ? " " : "") + text;
        else { cur = { hex: fill, text, link: inLink(middle) }; runs.push(cur); }
        moved = false;
      }
    }
    pages.push(runs.filter(r => r.hex.length === 7 && isColored(hexToRgb(r.hex)) && r.text.trim()));
    page.cleanup();
  }
  await task.destroy();
  pages.hasLinks = hasLinks;
  return pages;
}
