// Reads a PDF content stream (a page's drawing instructions, as bytes) into tokens.
//
// Each token has t (its type), s and e (its start and end byte), and for some types v (its value):
//   "num"  a number             "name" a /Name (v without the slash)
//   "op"   an operator (m, rg, Tj, ...)
//   "str"  a (string) or <hex>  "[" "]" "<<" ">>"  array and dictionary brackets
// Byte positions let the walker copy the original bytes and change only what it must.

export const WS = new Set([0, 9, 10, 12, 13, 32]);                       // whitespace bytes
export const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]); // ( ) < > [ ] { } / %

export function* tokens(b) {
  let i = 0;
  const n = b.length;
  while (i < n) {
    const c = b[i];
    if (WS.has(c)) { i++; continue; }
    const s = i;
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; } // % comment
    if (c === 40) { // ( string ), with nested brackets and \ escapes
      let depth = 0;
      for (; i < n; i++) {
        if (b[i] === 92) { i++; continue; }
        if (b[i] === 40) depth++;
        else if (b[i] === 41 && --depth === 0) { i++; break; }
      }
      yield { t: "str", s, e: i }; continue;
    }
    if (c === 60) { // << or <hex string>
      if (b[i + 1] === 60) { i += 2; yield { t: "<<", s, e: i }; continue; }
      while (i < n && b[i] !== 62) i++;
      i++; yield { t: "str", s, e: i }; continue;
    }
    if (c === 62 && b[i + 1] === 62) { i += 2; yield { t: ">>", s, e: i }; continue; }
    if (c === 91 || c === 93) { i++; yield { t: c === 91 ? "[" : "]", s, e: i }; continue; }
    if (c === 123 || c === 125 || c === 62 || c === 41) { i++; continue; } // stray
    if (c === 47) { // /name
      i++;
      while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
      yield { t: "name", v: String.fromCharCode(...b.subarray(s + 1, i)), s, e: i }; continue;
    }
    // A bare word: a number or an operator.
    while (i < n && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
    const word = String.fromCharCode(...b.subarray(s, i));
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) yield { t: "num", v: parseFloat(word), s, e: i };
    else yield { t: "op", v: word, s, e: i };
  }
}

// Find the end of inline image data (BI ... ID <data> EI) that starts at `from`.
// The data is raw bytes, so it must be skipped, not tokenized: look for "EI" between whitespace.
export function skipInlineImage(b, from) {
  for (let i = from; i < b.length - 1; i++) {
    if (b[i] === 69 && b[i + 1] === 73 && (i === 0 || WS.has(b[i - 1])) && (i + 2 >= b.length || WS.has(b[i + 2]) || DELIM.has(b[i + 2])))
      return i + 2;
  }
  return b.length;
}
