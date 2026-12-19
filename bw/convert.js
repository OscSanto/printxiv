// Convert a loaded pdf-lib document to black and white, in place, in two passes:
//   1. scan:  walk every page and record each color and how it is used (line, area, marker, text)
//   2. write: give each chart color a style (styles.js), then walk again and rewrite the colors
// Form XObjects (drawings that pages reuse by reference) are walked once and rewritten once.

import { createConverter, newState } from "./walker.js";
import { lum, isColored, dist, keyOf, hexToRgb } from "./color.js";
import { buildStyles, SAME_COLOR, TILE, HATCH } from "./styles.js";
import { linkColors } from "./color-words.js";

// Colored text that is not a link and not part of a chart on its page (red and green numbers
// in a table, a highlighted phrase) prints in this gray, so the reader sees it was marked.
const NOTE_GRAY = 0.45;

// A color with white text on its shapes (flowchart boxes, bars with white numbers) prints
// solid on that page, not hatched, in its gray kept within these bounds: dark enough for
// the white text, light enough to save ink. All its shapes on the page do, so its legend
// boxes still match.
const SOLID_GRAY = [0.25, 0.45];

// Whether point [x, y] is inside an outline (lists of corner points), counting crossings.
function inside(x, y, outline) {
  let odd = false;
  for (const part of outline) for (let i = 0, j = part.length - 1; i < part.length; j = i++) {
    const [xi, yi] = part[i], [xj, yj] = part[j];
    if ((yi > y) !== (yj > y) && x < xj + ((y - yj) * (xi - xj)) / (yi - yj)) odd = !odd;
  }
  return odd;
}

// contentRefsOf(pageNode): the page's content stream references (layout/pdf-helpers.js).
// Returns:
//   groups   the color groups (styles.js buildStyles)
//   groupOf  rgb → its group, or null
//   perPage  for each page, the chart color groups drawn on it
//   changed  for each page, whether colored drawings on it were restyled or notes printed gray
//            (links and citations turning black alone do not count)
//   pattern  (style, resources) → name of the style's hatch pattern, for drawing the key
// colorWords (from scanColorWords) tells links apart from notes; without it all colored text prints black.
export function convertToBlackAndWhite(doc, PDFLib, contentRefsOf, colorWords = null) {
  const { walk, openForm, readStream, look, N, ctx } = createConverter(doc, PDFLib);
  const { PDFDict } = PDFLib;
  const pages = doc.getPages();

  // ---------- pass 1: scan ----------
  const stats = new Map();                     // color key → use counts
  // Colored text is not listed per page: key rows and the "Altered copy" notice follow
  // colored drawings (and gray notes, marked in pass 2).
  const pageKeys = pages.map(() => new Set()); // color keys drawn on each page (lines, areas, markers)
  const formKeys = new Map();                  // form ref → color keys drawn in it
  let current = null;                          // the set being filled: a page's or a form's
  let scanPage = 0;                            // the page being scanned
  const painted = pages.map(() => []);         // what was painted on each page, in order: { box, rgb, outline }
  const solidRgb = pages.map(() => []);        // colors with white text on them, on each page
  const record = (rgb, kind) => {
    const key = keyOf(rgb);
    let s = stats.get(key);
    if (!s) { s = { key, rgb, line: 0, area: 0, marker: 0, text: 0, total: 0 }; stats.set(key, s); }
    s[kind]++; s.total++;
    if (kind !== "text") current.add(key);
  };
  const scanEnv = {
    grayFor: () => 0,
    styleFor: (rgb, kind) => { record(rgb, kind); return null; },
    pattern: () => "",
    area(box, rgb, hatch, outline) { painted[scanPage].push({ box, rgb: hatch ? rgb : null, outline }); return null; },
    // White text: if the last thing painted under it is a shape that would be hatched, its color prints solid.
    lightText([x, y]) {
      const list = painted[scanPage];
      for (let k = list.length - 1; k >= 0; k--) {
        const { box: [x0, y0, x1, y1], outline } = list[k];
        if (x > x0 && x < x1 && y > y0 && y < y1 && (!outline || inside(x, y, outline))) { if (list[k].rgb) solidRgb[scanPage].push(list[k].rgb); return; }
      }
    },
    form(ref, st) {
      // A form used again adds the colors already found in it to this page.
      const k = ref.toString();
      if (formKeys.has(k)) { for (const x of formKeys.get(k)) current.add(x); return; }
      const outer = current;
      current = new Set();
      formKeys.set(k, current);
      const form = openForm(ref, st);
      if (form) walk(form.bytes, form.res, st, "scan", scanEnv);
      for (const x of current) outer.add(x);
      current = outer;
    },
  };
  const pageStreams = pages.map(p => contentRefsOf(p.node));
  pages.forEach((p, i) => {
    current = pageKeys[i];
    scanPage = i;
    const st = newState();
    const res = p.node.Resources();
    for (const ref of pageStreams[i]) {
      const bytes = readStream(look(ref));
      if (bytes) walk(bytes, res, st, "scan", scanEnv);
    }
  });

  // ---------- styles ----------
  const groups = buildStyles(stats, pageKeys);
  const groupOfKey = new Map();
  for (const g of groups) for (const k of g.keys) groupOfKey.set(k, g);
  const groupOf = rgb => groupOfKey.get(keyOf(rgb)) || groups.find(g => dist(g.rgb, rgb) < SAME_COLOR) || null;

  const perPage = pageKeys.map((keys, i) => {
    const set = new Set();
    for (const k of keys) { const g = groupOfKey.get(k); if (g && g.style && !g.scaleOn?.has(i)) set.add(g); }
    return [...set];
  });
  const solidOn = solidRgb.map(list => new Set(list.map(groupOf)));

  // Note colors: colored text colors that are not link or citation colors.
  const links = colorWords ? linkColors(colorWords) : new Set();
  const notes = [];
  for (const runs of colorWords || []) for (const r of runs) {
    if (links.has(r.hex)) continue;
    const rgb = hexToRgb(r.hex);
    if (!notes.some(n => dist(n, rgb) < SAME_COLOR)) notes.push(rgb);
  }
  let pageNo = 0;                               // the page being written
  const notePages = pages.map(() => false);     // pages with gray notes

  // ---------- pass 2: write ----------
  const patterns = new Map(); // pattern name → its registered stream
  const done = new Set();     // streams and forms already rewritten
  const writeEnv = {
    grayFor(rgb, which) {
      if (!isColored(rgb)) return lum(rgb);
      const g = groupOf(rgb);
      if (g && g.scaleOn?.has(pageNo)) return g.scaleGray; // part of a color scale on this page
      if (!g || !g.style) return which === "fill" ? 0 : lum(rgb); // text-only colors print black
      return g.style.gray;
    },
    // A solid gray for a shape whose color has white text on it on this page, or null to hatch
    // it as usual. Color scales already print solid gray, so they keep their gray.
    area(box, rgb) {
      const g = groupOf(rgb);
      if (!g || !g.style || !solidOn[pageNo].has(g) || g.scaleOn?.has(pageNo)) return null;
      return Math.min(SOLID_GRAY[1], Math.max(SOLID_GRAY[0], g.style.gray));
    },
    styleFor(rgb) {
      const g = groupOf(rgb);
      if (g && g.scaleOn?.has(pageNo)) return g.scaleStyle || null;
      return g && g.style ? g.style : null;
    },
    // Colored text prints black, except notes: gray, unless the color is drawn in a chart on
    // this page (then the text labels that chart, and the key explains it).
    textGray(rgb) {
      if (!notes.some(n => dist(n, rgb) < SAME_COLOR)) return 0;
      const g = groupOf(rgb);
      if (g && perPage[pageNo].includes(g)) return 0;
      notePages[pageNo] = true;
      return NOTE_GRAY;
    },
    // A tiling pattern for the style's hatch, sized so it prints at the same size whatever the
    // drawing's scale (sc). Made once per style and size, and added to `resources`.
    pattern(style, sc, resources) {
      // Pattern tiles are 6 units; k = 1.5 per unit of scale gives 4-point hatching on paper.
      const k = Math.max(0.25, Math.round(sc * 1.5 * 4) / 4);
      const name = `PXH${style.index}_${Math.round(k * 100)}`;
      let ref = patterns.get(name);
      if (!ref) {
        // Scale hatching is thinner, and white on dark grays, so the gray still shows.
        const ink = style.scale && style.bg < 0.45 ? 1 : 0, width = style.scale ? 0.3 : 0.45;
        const body = `${style.bg} g 0 0 ${TILE} ${TILE} re f ${ink} G ${width} w ${HATCH[style.hatch]}`;
        ref = ctx.register(ctx.stream(body, {
          Type: "Pattern", PatternType: 1, PaintType: 1, TilingType: 1,
          BBox: [0, 0, TILE, TILE], XStep: TILE, YStep: TILE, Resources: {},
          Matrix: [1 / k, 0, 0, 1 / k, 0, 0],
        }));
        patterns.set(name, ref);
      }
      if (resources) {
        let pd = look(resources.get(N("Pattern")));
        if (!(pd instanceof PDFDict)) { pd = ctx.obj({}); resources.set(N("Pattern"), pd); }
        pd.set(N(name), ref);
      }
      return name;
    },
    form(ref, st) {
      const k = ref.toString();
      if (done.has(k)) return;
      done.add(k);
      const form = openForm(ref, st);
      if (!form) return;
      const { obj, res, bytes } = form;
      const outBytes = walk(bytes, res, st, "write", writeEnv);
      const dict = {}; // the old dict minus its compression keys; flateStream sets new ones
      for (const [key, val] of obj.dict.entries()) {
        const kname = key.asString().slice(1);
        if (!["Length", "Filter", "DecodeParms", "DL"].includes(kname)) dict[kname] = val;
      }
      ctx.assign(ref, ctx.flateStream(outBytes, dict));
    },
  };
  pages.forEach((p, i) => {
    pageNo = i;
    const st = newState();
    let res = p.node.Resources();
    if (!res) { res = ctx.obj({}); p.node.set(N("Resources"), res); }
    for (const ref of pageStreams[i]) {
      const k = ref.toString();
      if (done.has(k)) continue;
      done.add(k);
      const bytes = readStream(look(ref));
      if (!bytes) continue;
      ctx.assign(ref, ctx.flateStream(walk(bytes, res, st, "write", writeEnv)));
    }
  });

  const changed = pageKeys.map((keys, i) => keys.size > 0 || notePages[i]);
  return { groups, groupOf, perPage, changed, pattern: (style, resources) => writeEnv.pattern(style, 1, resources) };
}
