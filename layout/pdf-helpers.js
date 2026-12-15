// Small helpers for working with pdf-lib's low-level objects.

// A number written into a PDF drawing instruction: at most 3 decimals.
export const f = n => +n.toFixed(3);

// Returns contentRefs(pageNode): the references to a page's content streams (its drawing
// instructions), always as a list. A page's /Contents can be one stream, an array of
// streams, or a reference to either; streams that are not yet registered get registered.
export function contentRefsFn(ctx, PDFLib) {
  const { PDFName, PDFArray, PDFRef } = PDFLib;
  return node => {
    let c = node.get(PDFName.of("Contents"));
    if (c instanceof PDFRef) {
      const obj = ctx.lookup(c);
      if (!(obj instanceof PDFArray)) return [c];
      c = obj;
    }
    if (c instanceof PDFArray) return c.asArray().map(x => (x instanceof PDFRef ? x : ctx.register(x)));
    return c ? [ctx.register(c)] : [];
  };
}
