/**
 * Academy AC5-B: the partner drill. Two owned cards train TOGETHER, for time and gold only: no XP, no skill progress, no growth-budget use.
 * The one thing a drill produces is a relationship between the two PEOPLE, kept in the account ledger (a `teammate` record tagged
 * `source: "academy"`), so it can go on long after both cards have spent their lifetime training budget (docs/design/ACADEMY-AC4-AC5-DESIGN.md).
 *
 * Reuse, not a second system: a drill is two ordinary entries in `account.training.sessions` (marked `kind: "drill"`, `pairId`), so one session
 * per card, the shared training slots, the recycle guard and `isInTraining` all apply without a line of new code. Only the claim and the cancel
 * are different, and they act on BOTH halves at once (trainingCamp refuses to claim or cancel half a drill).
 *
 * Rules (owner-unapproved starting values, measured in scripts/measure/ac5-cotraining-farm.mjs):
 *  - price is linear in real time: DRILL.pricePerSlotDay per card per 24h, so a session of any length costs the same per hour;
 *  - value is linear in real time too: a completed drill is worth hours / 24 UNITS, however many sessions it took. One pair can run one drill
 *    at a time (one session per card), so a pair earns at most one unit a day: clicking cannot farm it, and visiting often buys nothing;
 *  - the exact unit count lives HERE (`account.academy.pairs`), and the ledger only receives integer strength differences. The ledger rounds
 *    every delta, so feeding it a 2-hour session's +0.5 would round up to +1 and pay a farmer 12x;
 *  - nothing is paid or recorded unless BOTH halves are claimed; claiming twice, or after a cancel, changes nothing.
 * Academy-only data: no Career, Reborn or match code reads `account.academy`, and a relationship whose two ends are both collection cards
 * has no Reborn hero at either end, so Reborn's teamplay (which always pairs the hero with a mate) can neither read nor write it.
 * `now`, `pool` and `save` are injectable like the rest of the account modules.
 */
import { PLAYERS } from "./players.js";
import { saveAccount } from "./account.js";
import { DURATIONS, refundShare } from "./trainingRules.js";
import { sessionMs, slotsFor } from "./trainingEquipment.js";
import { sessionProgress, sessionStatus, trainingState } from "./trainingCamp.js";
import { addRelationship, adjustRelationship, personById, recordPerson } from "../career/careerRelationships.js";

const DAY_MS = 24 * 3600 * 1000;

export const DRILL = Object.freeze({
  pricePerSlotDay: 30, // gold per card per 24h; the pair pays twice this
  startStrength: 20, // two people who have just met
  baseGain: 6, // strength per unit at 0; the gain shrinks as the bond grows
  minGain: 1, // ...but never below this per unit
  friends: 40, // thresholds for the label only; nothing reads them for power
  close: 70,
  source: "academy",
});

function refuse(zh, en) {
  const error = new Error(zh);
  error.en = en;
  return error;
}

/** Cost of one drill session for one card, at the length it would really run for this account (equipment shortens it, and the price with it). */
export function drillCost(account, durationId) {
  return Math.max(1, Math.round((DRILL.pricePerSlotDay * sessionMs(account, durationId)) / DAY_MS));
}

/** Strength after `units` of drilling together: starts at DRILL.startStrength, each unit gains less the closer the pair is. Pure. */
export function strengthAt(units) {
  let s = DRILL.startStrength;
  let left = Math.max(0, Number(units) || 0);
  while (left > 1e-9 && s < 100) {
    const step = Math.min(1, left);
    s = Math.min(100, s + step * Math.max(DRILL.minGain, DRILL.baseGain * (1 - s / 100)));
    left -= step;
  }
  return s;
}

/** How each tier reads to the player: [zh, en]. */
export const BOND_LABEL = Object.freeze({ acquaintance: ["点头之交", "Acquaintances"], friends: ["朋友", "Friends"], close: ["亲密", "Close"] });

/** "acquaintance" / "friends" / "close", from the whole-number strength the ledger shows. */
export function bondTier(strength) {
  return strength >= DRILL.close ? "close" : strength >= DRILL.friends ? "friends" : "acquaintance";
}

const personOf = (cardId, pool) => (pool.find((p) => p.id === cardId) || {}).bref || cardId;
const pairKey = (aPerson, bPerson) => [aPerson, bPerson].sort().join("::");

/** What the account knows about one pair of cards: exact units, the whole-number strength and its tier. Reads only; unknown pair = a fresh start. */
export function pairInfo(account, aCardId, bCardId, pool = PLAYERS) {
  const key = pairKey(personOf(aCardId, pool), personOf(bCardId, pool));
  const units = Number(account?.academy?.pairs?.[key]?.units) || 0;
  const strength = Math.floor(strengthAt(units));
  return { key, units, strength, tier: bondTier(strength) };
}

/** Why this drill can't start, or null. */
export function drillBlocker(account, { aCardId, bCardId, durationId }, { pool = PLAYERS } = {}) {
  if (!DURATIONS[durationId]) return refuse("训练时长无效", "Invalid session length");
  if (!aCardId || !bCardId || aCardId === bCardId) return refuse("需要两名不同的球员", "A drill needs two different players");
  const owned = account?.playerIds || [];
  if (!owned.includes(aCardId) || !owned.includes(bCardId)) return refuse("只能安排你永久拥有的球员卡", "Only cards you own can drill");
  if (personOf(aCardId, pool) === personOf(bCardId, pool)) return refuse("同一个人的两个赛季不能互相搭档", "Two seasons of the same player can't partner each other");
  const { sessions } = trainingState(account);
  if (sessions.some((s) => s.playerId === aCardId || s.playerId === bCardId)) return refuse("其中一名球员已经在训练中", "One of them is already training");
  if (slotsFor(account) - sessions.length < 2) return refuse("搭档练习需要两个空闲训练位", "A drill needs two free training slots");
  const cost = drillCost(account, durationId);
  if ((account.gold || 0) < 2 * cost) return refuse(`金币不足（需要 ¤${2 * cost}）`, `Not enough gold (need ¤${2 * cost})`);
  return null;
}

export function startDrill(account, choice, { now = Date.now(), pool = PLAYERS, save = saveAccount } = {}) {
  const blocker = drillBlocker(account, choice, { pool });
  if (blocker) throw blocker;
  const { aCardId, bCardId, durationId } = choice;
  const state = trainingState(account);
  const cost = drillCost(account, durationId);
  const pairId = `dr-${state.seq + 1}-${aCardId}-${bCardId}`;
  const half = (playerId, partnerId, n) => ({
    id: `tr-${state.seq + n}-${playerId}`,
    kind: "drill", pairId, playerId, partnerId,
    campId: null, attr: null, durationId,
    startedAt: now,
    completesAt: now + sessionMs(account, durationId), // frozen at the start, like a camp: equipment bought later never rewrites it
    cost, xp: 0, skill: null, skillXp: 0, skillChance: 0, seed: 0,
  });
  const sessions = [half(aCardId, bCardId, 1), half(bCardId, aCardId, 2)];
  account.gold -= 2 * cost;
  account.training = { ...state, seq: state.seq + 2, sessions: [...state.sessions, ...sessions] };
  save(account);
  return { pairId, sessions };
}

/** The drills on the account, each as { pairId, a, b } (its two session halves, a before b). Reads only; a damaged half-pair is ignored. */
export function drillPairsOf(account) {
  const byId = new Map();
  for (const s of trainingState(account).sessions) if (s.kind === "drill" && s.pairId) byId.set(s.pairId, [...(byId.get(s.pairId) || []), s]);
  return [...byId].filter(([, halves]) => halves.length === 2).map(([pairId, [a, b]]) => ({ pairId, a, b }));
}

function takePair(account, pairId) {
  const state = trainingState(account);
  const halves = state.sessions.filter((s) => s.kind === "drill" && s.pairId === pairId);
  if (halves.length !== 2) throw refuse("搭档练习不存在（可能已领取或已取消）", "Drill not found (already claimed or cancelled)");
  return { state, halves };
}

/**
 * Claim a finished drill: both halves at once. Adds the drill's units to the pair's exact count, then moves the ledger's strength to match
 * (whole numbers only). Returns { pairId, units, total, strength, tier, delta }.
 */
export function claimDrill(account, pairId, { now = Date.now(), pool = PLAYERS, save = saveAccount } = {}) {
  const { state, halves } = takePair(account, pairId);
  if (halves.some((h) => sessionStatus(h, now) !== "ready")) throw refuse("训练还没完成", "The drill is not finished yet");
  const [a, b] = halves;
  const units = (a.completesAt - a.startedAt) / DAY_MS;
  const aPerson = personOf(a.playerId, pool);
  const bPerson = personOf(b.playerId, pool);
  const key = pairKey(aPerson, bPerson);

  const academy = { ...(account.academy || {}) };
  const pairs = { ...(academy.pairs || {}) };
  const before = Number(pairs[key]?.units) || 0;
  const total = before + units;
  pairs[key] = { units: total, claims: (Number(pairs[key]?.claims) || 0) + 1, lastAt: now };
  academy.pairs = pairs;
  account.academy = academy;

  const target = Math.floor(strengthAt(total));
  for (const [person, cardId] of [[aPerson, a.playerId], [bPerson, b.playerId]]) {
    if (!personById(account, person)) {
      const card = pool.find((p) => p.id === cardId);
      recordPerson(account, { id: person, kind: "player", name: card?.name || person, ...(card?.bref ? { bref: card.bref } : {}) });
    }
  }
  const rel = addRelationship(account, { aId: aPerson, bId: bPerson, kind: "teammate", strength: DRILL.startStrength, source: DRILL.source });
  let delta = 0;
  if (rel && rel.source === DRILL.source && target !== rel.strength) {
    delta = target - rel.strength;
    adjustRelationship(account, rel.id, delta, `academy-drill ${pairId}`);
  }
  account.training = { ...state, sessions: state.sessions.filter((s) => s.pairId !== pairId || s.kind !== "drill") };
  save(account);
  return { pairId, units, total, strength: target, tier: bondTier(target), delta };
}

/** Cancel an unfinished drill: refund both halves by progress (the camp's own refund ladder); nothing is recorded. A finished drill must be claimed. */
export function cancelDrill(account, pairId, { now = Date.now(), save = saveAccount } = {}) {
  const { state, halves } = takePair(account, pairId);
  if (halves.every((h) => sessionStatus(h, now) === "ready")) throw refuse("训练已完成，只能领取", "The drill is complete: claim it instead");
  const refund = halves.reduce((sum, h) => sum + Math.floor(h.cost * refundShare(sessionProgress(h, now))), 0);
  account.gold = (account.gold || 0) + refund;
  account.training = { ...state, sessions: state.sessions.filter((s) => s.pairId !== pairId || s.kind !== "drill") };
  save(account);
  return { refund };
}
