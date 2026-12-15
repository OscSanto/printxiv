// Home page: shown when the address has no paper ID. A form takes a link or ID
// and goes to that paper's page.

import { parseId } from "./arxiv-id.js";

const $ = id => document.getElementById(id);

function showError(text) {
  $("goError").textContent = text;
  $("goError").hidden = false;
}

// badAddress: the visitor came from an address that looked like a paper page but had no ID.
export function showHome({ badAddress = false } = {}) {
  $("home").hidden = false;
  if (badAddress) showError("That address does not contain an arXiv ID.");

  $("goForm").addEventListener("submit", e => {
    e.preventDefault();
    const id = parseId($("goInput").value);
    if (!id) {
      showError("That does not look like an arXiv link or ID. Try something like 2611.09501.");
      return;
    }
    location.href = "/abs/" + id;
  });
}
