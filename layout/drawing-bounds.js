// Where a page draws lines, shapes and images, from pdf.js's operator list.
// Text positions alone miss table borders and figure frames that stick out past the text,
// and the layout would clip them off.
// It also finds text that never shows because a clip hides it: figures trimmed from a bigger
// PDF keep their cut-off labels, sometimes past the page edge, and they must not widen the column.

// Shapes this wide (as a share of the page) are backgrounds or page frames, not content.
const BACKGROUND = 0.9;

const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

// Returns, in page coordinates:
//   drawn   [{ x0, x1, y0, y1 }]: one box per painted shape or image (the part inside the clip)
//   hidden  [{ x0, x1, y0, y1 }]: one box per piece of text drawn fully outside the clip
export async function drawingBoxes(page, OPS) {
  const { fnArray, argsArray } = await page.getOperatorList();
  const view = page.view, pageW = view[2] - view[0];
  const painted = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke,
    OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const images = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  const boxes = [], hidden = [];
  // Drawing state: transform, fill color, and the clip (as a box; parts outside it never show).
  let ctm = [1, 0, 0, 1, 0, 0], fill = "#000000";
  let clip = { x0: view[0], x1: view[2], y0: view[1], y1: view[3] };
  let clipNext = false; // the next path sets the clip
  // Text state: where the next glyph goes (the text matrix) and how far each glyph moves it.
  let tm = [1, 0, 0, 1, 0, 0], tlm = tm, size = 10, leading = 0, cs = 0, ws = 0, hs = 1, rise = 0;
  const lineTo = (tx, ty) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm; };
  const stack = [];
  const push = () => stack.push([ctm, fill, clip]);
  const pop = () => { if (stack.length) [ctm, fill, clip] = stack.pop(); };
  // The box around a rectangle given in the coordinates of matrix m, in page coordinates.
  const around = (m, x0, y0, x1, y1) => {
    const xs = [], ys = [];
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      xs.push(m[0] * x + m[2] * y + m[4]);
      ys.push(m[1] * x + m[3] * y + m[5]);
    }
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const inClip = r => {
    const b = { x0: Math.max(clip.x0, r.x0), x1: Math.min(clip.x1, r.x1),
      y0: Math.max(clip.y0, r.y0), y1: Math.min(clip.y1, r.y1) };
    return b.x0 < b.x1 && b.y0 < b.y1 ? b : null; // null: nothing shows
  };
  const toPage = (x0, y0, x1, y1) => inClip(around(ctm, x0, y0, x1, y1));
  const add = (x0, y0, x1, y1) => {
    const b = toPage(x0, y0, x1, y1);
    if (b && b.x1 - b.x0 <= BACKGROUND * pageW) boxes.push(b);
  };
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i], args = argsArray[i];
    if (fn === OPS.save) push();
    else if (fn === OPS.restore) pop();
    else if (fn === OPS.transform) ctm = mul(args, ctm);
    else if (fn === OPS.paintFormXObjectBegin) {
      push();
      if (args[0]) ctm = mul(args[0], ctm);
      // A form clips to its bounding box. (pdf.js gives none for transparency groups: no new clip.)
      if (args[1]) clip = toPage(args[1][0], args[1][1], args[1][2], args[1][3]) || { x0: 0, x1: 0, y0: 0, y1: 0 };
    } else if (fn === OPS.paintFormXObjectEnd) pop();
    else if (fn === OPS.clip || fn === OPS.eoClip) clipNext = true;
    else if (fn === OPS.setFillRGBColor) fill = args[0];
    else if (fn === OPS.constructPath) {
      const [paint, , mm] = args;
      if (clipNext && mm) clip = toPage(mm[0], mm[1], mm[2], mm[3]) || { x0: 0, x1: 0, y0: 0, y1: 0 };
      clipNext = false;
      if (!painted.has(paint) || !mm) continue; // a clip or an unpainted path
      const onlyFill = paint === OPS.fill || paint === OPS.eoFill;
      if (onlyFill && /^#f{6}$/i.test(fill)) continue; // white paper-colored boxes
      add(mm[0], mm[1], mm[2], mm[3]);
    } else if (images.has(fn)) add(0, 0, 1, 1);
    // Text (the same bookkeeping as bw/color-words.js; pdf.js passes a matrix as six numbers or one array)
    else if (fn === OPS.beginText) tm = tlm = [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.setFont) size = args[1];
    else if (fn === OPS.setLeading) leading = args[0];
    else if (fn === OPS.setCharSpacing) cs = args[0];
    else if (fn === OPS.setWordSpacing) ws = args[0];
    else if (fn === OPS.setHScale) hs = args[0] / 100;
    else if (fn === OPS.setTextRise) rise = args[0];
    else if (fn === OPS.setTextMatrix) tm = tlm = Array.from(args.length === 1 ? Object.values(args[0]) : args, Number);
    else if (fn === OPS.moveText) lineTo(args[0], args[1]);
    else if (fn === OPS.setLeadingMoveText) { leading = -args[1]; lineTo(args[0], args[1]); }
    else if (fn === OPS.nextLine) lineTo(0, -leading);
    else if (fn === OPS.showText || fn === OPS.showSpacedText) {
      let dx = 0;
      for (const g of args[0] || []) {
        if (typeof g === "number") dx -= (g / 1000) * size * hs;
        else if (g) dx += ((g.width || 0) / 1000 * size + cs + (g.isSpace ? ws : 0)) * hs;
      }
      const r = around(mul(tm, ctm), 0, rise - 0.2 * size, dx, rise + 0.8 * size);
      if (dx > 0 && !inClip(r)) hidden.push(r);
      tm = mul([1, 0, 0, 1, dx, 0], tm);
    }
  }
  return { drawn: boxes, hidden };
}
