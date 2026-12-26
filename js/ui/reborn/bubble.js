/**
 * PA3 interaction level L1: the ask bubble. A small floating line + one chip per option, NOT a Shell screen: the Shell's overlay
 * covers the whole viewport and traps focus, which is exactly what an ordinary teammate remark must not do.
 *
 * - Never steals focus. Keys 1-8 answer it (ignored while typing or with a modifier held).
 * - An unanswered bubble resolves null after `bubbleWindow()`: he plays the possession on his own read, nothing is graded.
 * - WCAG 2.2.1 (timing adjustable): hovering or focusing the bubble pauses the countdown; leaving restarts it.
 * - A click in its first 250ms is ignored (it may have appeared under a pointer that was clicking something else); keys are not.
 * - Two unanswered in a row make the next window short (see participation.js): a player who is not engaging is not made to wait.
 */
import { agencyBubbleHtml } from "./agencyView.js";
import { BUBBLE_CLICK_GUARD_MS, bubbleWindow, nextIgnored } from "../../reborn/participation.js";

const TYPING = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8"];
// B432 corrupt-input guards: a bubble that cannot be shown or answered resolves null (the existing unanswered
// shape — he plays on his own read, nothing is graded), never rejects or hangs the game, and only an option
// that was really offered can be answered. Option ids are engine ids (drive/pullup/press/...); anything else
// would break out of the chip's data-option attribute, so a corrupt context is not rendered at all.
const MAX_OPTIONS = 32;
const OPTION_ID = /^[a-z][a-zA-Z0-9_-]*$/;
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const field = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const fnOr = (v, fallback) => (typeof v === "function" ? v : fallback);

/** @returns {Promise<string|null>} the chosen option id, or null when nobody answered. `pace` is shared across a game's bubbles. */
export function showAskBubble(opts = {}) {
  const context = field(opts, "context");
  const lang = field(opts, "lang") ?? "zh";
  const rawPace = field(opts, "pace");
  const pace = isRecord(rawPace) ? rawPace : { ignored: 0 };
  const rawDoc = field(opts, "doc");
  const doc = rawDoc === undefined ? globalThis.document : rawDoc;
  const setTimer = fnOr(field(opts, "setTimer"), setTimeout);
  const clearTimer = fnOr(field(opts, "clearTimer"), clearTimeout);
  const nowFn = fnOr(field(opts, "now"), Date.now);
  const safeNow = () => { try { const t = nowFn(); return Number.isFinite(t) ? t : Date.now(); } catch { return Date.now(); } };
  const options = field(context, "options");
  let ids = null;
  try {
    if (Array.isArray(options) && options.length >= 1 && options.length <= MAX_OPTIONS
      && options.every((id) => typeof id === "string" && OPTION_ID.test(id)) && new Set(options).size === options.length) ids = [...options];
  } catch { ids = null; }
  if (!ids || !isRecord(context)) return Promise.resolve(null);
  const body = field(doc, "body");
  if (!body || typeof field(body, "appendChild") !== "function"
    || typeof field(doc, "createElement") !== "function"
    || typeof field(doc, "addEventListener") !== "function"
    || typeof field(doc, "removeEventListener") !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    let host = null;
    let timer = null;
    let settled = false;
    const shownAt = safeNow();
    const done = (choice) => {
      if (settled) return;
      settled = true;
      const answer = ids.includes(choice) ? choice : null;
      try { clearTimer(timer); } catch { /* a corrupt timer must not swallow the answer */ }
      try { doc.removeEventListener("keydown", onKey, true); } catch { /* ditto */ }
      try { host?.remove(); } catch { /* ditto */ }
      try { pace.ignored = nextIgnored(field(pace, "ignored"), answer != null); } catch { /* a frozen pace keeps its count */ }
      resolve(answer);
    };
    const start = () => {
      try { clearTimer(timer); } catch { /* clearing is best-effort; only a timer that cannot start is fatal */ }
      try {
        host.classList.remove("paused", "running");
        void host.offsetWidth; // restart the CSS countdown
        host.classList.add("running");
        timer = setTimer(() => done(null), ms);
      } catch { done(null); } // no countdown, no bubble: never hang the game waiting
    };
    const hold = () => {
      try { clearTimer(timer); } catch { /* best-effort */ }
      try {
        host.classList.remove("running");
        host.classList.add("paused");
      } catch { /* pausing is best-effort */ }
    };
    const onKey = (event) => {
      try {
        if (field(event, "ctrlKey") || field(event, "metaKey") || field(event, "altKey") || TYPING.has(field(field(event, "target"), "tagName"))) return;
        const key = field(event, "key");
        const id = typeof key === "string" ? ids[KEYS.indexOf(key)] : undefined;
        if (id) done(id);
      } catch { /* a corrupt event is not an answer */ }
    };
    let ms;
    try {
      host = doc.createElement("div");
      if (!isRecord(host) || typeof field(field(host, "classList"), "add") !== "function"
        || typeof field(field(host, "classList"), "remove") !== "function"
        || typeof field(field(host, "style"), "setProperty") !== "function"
        || typeof field(host, "addEventListener") !== "function"
        || typeof field(host, "remove") !== "function"
        || typeof field(host, "contains") !== "function") { resolve(null); return; }
      host.className = "reborn-bubble-host";
      host.innerHTML = agencyBubbleHtml({ lang, context });
      ms = bubbleWindow(field(pace, "ignored"));
      host.style.setProperty("--bubble-ms", `${ms}ms`);
      host.addEventListener("click", (event) => {
        try {
          const target = field(event, "target");
          const button = typeof field(target, "closest") === "function" ? target.closest("[data-option]") : null;
          const option = field(field(button, "dataset"), "option");
          if (ids.includes(option) && safeNow() - shownAt >= BUBBLE_CLICK_GUARD_MS) done(option);
        } catch { /* a corrupt click is not an answer */ }
      });
      host.addEventListener("pointerenter", hold);
      host.addEventListener("focusin", hold);
      host.addEventListener("pointerleave", () => { try { if (!host.contains(field(doc, "activeElement"))) start(); } catch { /* best-effort */ } });
      host.addEventListener("focusout", (event) => { try { if (!host.contains(field(event, "relatedTarget"))) start(); } catch { /* best-effort */ } });
      doc.addEventListener("keydown", onKey, true);
      body.appendChild(host);
    } catch {
      try { host?.remove(); } catch { /* nothing mounted */ }
      resolve(null);
      return;
    }
    start();
  });
}
