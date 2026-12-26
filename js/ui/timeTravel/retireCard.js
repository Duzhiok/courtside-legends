/**
 * B7: the "hang up the whistle?" card. A quiet, always-available exit rather than a decision that
 * interrupts you: it only appears when retiring is actually allowed (between jobs, or in a job
 * before the first game with a clear desk), and retiring is irreversible, so it asks first.
 */
import { retireCoach, retirementBlocker, previewLegacy } from "../../modes/retirement.js";
import { confirmAction } from "../confirmModal.js";
import { $ } from "./dom.js";
import { legacyTierLabel, retirePreviewHtml } from "./legacy.js";
import { TL } from "../../i18n.js";

// B427 corrupt-input guards: corrupt deps/DOM/root degrade to an inert, hidden
// card -- never a throw (missing document/elements, throwing lang/getters) and
// never a fabricated retirement (a missing commit/currentRootState refuses in
// the existing error shape instead of claiming success unsaved).
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const field = (obj, key) => { try { return obj[key]; } catch { return undefined; } };
const fnOf = (deps, key) => { const v = isRecord(deps) ? field(deps, key) : undefined; return typeof v === "function" ? v : null; };
const query = (selector) => { try { return $(selector) ?? null; } catch { return null; } };
const setProp = (el, key, value) => { try { if (isRecord(el) || (el && typeof el === "object")) el[key] = value; } catch { /* element gone */ } };

export function createRetireCard(deps) {
  const langFn = fnOf(deps, "lang");
  const setStatusFn = fnOf(deps, "setStatus");
  const commitFn = fnOf(deps, "commit");
  const currentRootStateFn = fnOf(deps, "currentRootState");
  const renderScreenFn = fnOf(deps, "renderScreen");
  const lang = () => { try { return langFn?.() === "en" ? "en" : "zh"; } catch { return "zh"; } };
  const setStatus = (msg, isError) => { try { setStatusFn?.(msg, isError); } catch { /* status sink gone */ } };
  const renderScreen = () => { try { renderScreenFn?.(); } catch { /* screen gone */ } };

  function render(root) {
    const card = query("#tt-retire");
    if (!card) return;
    let open = false;
    let legacy = null;
    try {
      open = retirementBlocker(root) === null;
      if (open) legacy = previewLegacy(root);
    } catch {
      open = false;
    }
    if (open && !isRecord(legacy)) open = false;
    setProp(card, "hidden", !open);
    if (!open) return;
    const l = lang();
    setProp(query("#tt-retire-note"), "textContent", TL(
      l,
      "不想再回到场边了？随时可以挂靴。这是最终决定：生涯会按全部执教经历封存，不能反悔。",
      "Done with the sideline? You can hang up the whistle any time. It's final: your career is sealed as it stands, with no coming back.",
    ));
    try {
      setProp(query("#tt-retire-preview"), "innerHTML", retirePreviewHtml(legacy, l));
    } catch {
      setProp(card, "hidden", true);
    }
  }

  async function retire() {
    try {
      if (!commitFn || !currentRootStateFn) throw new Error("retire unavailable");
      const l = lang();
      const legacy = previewLegacy(currentRootStateFn());
      if (!isRecord(legacy) || typeof field(legacy, "tier") !== "string" || !Number.isFinite(field(legacy, "score"))) {
        throw new Error("retire unavailable");
      }
      if (!(await confirmAction(
        TL(
          l,
          `挂靴退休后生涯就此封存，评级为「${legacyTierLabel(legacy.tier, l)}」（评分 ${legacy.score}），不能撤销。确定吗？`,
          `Retiring seals your career as "${legacyTierLabel(legacy.tier, l)}" (score ${legacy.score}). It can't be undone. Sure?`,
        ),
        { title: TL(l, "挂靴退休？", "Hang up the whistle?"), acceptLabel: TL(l, "确认退休", "Retire") },
      ))) return;
      const root = retireCoach(currentRootStateFn(), "voluntary");
      commitFn(root, TL(l, "存档写入失败，尚未退休", "Save failed — you haven't retired yet"), { full: false });
      setStatus({ zh: "你挂靴了。这一生的执教，都记在下面了。", en: "You hung up the whistle. A whole career, written up below." });
      renderScreen();
      try { globalThis.window?.scrollTo?.({ top: 0, behavior: "smooth" }); } catch { /* no window */ }
    } catch (error) {
      const message = error && (typeof error === "object" || typeof error === "function") ? field(error, "message") : undefined;
      const usable = typeof message === "string" && message !== "" && message !== "retire unavailable"
        ? message
        : isRecord(message) && typeof field(message, "zh") === "string" && typeof field(message, "en") === "string" ? message : null;
      setStatus(usable || { zh: "现在还不能退休", en: "You can't retire right now" }, true);
      renderScreen();
    }
  }

  function wire() {
    const btn = query("#btn-retire");
    const add = btn && field(btn, "addEventListener");
    if (typeof add !== "function") return;
    try { add.call(btn, "click", retire); } catch { /* element gone */ }
  }

  return { render, wire };
}
