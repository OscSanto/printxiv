// Black-and-white conversion that keeps colors apart.
//
// Every colored thing in a paper's drawing instructions is rewritten:
//   - each color (grouped with near-identical shades) gets one style for the whole paper
//   - lines in that color get a dash pattern and a gray
//   - larger filled areas (bars, bands, legend boxes) get a hatch pattern
//   - small filled shapes (plot markers) get the style's solid gray
//   - colored text prints black; the page's color key says which words were which color
// Pictures (raster images) and gradients get no patterns; layout.js shows them in gray.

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

const TILE = 6;
const HATCH = {
  diag: "0 0 m 6 6 l -1 5 m 1 7 l 5 -1 m 7 1 l S",
  back: "0 6 m 6 0 l -1 1 m 1 -1 l 5 7 m 7 5 l S",
  cross: "0 0 m 6 6 l -1 5 m 1 7 l 5 -1 m 7 1 l 0 6 m 6 0 l -1 1 m 1 -1 l 5 7 m 7 5 l S",
  horiz: "0 3 m 6 3 l S",
  vert: "3 0 m 3 6 l S",
  dots: "1.3 w 1 J 3 3 m 3 3 l S",
  grid: "0 3 m 6 3 l 3 0 m 3 6 l S",
  dense: "0 0 m 6 6 l -3 3 m 3 9 l 3 -3 m 9 3 l S",
};

const MIN_HATCH = 7;   // filled shapes smaller than this (points) count as markers: solid gray
const MIN_ROUND = 20;  // round shapes smaller than this (number badges) too, so white text on them stays readable
const MIN_RECT = 1.5;  // ...except rectangles at least this big (legend boxes): finer hatch
const MIN_DASH = 8;    // lines shorter than this stay solid (marker outlines, ticks)
const SAME_COLOR = 0.12;
const DOT_GRAY = 0.5;    // lightest gray step for colors drawn only as dots (0.5 to 0.83)

// ---------- colors ----------
const lum = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;
const chroma = c => Math.max(...c) - Math.min(...c);
// Above 0.15, so near-grays such as dark slate gray (citation links in some templates) count as gray.
export const isColored = c => chroma(c) > 0.15;
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const cmyk2rgb = ([c, m, y, k]) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
export const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const keyOf = c => c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");

export const lightness = c => (Math.max(...c) + Math.min(...c)) / 2;
export function hueOf([r, g, b]) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 0;
  return 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
}

function colorName(c) {
  const h = hueOf(c), l = lightness(c), d = chroma(c);
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let name = h < 15 || h >= 345 ? "red" : h < 40 ? "orange" : h < 65 ? "yellow" : h < 165 ? "green"
    : h < 200 ? "teal" : h < 250 ? "blue" : h < 290 ? "purple" : "pink";
  if ((name === "orange" || name === "red") && l < 0.45 && s < 0.6) name = "brown";
  if (l > 0.72) name = "light " + name;
  else if (l < 0.3) name = "dark " + name;
  return name;
}

// ---------- content stream tokenizer ----------
const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

function* tokens(b) {
  let i = 0;
  const n = b.length;
  while (i < n) {
    const c = b[i];
    if (WS.has(c)) { i++; continue; }
    const s = i;
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; } // % comment
    if (c === 40) { // ( string )
      let depth = 0;
      for (; i < n; i++) {
        if (b[i] === 92) { i++; continue; }
        if (b[i] === 40) depth++;
        else if (b[i] === 41 && --depth === 0) { i++; break; }
      }
      yield { t: "str", s, e: i }; continue;
    }
    if (c === 60) {
      if (b[i + 1] === 60) { i += 2; yield { t: "<<", s, e: i }; continue; }
      while (i < n && b[i] !== 62) i++;
      i++; yield { t: "str", s, e: i }; continue;
    }
    if (c === 62 && b[i + 1] === 62) { i += 2; yield { t: ">>", s, e: i }; continue; }
    if (c === 91 || c === 93) { i++; yield { t: c === 91 ? "[" : "]", s, e: i }; continue; }
    if (c === 123 || c === 125 || c === 62 || c === 41) { i++; continue; } // stray
    if (c === 47) { // name
      i++;
      while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
      yield { t: "name", v: String.fromCharCode(...b.subarray(s + 1, i)), s, e: i }; continue;
    }
    while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
    const word = String.fromCharCode(...b.subarray(s, i));
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) yield { t: "num", v: parseFloat(word), s, e: i };
    else yield { t: "op", v: word, s, e: i };
  }
}

// Find the end of inline image data that starts at `from`.
function skipInlineImage(b, from) {
  for (let i = from; i < b.length - 1; i++) {
    if (b[i] === 69 && b[i + 1] === 73 && (i === 0 || WS.has(b[i - 1])) && (i + 2 >= b.length || WS.has(b[i + 2]) || DELIM.has(b[i + 2])))
      return i + 2;
  }
  return b.length;
}

// ---------- the walker ----------
const PATH_OPS = new Set(["m", "l", "c", "v", "y", "h", "re"]);
const STROKE_OPS = new Set(["S", "s", "B", "B*", "b", "b*"]);
const FILL_OPS = new Set(["f", "F", "f*", "B", "B*", "b", "b*"]);
const PAINT_OPS = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n"]);
const TEXT_OPS = new Set(["Tj", "TJ", "'", '"']);
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const scaleOf = m => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
const fmt = n => String(+n.toFixed(4));
const enc = s => new TextEncoder().encode(s);

function newState() {
  return {
    ctm: [1, 0, 0, 1, 0, 0],
    fill: { n: 1, rgb: [0, 0, 0] }, stroke: { n: 1, rgb: [0, 0, 0] }, // n = components, 0 = not convertible
    dash: "[] 0",
  };
}
const cloneState = s => ({ ...s, ctm: s.ctm.slice(), fill: { ...s.fill }, stroke: { ...s.stroke } });

function createConverter(doc, PDFLib) {
  const { PDFName, PDFArray, PDFDict, PDFRef, PDFRawStream, decodePDFRawStream } = PDFLib;
  const ctx = doc.context;
  const N = PDFName.of;
  const look = v => (v instanceof PDFRef ? ctx.lookup(v) : v);

  // Number of color components for a color space, or 0 if we leave it alone.
  function spaceComponents(name, resources) {
    if (name === "DeviceRGB" || name === "RGB") return 3;
    if (name === "DeviceGray" || name === "G") return 1;
    if (name === "DeviceCMYK" || name === "CMYK") return 4;
    const csDict = resources && look(resources.get(N("ColorSpace")));
    const cs = csDict instanceof PDFDict ? look(csDict.get(N(name))) : null;
    if (cs instanceof PDFName) return spaceComponents(cs.asString().slice(1), null);
    if (cs instanceof PDFArray) {
      const kind = cs.get(0).asString().slice(1);
      if (kind === "ICCBased") { const st = look(cs.get(1)); const nn = st && st.dict && look(st.dict.get(N("N"))); return nn ? nn.asNumber() : 0; }
      if (kind === "CalRGB") return 3;
      if (kind === "CalGray") return 1;
    }
    return 0;
  }
  const toRgb = (vals, n) => (n === 1 ? [vals[0], vals[0], vals[0]] : n === 3 ? vals : n === 4 ? cmyk2rgb(vals) : null);

  function readStream(obj) {
    if (obj instanceof PDFRawStream) return decodePDFRawStream(obj).decode();
    if (obj && obj.getContents) return obj.getContents();
    return null;
  }

  // Walk one content stream. In "scan" mode, record colors. In "write" mode, return new bytes.
  function walk(bytes, resources, st, mode, env, stack = []) {
    const out = [];
    let lastEnd = 0, opStart = null, ops = [];
    let path = null;
    const arr = []; // open [ or << collections
    const push = (chunkEnd, from = lastEnd) => { if (mode === "write") out.push(bytes.subarray(from, chunkEnd)); };

    const it = tokens(bytes);
    for (let tk = it.next(); !tk.done; tk = it.next()) {
      const t = tk.value;
      if (t.t === "[" || t.t === "<<") { if (opStart === null) opStart = t.s; arr.push({ s: t.s, items: [] }); continue; }
      if (t.t === "]" || t.t === ">>") {
        const a = arr.pop();
        const val = { t: "arr", items: a ? a.items : [], s: a ? a.s : t.s, e: t.e };
        if (arr.length) arr[arr.length - 1].items.push(val); else ops.push(val);
        continue;
      }
      if (t.t !== "op") {
        if (arr.length) arr[arr.length - 1].items.push(t);
        else { if (opStart === null) opStart = t.s; ops.push(t); }
        continue;
      }
      const op = t.v;
      const s = opStart ?? t.s;
      let replace = null, prefix = "", suffix = "";
      const nums = () => ops.filter(o => o.t === "num").map(o => o.v);

      if (op === "BI") {
        // inline image: copy it through untouched, then carry on after it
        let k = t.e;
        const sub = tokens(bytes.subarray(k));
        for (let x = sub.next(); !x.done; x = sub.next()) if (x.value.t === "op" && x.value.v === "ID") { k += x.value.e + 1; break; }
        const end = skipInlineImage(bytes, k);
        push(end);
        const rest = walk(bytes.subarray(end), resources, st, mode, env, stack);
        return mode === "write" ? concat([...out, rest]) : null;
      }

      switch (op) {
        case "q": stack.push(cloneState(st)); break;
        case "Q": if (stack.length) Object.assign(st, stack.pop()); break;
        case "cm": { const v = nums(); if (v.length === 6) st.ctm = mul(v, st.ctm); break; }
        case "d": { if (ops[0] && ops[0].t === "arr") st.dash = String.fromCharCode(...bytes.subarray(s, t.s)).trim(); break; }
        case "g": case "G": case "rg": case "RG": case "k": case "K": {
          const v = nums();
          const n = op.toLowerCase() === "g" ? 1 : op.toLowerCase() === "rg" ? 3 : 4;
          const which = op === op.toLowerCase() ? "fill" : "stroke";
          if (v.length === n) {
            st[which] = { n, rgb: toRgb(v, n) };
            if (mode === "write" && n !== 1) replace = `${fmt(env.grayFor(st[which].rgb, which))} ${which === "fill" ? "g" : "G"}`;
          }
          break;
        }
        case "cs": case "CS": {
          const which = op === "cs" ? "fill" : "stroke";
          const name = ops[0] && ops[0].t === "name" ? ops[0].v : "";
          const n = spaceComponents(name, resources);
          st[which] = n ? { n, rgb: [0, 0, 0] } : { n: 0, rgb: null };
          if (mode === "write" && n) replace = which === "fill" ? "0 g" : "0 G";
          break;
        }
        case "sc": case "scn": case "SC": case "SCN": {
          const which = op.toLowerCase() === op ? "fill" : "stroke";
          const v = nums();
          const n = st[which].n;
          if (n && v.length === n && ops.every(o => o.t === "num")) {
            st[which] = { n, rgb: toRgb(v, n) };
            if (mode === "write") replace = `${fmt(env.grayFor(st[which].rgb, which))} ${which === "fill" ? "g" : "G"}`;
          } else if (!ops.every(o => o.t === "num")) {
            st[which] = { n: 0, rgb: null }; // pattern or named color: leave alone
          }
          break;
        }
        case "Do": {
          const name = ops[0] && ops[0].t === "name" ? ops[0].v : null;
          const xo = name && resources && look(resources.get(N("XObject")));
          const ref = xo instanceof PDFDict ? xo.get(N(name)) : null;
          if (ref instanceof PDFRef) env.form(ref, cloneState(st));
          break;
        }
        default: break;
      }

      if (PATH_OPS.has(op)) {
        if (!path) path = { idx: out.length, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, len: 0, last: null, xs: new Set(), ys: new Set(), curved: false };
        const v = nums();
        const pts = [];
        if (op === "re") pts.push([v[0], v[1]], [v[0] + v[2], v[1] + v[3]]);
        else for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k], v[k + 1]]);
        if (op === "c" || op === "v" || op === "y") path.curved = true;
        for (const [x, y] of pts) {
          path.xs.add(Math.round(x * 100)); path.ys.add(Math.round(y * 100));
          path.minX = Math.min(path.minX, x); path.maxX = Math.max(path.maxX, x);
          path.minY = Math.min(path.minY, y); path.maxY = Math.max(path.maxY, y);
        }
        if (op === "re") path.len += 2 * (Math.abs(v[2]) + Math.abs(v[3]));
        else if (op !== "m" && path.last && pts.length) {
          const p = pts[pts.length - 1];
          path.len += Math.hypot(p[0] - path.last[0], p[1] - path.last[1]);
        }
        if (pts.length) path.last = pts[pts.length - 1];
      }

      if (PAINT_OPS.has(op) && path) {
        const sc = scaleOf(st.ctm);
        const w = (path.maxX - path.minX) * sc, h = (path.maxY - path.minY) * sc;
        if (STROKE_OPS.has(op) && st.stroke.n && isColored(st.stroke.rgb)) {
          const style = env.styleFor(st.stroke.rgb, "line");
          if (mode === "write" && style && style.dash && path.len * sc > MIN_DASH) {
            prefix += `[${style.dash.map(x => fmt(x / sc)).join(" ")}] 0 d `;
            suffix += ` ${st.dash} d`;
          }
        }
        if (FILL_OPS.has(op) && st.fill.n && isColored(st.fill.rgb)) {
          const big = Math.min(w, h) >= (path.curved ? MIN_ROUND : MIN_HATCH);
          // Small rectangles are usually legend boxes for bars: hatch them too (finer), so they
          // match their bars. Round or pointed small shapes are plot markers: solid gray.
          const rect = !path.curved && path.xs.size <= 2 && path.ys.size <= 2;
          const smallRect = !big && rect && Math.min(w, h) >= MIN_RECT;
          const style = env.styleFor(st.fill.rgb, big || smallRect ? "area" : "marker");
          if (mode === "write" && style && (big || smallRect)) {
            const pat = env.pattern(style, smallRect ? sc * 1.8 : sc, resources);
            prefix += `/Pattern cs /${pat} scn `;
            suffix += ` ${fmt(env.grayFor(st.fill.rgb, "fill"))} g`;
          }
        }
        if (mode === "write" && prefix) out.splice(path.idx, 0, enc(" " + prefix + "\n"));
        path = null;
      }

      if (TEXT_OPS.has(op) && st.fill.n && isColored(st.fill.rgb)) {
        const style = env.styleFor(st.fill.rgb, "text");
        if (mode === "write" && style) { out.push(enc(" 0 g ")); suffix = ` ${fmt(env.grayFor(st.fill.rgb, "fill"))} g`; }
      }

      if (replace !== null) { push(s); if (mode === "write") out.push(enc(replace)); }
      else push(t.e);
      if (suffix && mode === "write") out.push(enc(" " + suffix.trim() + "\n"));
      lastEnd = t.e; ops = []; opStart = null;
    }
    push(bytes.length);
    return mode === "write" ? concat(out) : null;
  }

  // A form XObject's bytes and resources, with its Matrix applied to st. Null if it is not a form.
  function openForm(ref, st) {
    const obj = look(ref);
    if (!(obj instanceof PDFRawStream) || look(obj.dict.get(N("Subtype")))?.asString?.() !== "/Form") return null;
    const m = look(obj.dict.get(N("Matrix")));
    if (m && m.asArray) st.ctm = mul(m.asArray().map(x => x.asNumber()), st.ctm);
    let res = look(obj.dict.get(N("Resources")));
    if (!(res instanceof PDFDict)) { res = ctx.obj({}); obj.dict.set(N("Resources"), res); }
    const bytes = readStream(obj);
    return bytes ? { obj, res, bytes } : null;
  }

  function concat(parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const o = new Uint8Array(n);
    let k = 0;
    for (const p of parts) { o.set(p, k); k += p.length; }
    return o;
  }

  return { walk, openForm, readStream, look, N, ctx };
}

// Group colors that are near-identical shades and give each group a style.
function buildStyles(stats) {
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
  charts.forEach((g, i) => {
    g.style = { ...STYLES[i % STYLES.length], index: i };
    if (g.marker > 2 * drawn(g)) g.style.gray = DOT_GRAY + g.style.gray * 0.6;
  });
  const names = new Map();
  for (const g of charts) {
    let name = colorName(g.rgb);
    const seen = names.get(name) || 0;
    names.set(name, seen + 1);
    g.name = seen ? `${name} ${seen + 1}` : name;
  }
  return groups;
}

// Convert a loaded pdf-lib document in place. Returns the color groups, the chart colors
// on each page (perPage), which pages changed, and the hatch pattern maker for the key.
export function convertToBlackAndWhite(doc, PDFLib, contentRefsOf) {
  const { walk, openForm, readStream, look, N, ctx } = createConverter(doc, PDFLib);
  const { PDFDict } = PDFLib;
  const pages = doc.getPages();

  // ---- pass 1: scan ----
  const stats = new Map();
  const pageKeys = pages.map(() => new Set());
  const formKeys = new Map();
  let current = null;
  const record = (rgb, kind) => {
    const key = keyOf(rgb);
    let s = stats.get(key);
    if (!s) { s = { key, rgb, line: 0, area: 0, marker: 0, text: 0, total: 0 }; stats.set(key, s); }
    s[kind]++; s.total++;
    current.add(key);
  };
  const scanEnv = {
    grayFor: () => 0,
    styleFor: (rgb, kind) => { record(rgb, kind); return null; },
    pattern: () => "",
    form(ref, st) {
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
    const st = newState();
    const res = p.node.Resources();
    for (const ref of pageStreams[i]) {
      const bytes = readStream(look(ref));
      if (bytes) walk(bytes, res, st, "scan", scanEnv);
    }
  });

  const groups = buildStyles(stats);
  const groupOfKey = new Map();
  for (const g of groups) for (const k of g.keys) groupOfKey.set(k, g);
  const groupOf = rgb => groupOfKey.get(keyOf(rgb)) || groups.find(g => dist(g.rgb, rgb) < SAME_COLOR) || null;

  // ---- pass 2: write ----
  const patterns = new Map();
  const done = new Set();
  const writeEnv = {
    grayFor(rgb, which) {
      if (!isColored(rgb)) return lum(rgb);
      const g = groupOf(rgb);
      if (!g || !g.style) return which === "fill" ? 0 : lum(rgb); // text-only colors print black
      return g.style.gray;
    },
    styleFor(rgb) { const g = groupOf(rgb); return g && g.style ? g.style : null; },
    pattern(style, sc, resources) {
      // Pattern tiles are 6 units; k = 1.5 per unit of scale gives 4-point hatching on paper.
      const k = Math.max(0.25, Math.round(sc * 1.5 * 4) / 4);
      const name = `PXH${style.index}_${Math.round(k * 100)}`;
      let ref = patterns.get(name);
      if (!ref) {
        const body = `${style.bg} g 0 0 ${TILE} ${TILE} re f 0 G 0.45 w ${HATCH[style.hatch]}`;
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

  const perPage = pageKeys.map(keys => {
    const set = new Set();
    for (const k of keys) { const g = groupOfKey.get(k); if (g && g.style) set.add(g); }
    return [...set];
  });
  const changed = pageKeys.map(keys => keys.size > 0);
  return { groups, groupOf, perPage, changed, pattern: (style, resources) => writeEnv.pattern(style, 1, resources) };
}

// Words printed in each color, per page, read with pdf.js (it resolves fonts to text).
export async function scanColorWords(bytes, pdfjsLib, onProgress = () => {}) {
  const OPS = pdfjsLib.OPS;
  const task = pdfjsLib.getDocument({ data: new Uint8Array(bytes.slice(0)), isEvalSupported: false });
  const js = await task.promise;
  const pages = [];
  for (let i = 1; i <= js.numPages; i++) {
    onProgress(i, js.numPages);
    const page = await js.getPage(i);
    const { fnArray, argsArray } = await page.getOperatorList();
    const runs = [];
    let fill = "#000000", stack = [], cur = null, moved = false;
    for (let k = 0; k < fnArray.length; k++) {
      const fn = fnArray[k], a = argsArray[k];
      if (fn === OPS.save) stack.push(fill);
      else if (fn === OPS.restore) fill = stack.pop() ?? fill;
      else if (fn === OPS.setFillRGBColor) fill = typeof a[0] === "string" ? a[0] : "#" + [...a].map(v => (+v).toString(16).padStart(2, "0")).join("");
      else if (fn === OPS.moveText || fn === OPS.setTextMatrix || fn === OPS.nextLine || fn === OPS.setLeadingMoveText) moved = true;
      else if (fn === OPS.showText || fn === OPS.showSpacedText) {
        const text = (a[0] || []).map(g => (typeof g === "object" && g ? g.unicode || "" : g < -200 ? " " : "")).join("");
        if (cur && cur.hex === fill) cur.text += (moved && !/\s$/.test(cur.text) ? " " : "") + text;
        else { cur = { hex: fill, text }; runs.push(cur); }
        moved = false;
      }
    }
    pages.push(runs.filter(r => r.hex.length === 7 && isColored(hexToRgb(r.hex)) && r.text.trim()));
    page.cleanup();
  }
  await task.destroy();
  return pages;
}
