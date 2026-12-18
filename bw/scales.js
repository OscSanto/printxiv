// Color scales: colors that stand for amounts (heat maps, contour maps, shaded tables), not for
// categories. On a page where colors form a scale they print as gray with the same lightness, so
// light-to-dark order survives, instead of each shade getting its own unrelated hatch.
//
// A scale is found from the colors alone, one page at a time:
//   1. Link colors that are close (in Lab, a color space where distance matches what the eye sees).
//   2. From the lightest color, follow links that get darker, in even steps.
//   3. Sort the shades into hue families. Within a family the hue must drift smoothly from light
//      to dark; two families must be opposite hues (red-white-blue). Category colors with light
//      tints of their own, as in corner plots, fail: their hue jumps, or two models have
//      different but not opposite hues.
//   4. A red-white-blue scale whose palest middle shades are nearly gray (so not counted as
//      colors) falls apart into two pieces, and so does a scale that runs through gray
//      (blue-gray-yellow). A scale is joined with a run of opposite-hue shades that also starts
//      near white (two-sided) or carries on where it ends (one-sided).
// Standard scales are found from 11 levels (red-white-blue) or 7 (one hue). Fewer is too close
// to a corner plot with a red and a blue model to tell apart.
// Checked on 48 papers: 12 scale pages found; one more marks icon tints as a scale (harmless).

// [L, a, b]: L is lightness 0 to 100; a is green (−) to red (+); b is blue (−) to yellow (+).
export function lab([r, g, b]) {
  const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [R, G, B] = [r, g, b].map(lin);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

const MIN_COLORS = 5;       // fewer shades than this is not a scale (a second side may have 2)
const LINK = 35;            // colors further apart than this (Lab distance) are not linked
const MAX_MEDIAN_STEP = 30; // the typical step between neighbouring shades (11 levels of red-white-blue: about 27)
const STEP_RATIO = 3;       // the biggest step may be at most this many times the typical one
const MIN_L_RANGE = 25;     // lightest to darkest shade, in L
const SLACK_L = 3;          // a step may get this much lighter and still count as "darker"
const MIN_CHROMA = 10;      // below this a color is nearly gray and its hue means little
const MAX_HUE_STEP = 30;    // degrees of hue between neighbouring shades of one hue family
const OPPOSITE_HUE = 90;    // hue families further apart than this are the two sides of a red-white-blue scale
const PALE = 70;            // both sides of a split red-white-blue scale start at least this light
const WARM_CHROMA = 20;     // red-side shades paler than this are not hatched
const CONTINUE_L = 10;      // a scale that goes through gray: the next part starts within this much L

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

// items: [{ id, rgb }], the chart colors on one page.
// Returns the scales found: { ids, twoSided, warm }. twoSided: it has two opposite sides;
// warm: the ids on its red side.
export function findScales(items) {
  const n = items.length;
  if (n < 2) return [];
  const L = items.map(i => lab(i.rgb));
  const hue = i => Math.atan2(L[i][2], L[i][1]) * 180 / Math.PI;
  const chroma = i => Math.hypot(L[i][1], L[i][2]);
  const hueOf = ids => Math.atan2(ids.reduce((t, i) => t + L[i][2], 0), ids.reduce((t, i) => t + L[i][1], 0)) * 180 / Math.PI;
  const colorful = ids => ids.some(i => chroma(i) >= MIN_CHROMA);

  // 1. Link close colors: the shortest links that connect them all (a minimum spanning tree),
  //    keeping only links shorter than LINK.
  const inTree = new Array(n).fill(false), best = new Array(n).fill(Infinity), parent = new Array(n).fill(-1);
  const links = Array.from({ length: n }, () => []);
  best[0] = 0;
  for (let k = 0; k < n; k++) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!inTree[i] && (u < 0 || best[i] < best[u])) u = i;
    inTree[u] = true;
    if (parent[u] >= 0 && best[u] < LINK) { links[u].push(parent[u]); links[parent[u]].push(u); }
    for (let v = 0; v < n; v++) if (!inTree[v]) { const d = dist(L[u], L[v]); if (d < best[v]) { best[v] = d; parent[v] = u; } }
  }

  // 2 and 3, for one group of linked colors. Returns null if it is not a run of darkening shades
  // with smooth hue; else { ids, full, twoSided, ... }: full if it is a scale on its own.
  function examine(group) {
    const root = group.reduce((a, b) => (L[b][0] > L[a][0] ? b : a));
    const keep = new Set([root]), steps = [], queue = [root];
    while (queue.length) {
      const u = queue.shift();
      for (const v of links[u]) if (!keep.has(v) && L[v][0] <= L[u][0] + SLACK_L) {
        keep.add(v); steps.push(dist(L[u], L[v])); queue.push(v);
      }
    }
    if (keep.size < 2) return null;
    // Sort the colorful shades into hue families: sorted by hue, a gap wider than MAX_HUE_STEP
    // starts a new family. One family: a one-sided scale. Two opposite families: red-white-blue.
    const byHue = [...keep].filter(i => chroma(i) >= MIN_CHROMA).sort((x, y) => hue(x) - hue(y));
    let families = [];
    byHue.forEach((i, k) => { if (k === 0 || hue(i) - hue(byHue[k - 1]) > MAX_HUE_STEP) families.push([]); families.at(-1).push(i); });
    if (families.length > 1 && 360 + hue(byHue[0]) - hue(byHue.at(-1)) <= MAX_HUE_STEP) { // hue wraps around at ±180
      families[0] = [...families.pop(), ...families[0]];
    }
    if (families.length > 2) return null;
    if (families.length === 2 && hueGap(hueOf(families[0]), hueOf(families[1])) < OPPOSITE_HUE) return null;
    // Within a family, the hue drifts smoothly from light to dark.
    for (const f of families) {
      const c = [...f].sort((x, y) => L[y][0] - L[x][0]);
      if (!c.every((i, k) => k === 0 || hueGap(hue(c[k - 1]), hue(i)) <= MAX_HUE_STEP)) return null;
    }
    const ids = [...keep], ls = ids.map(i => L[i][0]);
    steps.sort((x, y) => x - y);
    const median = steps[Math.floor(steps.length / 2)];
    const full = keep.size >= MIN_COLORS && Math.max(...ls) - Math.min(...ls) >= MIN_L_RANGE &&
      median <= MAX_MEDIAN_STEP && steps[steps.length - 1] <= STEP_RATIO * Math.max(median, 4);
    return { ids, full, twoSided: families.length === 2, families, pale: L[root][0] >= PALE, top: Math.max(...ls), bottom: Math.min(...ls), hue: colorful(ids) ? hueOf(ids) : null };
  }

  const seen = new Array(n).fill(false), runs = [];
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const group = [], stack = [s];
    seen[s] = true;
    while (stack.length) { const u = stack.pop(); group.push(u); for (const v of links[u]) if (!seen[v]) { seen[v] = true; stack.push(v); } }
    const r = examine(group);
    if (r) runs.push(r);
  }

  // 4. Join a one-sided scale with a run (a full scale, or 2+ shades) of opposite hue:
  //    both start pale: the two sides of a red-white-blue scale whose white middle is nearly gray;
  //    the run starts about where the scale ends: one scale that goes through gray (blue-gray-yellow).
  const scales = runs.filter(r => r.full);
  for (const a of scales) {
    if (a.twoSided || a.used || a.hue === null) continue;
    const others = runs.filter(r => r !== a && !r.used && !r.twoSided && r.hue !== null && hueGap(a.hue, r.hue) >= OPPOSITE_HUE)
      .sort((x, y) => y.ids.length - x.ids.length);
    const side = a.pale && others.find(r => r.pale);
    const next = !side && others.find(r => r.top <= a.bottom + CONTINUE_L && r.top >= a.bottom - 2 * CONTINUE_L ||
      a.top <= r.bottom + CONTINUE_L && a.top >= r.bottom - 2 * CONTINUE_L);
    const b = side || next;
    if (!b) continue;
    if (side) { a.twoSided = true; a.sides = [a.ids, b.ids]; }
    a.ids = [...a.ids, ...b.ids]; a.used = b.used = b.absorbed = true;
  }

  // The red side: the hue family (or joined side) whose average a (green to red) is clearly red.
  return scales.filter(r => !r.absorbed).map(r => {
    const warm = new Set();
    if (r.twoSided) for (const side of r.sides || r.families) {
      // Near-white tints are left plain: hatching them would cover the pale middle of the map.
      if (side.reduce((t, i) => t + L[i][1], 0) / side.length > 5) for (const i of side) if (chroma(i) >= WARM_CHROMA) warm.add(items[i].id);
    }
    return { ids: r.ids.map(i => items[i].id), twoSided: r.twoSided, warm };
  });
}
