// Where the text is on a page, from pdf.js text items: the box around each item,
// where the body text starts, and the side-margin text (the vertical arXiv stamp).
// All coordinates are PDF user space (points, y up).

// Axis-aligned box of a pdf.js text item, and its reading direction:
// "h" for normal text, "up" or "down" for text turned 90 degrees.
function itemBox(it) {
  const [a, b, , , e, f] = it.transform;
  const s = Math.hypot(a, b) || 1;
  const ux = a / s, uy = b / s; // reading direction
  const nx = -uy, ny = ux;      // "up" for the glyphs
  const w = it.width, h = it.height || s;
  const pts = [[e, f], [e + ux * w, f + uy * w], [e + nx * h, f + ny * h], [e + ux * w + nx * h, f + uy * w + ny * h]];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  let dir = "h";
  if (Math.abs(ux) < 0.3) dir = uy > 0 ? "up" : "down";
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), dir, chars: it.str.trim().length };
}

// Boxes of all text items that are not blank.
export const textBoxes = items => items.filter(it => it.str && it.str.trim()).map(itemBox);

// Leftmost start of a long horizontal line. Short items (line numbers, axis ticks) do not count.
export function pageTextLeft(boxes, view) {
  const W = view[2] - view[0];
  const xs = boxes.filter(b => b.dir === "h" && b.chars >= 15 && b.x0 < view[0] + W / 2).map(b => b.x0);
  return xs.length ? Math.min(...xs) : null;
}

// Text fully left of the body text = side-margin text. Returns null when there is none.
// docLeft is the body's left edge for the whole paper (the median of all pages), so one
// page with an odd layout does not move the line.
//
// The result says whether the strip is mostly vertical, which way it reads ("up" or "down"),
// its box (left, top, bottom), and `cut`: the x where the body starts on this page.
export function findMargin(boxes, view, docLeft) {
  const [vx0, , vx1] = view;
  const W = vx1 - vx0;
  const pageLeft = pageTextLeft(boxes, view);
  const bodyLeft = Math.min(docLeft ?? Infinity, pageLeft ?? Infinity);
  if (!isFinite(bodyLeft)) return null;
  const items = boxes.filter(b => b.x1 < bodyLeft - 4 && b.x1 < vx0 + W * 0.2);
  if (!items.length) return null;
  const vertical = items.filter(b => b.dir !== "h");
  const up = vertical.filter(b => b.dir === "up").length;
  const mx0 = Math.min(...items.map(b => b.x0));
  const mx1 = Math.max(...items.map(b => b.x1));
  return {
    items,
    vertical: vertical.length >= items.length / 2,
    dir: up >= vertical.length - up ? "up" : "down",
    left: Math.max(vx0, mx0 - 3),
    cut: Math.min(mx1 + 6, (mx1 + bodyLeft) / 2),
    bottom: Math.min(...items.map(b => b.y0)) - 3,
    top: Math.max(...items.map(b => b.y1)) + 3,
  };
}
