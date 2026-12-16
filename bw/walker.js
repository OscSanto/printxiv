// Walks a content stream (drawing instructions) and keeps track of the graphics state:
// the current transform (cm), fill and stroke colors, and dash pattern, saved and
// restored with q / Q. At each colored line, fill or text it asks `env` what to do.
//
// The same walk runs twice (see convert.js):
//   "scan"  mode: only records which colors are used, and how (env.styleFor counts them)
//   "write" mode: returns new bytes, the original with colors swapped for grays,
//                 dashes and hatch patterns. Unchanged parts are copied byte for byte.
//
// env provides:
//   grayFor(rgb, "fill"|"stroke")  the gray to print a color in
//   styleFor(rgb, kind)            the color's style (kind: "line", "area", "marker", "text"), or null
//   textGray(rgb)                  the gray to print colored text in (black, or gray for notes)
//   pattern(style, scale, res)     the resource name of a hatch pattern for that style
//   form(ref, state)               walk a form XObject (a drawing reused by reference) with this state

import { tokens, skipInlineImage } from "./tokenizer.js";
import { isColored, cmyk2rgb } from "./color.js";

// Size limits, in points on the original page.
const MIN_HATCH = 7;   // filled shapes smaller than this count as markers: solid gray
const MIN_ROUND = 20;  // round shapes smaller than this (number badges) too, so white text on them stays readable
const MIN_RECT = 1.5;  // ...except rectangles at least this big (legend boxes): finer hatch
const MIN_DASH = 8;    // lines shorter than this stay solid (marker outlines, ticks)

// Operator groups.
const PATH_OPS = new Set(["m", "l", "c", "v", "y", "h", "re"]);                  // build a path
const STROKE_OPS = new Set(["S", "s", "B", "B*", "b", "b*"]);                    // paint it: outline
const FILL_OPS = new Set(["f", "F", "f*", "B", "B*", "b", "b*"]);                // paint it: fill
const PAINT_OPS = new Set(["S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n"]); // any path end
const TEXT_OPS = new Set(["Tj", "TJ", "'", '"']);                                // show text

// Matrix product m × n, for PDF's 6-number matrices [a b c d e f].
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
// How much a matrix scales lengths (on average over both directions).
const scaleOf = m => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
const fmt = n => String(+n.toFixed(4));
const enc = s => new TextEncoder().encode(s);

// The graphics state at the start of a page.
export function newState() {
  return {
    ctm: [1, 0, 0, 1, 0, 0],
    fill: { n: 1, rgb: [0, 0, 0] }, stroke: { n: 1, rgb: [0, 0, 0] }, // n = components, 0 = not convertible
    dash: "[] 0",
  };
}
const cloneState = s => ({ ...s, ctm: s.ctm.slice(), fill: { ...s.fill }, stroke: { ...s.stroke } });

function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const o = new Uint8Array(n);
  let k = 0;
  for (const p of parts) { o.set(p, k); k += p.length; }
  return o;
}

export function createConverter(doc, PDFLib) {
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

  // A stream object's decoded bytes, or null.
  function readStream(obj) {
    if (obj instanceof PDFRawStream) return decodePDFRawStream(obj).decode();
    if (obj && obj.getContents) return obj.getContents();
    return null;
  }

  // Walk one content stream. In "scan" mode, record colors. In "write" mode, return new bytes.
  // st is the graphics state (changed as the walk goes); stack holds states saved by q.
  function walk(bytes, resources, st, mode, env, stack = []) {
    const out = [];   // write mode: chunks of the new stream
    let lastEnd = 0;  // end of the last byte copied to out
    let opStart = null, ops = []; // start byte and operands of the operator being read
    let path = null;  // the path being built: its bounding box, length and shape
    const arr = [];   // open [ or << collections
    const push = (chunkEnd, from = lastEnd) => { if (mode === "write") out.push(bytes.subarray(from, chunkEnd)); };

    const it = tokens(bytes);
    for (let tk = it.next(); !tk.done; tk = it.next()) {
      const t = tk.value;

      // ---- collect operands until an operator ----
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
      // replace: new text for this whole instruction. prefix/suffix: text added before the
      // path (or text) and after it, such as a dash pattern and then the old one back.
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

      // ---- graphics state ----
      switch (op) {
        case "q": stack.push(cloneState(st)); break;
        case "Q": if (stack.length) Object.assign(st, stack.pop()); break;
        case "cm": { const v = nums(); if (v.length === 6) st.ctm = mul(v, st.ctm); break; }
        case "d": { if (ops[0] && ops[0].t === "arr") st.dash = String.fromCharCode(...bytes.subarray(s, t.s)).trim(); break; }
        // Device colors (gray, RGB, CMYK): remember the color; in write mode, swap it for its gray.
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
        // Choosing a color space: spaces we understand become DeviceGray (black until a color is set).
        case "cs": case "CS": {
          const which = op === "cs" ? "fill" : "stroke";
          const name = ops[0] && ops[0].t === "name" ? ops[0].v : "";
          const n = spaceComponents(name, resources);
          st[which] = n ? { n, rgb: [0, 0, 0] } : { n: 0, rgb: null };
          if (mode === "write" && n) replace = which === "fill" ? "0 g" : "0 G";
          break;
        }
        // A color in the current color space.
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
        // A form XObject: env walks it with a copy of the current state.
        case "Do": {
          const name = ops[0] && ops[0].t === "name" ? ops[0].v : null;
          const xo = name && resources && look(resources.get(N("XObject")));
          const ref = xo instanceof PDFDict ? xo.get(N(name)) : null;
          if (ref instanceof PDFRef) env.form(ref, cloneState(st));
          break;
        }
        default: break;
      }

      // ---- path building: track the box, length and whether it is a rectangle or curved ----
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

      // ---- path painting: dash colored lines, hatch colored areas ----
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
        // The prefix goes before the path's first instruction, since dash and color must be set before painting.
        if (mode === "write" && prefix) out.splice(path.idx, 0, enc(" " + prefix + "\n"));
        path = null;
      }

      // ---- colored text: print it black (or gray, for notes), then put the fill gray back ----
      if (TEXT_OPS.has(op) && st.fill.n && isColored(st.fill.rgb)) {
        env.styleFor(st.fill.rgb, "text");
        if (mode === "write") {
          const gray = env.textGray(st.fill.rgb), back = env.grayFor(st.fill.rgb, "fill");
          if (gray !== back) { out.push(enc(` ${fmt(gray)} g `)); suffix = ` ${fmt(back)} g`; }
        }
      }

      // ---- copy the instruction (or its replacement) ----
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

  return { walk, openForm, readStream, look, N, ctx };
}
