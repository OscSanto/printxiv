import * as pdfjsLib from "/lib/pdf.min.mjs";
import * as PDFLib from "/lib/pdf-lib.esm.min.js";
import { scanPdf, layoutForPrint, DEFAULTS } from "/layout.js";
import { REPORT_URL, SITE_NAME } from "/config.js";
import { scanColorWords } from "/bw.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/lib/pdf.worker.min.mjs";
const $ = id => document.getElementById(id);

// ---------- arXiv IDs ----------
// New style: 2611.09501 (optionally v2). Old style: hep-th/9901001.
const NEW_ID = /(\d{4}\.\d{4,5})(v\d+)?/;
const OLD_ID = /([a-z][a-z-]*(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/i;
function parseId(text) {
  const t = decodeURIComponent(String(text || "").trim()).replace(/\.pdf$/i, "");
  const m = t.match(NEW_ID) || t.match(OLD_ID);
  return m ? m[1] + (m[2] || "") : null;
}
function idFromPath() {
  const m = location.pathname.match(/^\/(?:abs|pdf)\/(.+)$/);
  return m ? parseId(m[1]) : null;
}

// ---------- settings (kept in this browser) ----------
const settings = { ...DEFAULTS, notesWidth: 0.25, ...JSON.parse(localStorage.getItem("settings") || "{}") };
const save = () => localStorage.setItem("settings", JSON.stringify(settings));
// Sheet size from the browser's region: Letter in the Americas countries that use it, A4 elsewhere.
// shortcut: a US-English browser in Europe gets Letter, which prints about 3% smaller on A4; add a choice if people report it.
const LETTER = /-(US|CA|MX|PH|CL|CO|CR|DO|GT|PA|PR|SV|VE|NI)$/i;
settings.paper = LETTER.test(navigator.language) ? "letter" : "a4";

// ---------- home page ----------
function showHome() {
  $("home").hidden = false;
  $("goForm").addEventListener("submit", e => {
    e.preventDefault();
    const id = parseId($("goInput").value);
    if (!id) {
      $("goError").textContent = "That does not look like an arXiv link or ID. Try something like 2611.09501.";
      $("goError").hidden = false;
      return;
    }
    location.href = "/abs/" + id;
  });
}

// ---------- paper page ----------
let original = null, scan = null, outUrl = null, runId = 0;
const id = idFromPath();

const progress = (n, total) => { $("progress").max = total; $("progress").value = n; };

function status(text, { error = false, busy = true } = {}) {
  $("frame").hidden = true;
  $("status").hidden = false;
  $("statusText").textContent = text;
  $("statusText").className = error ? "error" : "";
  $("progress").hidden = !busy;
}

function reportLink(extra = "") {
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

async function render() {
  const run = ++runId;
  $("print").disabled = $("download").disabled = true;
  try {
    if (settings.bw && !scan.colorWords) {
      status("Finding colored words…");
      scan.colorWords = await scanColorWords(original, pdfjsLib, progress);
      if (run !== runId) return;
    }
    status("Laying out pages…");
    const { bytes, scale } = await layoutForPrint(original, scan, PDFLib, { ...settings, title: scan.title || `arXiv ${id}`, source: `arxiv.org/abs/${id}` });
    if (run !== runId) return; // a newer run started
    if (outUrl) URL.revokeObjectURL(outUrl);
    outUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    $("frame").src = outUrl;
    $("frame").hidden = false;
    $("status").hidden = true;
    $("scaleOut").textContent = Math.round(scale * 100) + "% size";
    $("print").disabled = $("download").disabled = false;
    $("report").href = reportLink();
  } catch (e) {
    console.error(e);
    if (run !== runId) return;
    status("Sorry, this paper could not be laid out. Please report it so we can fix it.", { error: true, busy: false });
    $("report").href = reportLink(e.message || String(e));
  }
}

async function showPaper() {
  $("paper").hidden = false;
  document.title = `${id} · ${SITE_NAME}`;
  $("absLink").href = `https://arxiv.org/abs/${id}`;
  $("absLink").textContent = id;
  $("paperOut").textContent = settings.paper === "letter" ? "Letter" : "A4";
  $("report").href = reportLink();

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
  for (const r of document.querySelectorAll("input[name=printer]")) {
    r.checked = r.value === (settings.bw ? "bw" : "color");
    r.addEventListener("change", () => { settings.bw = r.value === "bw"; save(); render(); });
  }
  for (const r of document.querySelectorAll("input[name=style]")) {
    r.checked = r.value === settings.notesStyle;
    r.addEventListener("change", () => { settings.notesStyle = r.value; save(); render(); });
  }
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

  // download from arXiv (arXiv allows this from other sites), then read the text once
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
    $("report").href = reportLink(e.message || String(e));
    return;
  }
  render();
}

if (id) showPaper();
else {
  showHome();
  if (location.pathname !== "/" && location.pathname !== "/index.html") {
    $("goError").textContent = "That address does not contain an arXiv ID.";
    $("goError").hidden = false;
  }
}
