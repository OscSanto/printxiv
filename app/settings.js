// The visitor's settings, kept in this browser (localStorage) between visits.

import { DEFAULTS } from "/layout/index.js";

export const settings = { ...DEFAULTS, notesWidth: 0.25, ...JSON.parse(localStorage.getItem("settings") || "{}") };
export const save = () => localStorage.setItem("settings", JSON.stringify(settings));

// Sheet size from the browser's region: Letter in the Americas countries that use it, A4 elsewhere.
// It is set on every visit, so it is not really a saved setting.
// shortcut: a US-English browser in Europe gets Letter, which prints about 3% smaller on A4; add a choice if people report it.
const LETTER = /-(US|CA|MX|PH|CL|CO|CR|DO|GT|PA|PR|SV|VE|NI)$/i;
settings.paper = LETTER.test(navigator.language) ? "letter" : "a4";
