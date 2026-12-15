// Color math. Colors are [r, g, b] with each part from 0 to 1.

// Brightness as a gray printer would print it.
export const lum = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;

// How far a color is from gray: 0 for grays, up to 1 for pure colors.
export const chroma = c => Math.max(...c) - Math.min(...c);

// Above 0.15, so near-grays such as dark slate gray (citation links in some templates) count as gray.
export const isColored = c => chroma(c) > 0.15;

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export const cmyk2rgb = ([c, m, y, k]) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];

// "#1f77b4" → [0.12, 0.47, 0.71]
export const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

// [0.12, 0.47, 0.71] → "1f77b4": the key for "exactly this color".
export const keyOf = c => c.map(v => Math.round(v * 255).toString(16).padStart(2, "0")).join("");

// HSL lightness (0 to 1) and hue (0 to 360 degrees).
export const lightness = c => (Math.max(...c) + Math.min(...c)) / 2;
export function hueOf([r, g, b]) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 0;
  return 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
}

// Distance between two hues, going the short way around the color wheel.
export const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

// A plain name for the color key, such as "teal", "light blue" or "dark red".
export function colorName(c) {
  const h = hueOf(c), l = lightness(c), d = chroma(c);
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let name = h < 15 || h >= 345 ? "red" : h < 40 ? "orange" : h < 65 ? "yellow" : h < 165 ? "green"
    : h < 200 ? "teal" : h < 250 ? "blue" : h < 290 ? "purple" : "pink";
  if ((name === "orange" || name === "red") && l < 0.45 && s < 0.6) name = "brown";
  if (l > 0.72) name = "light " + name;
  else if (l < 0.3) name = "dark " + name;
  return name;
}
