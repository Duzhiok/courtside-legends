/**
 * The opening decision -- how to use what you know about the future -- including D's draft prophecy:
 * "share a draft sleeper" only lands once you have put a real name on it. Split out of screen.js
 * the same way the poach / finance / retire cards are.
 */
import { pledgeProphecy, prophecyBoard } from "../../career/draftProphecy.js";
import { futureKnowledgeEffects, resolveFutureKnowledgeChoice } from "../../modes/timeTravelCareer.js";
import { queueStoryEvent } from "../../story/eventEngine.js";
import { $ } from "./dom.js";
import { choiceDeckHtml, confirmBarHtml, mountDeck } from "./choices.js";
import { INTRO_CHOICES } from "./copy.js";
import { createProphecyPicker } from "./prophecyCard.js";
import { TL } from "../../i18n.js";

// Corrupt-input guards (B439): only real records/strings/functions count, a missing DOM
// piece drops just the render, and a throwing getter/callback never escapes. Valid input
// behaves byte-identically; corrupt input falls back to the existing hidden/no-op shape
// and never fabricates a decision.
const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const field = (o, k) => { try { return o?.[k]; } catch { return undefined; } };
const fn = (v, fallback) => (typeof v === "function" ? v : fallback);
const call = (f, ...args) => { try { return f(...args); } catch { return undefined; } };
const el = (selector) => { try { const node = $(selector); return node && typeof node === "object" ? node : null; } catch { return null; } };

/** @param {{ state, lang, setStatus, commit, currentRootState, renderScreen, focusDecision }} deps */
export function createIntroCard(input) {
  const deps = record(input) || {};
  const state = field(deps, "state");
  const langRaw = fn(field(deps, "lang"), () => "zh");
  const lang = () => { const l = call(langRaw); return typeof l === "string" ? l : "zh"; };
  const setStatus = fn(field(deps, "setStatus"), () => {});
  const commit = fn(field(deps, "commit"), () => {});
  const currentRootState = fn(field(deps, "currentRootState"), () => null);
  const renderScreen = fn(field(deps, "renderScreen"), () => {});
  const focusDecision = fn(field(deps, "focusDecision"), () => {});
  const pending = () => field(record(field(record(state) || {}, "story")) || {}, "pendingDecision");
  const SLEEPER = "share-draft-sleeper";
  const introDeck = () => el("#time-travel-decision-choices");
  const introConfirm = () => el("#time-travel-decision > .tt-confirm-slot");
  const prophecyPicker = createProphecyPicker({
    lang,
    scope: el("#tt-prophecy-pick"),
    onPledge: (bref) => resolveIntro(SLEEPER, bref),
    onBack: () => renderIntro(),
  });
  const pickerOpen = () => call(() => prophecyPicker.isOpen()) === true;
  const pickerClose = () => call(() => prophecyPicker.close());

  /** D: naming the sleeper -- the choice only lands once you have put a name on it. */
  function openProphecyPicker(board) {
    const deck = introDeck(), confirm = introConfirm();
    if (deck) deck.hidden = true;
    if (confirm) confirm.hidden = true;
    call(() => prophecyPicker.open(board));
  }

  function renderIntro() {
    const l = lang();
    const card = el("#time-travel-decision");
    if (!card) return;
    card.hidden = pending() !== "future-knowledge-intro";
    if (card.hidden) return pickerClose();
    const rawBoard = call(() => prophecyBoard(call(currentRootState)));
    const board = Array.isArray(rawBoard) ? rawBoard : [];
    if (pickerOpen() && board.length) return openProphecyPicker(board); // e.g. a language switch
    pickerClose();
    const deck = introDeck(), confirm = introConfirm();
    if (!deck || !confirm) return;
    deck.hidden = false;
    confirm.hidden = false;
    deck.innerHTML = choiceDeckHtml(INTRO_CHOICES.map((choice) => ({
      id: choice.id,
      label: TL(l, ...choice.label),
      description: TL(l, ...choice.description) + (choice.id === SLEEPER
        ? " " + (board.length
          ? TL(l, "（接下来要你说出一个名字。）", "(Next you'll have to name him.)")
          : TL(l, "（这几届里找不到拿得准的遗珠，只按上面的数值生效。）", "(No sleeper in these classes you could vouch for: only the numbers below apply.)"))
        : ""),
      effects: futureKnowledgeEffects(choice.id),
    })), { attr: "data-story-choice", lang: l });
    confirm.innerHTML = confirmBarHtml(l);
    mountDeck(card, {
      idOf: (node) => field(field(record(node) || {}, "dataset") || {}, "storyChoice"),
      labelOf: (node) => { const strong = call(() => node.querySelector("strong")); return typeof strong?.textContent === "string" ? strong.textContent : ""; },
      confirmText: (label) => TL(l, `就这么定：「${label}」。这个决定无法撤回。`, `Lock in "${label}". This can't be undone.`),
      onConfirm: (choiceId) => (choiceId === SLEEPER && board.length ? openProphecyPicker(board) : resolveIntro(choiceId)),
    });
  }

  function resolveIntro(choiceId, prophecyBref = null) {
    if (pending() !== "future-knowledge-intro") return;
    try {
      if (typeof choiceId !== "string" || !choiceId) throw new RangeError("unknown future knowledge choice");
      if (prophecyBref !== null && (typeof prophecyBref !== "string" || !prophecyBref)) throw new TypeError("a prophecy needs a real name");
      const chosen = resolveFutureKnowledgeChoice(call(currentRootState), choiceId);
      const resolved = prophecyBref ? pledgeProphecy(chosen, prophecyBref) : chosen;
      const root = queueStoryEvent(resolved, "first-year-owner-test", { year: field(record(field(record(resolved) || {}, "leagueCareer")) || {}, "season")?.year });
      commit(root, TL(lang(), "存档写入失败，这次决定尚未生效", "Save failed — the decision did not take effect"));
      setStatus({ zh: "决定已保存。资源与时间线已更新。", en: "Decision saved. Your resources and the timeline have shifted." });
    } catch (error) {
      const message = field(record(error) || {}, "message");
      call(setStatus, typeof message === "string" && message ? message : { zh: "无法处理这个决定", en: "Couldn't process that decision" }, true);
    }
    call(renderScreen);
    call(focusDecision);
  }

  return { render: renderIntro };
}
