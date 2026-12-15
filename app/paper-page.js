// Paper page (/abs/ID or /pdf/ID): download the paper from arXiv, read it once,
// then lay it out again each time a setting changes, and show the result in a frame
// with Print and Download buttons.

import * as pdfjsLib from "/lib/pdf.min.mjs";
import * as PDFLib from "/lib/pdf-lib.esm.min.js";
import { scanPdf, layoutForPrint } from "/layout/index.js";
import { SITE_NAME } from "/config.js";
import { settings, save } from "./settings.js";
import { reportLink } from "./report-link.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/lib/pdf.worker.min.mjs";
const $ = id => document.getElementById(id);

let id = null;       // the arXiv ID
let bw = null;       // the black-and-white module (bw/index.js), or null when it is not deployed
let original = null; // the paper's PDF bytes, as downloaded
let scan = null;     // text positions read once from `original` (layout/scan.js)
let outUrl = null;   // blob URL of the laid-out PDF shown in the frame
let runId = 0;       // counts render() calls, so a slow older run does not overwrite a newer one

// ---------- status and progress ----------

const progress = (n, total) => { $("progress").max = total; $("progress").value = n; };

// Hide the preview and show a message (with a progress bar while busy).
function status(text, { error = false, busy = true } = {}) {
  $("frame").hidden = true;
  $("status").hidden = false;
  $("statusText").textContent = text;
  $("statusText").className = error ? "error" : "";
  $("progress").hidden = !busy;
}

const setReport = (extra = "") => { $("report").href = reportLink(id, settings, extra); };

// ---------- lay out and show ----------

async function render() {
  const run = ++runId;
  $("print").disabled = $("download").disabled = true;
  try {
    // The color key needs the words printed in each color. Read them only the first time
    // black & white is turned on.
    if (settings.bw && !scan.colorWords) {
      status("Finding colored words…");
      scan.colorWords = await bw.scanColorWords(original, pdfjsLib, progress);
      if (run !== runId) return;
    }
    status("Laying out pages…");
    const opts = { ...settings, title: scan.title || `arXiv ${id}`, source: `arxiv.org/abs/${id}` };
    const { bytes, scale } = await layoutForPrint(original, scan, PDFLib, opts, bw);
    if (run !== runId) return; // a newer run started
    if (outUrl) URL.revokeObjectURL(outUrl);
    outUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    $("frame").src = outUrl;
    $("frame").hidden = false;
    $("status").hidden = true;
    $("scaleOut").textContent = Math.round(scale * 100) + "% size";
    $("print").disabled = $("download").disabled = false;
    setReport();
  } catch (e) {
    console.error(e);
    if (run !== runId) return;
    status("Sorry, this paper could not be laid out. Please report it so we can fix it.", { error: true, busy: false });
    setReport(e.message || String(e));
  }
}

// ---------- controls ----------

function setUpControls() {
  // Notes column width: lay out again 300 ms after the slider stops moving.
  const pct = v => Math.round(v * 100) + "%";
  $("notesWidth").value = settings.notesWidth;
  $("widthOut").textContent = pct(settings.notesWidth);
  let timer;
  $("notesWidth").addEventListener("input", e => {
    settings.notesWidth = +e.target.value;
    $("widthOut").textContent = pct(settings.notesWidth);
    save();
    clearTimeout(timer);
    timer = setTimeout(render, 300);
  });

  // Printer: color or black & white.
  for (const r of document.querySelectorAll("input[name=printer]")) {
    r.checked = r.value === (settings.bw ? "bw" : "color");
    r.addEventListener("change", () => { settings.bw = r.value === "bw"; save(); render(); });
  }

  // Notes paper: blank, lined or dot grid.
  for (const r of document.querySelectorAll("input[name=style]")) {
    r.checked = r.value === settings.notesStyle;
    r.addEventListener("change", () => { settings.notesStyle = r.value; save(); render(); });
  }

  // Print from the frame; if the browser does not allow that, open the PDF in a new tab.
  $("print").addEventListener("click", () => {
    try { $("frame").contentWindow.focus(); $("frame").contentWindow.print(); }
    catch { window.open(outUrl, "_blank"); }
  });
  $("download").addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = outUrl;
    a.download = `${id.replace("/", "_")} (${SITE_NAME}).pdf`;
    a.click();
  });
}

// ---------- start ----------

// bwModule: bw/index.js, or null when black & white is not deployed.
export async function showPaper(paperId, bwModule) {
  id = paperId;
  bw = bwModule;
  if (!bw) {
    // The bw/ folder is not deployed: color only, and no Printer choice.
    settings.bw = false;
    $("printerSection").hidden = true;
  }
  $("paper").hidden = false;
  document.title = `${id} · ${SITE_NAME}`;
  $("absLink").href = `https://arxiv.org/abs/${id}`;
  $("absLink").textContent = id;
  $("paperOut").textContent = settings.paper === "letter" ? "Letter" : "A4";
  setReport();
  setUpControls();

  // Download from arXiv (arXiv allows this from other sites).
  status("Downloading the paper from arXiv…");
  try {
    const res = await fetch(`https://arxiv.org/pdf/${id}`);
    if (res.status === 404) throw new Error(`arXiv has no paper with the ID ${id}.`);
    if (!res.ok) throw new Error(`arXiv answered with error ${res.status}. Try again in a minute.`);
    if (!/pdf/i.test(res.headers.get("content-type") || "")) throw new Error("arXiv has no PDF for this paper.");
    original = await res.arrayBuffer();
  } catch (e) {
    // arXiv's "not found" page has no CORS header, so a wrong ID also shows up as a TypeError here.
    const msg = e instanceof TypeError
      ? `Could not get paper ${id} from arXiv. Check that the ID is right (the link at the top opens it on arXiv), or check your connection.`
      : e.message;
    status(msg, { error: true, busy: false });
    return;
  }

  // Read the text positions once; every later layout reuses them.
  status("Reading the pages…");
  try {
    scan = await scanPdf(original, pdfjsLib, progress);
    if (scan.title) {
      $("title").textContent = scan.title;
      document.title = `${scan.title} · ${SITE_NAME}`;
    }
  } catch (e) {
    console.error(e);
    status("Sorry, this PDF could not be read. Please report it so we can fix it.", { error: true, busy: false });
    setReport(e.message || String(e));
    return;
  }
  render();
}
