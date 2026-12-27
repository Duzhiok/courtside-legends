/**
 * A long explanation folded under a one-line summary: native <details>, closed by default, no JS. On a phone a paragraph of rules above the
 * cards pushes the cards a screen down; the text is still one tap away. The summary is a 44px touch target (css: .folded-note summary).
 * `html` is trusted markup from the caller (already escaped / built from literals).
 * Both arguments are literal strings at every caller; anything else renders empty rather
 * than fabricating "null" / "undefined" / "[object Object]" (or throwing via toString).
 * Oversized strings (real notes are a few hundred chars) render empty too (B456):
 * never truncated, which could cut trusted markup mid-tag.
 */
const MAX_NOTE_CHARS = 8192;
const noteText = (v) => (typeof v === "string" && v.length <= MAX_NOTE_CHARS ? v : "");
export const foldedNoteHtml = (summary, html) =>
  `<details class="folded-note"><summary class="tiny">${noteText(summary)}</summary><p class="tiny">${noteText(html)}</p></details>`;
