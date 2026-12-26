/**
 * Career 2.0 decision 4 — Player Reborn career fragments (碎片).
 *
 * A Reborn-only resource, earned from real game evidence and spent on bounded growth:
 *
 *   reborn.player.fragments = { balance, intensiveWeek, specialWeek, specialSkill, history: [{ gameId, earned, reasons }] }
 *
 * Economy rules (the reason this is NOT `account.fragments`):
 * - account fragments come from recycling cards, and cards come from packs that account gold buys. Letting them
 *   reach a Reborn player would let gold buy competitive power. This ledger lives on the Reborn save, is only
 *   ever credited by `earnFromGame`, and nothing converts between the two.
 * - earning needs evidence from a real game (a standout line against the role's own expectation, a rivalry
 *   meeting won, a matchup duel won); each game pays at most MAX_PER_GAME and pays once (keyed by its gameId).
 * - spending, three things (no skill purchase, no OVR or shooting bonus, no new growth channel):
 *   - intensive training: this week's training XP x INTENSIVE_XP_MULTIPLIER through the existing awardGrowth
 *     (ceilings still apply), once per week, only on top of a focus already chosen;
 *   - specialisation: for one week, the training levels go into the attributes of a skill the player ALREADY
 *     has (its awakening family, SPECIALTY_ATTRIBUTES) instead of the focus's. It only steers where the growth
 *     lands: the season's level cap and every attribute ceiling are unchanged, so it can't add power;
 *   - the legacy jersey: the player's own season jersey for the collection (cosmetic, a story jersey that the
 *     gold shop never sells), one per season, once his identity is known (the name is printed on it);
 *   - career honours (js/collectibles/legacyCosmetics.js): titles that need the real evidence first (an awakened
 *     skill, a rivalry, a title) and a portrait frame; cosmetic, never sold for gold, once per run each.
 * - the per-week fields are cleared at season rollover (seasonResetFragments), the balance carries over.
 *
 * Numbers are provisional (balance them with fixed-seed seasons, as the epiphany ones). Pure functions: inputs
 * are never mutated.
 */
import { expectedGameScore } from "./trust.js";
import { identityCard } from "./identity.js";
import { EPIPHANY_RULES } from "../data/epiphany.js";
import { SKILL_PACKS } from "../data/skills.js";
import { legacyTemplate } from "../collectibles/jerseyCatalog.js";
import { jerseyState } from "../collectibles/jerseyExchange.js";
import { runUnlockIds, unlockById } from "../collectibles/legacyCosmetics.js";
import { awakenedSkillIds } from "../career/player/signatureAwakening.js";
import { rivalryLedger } from "./rivalry.js";
import { championships } from "./honors.js";

export const STANDOUT_MARGIN = 3; // Game Score above what the role is expected to produce (the bar for a game that names no Build: old calls, old tests)
/**
 * B233 final R1 calibration (skill-tree-design §20): only the shooter and scorer bars were eased.
 * This table judges fragment payouts, never trust, tactical status or minutes.
 */
export const STANDOUT_MARGIN_BY_BUILD = Object.freeze({ scorer: 4.8, allround: 3.5, rebounder: 3.5, defender: 0.5, organizer: 0.5, shooter: 3 });
// hasOwn, not `??`: "__proto__" or "constructor" are not nullish on a plain object and would turn the bar into NaN (no award at all).
export const standoutMargin = (build) => (typeof build === "string" && Object.hasOwn(STANDOUT_MARGIN_BY_BUILD, build) ? STANDOUT_MARGIN_BY_BUILD[build] : STANDOUT_MARGIN);
const MAX_PER_GAME = 2;
export const INTENSIVE_COST = 3;
export const INTENSIVE_XP_MULTIPLIER = 1.5;
export const SPECIALIZE_COST = 2;  // cheaper than intensive: it steers growth, it doesn't add any
export const LEGACY_COST = 10;
const HISTORY = 12; // recent paid games kept: idempotency window + what the card shows

/** The attributes a specialisation trains, per awakening family (js/data/epiphany.js EPIPHANY_RULES). */
const SPECIALTY_ATTRIBUTES = Object.freeze({
  playmaker: Object.freeze(["pass", "iq"]),
  shooter: Object.freeze(["three"]),
  scorer: Object.freeze(["mid", "scoring"]),
  finisher: Object.freeze(["paint", "strength"]),
  rebounder: Object.freeze(["rebound", "strength"]),
  rim: Object.freeze(["block", "defense"]),
  thief: Object.freeze(["steal", "defense"]),
});

// studyWeek/studySkill/studyKind: Skills M3a (js/reborn/study.js) - one skill study a week, cleared at rollover like the others.
// specialAttrs: B234 - the attributes an AIMED specialisation (js/reborn/aim.js) points this week's levels at, fixed when it is bought; null for a plain one (the owned skill's family).
/** At most this many ratings at once: the season's levels are few (4 at the most), spread over more they would not finish any of them. */
export const AIM_MAX_ATTRIBUTES = 3;

// summerBoost: B234 B (js/reborn/summerBoost.js) - this season's summer budget is bought bigger; read by seasonDevelopment BEFORE the rollover clears it.
// upkeep: B234 P1 (js/reborn/upkeep.js) - this summer's maintenance holds more of the body's slide; same life as summerBoost.
const WEEKLY = Object.freeze({ intensiveWeek: null, specialWeek: null, specialSkill: null, specialAttrs: null, studyWeek: null, studySkill: null, studyKind: null, summerBoost: false, upkeep: false });
const EMPTY = Object.freeze({ balance: 0, ...WEEKLY, history: [] });
const intOrNull = (v) => (Number.isInteger(v) && v >= 1 ? v : null);

/**
 * Corrupt-input guards (B389): only plain records, own-key table reads and real typed values count - an array
 * impersonating a save, a prototype key ("__proto__"/"constructor"/"toString"), a coerced string/boolean/Infinity
 * or a throwing getter must never fabricate fragments, a balance, a skill or a result. Each field/entry is
 * isolated, so one bad value falls back to the existing default without poisoning the rest.
 */
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const read = (fn, fallback = undefined) => { try { return fn(); } catch { return fallback; } };
const field = (obj, key) => (isRecord(obj) ? read(() => obj[key]) : undefined);
// Attribute/skill vocabulary is the caller's gate (aim.js; pinned by rebornAim tests 5/8: this low level accepts
// arbitrary strings and cuts a stored aim to three) - only prototype keys, empties and duplicates are refused here.
const PROTO_KEYS = new Set(["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"]);
const validAttrs = (attrs) => Array.isArray(attrs) && attrs.length >= 1 && attrs.length <= AIM_MAX_ATTRIBUTES
  && attrs.every((a) => typeof a === "string" && a && !PROTO_KEYS.has(a)) && new Set(attrs).size === attrs.length;
const ledgerAttrs = (attrs) => (Array.isArray(attrs) && validAttrs(attrs.slice(0, AIM_MAX_ATTRIBUTES)) ? attrs.slice(0, AIM_MAX_ATTRIBUTES) : null);
const knownSkill = (skillId) => typeof skillId === "string" && Object.hasOwn(SKILL_PACKS, skillId);
const REASONS = new Set(["standout", "rivalry-win", "duel-win"]);
/** History entries that can name the game they paid for, typed: a corrupt earned/reasons never displays as paid. */
function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  const out = [];
  for (const h of history) {
    const entry = read(() => {
      if (!isRecord(h) || typeof h.gameId !== "string" || !h.gameId) return null;
      const reasons = Array.isArray(h.reasons) ? h.reasons.filter((r) => REASONS.has(r)) : [];
      return { gameId: h.gameId, earned: Number.isInteger(h.earned) && h.earned > 0 ? h.earned : 0, reasons };
    }, null);
    if (entry) out.push(entry);
  }
  return out.slice(-HISTORY);
}
/** This week's chosen focus week, or null: only a record training with a real week counts. */
const trainingWeek = (reborn) => {
  const training = field(field(reborn, "player"), "training");
  return isRecord(training) ? intOrNull(field(training, "week")) : null;
};
/** Clone for a buy, or refuse with the buy's existing unavailable shape (an uncloneable save is not a crash). */
function cloneForBuy(reborn, unavailable) {
  const next = read(() => structuredClone(reborn), null);
  if (!isRecord(next) || !isRecord(next.player)) throw new Error(unavailable);
  return next;
}

/** The ledger of a Reborn save (an old save without one, or without the newer fields, reads as empty). */
export function fragmentLedger(reborn) {
  const f = field(field(reborn, "player"), "fragments");
  const get = (key) => field(f, key);
  const balance = get("balance");
  const specialSkill = get("specialSkill");
  const studySkill = get("studySkill");
  const studyKind = get("studyKind");
  const specialAttrs = get("specialAttrs");
  return {
    balance: Number.isInteger(balance) && balance > 0 ? balance : 0,
    intensiveWeek: intOrNull(get("intensiveWeek")),
    specialWeek: intOrNull(get("specialWeek")),
    specialSkill: typeof specialSkill === "string" && specialSkill ? specialSkill : null,
    specialAttrs: read(() => ledgerAttrs(specialAttrs), null),
    studyWeek: intOrNull(get("studyWeek")),
    studySkill: typeof studySkill === "string" && studySkill ? studySkill : null,
    studyKind: studyKind === "practice" || studyKind === "learn" || studyKind === "mentor" ? studyKind : null,
    summerBoost: get("summerBoost") === true,
    upkeep: get("upkeep") === true,
    // B255: a damaged history entry (null, a bare value, no gameId) must not brick every later settlement:
    // earnFromGame reads h.gameId on each entry, so one bad entry threw inside playGame and no game could settle.
    // Only entries that can name the game they paid for survive; the balance and the good entries are untouched.
    history: normalizeHistory(get("history")),
  };
}

/**
 * The ledger a new season starts with: balance and history carry over, the per-week purchases don't (week numbers
 * restart, so a week-5 purchase from last season would otherwise count as bought for this season's week 5).
 */
export function seasonResetFragments(reborn) {
  return { ...fragmentLedger(reborn), ...WEEKLY };
}

/** Why this game pays, from its evidence only. */
function fragmentReasons(evidence) {
  const get = (key) => field(evidence, key);
  const min = get("min");
  const gameScore = get("gameScore");
  const role = get("role");
  let reasons = [];
  // Only real finite evidence pays: a coerced "99"/Infinity line is not a standout, a truthy flag is not a win.
  if (Number.isFinite(min) && min > 0 && Number.isFinite(gameScore)
    && gameScore >= expectedGameScore(typeof role === "string" ? role : "bench") + standoutMargin(get("build"))) reasons.push("standout");
  if (get("rivalryWon") === true) reasons.push("rivalry-win");
  if (get("duelWon") === true) reasons.push("duel-win"); // #6 S1: won the matchup itself, whether or not the team won
  if (reasons.length > MAX_PER_GAME) {
    // Q8: a team win and a duel win coexist under the same 2-a-game cap — when
    // all three fire, the two rivalry reasons survive and the standout drops.
    reasons = reasons.filter((r) => r !== "standout").slice(0, MAX_PER_GAME);
  }
  return reasons;
}

/**
 * Credit one finished game. Idempotent: a gameId already in the history pays nothing.
 * @returns { ledger, earned, reasons }
 */
export function earnFromGame(ledger = EMPTY, evidence = {}) {
  const gameId = field(evidence, "gameId");
  const history = normalizeHistory(field(ledger, "history"));
  const balance = field(ledger, "balance");
  const cleanBalance = Number.isInteger(balance) && balance > 0 ? balance : 0;
  // A ledger already in the normalised shape keeps its identity on a no-pay game (a replay changes nothing);
  // a corrupt one is handed back normalised rather than carrying a fabricated balance/history forward.
  const alreadyClean = read(() => isRecord(ledger) && balance === cleanBalance && Array.isArray(ledger.history)
    && ledger.history.length === history.length
    && ledger.history.every((h, i) => h?.gameId === history[i].gameId && h?.earned === history[i].earned
      && Array.isArray(h?.reasons) && h.reasons.length === history[i].reasons.length
      && h.reasons.every((r, j) => r === history[i].reasons[j])), false);
  const clean = alreadyClean ? ledger
    : { ...read(() => (isRecord(ledger) ? { ...ledger } : { ...EMPTY }), { ...EMPTY }), balance: cleanBalance, history };
  if (typeof gameId !== "string" || !gameId || history.some((h) => h.gameId === gameId)) return { ledger: clean, earned: 0, reasons: [] };
  const reasons = fragmentReasons(evidence);
  if (!reasons.length) return { ledger: clean, earned: 0, reasons };
  const nextHistory = [...history, { gameId, earned: reasons.length, reasons }].slice(-HISTORY);
  const base = read(() => ({ ...clean }), { ...EMPTY });
  return { ledger: { ...base, balance: cleanBalance + reasons.length, history: nextHistory }, earned: reasons.length, reasons };
}

/** Why intensive training can't be bought this week (null when it can). */
export function intensiveBlocker(reborn, week) {
  const ledger = fragmentLedger(reborn);
  if (!Number.isInteger(week) || trainingWeek(reborn) !== week) return "no-focus";
  if (ledger.intensiveWeek === week) return "already";
  if (ledger.balance < INTENSIVE_COST) return "short";
  return null;
}

/** Spend INTENSIVE_COST on this week's training. Returns a new reborn state; throws when blocked. */
export function buyIntensive(reborn, week) {
  const blocker = intensiveBlocker(reborn, week);
  if (blocker) throw new Error(`intensive training unavailable: ${blocker}`);
  const ledger = fragmentLedger(reborn);
  const next = cloneForBuy(reborn, "intensive training unavailable: unknown");
  next.player.fragments = { ...ledger, balance: ledger.balance - INTENSIVE_COST, intensiveWeek: week };
  return next;
}

/** The XP multiplier a game of `week` trains with (1 unless intensive training was bought for that week). */
export function intensiveMultiplier(reborn, week) {
  const ledger = fragmentLedger(reborn);
  return Number.isInteger(week) && ledger.intensiveWeek === week && trainingWeek(reborn) === week ? INTENSIVE_XP_MULTIPLIER : 1;
}

// ---- specialisation ----------------------------------------------------------------------------------------------
const familyOf = (skillId) => EPIPHANY_RULES.find((rule) => rule.skills.includes(skillId))?.id || null;

/** The skills this card can specialise: the ones it HAS that belong to an awakening family. [{ skillId, family, attributes }] */
export function specializableSkills(card) {
  const skills = field(card, "skills");
  if (!Array.isArray(skills)) return [];
  const ids = [];
  for (const skillId of skills) {
    const id = read(() => skillId, null);
    if (knownSkill(id) && familyOf(id) && !ids.includes(id)) ids.push(id);
  }
  return ids.map((skillId) => ({ skillId, family: familyOf(skillId), attributes: [...SPECIALTY_ATTRIBUTES[familyOf(skillId)]] }));
}

/** Why `skillId` can't be specialised this week (null when it can). `card` is the player's current card (his skills). */
export function specializeBlocker(reborn, week, card, skillId) {
  const slot = specialSlotBlocker(reborn, week);
  if (slot) return slot;
  if (!specializableSkills(card).some((s) => s.skillId === skillId)) return "not-owned";
  return fragmentLedger(reborn).balance < SPECIALIZE_COST ? "short" : null;
}

/** The part of "can I specialise this week" that does not depend on WHICH skill: a focus must be chosen and the week's one specialisation unspent (null when free). Plain and aimed specialisation share it. */
export function specialSlotBlocker(reborn, week) {
  if (!Number.isInteger(week) || trainingWeek(reborn) !== week) return "no-focus";
  return fragmentLedger(reborn).specialWeek === week ? "already" : null;
}

/**
 * B234: spend SPECIALIZE_COST to point this week's training levels at `attributes` for a skill he does NOT own yet (js/reborn/aim.js decides which skills and which
 * attributes). Same price and one-a-week slot as the plain specialisation, same levels, same ceilings: it only changes where the levels go. Throws when blocked.
 */
export function buyAimedSpecialization(reborn, week, skillId, attributes) {
  const blocker = specialSlotBlocker(reborn, week);
  if (blocker) throw new Error(`specialisation unavailable: ${blocker}`);
  if (typeof skillId !== "string" || !skillId || PROTO_KEYS.has(skillId)) throw new Error("specialisation unavailable: unknown");
  if (read(() => !validAttrs(attributes), true)) throw new Error("aimed specialisation needs one to three attributes");
  const ledger = fragmentLedger(reborn);
  if (ledger.balance < SPECIALIZE_COST) throw new Error("specialisation unavailable: short");
  const next = cloneForBuy(reborn, "specialisation unavailable: unknown");
  next.player.fragments = { ...ledger, balance: ledger.balance - SPECIALIZE_COST, specialWeek: week, specialSkill: skillId, specialAttrs: [...attributes] };
  return next;
}

/** Spend SPECIALIZE_COST: this week's training levels go into `skillId`'s attributes. Returns a new reborn state; throws when blocked. */
export function buySpecialization(reborn, week, card, skillId) {
  const blocker = specializeBlocker(reborn, week, card, skillId);
  if (blocker) throw new Error(`specialisation unavailable: ${blocker}`);
  const ledger = fragmentLedger(reborn);
  const next = cloneForBuy(reborn, "specialisation unavailable: unknown");
  next.player.fragments = { ...ledger, balance: ledger.balance - SPECIALIZE_COST, specialWeek: week, specialSkill: skillId, specialAttrs: null };
  return next;
}

/**
 * The skill a game played in `week` specialises, or null. Bought for that week AND that week's focus chosen: a focus
 * stays on until it is picked again, a specialisation is one week only (same rule as intensiveMultiplier).
 */
export function activeSpecialty(reborn, week) {
  const ledger = fragmentLedger(reborn);
  if (!Number.isInteger(week) || ledger.specialWeek !== week || trainingWeek(reborn) !== week) return null;
  return ledger.specialSkill && !PROTO_KEYS.has(ledger.specialSkill) && (ledger.specialAttrs || familyOf(ledger.specialSkill)) ? ledger.specialSkill : null;
}

/** The attributes a game of `week` levels when a specialisation is on, else null (training.js trainingPlan reads it). */
export function specialtyAttributes(reborn, week) {
  const skillId = activeSpecialty(reborn, week);
  if (!skillId) return null;
  return fragmentLedger(reborn).specialAttrs || [...SPECIALTY_ATTRIBUTES[familyOf(skillId)]];
}

// ---- the legacy jersey ------------------------------------------------------------------------------------------
const legacyId = (reborn, year) => `legacy:${field(field(reborn, "identity"), "bref")}:${year}`;

/** Why the season's legacy jersey can't be redeemed (null when it can). `year` is the current season's year. */
export function legacyBlocker(reborn, year) {
  const identity = field(reborn, "identity");
  const bref = field(identity, "bref");
  if (!Number.isInteger(year) || typeof bref !== "string" || !bref) return "no-season";
  if (!read(() => identityCard(identity)?.revealed, false)) return "unrevealed";
  // An unreadable collection cannot prove the jersey is not already held: refuse rather than mint a second one.
  const held = read(() => jerseyState(reborn).collection.some((j) => j?.id === legacyId(reborn, year)), true);
  if (held) return "already";
  if (fragmentLedger(reborn).balance < LEGACY_COST) return "short";
  return null;
}

/**
 * Spend LEGACY_COST on this season's own jersey: a story jersey in the run's collection (the account gets its copy
 * through the usual mirrorJerseysToAccount). Returns { reborn, jersey }; throws when blocked.
 */
export function buyLegacyJersey(reborn, year, options = {}) {
  const week = Number.isInteger(field(options, "week")) ? options.week : null;
  const blocker = legacyBlocker(reborn, year);
  if (blocker) throw new Error(`legacy jersey unavailable: ${blocker}`);
  const ledger = fragmentLedger(reborn);
  const identity = field(reborn, "identity");
  const shown = read(() => identityCard(identity), null);
  if (!shown) throw new Error("legacy jersey unavailable: unknown");
  const team = field(field(reborn, "player"), "teamId") || field(identity, "team") || null;
  const template = read(() => legacyTemplate({ bref: identity.bref, name: shown.name, nameEn: shown.nameEn, team, year }), null);
  if (!template) throw new Error("legacy jersey unavailable: unknown");
  const jersey = {
    id: legacyId(reborn, year), templateId: template.id, template, source: "legacy",
    acquiredAt: { year, week }, signed: false, equipped: false, displayed: false,
    provenance: { year, team, playerName: shown.name, playerNameEn: shown.nameEn, cost: LEGACY_COST },
  };
  const next = cloneForBuy(reborn, "legacy jersey unavailable: unknown");
  const jerseys = read(() => jerseyState(next), null);
  if (!jerseys || !Array.isArray(jerseys.collection)) throw new Error("legacy jersey unavailable: unknown");
  next.jerseys = { ...jerseys, collection: [...jerseys.collection, jersey] };
  next.player.fragments = { ...ledger, balance: ledger.balance - LEGACY_COST };
  return { reborn: next, jersey };
}

// ---- career honours: titles and the frame (catalog in legacyCosmetics.js) ----------------------------------------
/** What a run must really have done before an honour can be redeemed: the fragments never stand in for the evidence. */
const UNLOCK_EARNED = Object.freeze({
  "title:reborn": () => true,
  "title:awakened": (reborn) => awakenedSkillIds(reborn?.player?.awakening).length > 0,
  "title:rival": (reborn) => rivalryLedger(reborn).rivals.length > 0,
  "title:champion": (reborn) => championships(reborn).length > 0,
  "frame:reborn": () => true,
});

/** Why honour `id` can't be redeemed in this run (null when it can). */
export function unlockBlocker(reborn, id) {
  const unlock = typeof id === "string" ? unlockById(id) : null;
  if (!unlock || !Object.hasOwn(UNLOCK_EARNED, id)) return "unknown";
  // An unreadable honours list cannot prove the honour is not already held: refuse rather than sell it twice.
  if (read(() => runUnlockIds(reborn).includes(id), true)) return "already";
  if (!read(() => UNLOCK_EARNED[id](reborn), false)) return "not-earned";
  if (fragmentLedger(reborn).balance < unlock.cost) return "short";
  return null;
}

/** Spend the honour's cost: it joins reborn.player.unlocks (the account copy is made by mirrorUnlocksToAccount). Throws when blocked. */
export function buyUnlock(reborn, id, year = null) {
  const blocker = unlockBlocker(reborn, id);
  if (blocker) throw new Error(`honour unavailable: ${blocker}`);
  const ledger = fragmentLedger(reborn);
  const next = cloneForBuy(reborn, "honour unavailable: unknown");
  const held = read(() => next.player.unlocks, null);
  next.player.unlocks = [...(Array.isArray(held) ? held : []), { id, year: Number.isInteger(year) ? year : null }];
  next.player.fragments = { ...ledger, balance: ledger.balance - unlockById(id).cost };
  return next;
}
