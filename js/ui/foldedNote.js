/**
 * A long explanation folded under a one-line summary: native <details>, closed by default, no JS. On a phone a paragraph of rules above the
 * cards pushes the cards a screen down; the text is still one tap away. The summary is a 44px touch target (css: .folded-note summary).
 * `html` is trusted markup from the caller (already escaped / built from literals).
 */
export const foldedNoteHtml = (summary, html) => `<details class="folded-note"><summary class="tiny">${summary}</summary><p class="tiny">${html}</p></details>`;
