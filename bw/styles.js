// The black-and-white styles, and how chart colors are given one.
//
// Each chart color keeps one style across the whole paper. Colors share a style only if
// the paper has more than 8 and they never appear on the same page. The exception: on a page
// where a color is part of a color scale, it prints as gray instead (scales.js).
//   dash   the dash pattern for lines in that color (null = solid)
//   gray   the gray those lines and small markers print in (0 = black)
//   hatch  the hatch pattern for bars and filled areas (see HATCH)
//   bg     the gray behind the hatch lines (1 = white)

import { dist, colorName } from "./color.js";
import { findScales, lab } from "./scales.js";

export const STYLES = [
  { dash: null,                  gray: 0,    hatch: "diag",    bg: 1 },
  { dash: [5, 2.5],              gray: 0.35, hatch: "back",    bg: 0.86 },
  { dash: [1.2, 1.8],            gray: 0,    hatch: "cross",   bg: 1 },
  { dash: [6, 2, 1.2, 2],        gray: 0.35, hatch: "dots",    bg: 1 },
  { dash: [9, 3],                gray: 0,    hatch: "horiz",   bg: 0.86 },
  { dash: null,                  gray: 0.55, hatch: "grid",    bg: 1 },
  { dash: [6, 2, 1.2, 2, 1.2, 2], gray: 0,   hatch: "dense",   bg: 0.86 },
  { dash: [3, 3],                gray: 0.55, hatch: "vert",    bg: 1 },
];

// Hatch patterns: PDF drawing instructions for one TILE × TILE square, repeated across the area.
// Lines run past the tile's edges so the diagonals join up between tiles.
export const TILE = 6;
export const HATCH = {
  diag: "0 0 m 6 6 l -1 5 m 1 7 l 5 -1 m 7 1 l S",
  back: "0 6 m 6 0 l -1 1 m 1 -1 l 5 7 m 7 5 l S",
  cross: "0 0 m 6 6 l -1 5 m 1 7 l 5 -1 m 7 1 l 0 6 m 6 0 l -1 1 m 1 -1 l 5 7 m 7 5 l S",
  horiz: "0 3 m 6 3 l S",
  vert: "3 0 m 3 6 l S",
  // A filled square, not a zero-length round-capped line: pdf.js (Firefox) draws no dot for those.
  dots: "0 g 2.3 2.3 1.4 1.4 re f",
  grid: "0 3 m 6 3 l 3 0 m 3 6 l S",
  dense: "0 0 m 6 6 l -3 3 m 3 9 l 3 -3 m 9 3 l S",
};

export const SAME_COLOR = 0.12; // colors closer than this (RGB distance) count as one color
const DOT_GRAY = 0.5;           // lightest gray step for colors drawn only as dots (0.5 to 0.83)

// Group colors that are near-identical shades and give each chart color a style and a name.
// stats: Map of color key → { key, rgb, line, area, marker, text, total } (counts of each use).
// pageKeys: for each page, the set of color keys used on it (so two colors on one page never share a style).
// Returns the groups; each has rgb, the use counts, its color keys, and (for chart colors) style and name.
export function buildStyles(stats, pageKeys = []) {
  const colors = [...stats.values()].sort((a, b) => b.total - a.total);
  const groups = [];
  for (const c of colors) {
    let g = groups.find(g => dist(g.rgb, c.rgb) < SAME_COLOR);
    if (!g) { g = { rgb: c.rgb, line: 0, area: 0, marker: 0, text: 0, keys: [] }; groups.push(g); }
    g.keys.push(c.key);
    for (const k of ["line", "area", "marker", "text"]) g[k] += c[k];
  }
  // Styles go to colors used in charts. Text-only colors (links) get none. Colors drawn as lines or
  // areas get the darkest styles first (most used first); colors drawn only as dots come after and
  // print lighter, so a line drawn over a cloud of dots stays visible.
  const drawn = g => g.line + g.area;
  const charts = groups.filter(g => drawn(g) + g.marker > 0)
    .sort((a, b) => (drawn(b) > 0) - (drawn(a) > 0) || (drawn(b) + b.marker) - (drawn(a) + a.marker));
  // There are only 8 styles, so with more chart colors some must share one. Each color takes the
  // next style in turn, unless a color it shares a page with already has that style: then it takes
  // the first style no color on its pages has (or the next in turn, if a page has 9+ colors).
  const groupOfKey = new Map();
  for (const g of groups) for (const k of g.keys) groupOfKey.set(k, g);
  const sharesPage = new Map(charts.map(g => [g, new Set()]));
  for (const keys of pageKeys) {
    const onPage = new Set([...keys].map(k => groupOfKey.get(k)).filter(g => sharesPage.has(g)));
    for (const g of onPage) for (const h of onPage) if (g !== h) sharesPage.get(g).add(h);
  }
  const styleNo = new Map(); // group → index into STYLES
  charts.forEach((g, i) => {
    const taken = new Set([...sharesPage.get(g)].filter(h => styleNo.has(h)).map(h => styleNo.get(h)));
    let n = i % STYLES.length;
    if (taken.has(n)) {
      const free = STYLES.findIndex((_, j) => !taken.has(j));
      if (free >= 0) n = free;
    }
    styleNo.set(g, n);
    g.style = { ...STYLES[n], index: i };
    if (g.marker > 2 * drawn(g)) g.style.gray = DOT_GRAY + g.style.gray * 0.6;
  });
  // Names for the key; a second "blue" becomes "blue 2".
  const names = new Map();
  for (const g of charts) {
    let name = colorName(g.rgb);
    const seen = names.get(name) || 0;
    names.set(name, seen + 1);
    g.name = seen ? `${name} ${seen + 1}` : name;
  }
  // Color scales (scales.js), decided page by page: a color can be a scale on one page and a
  // category on another. g.scaleOn: the pages where it is part of a scale; there it prints as
  // gray of the same lightness instead of its style, and the key leaves it out. It keeps its style
  // for its other pages, and its place in the style order, so no other color changes style.
  // On the red side of a red-white-blue scale the gray gets light hatching (g.scaleStyle), so
  // dark red and dark blue, which have the same lightness, still look different.
  let warmNo = 0;
  pageKeys.forEach((keys, i) => {
    const onPage = [...new Set([...keys].map(k => groupOfKey.get(k)).filter(g => g && drawn(g) + g.marker > 0))];
    for (const s of findScales(onPage.map(g => ({ id: g, rgb: g.rgb })))) for (const g of s.ids) {
      (g.scaleOn ??= new Set()).add(i);
      g.scaleGray = Math.round(lab(g.rgb)[0]) / 100;
      if (s.twoSided && s.warm.has(g) && !g.scaleStyle) {
        g.scaleStyle = { dash: null, gray: g.scaleGray, hatch: "back", bg: Math.max(0.15, g.scaleGray), index: `s${warmNo++}`, scale: true };
      }
    }
  });
  return groups;
}
