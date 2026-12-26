// Task E: the live game's signature-move row (inside the tactical takeover panel). Pure HTML from `createLiveSkills().status()`, no engine call:
// every button is one of three states - ready / pending (waiting for our possession) / spent (the game's budget is gone) - and says so in words.
import { esc } from "../core/html.js";
import { SKILL_PACKS } from "../data/skills.js";
import { skillNameL } from "../i18n.js";
import { SIGNATURE_BUDGET } from "../reborn/signature.js";

const T = (zh, en, lang) => (lang === "en" ? en : zh);

// B409: corrupt status/result/owner/move values degrade to the existing empty
// rendering -- never a throw, never a coerced budget/name/state, and prototype
// keys ("constructor" -> the Object constructor's name) fabricate no move.
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const readField = (obj, key) => {
  try { return obj?.[key]; } catch { return undefined; }
};
const isId = (value) => typeof value === "string" && value.length > 0;
// A real pack id, an unknown string id (raw fallback), or a prototype-chain key
// masquerading as one ("constructor" in SKILL_PACKS but not an own key).
const packOf = (id) => (isId(id) && Object.hasOwn(SKILL_PACKS, id) ? SKILL_PACKS[id] : undefined);
const isPrototypeKey = (id) => isId(id) && id in SKILL_PACKS && !Object.hasOwn(SKILL_PACKS, id);
const moveName = (id, lang) => {
  const name = readField(packOf(id), "name");
  return skillNameL(typeof name === "string" && name ? name : id, lang);
};

/** One line a result tells in the feed: what happened to the move he was asked to run. */
export function resultLine(result, lang = "zh") {
  if (!isRecord(result)) return "";
  const id = readField(result, "id");
  if (!isId(id) || isPrototypeKey(id)) return "";
  const name = moveName(id, lang);
  if (readField(result, "cancelled") === true) {
    const reasons = { subbed_out: T("他被换下了场", "he went to the bench", lang), period_ended: T("本节结束", "the period ended", lang), game_over: T("比赛结束", "the game ended", lang), cancelled: T("已取消", "cancelled", lang) };
    const reason = readField(result, "reason");
    const why = typeof reason === "string" && Object.hasOwn(reasons, reason) ? reasons[reason] : "";
    return T(`「${name}」没有发动：${why}，不扣次数`, `"${name}" did not run: ${why}, no use spent`, lang);
  }
  if (readField(result, "fired") === true) {
    const auto = readField(result, "auto") === true;
    return T(`发动「${name}」（${auto ? "自动代点" : "你的指令"}）`, `Ran "${name}" (${auto ? "autopilot" : "your call"})`, lang);
  }
  return T(`「${name}」没轮上：球先传走/先失误，不扣次数`, `"${name}" never got off: the ball moved on or a turnover came first, no use spent`, lang);
}

/** The panel's inner HTML for the current status; "" when nobody on the floor owns a signature move (the whole row stays hidden). */
export function liveSkillsHtml(status, lang = "zh") {
  if (!isRecord(status)) return "";
  const owners = readField(status, "owners");
  if (!Array.isArray(owners)) return "";
  const pendingRaw = readField(status, "pending");
  const pending = isRecord(pendingRaw) && isId(readField(pendingRaw, "playerId")) && isId(readField(pendingRaw, "id"))
    ? { playerId: pendingRaw.playerId, id: pendingRaw.id }
    : null;
  if (!owners.length && !pending) return "";
  const left = readField(status, "left");
  if (!Number.isInteger(left) || left < 0 || left > SIGNATURE_BUDGET) return "";
  const buttons = [];
  for (let i = 0; i < owners.length; i += 1) {
    let entry;
    try { entry = owners[i]; } catch { continue; }
    if (!isRecord(entry)) continue;
    const playerId = readField(entry, "playerId");
    const moves = readField(entry, "moves");
    if (!isId(playerId) || !Array.isArray(moves)) continue;
    const name = readField(entry, "name");
    const nameEn = readField(entry, "nameEn");
    const who = lang === "en"
      ? (typeof nameEn === "string" && nameEn ? nameEn : typeof name === "string" ? name : "")
      : (typeof name === "string" && name ? name : typeof nameEn === "string" ? nameEn : "");
    for (let j = 0; j < moves.length; j += 1) {
      let id;
      try { id = moves[j]; } catch { continue; }
      if (!packOf(id)) continue;
      const isPending = pending?.playerId === playerId && pending.id === id;
      const state = isPending ? "pending" : left <= 0 ? "spent" : pending ? "wait" : "ready";
      const label = T({ pending: "等待我方进攻", spent: "本场已用完", wait: "已有一个在等待", ready: "发动" }[state], { pending: "waiting for our ball", spent: "none left", wait: "one is already waiting", ready: "run it" }[state], lang);
      buttons.push(`<button type="button" class="btn small live-skill" data-live-skill-player="${esc(playerId)}" data-live-skill-id="${esc(id)}" data-state="${state}" aria-pressed="${isPending}" ${state === "ready" ? "" : "disabled"}>${esc(who)} · ${esc(moveName(id, lang))}<span class="tiny"> — ${esc(label)}</span></button>`);
    }
  }
  if (!buttons.length && !pending) return "";
  const budget = T(`本场还剩 ${left}/${SIGNATURE_BUDGET} 次`, `${left}/${SIGNATURE_BUDGET} uses left this game`, lang);
  return `${buttons.join("")}<span class="tiny live-skill-budget" data-live-skill-budget="${left}">${budget}</span>`;
}
