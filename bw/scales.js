// Color scales: colors that stand for amounts (heat maps, contour maps, shaded tables), not for
// categories. On a page where colors form a scale they print as gray with the same lightness, so
// light-to-dark order survives, instead of each shade getting its own unrelated hatch.
//
// A scale is found from the colors alone, one page at a time:
//   1. Link colors that are close (in Lab, a color space where distance matches what the eye sees).
//   2. From the lightest color, follow links that get darker, in small, even steps.
//   3. The paths out from the lightest color are its arms. Along an arm the hue must drift
//      smoothly, and two arms must be one hue family (a shaded table) or opposite hues
//      (red-white-blue). Category colors with light tints of their own, as in corner plots, fail
//      one of these: their arms jump between hues, or are different but not opposite hues.
// Checked on 38 papers: 10 scale pages found, no false positives.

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

const MIN_COLORS = 5;      // fewer shades than this is not a scale
const LINK = 30;           // colors further apart than this (Lab distance) are not linked
const MAX_MEDIAN_STEP = 18; // the typical step between neighbouring shades
const STEP_RATIO = 3.5;    // the biggest step may be at most this many times the typical one
const MIN_L_RANGE = 25;    // lightest to darkest shade, in L
const SLACK_L = 3;         // a step may get this much lighter and still count as "darker"
const MIN_CHROMA = 10;     // below this a color is nearly gray and its hue means little
const MAX_HUE_STEP = 30;   // degrees of hue between neighbouring shades of one arm
const SAME_HUE = 20;       // arms closer than this are one hue family
const OPPOSITE_HUE = 90;   // arms further apart than this are the two sides of a red-white-blue scale

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

// items: [{ id, rgb }], the chart colors on one page.
// Returns the scales found: { ids, twoSided, warm }. twoSided: it has two opposite arms;
// warm: the ids on its red side.
export function findScales(items) {
  const n = items.length;
  if (n < MIN_COLORS) return [];
  const L = items.map(i => lab(i.rgb));
  const hue = i => Math.atan2(L[i][2], L[i][1]) * 180 / Math.PI;
  const chroma = i => Math.hypot(L[i][1], L[i][2]);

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

  const seen = new Array(n).fill(false), found = [];
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const group = [], stack = [s];
    seen[s] = true;
    while (stack.length) { const u = stack.pop(); group.push(u); for (const v of links[u]) if (!seen[v]) { seen[v] = true; stack.push(v); } }
    if (group.length < MIN_COLORS) continue;

    // 2. Grow from the lightest color along links that get darker. armOf: the arm each shade is on.
    const root = group.reduce((a, b) => (L[b][0] > L[a][0] ? b : a));
    const keep = new Set([root]), steps = [], queue = [root], armOf = new Map([[root, -1]]);
    while (queue.length) {
      const u = queue.shift();
      for (const v of links[u]) if (!keep.has(v) && L[v][0] <= L[u][0] + SLACK_L) {
        keep.add(v); steps.push(dist(L[u], L[v])); armOf.set(v, u === root ? v : armOf.get(u)); queue.push(v);
      }
    }
    if (keep.size < MIN_COLORS) continue;
    const ls = [...keep].map(i => L[i][0]);
    if (Math.max(...ls) - Math.min(...ls) < MIN_L_RANGE) continue;
    steps.sort((x, y) => x - y);
    const median = steps[Math.floor(steps.length / 2)];
    if (median > MAX_MEDIAN_STEP || steps[steps.length - 1] > STEP_RATIO * Math.max(median, 4)) continue;

    // 3. The arms: smooth hue along each, and one hue family or opposite hues between them.
    const byArm = new Map();
    for (const i of keep) if (i !== root) byArm.set(armOf.get(i), [...(byArm.get(armOf.get(i)) || []), i]);
    const arms = [...byArm.values()].filter(a => a.length >= 2);
    const smooth = arms.every(a => {
      const c = a.filter(i => chroma(i) >= MIN_CHROMA).sort((x, y) => L[y][0] - L[x][0]);
      return c.every((i, k) => k === 0 || hueGap(hue(c[k - 1]), hue(i)) <= MAX_HUE_STEP);
    });
    if (!smooth) continue;
    const armHue = a => Math.atan2(a.reduce((t, i) => t + L[i][2], 0), a.reduce((t, i) => t + L[i][1], 0)) * 180 / Math.PI;
    const hues = arms.filter(a => a.some(i => chroma(i) >= MIN_CHROMA)).map(armHue);
    let apart = true;
    for (let a = 0; a < hues.length; a++) for (let b = a + 1; b < hues.length; b++) {
      const d = hueGap(hues[a], hues[b]);
      if (d > SAME_HUE && d < OPPOSITE_HUE) apart = false;
    }
    if (!apart) continue;

    // The red side: arms whose average a (green to red) is clearly red.
    const warm = new Set();
    for (const a of byArm.values()) if (a.reduce((t, i) => t + L[i][1], 0) / a.length > 5) for (const i of a) warm.add(items[i].id);
    found.push({ ids: [...keep].map(i => items[i].id), twoSided: arms.length === 2, warm });
  }
  return found;
}
