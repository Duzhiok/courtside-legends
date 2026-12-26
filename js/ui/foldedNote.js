/**
 * A long explanation folded under a one-line summary: native <details>, closed by default, no JS. On a phone a paragraph of rules above the
 * cards pushes the cards a screen down; the text is still one tap away. The summary is a 44px touch target (css: .folded-note summary).
 * `html` is trusted markup from the caller (already escaped / built from literals).
 * Both arguments are literal strings at every caller; anything else renders empty rather
 * than fabricating "null" / "undefined" / "[object Object]" (or throwing via toString).
 */
export const foldedNoteHtml = (summary, html) =>
  `<details class="folded-note"><summary class="tiny">${typeof summary === "string" ? summary : ""}</summary><p class="tiny">${typeof html === "string" ? html : ""}</p></details>`;
