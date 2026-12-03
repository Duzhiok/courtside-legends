/**
 * Player Reborn PR4 — the takeover moment (ADR-005 §3, prep doc).
 *
 * When the season driver reaches the 4th quarter / OT, last 2:00, margin
 * ≤ 5, you on court with the ball, it asks the player: drive, pull up, or
 * pass. The choice goes through the M2b decision interface — a
 * ClutchController issues the attempt id and validates the pick (shooter on
 * court, hint in {"three", "attack"}), and the driver submits it via
 * submitDecision; the outcome is read back from sim.clutchLog (the same
 * object the coach event's meta.clutchOutcome carries). This module never
 * rolls dice and never shows a win probability — there is no calibrated one
 * to show, and the choice is yours to feel, not to optimize.
 */
import { createClutchController } from "../../engine/clutchController.js";
import { esc } from "../../core/html.js";
import { identityOf } from "../../career/careerIdentity.js";
import { requireCapability } from "../../career/careerGuards.js";
import { mountScreen } from "../screenShell.js";
import { agencyDialogHtml, participationBarHtml } from "./agencyView.js";
import { showAskBubble } from "./bubble.js";
import { CHOICE_IDS } from "../../reborn/season.js";

/** The three takeover options. `pass` declines the moment (no decision). */
export const TAKEOVER_OPTIONS = Object.freeze([
  {
    id: "drive",
    actionHint: "attack",
    zh: "突破上篮",
    en: "Drive to the rim",
    descZh: "自己持球杀向篮下",
    descEn: "Take it to the rim yourself",
  },
  {
    id: "pullup",
    actionHint: "three",
    zh: "急停跳投",
    en: "Pull-up jumper",
    descZh: "在外线急停出手",
    descEn: "Pull up for the jumper",
  },
  {
    id: "pass",
    actionHint: null,
    zh: "传给队友",
    en: "Pass to a teammate",
    descZh: "把球交给队友，让进攻流动",
    descEn: "Let the offense flow through a teammate",
  },
]);

export function takeoverOption(id) {
  const option = TAKEOVER_OPTIONS.find((o) => o.id === id);
  if (!option) throw new TypeError(`takeover option is invalid: ${id}`);
  return option;
}

/**
 * Map a chosen option to the decision the driver submits. `pass` (and any
 * falsy choice) declines the moment — returns null, no decision is armed.
 */
export function takeoverDecisionFor(optionId) {
  if (!optionId) return null;
  const option = takeoverOption(optionId);
  if (!option.actionHint) return null;
  return { actionHint: option.actionHint };
}

/**
 * Ask the player what to do with the ball. The ClutchController issues the
 * attempt id and validates the pick; the caller (the season driver) submits
 * the returned decision — the attempt id travels with it so the sim honors
 * exactly this pick. Returns null when the moment is declined or the pick
 * cannot be validated.
 *
 * R7: the takeover moment is the Player career's own play — a coach or GM
 * root reaching this entry is refused with CareerPermissionError, not
 * silently skipped. `root` is the long-career root save (optional; a
 * missing root reads as the Classic GM + Coach, which holds everything).
 */
export async function askTakeover({ sim, playerId, onAsk, root, context = null } = {}) {
  // Reborn has no leagueCareer object, so the guard reads a bare
  // { role } — careerRole accepts that (see careerGuards.js).
  requireCapability({ role: identityOf(root) }, "takeover", root);
  const controller = createClutchController({ sim });
  const opened = controller.openDecision();
  if (!opened.ok) return null;
  const choice = await onAsk({ sim, playerId, options: TAKEOVER_OPTIONS, context });
  // Player Agency: the coach's call and patience are choices the driver plays through the offense (season.js).
  if (context && CHOICE_IDS.includes(choice)) return { choiceId: choice };
  const decision = takeoverDecisionFor(choice);
  if (!decision) return null;
  const selected = controller.select(playerId, decision.actionHint);
  if (!selected.ok) return null;
  return { ...controller.selection, attemptId: controller.attemptId, ...(context ? { choiceId: choice } : {}) };
}

/** The season driver's onTakeover hook. `onAsk` is the view's dialog. `root` is the long-career root save, passed through so the takeover guard (R7) reads the save's identity. */
export function createTakeoverHook({ onAsk, root, getLang = () => "zh", getMode = null, onMode = null } = {}) {
  const ask = onAsk || ((args) => showTakeoverDialog({ ...args, lang: getLang() }));
  const pace = { ignored: 0 }; // this game's L1 bubbles that nobody answered, in a row
  // The involvement switch rides along with every dialog so it can be changed mid-match.
  return ({ sim, playerId, context }) => askTakeover({ sim, playerId, onAsk: (args) => ask({ ...args, mode: getMode ? getMode() : null, onMode, pace }), root, context });
}

/** The Star Surge question (experimental): the meter is full. Two choices, in the dialog's own markup so the 1 / 2 keys and the click handling are shared. */
/** AS7: what a hot stretch of a non-scoring kind is for, in the dialog (a scorer's is the Star Surge text below, as it always was). null for a scorer. */
function kindDialog(context, zh) {
  const f = context.fatigueCost;
  const n = context.possessions;
  if (context.takeover === "perimeter") {
    return {
      title: zh ? "外线防守爆发已就绪" : "Perimeter Defense Surge is ready",
      label: zh ? "全力扑防" : "Lock down the ball",
      desc: zh ? `接下来 ${n} 个对手回合，你都顶住持球人，抢断明显更容易；代价：每回合 +${f} 疲劳` : `For the next ${n} opposing possessions you pick up the ball handler and steals come far easier; the price: +${f} fatigue a possession`,
    };
  }
  if (context.takeover === "playmaking") {
    return {
      title: zh ? "组织爆发已就绪" : "Playmaking Surge is ready",
      label: zh ? "掌控进攻" : "Run the offence",
      desc: zh ? `接下来 ${n} 个我方回合，球都经过你再分给队友，你自己不出手；队友拿到的出手好不好，看你的传球视野——视野好才赚；代价：每回合 +${f} 疲劳` : `For the next ${n} of your possessions the ball runs through you to a teammate and you take no shot; how good the look is depends on your passing eye, so only a real passer gains; the price: +${f} fatigue a possession`,
    };
  }
  if (context.takeover === "glass") {
    return {
      title: zh ? "篮板爆发已就绪" : "Glass Surge is ready",
      label: zh ? "统治篮板" : "Own the glass",
      desc: zh ? `接下来 ${n} 个回合，进攻端拼抢二次机会、防守端卡位挡人，球队更容易拿下篮板；代价：每回合 +${f} 疲劳` : `For the next ${n} possessions you crash on offence and box out on defence, so your team wins more of the boards; the price: +${f} fatigue a possession`,
    };
  }
  return null;
}

export function surgeDialogHtml({ context, lang = "zh" }) {
  const zh = lang !== "en";
  const q = context.quarter <= 4 ? `Q${context.quarter}` : `OT${context.quarter - 4}`;
  const mmss = `${Math.floor(context.clock / 60)}:${String(context.clock % 60).padStart(2, "0")}`;
  const lead = context.margin === 0 ? (zh ? "平分" : "tied") : `${context.margin > 0 ? "+" : ""}${context.margin}`;
  const rows = [
    { id: "surge", label: zh ? "接管比赛" : "Take over", desc: zh ? `接下来 ${context.possessions} 个回合球都在你手里，你的出手稍微更容易进；代价：每回合 +${context.fatigueCost} 疲劳，队友会少碰球` : `For the next ${context.possessions} possessions the ball is yours and your shots get a little easier. The price: +${context.fatigueCost} fatigue each, and your teammates touch it less` },
    { id: "hold", label: zh ? "再等等" : "Not yet", desc: zh ? "能量槽保持充满，几个回合后再问你" : "The meter stays full; you are asked again in a few possessions" },
  ];
  const kd = kindDialog(context, zh);
  if (kd) rows[0] = { ...rows[0], label: kd.label, desc: kd.desc };
  const buttons = rows.map((o, i) => `<button type="button" class="reborn-takeover-option" data-option="${o.id}" data-key="${i + 1}"><span class="reborn-takeover-key">${i + 1}</span> <span class="reborn-takeover-label">${o.label}</span> <span class="reborn-takeover-desc">${o.desc}</span></button>`).join("");
  return `<div class="reborn-takeover-dialog reborn-surge" role="dialog" aria-modal="true" aria-label="${kd ? kd.title : zh ? "球星爆发" : "Star Surge"}">`
    + `<h2>${kd ? kd.title : zh ? "球星爆发已就绪" : "Star Surge is ready"}</h2>`
    + `<p class="reborn-takeover-situation">${q} ${mmss} · ${lead} · ${zh ? "体能消耗" : "fatigue"} ${context.fatigue}</p>`
    + `<div class="reborn-takeover-options">${buttons}</div>`
    + `<p class="reborn-takeover-hint">${zh ? "按 1 / 2 选择" : "Press 1 / 2 to choose"}</p></div>`;
}

/** The season driver's onSurge hook: the same dialog shell as the takeover, answering "surge" or "hold" (a dismissed dialog is "not yet"). */
export function createSurgeHook({ onAsk, getLang = () => "zh" } = {}) {
  const ask = onAsk || ((args) => showTakeoverDialog({ ...args, lang: getLang() }));
  return ({ sim, playerId, context }) => ask({ sim, playerId, context });
}

/** Pure HTML for the takeover dialog (no percentages, no win probability). */
export function takeoverDialogHtml({ sim, playerId, lang = "zh", context = null, mode = null } = {}) {
  const zh = lang !== "en";
  if (context?.kind === "surge") return surgeDialogHtml({ context, lang });
  if (context) return agencyDialogHtml({ sim, playerId, lang, context, mode, compact: context.tier === "L2" });
  const player = sim?.you?.()?.onCourt?.find((p) => p.id === playerId)
    || sim?.you?.()?.roster?.find((p) => p.id === playerId);
  const name = player?.name || "";
  const youSide = sim?.youSide || "home";
  const oppSide = youSide === "home" ? "away" : "home";
  const score = sim?.score || { home: 0, away: 0 };
  const clock = Number(sim?.clock) || 0;
  const mmss = `${Math.floor(clock / 60)}:${String(Math.floor(clock % 60)).padStart(2, "0")}`;
  const quarter = Number(sim?.quarter) || 4;
  const qLabel = quarter <= 4 ? `Q${quarter}` : `OT${quarter - 4}`;
  const buttons = TAKEOVER_OPTIONS.map((o, i) => {
    const label = zh ? o.zh : o.en;
    const desc = zh ? o.descZh : o.descEn;
    return `<button type="button" class="reborn-takeover-option" data-option="${o.id}" data-key="${i + 1}">`
      + `<span class="reborn-takeover-key">${i + 1}</span> `
      + `<span class="reborn-takeover-label">${label}</span> `
      + `<span class="reborn-takeover-desc">${desc}</span></button>`;
  }).join("");
  return `<div class="reborn-takeover-dialog" role="dialog" aria-modal="true" aria-label="${zh ? "关键回合" : "Takeover moment"}">`
    + `<h2>${zh ? "关键时刻，球在你手里" : "Takeover moment — the ball is yours"}</h2>`
    + `<p class="reborn-takeover-situation">${qLabel} ${mmss} · ${score[youSide]} – ${score[oppSide]}${name ? ` · ${esc(name)}` : ""}</p>`
    + `<div class="reborn-takeover-options">${buttons}</div>`
    + `<p class="reborn-takeover-hint">${zh ? "按 1 / 2 / 3 选择" : "Press 1 / 2 / 3 to choose"}</p>`
    + `</div>`;
}

/**
 * Default dialog: mounts the takeover question on the Shell's modal variant
 * (overlay host: the shell owns the full-viewport element, the opener-focus
 * restore and the Esc=dismiss claim) and resolves with the chosen option id
 * (or null on dismiss). Keys 1/2/3 choose; a click on the shell itself — the
 * backdrop outside the dialog — dismisses. Requires a DOM.
 */
export function showTakeoverDialog({ sim, playerId, lang = "zh", context = null, mode = null, onMode = null, pace = undefined } = {}) {
  if (typeof document === "undefined") {
    return Promise.resolve(null);
  }
  // PA3 levels: L1 is a bubble (never the full-viewport shell), L2 a compact panel, L3 (and every classic ask) the full dialog.
  if (context?.tier === "L1") return showAskBubble({ context, lang, pace });
  return new Promise((resolve) => {
    let settled = false;
    const shell = mountScreen({
      id: "takeover",
      variant: "modal",
      host: "overlay",
      onDismiss: () => done(null),
      doc: document,
    });
    const done = (choice) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("keydown", onKey, true);
      shell.destroy();
      resolve(choice);
    };
    const onKey = (event) => {
      const ids = context ? context.options : TAKEOVER_OPTIONS.map((o) => o.id);
      const index = ["1", "2", "3", "4", "5", "6", "7", "8"].indexOf(event.key);
      if (index >= 0 && ids[index]) done(ids[index]);
    };
    shell.el.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-mode]");
      if (chip) {
        // Changing how involved you are does not answer the question: keep the dialog open.
        onMode?.(chip.dataset.mode);
        shell.body.querySelector(".reborn-mode")?.replaceWith(Object.assign(document.createElement("div"), { innerHTML: participationBarHtml(chip.dataset.mode, lang) }).firstElementChild);
        return;
      }
      const button = event.target.closest("[data-option]");
      if (button) done(button.dataset.option);
      else if (event.target === shell.el || event.target === shell.body) done(null);
    });
    document.addEventListener("keydown", onKey, true);
    if (context?.tier) shell.el.dataset.tier = context.tier; // L2 docks to the bottom, L3 centres; both scroll when taller than the screen (css/reborn.css)
    // Set the body before opening: the shell focuses the first option on activation.
    shell.body.innerHTML = takeoverDialogHtml({ sim, playerId, lang, context, mode });
    shell.open();
  });
}

/** Render a settled takeover outcome for the card (what happened, no odds). */
export function describeTakeoverOutcome(outcome, lang = "zh") {
  if (!outcome) return null;
  const zh = lang !== "en";
  if (outcome.attempted) {
    const zone = outcome.zone === "three" ? (zh ? "三分" : "three") : (zh ? "两分" : "two");
    const verb = outcome.made ? (zh ? "打进" : "made") : (zh ? "没进" : "missed");
    return zh
      ? `关键回合：${zone}${verb}（${outcome.points || 0} 分）`
      : `Takeover: ${verb} the ${zone} (${outcome.points || 0} pts)`;
  }
  const reasons = {
    turnover: zh ? "关键回合：失误了" : "Takeover: turnover",
    foul: zh ? "关键回合：被犯规，进攻中断" : "Takeover: fouled, possession stopped",
    doubled: zh ? "关键回合：被包夹，球没到手" : "Takeover: doubled, never got the ball",
    kicked_out: zh ? "关键回合：球被传了出去" : "Takeover: kicked out",
    not_handed_off: zh ? "关键回合：球没交到手里" : "Takeover: never got the ball",
    not_on_court: zh ? "关键回合：你不在场上" : "Takeover: you were not on court",
    no_possession: zh ? "关键回合：没有进攻机会" : "Takeover: no possession",
  };
  return reasons[outcome.reason] || (zh ? "关键回合：没有出手" : "Takeover: no shot");
}
