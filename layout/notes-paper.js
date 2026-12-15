// The notes column: a thin line on its left edge, then blank space, ruled lines or a dot grid.
// It fills the column from y0 (bottom) to y1 (top); x is the column's left edge, w its width.

export function drawNotes(page, x, y0, w, y1, style, PDFLib) {
  const { rgb, LineCapStyle } = PDFLib;
  const line = rgb(0.8, 0.8, 0.84);
  page.drawLine({ start: { x, y: y0 }, end: { x, y: y1 }, thickness: 0.6, color: line });
  if (style === "lined") {
    for (let y = y1 - 20; y > y0 + 4; y -= 18)
      page.drawLine({ start: { x: x + 10, y }, end: { x: x + w, y }, thickness: 0.35, color: line });
  } else if (style === "dots") {
    // each row is one dashed line with round caps and near-zero dashes, so it prints as dots
    for (let y = y1 - 12; y > y0 + 4; y -= 14)
      page.drawLine({ start: { x: x + 12, y }, end: { x: x + w, y }, thickness: 1.3, color: line,
        dashArray: [0.01, 14], lineCap: LineCapStyle.Round });
  }
}
