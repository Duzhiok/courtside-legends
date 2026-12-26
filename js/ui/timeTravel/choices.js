import { effectChipsHtml, esc } from "./format.js";
import { TL } from "../../i18n.js";

const KEYS = "ABCDEF";

// Corrupt-input guards (B436): only real records/strings/functions count, scans are capped, and
// a throwing getter/DOM piece drops just itself. Valid input renders/wires byte-identically;
// corrupt input falls back to the existing empty/default shape and never fabricates a choice,
// label, selection or confirmation. `attr` is interpolated as an attribute NAME, so only a real
// data-* name is ever printed (anything else is omitted, never raw).
const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const field = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const str = (v) => (typeof v === "string" ? v : "");
const ATTR_RE = /^data-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Cards for an event / knowledge decision. `attr` is the data attribute that carries the choice id. */
export function choiceDeckHtml(choices, input) {
  const opts = record(input) || {};
  const attr = field(opts, "attr");
  const lang = field(opts, "lang") ?? "zh";
  const attrName = typeof attr === "string" && ATTR_RE.test(attr) ? attr : null;
  const cards = (Array.isArray(choices) ? choices.slice(0, 100) : [])
    .map((choice) => (record(choice) ? {
      id: field(choice, "id"), label: str(field(choice, "label")),
      description: str(field(choice, "description")), effects: field(choice, "effects"),
    } : null))
    .filter((choice) => choice && typeof choice.id === "string" && choice.id);
  return cards.map((choice, index) => `<button type="button" class="tt-choice" role="radio" aria-checked="false"${attrName ? ` ${attrName}="${esc(choice.id)}"` : ""}>
    <span class="tt-choice-key" aria-hidden="true">${KEYS[index] || index + 1}</span>
    <span class="tt-choice-body">
      <strong>${esc(choice.label)}</strong>
      <span class="tt-choice-desc">${esc(choice.description)}</span>
      ${effectChipsHtml(choice.effects, lang)}
    </span>
  </button>`).join("");
}

/** The "are you sure" bar. Hidden until something is selected. */
export function confirmBarHtml(lang = "zh", input = {}) {
  const confirmLabel = str(field(record(input) || {}, "confirmLabel"));
  return `<div class="tt-confirm" hidden>
    <p class="tt-confirm-text" aria-live="polite"></p>
    <div class="tt-confirm-actions">
      <button type="button" class="tt-btn tt-btn-ghost" data-act="cancel">${esc(TL(lang, "重新选择", "Pick again"))}</button>
      <button type="button" class="tt-btn tt-btn-primary" data-act="confirm">${esc(confirmLabel || TL(lang, "确认这个决定", "Lock it in"))}</button>
    </div>
  </div>`;
}

/**
 * Two-step commit for decisions that can't be undone: a tap only SELECTS a card (and the bar says
 * exactly what you are about to lock in); the confirm button commits. Stops a stray tap -- very
 * easy on a phone -- from rewriting a career. Assigns onclick (not addEventListener) so re-wiring
 * after a re-render replaces the old handler instead of stacking a second one.
 *
 * @param {Element} scope  holds exactly one `.tt-deck` and one `.tt-confirm`
 */
export function mountDeck(scope, input) {
  const opts = record(input) || {};
  const idOf = field(opts, "idOf");
  const labelOf = field(opts, "labelOf");
  const confirmText = field(opts, "confirmText");
  const onConfirm = field(opts, "onConfirm");
  if (![idOf, labelOf, confirmText, onConfirm].every((fn) => typeof fn === "function")) return;
  const rawSelector = field(opts, "itemSelector");
  const itemSelector = typeof rawSelector === "string" && rawSelector ? rawSelector : ".tt-choice";
  let deck = null;
  let bar = null;
  try {
    if (!scope || typeof scope.querySelector !== "function") return;
    deck = scope.querySelector(".tt-deck");
    bar = scope.querySelector(".tt-confirm");
  } catch { return; }
  if (!deck || !bar || typeof deck !== "object" || typeof bar !== "object") return;
  const busy = () => { try { return Boolean(deck.dataset?.busy); } catch { return false; } };
  const setBusy = (on) => {
    try {
      if (!deck.dataset || typeof deck.dataset !== "object") return;
      if (on) deck.dataset.busy = "1"; else delete deck.dataset.busy;
    } catch { /* a corrupt dataset just carries no flag */ }
  };
  const setButtons = (disabled) => {
    try {
      bar.querySelectorAll("button").forEach((button) => { try { button.disabled = disabled; } catch { /* skip */ } });
    } catch { /* no buttons to toggle */ }
  };
  let selected = null;
  const paint = () => {
    try {
      deck.querySelectorAll(itemSelector).forEach((item) => {
        try {
          const on = item === selected;
          item.classList.toggle("is-selected", on);
          item.setAttribute("aria-checked", String(on));
        } catch { /* skip a corrupt item */ }
      });
    } catch { /* a corrupt deck paints nothing */ }
    try { bar.hidden = !selected; } catch { /* ignore */ }
    if (selected) {
      let text = "";
      try { text = str(confirmText(labelOf(selected))); } catch { text = ""; }
      try {
        const el = bar.querySelector(".tt-confirm-text");
        if (el) el.textContent = text;
      } catch { /* no text slot */ }
    }
  };
  deck.onclick = (event) => {
    let item = null;
    try {
      if (typeof event?.target?.closest !== "function") return;
      item = event.target.closest(itemSelector);
      if (!item || (typeof deck.contains === "function" && !deck.contains(item)) || item.disabled === true || busy()) return;
    } catch { return; }
    selected = item;
    paint();
    try { bar.scrollIntoView?.({ block: "nearest", behavior: "smooth" }); } catch { /* ignore */ }
  };
  bar.onclick = async (event) => {
    let act;
    try { act = event?.target?.closest?.("[data-act]")?.dataset?.act; } catch { return; }
    if (act === "cancel") {
      selected = null;
      paint();
      return;
    }
    if (act !== "confirm" || !selected || busy()) return;
    setBusy(true);
    setButtons(true);
    try {
      await onConfirm(idOf(selected), selected);
    } catch { /* a failed commit clears busy below instead of rejecting unhandled */ } finally {
      setBusy(false);
      setButtons(false);
    }
  };
}
