// Words printed in each color, per page, read with pdf.js (it resolves fonts to text,
// which reading the raw drawing instructions cannot). The color key uses them.
//
// Returns one list per page of runs: { hex: "#1f77b4", text: "18-layer" }.
// A run is text shown in one color in a row; only colored (not gray) runs are kept.

import { isColored, hexToRgb } from "./color.js";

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
      // After the text position moves, the next text in the same color starts a new word.
      else if (fn === OPS.moveText || fn === OPS.setTextMatrix || fn === OPS.nextLine || fn === OPS.setLeadingMoveText) moved = true;
      else if (fn === OPS.showText || fn === OPS.showSpacedText) {
        // Glyphs with their text; a large negative kerning number counts as a space.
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
