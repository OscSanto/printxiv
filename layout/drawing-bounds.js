// Where a page draws lines, shapes and images, from pdf.js's operator list.
// Text positions alone miss table borders and figure frames that stick out past the text,
// and the layout would clip them off.

// Shapes this wide (as a share of the page) are backgrounds or page frames, not content.
const BACKGROUND = 0.9;

const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

// Returns [{ x0, x1, y0, y1 }] in page coordinates: one box per painted shape or image.
export async function drawingBoxes(page, OPS) {
  const { fnArray, argsArray } = await page.getOperatorList();
  const view = page.view, pageW = view[2] - view[0];
  const painted = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke,
    OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const images = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  const boxes = [];
  // Drawing state: transform, fill color, and the clip (as a box; parts outside it never show).
  let ctm = [1, 0, 0, 1, 0, 0], fill = "#000000";
  let clip = { x0: view[0], x1: view[2], y0: view[1], y1: view[3] };
  let clipNext = false; // the next path sets the clip
  const stack = [];
  const push = () => stack.push([ctm, fill, clip]);
  const pop = () => { if (stack.length) [ctm, fill, clip] = stack.pop(); };
  const toPage = (x0, y0, x1, y1) => {
    const xs = [], ys = [];
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      xs.push(ctm[0] * x + ctm[2] * y + ctm[4]);
      ys.push(ctm[1] * x + ctm[3] * y + ctm[5]);
    }
    const b = { x0: Math.max(clip.x0, Math.min(...xs)), x1: Math.min(clip.x1, Math.max(...xs)),
      y0: Math.max(clip.y0, Math.min(...ys)), y1: Math.min(clip.y1, Math.max(...ys)) };
    return b.x0 < b.x1 && b.y0 < b.y1 ? b : null; // null: nothing shows
  };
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
      const bb = args[1] && toPage(args[1][0], args[1][1], args[1][2], args[1][3]);
      clip = bb || { x0: 0, x1: 0, y0: 0, y1: 0 };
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
  }
  return boxes;
}
