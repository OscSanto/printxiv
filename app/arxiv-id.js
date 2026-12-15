// arXiv IDs: find the paper ID in a pasted link, a typed ID or this page's address.

// New style: 2611.09501 (optionally with a version, such as v2). Old style: hep-th/9901001.
const NEW_ID = /(\d{4}\.\d{4,5})(v\d+)?/;
const OLD_ID = /([a-z][a-z-]*(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/i;

// The ID in any text (a full arXiv link, a .pdf link or a bare ID), or null.
export function parseId(text) {
  const t = decodeURIComponent(String(text || "").trim()).replace(/\.pdf$/i, "");
  const m = t.match(NEW_ID) || t.match(OLD_ID);
  return m ? m[1] + (m[2] || "") : null;
}

// The ID in this page's address (/abs/ID or /pdf/ID), or null on the home page.
export function idFromPath() {
  const m = location.pathname.match(/^\/(?:abs|pdf)\/(.+)$/);
  return m ? parseId(m[1]) : null;
}
