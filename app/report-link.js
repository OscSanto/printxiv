// "Report a problem": a link that opens a new GitHub issue, filled in with the paper ID,
// the visitor's settings and (when there was one) the error message.

import { REPORT_URL, SITE_NAME } from "/config.js";

export function reportLink(id, settings, extra = "") {
  const body = [
    `Paper: https://arxiv.org/abs/${id}`,
    `Page on ${SITE_NAME}: ${location.origin}/abs/${id}`,
    `Settings: ${settings.paper}, notes ${Math.round(settings.notesWidth * 100)}%, ${settings.notesStyle}, ${settings.bw ? "black & white" : "color"}`,
    extra && `Error: ${extra}`,
    "",
    "What is wrong (which page, what looks off):",
    "",
  ].filter(x => x !== false).join("\n");
  const u = new URL(REPORT_URL);
  u.searchParams.set("title", `Not print-ready: ${id}`);
  u.searchParams.set("body", body);
  return u.href;
}
