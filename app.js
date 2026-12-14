import * as pdfjsLib from "/lib/pdf.min.mjs";
import * as PDFLib from "/lib/pdf-lib.esm.min.js";
import { scanPdf, layoutForPrint, DEFAULTS } from "/layout.js";
import { REPORT_URL, PRO_STYLES, SITE_NAME, FREE_BW_PAPERS, PRO_ENABLED } from "/config.js";
import { scanColorWords } from "/bw.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/lib/pdf.worker.min.mjs";
const $ = id => document.getElementById(id);

// ---------- arXiv IDs ----------
// New style: 2611.09501 (optionally v2). Old style: hep-th/9901001.
const NEW_ID = /(\d{4}\.\d{4,5})(v\d+)?/;
const OLD_ID = /([a-z][a-z-]*(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/i;
export function parseId(text) {
  const t = decodeURIComponent(String(text || "").trim()).replace(/\.pdf$/i, "");
  const m = t.match(NEW_ID) || t.match(OLD_ID);
  return m ? m[1] + (m[2] || "") : null;
}
function idFromPath() {
  const m = location.pathname.match(/^\/(?:abs|pdf)\/(.+)$/);
  return m ? parseId(m[1]) : null;
}

// ---------- settings ----------
if (new URLSearchParams(location.search).get("pro") === "1") localStorage.setItem("pro", "1");
const isPro = () => !PRO_ENABLED || localStorage.getItem("pro") === "1";
let settings = { ...DEFAULTS, notesWidth: 0.25, ...JSON.parse(localStorage.getItem("settings") || "{}") };
if (PRO_STYLES.includes(settings.notesStyle) && !isPro()) settings.notesStyle = "blank";
const save = () => localStorage.setItem("settings", JSON.stringify(settings));

// Black-and-white free trial: counts different papers, kept in this browser.
const bwUsed = () => JSON.parse(localStorage.getItem("bwPapers") || "[]");
const bwAllowed = pid => isPro() || bwUsed().includes(pid) || bwUsed().length < FREE_BW_PAPERS;
function bwUse(pid) {
  const used = bwUsed();
  if (!used.includes(pid)) { used.push(pid); localStorage.setItem("bwPapers", JSON.stringify(used)); }
}
function bwBadge() {
  if (!$("bwBadge")) return;
  const left = Math.max(0, FREE_BW_PAPERS - bwUsed().length);
  if (isPro()) $("bwBadge").hidden = true;
  else if (bwUsed().includes(id)) $("bwBadge").textContent = left ? `free · ${left} more` : "free for this paper";
  else $("bwBadge").textContent = left ? `${left} free` : "Pro";
}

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
let original = null, scan = null, outUrl = null, runId = 0, lastReport = null;
const id = idFromPath();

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
    if (settings.bw) {
      if (!bwAllowed(id)) {
        settings.bw = false; save();
        $("bwNote").hidden = false;
        document.querySelector("input[name=printer][value=color]").checked = true;
      } else {
        bwUse(id);
        if (!scan.colorWords) {
          status("Finding colored words…");
          scan.colorWords = await scanColorWords(original, pdfjsLib, (n, total) => { $("progress").max = total; $("progress").value = n; });
          if (run !== runId) return;
        }
      }
      bwBadge();
    }
    status("Laying out pages…");
    const { bytes, report } = await layoutForPrint(original, scan, PDFLib, { ...settings, title: scan.title || `arXiv ${id}`, source: `arxiv.org/abs/${id}` });
    if (run !== runId) return; // a newer run started
    lastReport = report;
    if (outUrl) URL.revokeObjectURL(outUrl);
    outUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    $("frame").src = outUrl;
    $("frame").hidden = false;
    $("status").hidden = true;
    $("scaleOut").textContent = Math.round(report.scale * 100) + "% size";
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
  if (!PRO_ENABLED) for (const el of document.querySelectorAll(".badge, .proNote")) el.remove();
  document.title = `${id} · ${SITE_NAME}`;
  $("absLink").href = `https://arxiv.org/abs/${id}`;
  $("absLink").textContent = id;
  $("report").href = reportLink();

  // controls
  for (const r of document.querySelectorAll("input[name=paper]")) {
    r.checked = r.value === settings.paper;
    r.addEventListener("change", () => { settings.paper = r.value; save(); render(); });
  }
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
    r.addEventListener("change", () => {
      if (r.value === "bw" && !bwAllowed(id)) {
        $("bwNote").hidden = false;
        localStorage.setItem("proInterest", String(+(localStorage.getItem("proInterest") || 0) + 1));
        document.querySelector("input[name=printer][value=color]").checked = true;
        return;
      }
      settings.bw = r.value === "bw"; save(); render();
    });
  }
  bwBadge();
  for (const r of document.querySelectorAll("input[name=style]")) {
    const locked = PRO_STYLES.includes(r.value) && !isPro();
    r.closest("label").classList.toggle("locked", locked);
    r.checked = r.value === settings.notesStyle;
    r.addEventListener("change", () => {
      if (locked) {
        // Pro is not for sale yet: show the note and go back to the free option.
        $("proNote").hidden = false;
        localStorage.setItem("proInterest", String(+(localStorage.getItem("proInterest") || 0) + 1));
        document.querySelector(`input[name=style][value=${settings.notesStyle}]`).checked = true;
        return;
      }
      settings.notesStyle = r.value; save(); render();
    });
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
    scan = await scanPdf(original, pdfjsLib, (n, total) => { $("progress").max = total; $("progress").value = n; });
    if (scan.title) $("title").textContent = scan.title;
    if (scan.title) document.title = `${scan.title} · ${SITE_NAME}`;
  } catch (e) {
    console.error(e);
    status("Sorry, this PDF could not be read. Please report it so we can fix it.", { error: true, busy: false });
    $("report").href = reportLink(e.message || String(e));
    return;
  }
  render();
}

if (id) showPaper();
else if (location.pathname !== "/" && location.pathname !== "/index.html") {
  showHome();
  $("goError").textContent = "That address does not contain an arXiv ID.";
  $("goError").hidden = false;
} else showHome();
