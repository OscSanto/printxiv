// Entry point of the page. The address decides what to show:
//   /abs/ID or /pdf/ID  → the paper page (app/paper-page.js)
//   anything else       → the home page (app/home.js)
//
// Black & white lives in the bw/ folder, which may be left out of a deployment.
// This is the only place that loads it: when bw/ is missing, the import fails,
// and the paper page shows color only.

import { idFromPath } from "/app/arxiv-id.js";
import { showHome } from "/app/home.js";
import { showPaper } from "/app/paper-page.js";

const id = idFromPath();

if (id) {
  const bw = await import("/bw/index.js").catch(() => null);
  showPaper(id, bw);
} else {
  const atHome = location.pathname === "/" || location.pathname === "/index.html";
  showHome({ badAddress: !atHome });
}
