// Text for the key and the notice, drawn with the standard PDF fonts (Helvetica).

// Standard PDF fonts only cover Western European characters: swap curly quotes and dashes
// for plain ones, and drop anything else they cannot show.
export const safe = t => t.normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "");

// Break text into lines no wider than `width`, at most maxLines. When text is cut off,
// the last line is shortened a little so it visibly ends early.
export function wrap(text, font, size, width, maxLines) {
  const lines = [];
  let line = "";
  for (const w of text.split(" ")) {
    const next = line ? line + " " + w : w;
    if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
    if (line) lines.push(line);
    line = w;
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && font.widthOfTextAtSize(lines[maxLines - 1], size) > width - 6) lines[maxLines - 1] = lines[maxLines - 1].slice(0, -3);
  return lines;
}
