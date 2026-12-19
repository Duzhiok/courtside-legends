/**
 * Challenge progress rewards (B239): a finished Gold League / Historical Playoff /
 * Historical Champions / custom budget run -- and, since the Legends Cup seam closed, a
 * finished Legends Cup (tier "legends") -- pays account progress even when it ends
 * in elimination. This is deliberately separate from `c.gold`, which is only the
 * in-run challenge budget spent in that run's market.
 *
 * Economy anchors (first version, intentionally conservative):
 * - XP: a quick game pays 25, a season 200, playoffs 150 and a championship 500.
 *   A short eliminated run therefore starts near one quick game; a Gold title is
 *   about a season's worth, and only the hardest champ7 title approaches the
 *   championship anchor.
 * - Account gold: ranked pays 40 for a win and 12 for a loss. An early challenge
 *   exit is priced like a ranked loss; a whole title run is a few ranked wins,
 *   still far below craft prices (all-star 480 / legend 1600).
 * - Souls (球魂, owner correction 2026-12-18): playing or piling up aggregate
 *   production pays nothing. Only a headline standout performance (the shared
 *   highlight classifier's top band, see STANDOUT_HIGHLIGHT_TYPES) earns one
 *   chance ticket for that player, at 20% per ticket; several standout games
 *   raise that player's chance, but nobody is guaranteed a soul — a champion
 *   with no standout, or whose tickets all miss, receives none. A duplicate
 *   version pays 1 soul and a max-star duplicate pays 2; breakthrough costs
 *   3 / 5 / 8 / 12 by tier. The old caps still bind on top of the chance: at
 *   most 4-6 souls per run, one per person per run/day, four challenge souls
 *   per day, so a chosen legend cannot be farmed to a 12-soul breakthrough in
 *   under twelve days through this route alone. At 20% a run with 1 / 4 / 7 / 8
 *   standout tickets expects 0.2 / 0.8 / 1.4 / 1.6 souls before caps — well
 *   under the deterministic 4 a finals run paid in the first version.
 *
 * Anti-farm taper: the first two challenge settlements each day pay full XP/gold,
 * the next two pay half, later ones a quarter. Souls additionally stop after the
 * first three settlements of the day (and at the daily caps above). Entering,
 * quitting or abandoning before a completed game pays nothing.
 */
import { pruneDatedKeys, todayKey, trySaveAccount } from "./account.js";
import { getAxp, levelForTotalXp, awardAccountXp } from "./accountLevel.js";
import { challengeArchiveEntry, makeRunId } from "./challengeArchive.js";
import { cleanHighlights, standoutTypesOfHighlight, STANDOUT_HIGHLIGHT_TYPES } from "../engine/highlights.js";

export const GUEST_CHALLENGE_REWARDS_KEY = "cls_challenge_rewards_v1";
export const CHALLENGE_REWARD_DAILY_SOUL_CAP = 4;
export const CHALLENGE_REWARD_DAILY_PERSON_SOUL_CAP = 1;
/** One headline standout performance = one independent soul-chance ticket at this probability. */
export const CHALLENGE_STANDOUT_SOUL_CHANCE = 0.2;
export { STANDOUT_HIGHLIGHT_TYPES };

const TIER = Object.freeze({
  gold: { multiplier: 1, soulCap: 4 },
  custom: { multiplier: 1, soulCap: 4 },
  // Legends Cup (reversible default, flagged for the owner): a 2-4 win single-elimination
  // cup with a full historical team of your own and a freely chosen field is priced like the
  // Gold/custom tier, not playoff15/champ7 -- those pay more for a drafted roster climbing
  // fixed historical fields. A 16-team title (4 wins + finals) pays 205 XP / 185 gold, under
  // a Gold title's 235/185; the soul cap binds the same way (formula cap 3 for a 4-team
  // title, 4 for 8/16). Raise the multiplier here if the owner wants the cup priced up.
  legends: { multiplier: 1, soulCap: 4 },
  playoff15: { multiplier: 1.5, soulCap: 5 },
  champ7: { multiplier: 2, soulCap: 6 },
});
const SETTLED_KEEP = 100;
const HISTORICAL_BREF = /^[a-z]+[0-9]{2}$/;

const int = (v) => Math.max(0, Math.floor(Number(v) || 0));
const tierOf = (tier) => TIER[tier] || TIER.gold;

/** Daily taper for XP/gold by how many challenge runs already settled today. */
export function challengeRewardTaper(priorSettlementsToday = 0) {
  const n = int(priorSettlementsToday);
  if (n < 2) return 1;
  if (n < 4) return 0.5;
  return 0.25;
}

/**
 * Pure reward size for one finished tier. `wins`/`losses` are the run's real
 * completed games; zero games is not a finish and pays nothing. `soulCount`
 * is only the run's soul CAP: actual souls come from standout chance tickets
 * (below), so a brilliant night in a loss can still roll, while a winless run
 * is capped at one and the daily caps stop deliberate-loss farming.
 */
export function calculateChallengeReward({ tier = "gold", outcome, wins = 0, losses = 0, finals = false } = {}) {
  const w = int(wins);
  const l = int(losses);
  const games = w + l;
  if (!["champion", "eliminated"].includes(outcome) || games < 1) {
    return { xp: 0, gold: 0, soulCount: 0, games, wins: w, losses: l };
  }
  const meta = tierOf(tier);
  const champion = outcome === "champion";
  const xp = Math.round((25 + w * 10 + (finals ? 40 : 0) + (champion ? 100 : 0)) * meta.multiplier);
  const gold = Math.round((15 + w * 10 + (finals ? 30 : 0) + (champion ? 70 : 0)) * meta.multiplier);
  const soulCount = Math.min(meta.soulCap, 1 + Math.floor(Math.max(0, w - 1) / 2) + (finals ? 1 : 0) + (champion ? 1 : 0));
  return { xp, gold, soulCount, games, wins: w, losses: l };
}

/**
 * Standout chance tickets for one finished run/tier: one ticket per player per
 * game in which the shared highlight classifier recorded a headline standout
 * performance. Whole-run evidence (`challengeStandoutEvidence`, appended at
 * each career game settlement) is the source; stored last-five highlights are
 * only a fallback for in-progress/old saves that predate the evidence field,
 * and only rows from THIS run count (a cloned roster carries the previous
 * tier's rows under the old runId). Aggregate allTeamBoard production never
 * qualifies anyone. The player must still be on the final roster by exact
 * card id — traded away, bench/DNP, and generated/custom players without a
 * stable historical bref are ineligible.
 */
export function challengeStandoutTickets(career) {
  const roster = career?.team?.players || [];
  const byId = new Map(roster.filter((p) => p?.id).map((p) => [p.id, p]));
  const runId = typeof career?.runId === "string" && career.runId ? career.runId : null;
  const fromThisRun = (gameId) => typeof gameId === "string"
    && (runId ? gameId.startsWith(`${runId}:`) : gameId.startsWith("gold:"));
  const tickets = [];
  const seen = new Set();
  const push = (ticket) => {
    const player = byId.get(ticket.playerId);
    if (!player || !HISTORICAL_BREF.test(String(player.bref || ""))) return;
    if (ticket.bref && ticket.bref !== player.bref) return;
    if (Number.isFinite(ticket.min) && !(ticket.min > 0)) return;
    if (!ticket.types.length || !fromThisRun(ticket.gameId)) return;
    const key = `${ticket.gameId}:${ticket.playerId}`;
    if (seen.has(key)) return;
    seen.add(key);
    tickets.push({
      gameId: ticket.gameId,
      seq: Number.isFinite(ticket.seq) ? ticket.seq : Number(ticket.gameId.split(":").at(-1)) || 0,
      playerId: ticket.playerId,
      bref: player.bref,
      name: player.name || ticket.name || player.bref,
      nameEn: player.nameEn || player.name || ticket.nameEn || player.bref,
      types: ticket.types,
      facts: Array.isArray(ticket.facts) ? ticket.facts : [],
    });
  };
  for (const row of Array.isArray(career?.challengeStandoutEvidence) ? career.challengeStandoutEvidence : []) {
    if (!row || typeof row !== "object") continue;
    const types = [...new Set((Array.isArray(row.types) ? row.types : [])
      .filter((type) => STANDOUT_HIGHLIGHT_TYPES.includes(type)))];
    push({ ...row, types });
  }
  for (const player of roster) {
    for (const row of cleanHighlights(player)) {
      push({
        gameId: row.gameId,
        playerId: player.id,
        bref: player.bref,
        name: player.name,
        nameEn: player.nameEn,
        types: standoutTypesOfHighlight(row),
        facts: row.facts,
      });
    }
  }
  return tickets.sort((a, b) => a.seq - b.seq || a.gameId.localeCompare(b.gameId) || a.bref.localeCompare(b.bref));
}

/** cyrb53: a small stable string hash, so a ticket's roll is a pure function of its identity. */
function hash53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * One ticket's deterministic roll in [0, 1): seeded by run + tier + game +
 * player + performance types, so reload, result re-fire and archive retry all
 * see the same roll and can never reroll a miss into a hit.
 */
export function challengeStandoutRoll(ticket, { runId = "", tier = "gold" } = {}) {
  const key = `challengeSoul:${runId}:${tier}:${ticket?.gameId}:${ticket?.playerId}:${ticket?.bref}:${(ticket?.types || []).join("+")}`;
  return hash53(key) / 9007199254740992;
}

/**
 * Roll every standout ticket. Each ticket independently hits at
 * CHALLENGE_STANDOUT_SOUL_CHANCE; a person needs only one hit and can receive
 * at most one soul from the run. When more people hit than the run/daily caps
 * allow, the lowest rolls (the clearest hits) are paid first. People already
 * at today's per-person cap are excluded before rolling, so their tickets
 * neither pay nor consume the run cap.
 */
export function rollChallengeSouls(tickets, {
  runId = "",
  tier = "gold",
  cap = Infinity,
  excludedBrefs = new Set(),
  dailyRemaining = Infinity,
  chance = CHALLENGE_STANDOUT_SOUL_CHANCE,
} = {}) {
  const wanted = Math.min(int(cap), Math.max(0, Math.floor(dailyRemaining) || 0));
  const bestHitByBref = new Map();
  let rolled = 0;
  for (const ticket of tickets || []) {
    if (!ticket?.bref || excludedBrefs.has(ticket.bref)) continue;
    rolled += 1;
    const roll = challengeStandoutRoll(ticket, { runId, tier });
    if (!(roll < chance)) continue;
    const prev = bestHitByBref.get(ticket.bref);
    if (!prev || roll < prev.roll) bestHitByBref.set(ticket.bref, { ticket, roll });
  }
  const hits = [...bestHitByBref.values()]
    .sort((a, b) => a.roll - b.roll || a.ticket.bref.localeCompare(b.ticket.bref));
  const souls = hits.slice(0, wanted).map(({ ticket }) => ({
    bref: ticket.bref,
    name: ticket.name,
    nameEn: ticket.nameEn,
    amount: 1,
    types: ticket.types,
    gameId: ticket.gameId,
  }));
  return { souls, rolled, hitPeople: hits.length, cappedHits: Math.max(0, hits.length - souls.length) };
}

function normalizeLedger(raw, today) {
  const settled = raw?.settled && typeof raw.settled === "object" && !Array.isArray(raw.settled) ? { ...raw.settled } : {};
  const dailyRaw = raw?.daily && typeof raw.daily === "object" ? raw.daily : {};
  const daily = dailyRaw.day === today
    ? {
        day: today,
        settlements: int(dailyRaw.settlements),
        souls: int(dailyRaw.souls),
        soulBrefs: dailyRaw.soulBrefs && typeof dailyRaw.soulBrefs === "object" ? { ...dailyRaw.soulBrefs } : {},
      }
    : { day: today, settlements: 0, souls: 0, soulBrefs: {} };
  return { settled, daily };
}

function pruneLedger(ledger) {
  const entries = Object.entries(ledger.settled)
    .sort((a, b) => (Number(b[1]?.at) || 0) - (Number(a[1]?.at) || 0))
    .slice(0, SETTLED_KEEP);
  ledger.settled = Object.fromEntries(entries);
  return ledger;
}

const storeOf = (storage) => {
  if (storage) return storage;
  try { return globalThis.localStorage || null; } catch { return null; }
};

function readGuestLedger(storage, today) {
  try {
    return normalizeLedger(JSON.parse(storeOf(storage)?.getItem(GUEST_CHALLENGE_REWARDS_KEY) || "null"), today);
  } catch {
    return normalizeLedger(null, today);
  }
}

function writeGuestLedger(storage, ledger) {
  const store = storeOf(storage);
  if (!store) return false;
  try {
    store.setItem(GUEST_CHALLENGE_REWARDS_KEY, JSON.stringify(pruneLedger(ledger)));
    return true;
  } catch {
    return false;
  }
}

function rewardRecord({ key, tier, outcome, entry, base, taper, granted, soulOutcome, guest, today, now }) {
  return {
    key,
    tier,
    outcome,
    runId: entry.runId,
    wins: entry.wins,
    losses: entry.losses,
    finals: entry.finals,
    baseXp: base.xp,
    baseGold: base.gold,
    baseSouls: base.soulCount,
    taper,
    guest: !!guest,
    granted,
    soulOutcome,
    day: today,
    at: now,
  };
}

function resultFromRecord(record, duplicate) {
  return {
    ok: true,
    duplicate: !!duplicate,
    key: record.key,
    tier: record.tier,
    outcome: record.outcome,
    guest: !!record.guest,
    taper: record.taper,
    granted: record.granted,
    soulOutcome: record.soulOutcome || null,
    base: { xp: record.baseXp, gold: record.baseGold, soulCount: record.baseSouls },
    levelBefore: record.levelBefore ?? null,
    levelAfter: record.levelAfter ?? null,
  };
}

/**
 * Settle one finished challenge tier exactly once.
 *
 * Account path: XP + account gold + souls + the settlement ledger are applied to
 * one account object and written with one trySaveAccount; on failure every
 * in-memory change is rolled back and `ok:false` tells the caller to keep the
 * finished run and retry, exactly like the archive leave flow.
 * Guest path: local XP is idempotent by the same key; the guest ledger is then
 * written. If that write fails, a retry sees the XP key as duplicate and only
 * completes the ledger, so XP cannot double-pay. Gold/souls are not banked for
 * guests and the returned record says so honestly.
 */
export function settleChallengeReward({ account = null, career, outcome, today = todayKey(), now = Date.now(), storage } = {}) {
  if (!career || !["champion", "eliminated"].includes(outcome)) return { ok: false, reason: "not-finished", granted: { xp: 0, gold: 0, souls: [] } };
  // Tickets are read BEFORE a legacy run (started before runId existed) is stamped with a
  // fresh one: its standout evidence/highlights were recorded under the "gold:" gameId
  // prefix, and minting first would filter every one of those tickets out as another
  // run's rows -- a silent loss of the soul chance and a false "no standout" report.
  const tickets = challengeStandoutTickets(career);
  if (!career.runId) career.runId = makeRunId(now);
  const entry = challengeArchiveEntry(career, outcome, now);
  if (!entry) return { ok: false, reason: "not-finished", granted: { xp: 0, gold: 0, souls: [] } };
  const tier = entry.tier || "gold";
  const key = `challengeReward:${entry.runId}:${tier}:${outcome}`;
  const base = calculateChallengeReward({ tier, outcome, wins: entry.wins, losses: entry.losses, finals: entry.finals });
  if (base.games < 1) return { ok: false, reason: "no-games", key, tier, outcome, guest: !account, granted: { xp: 0, gold: 0, souls: [] }, base };

  if (career.challengeRewardSettlement?.key === key) {
    return resultFromRecord(career.challengeRewardSettlement, true);
  }

  const ledger = account ? normalizeLedger(account.challengeRewards, today) : readGuestLedger(storage, today);
  if (ledger.settled[key]) {
    career.challengeRewardSettlement = ledger.settled[key];
    return resultFromRecord(ledger.settled[key], true);
  }

  const prior = ledger.daily.settlements;
  const taper = challengeRewardTaper(prior);
  const xp = Math.max(1, Math.floor(base.xp * taper));
  const gold = account ? Math.max(1, Math.floor(base.gold * taper)) : 0;
  // A cup restored from a save that predates evidence recording has games whose standout
  // evidence is unknown, not none: the outcome says so instead of claiming a quiet run.
  const evidenceComplete = career.evidenceComplete !== false;
  const standoutPeople = new Set(tickets.map((ticket) => ticket.bref)).size;
  const excluded = new Set(Object.entries(ledger.daily.soulBrefs)
    .filter(([, n]) => int(n) >= CHALLENGE_REWARD_DAILY_PERSON_SOUL_CAP)
    .map(([bref]) => bref));
  const dailyRemaining = CHALLENGE_REWARD_DAILY_SOUL_CAP - ledger.daily.souls;
  let souls = [];
  let soulOutcome;
  if (!tickets.length) {
    soulOutcome = { status: "no-standout", tickets: 0, standoutPeople: 0, evidenceComplete, chance: CHALLENGE_STANDOUT_SOUL_CHANCE };
  } else if (!account) {
    soulOutcome = { status: "guest", tickets: tickets.length, standoutPeople, evidenceComplete, chance: CHALLENGE_STANDOUT_SOUL_CHANCE };
  } else if (prior >= 3 || dailyRemaining <= 0) {
    soulOutcome = { status: "daily-cap", tickets: tickets.length, standoutPeople, evidenceComplete, chance: CHALLENGE_STANDOUT_SOUL_CHANCE };
  } else {
    const rolled = rollChallengeSouls(tickets, {
      // Legacy "gold:" tickets roll under their recorded prefix, not the runId minted at
      // settlement: a storage-failure retry after a reload (mint not persisted) must see
      // the same roll, never a re-draw.
      runId: tickets.some((ticket) => ticket.gameId.startsWith("gold:")) ? "gold" : entry.runId,
      tier,
      cap: base.soulCount,
      excludedBrefs: excluded,
      dailyRemaining,
    });
    souls = rolled.souls;
    soulOutcome = {
      status: souls.length ? "hit" : rolled.hitPeople ? "daily-cap" : rolled.rolled ? "miss" : "daily-cap",
      tickets: tickets.length,
      rolledTickets: rolled.rolled,
      standoutPeople,
      hitPeople: rolled.hitPeople,
      cappedHits: rolled.cappedHits,
      evidenceComplete,
      chance: CHALLENGE_STANDOUT_SOUL_CHANCE,
    };
  }
  const granted = { xp, gold, souls };
  const record = rewardRecord({ key, tier, outcome, entry, base, taper, granted, soulOutcome, guest: !account, today, now });
  ledger.settled[key] = record;
  ledger.daily.settlements = prior + 1;
  ledger.daily.souls += souls.length;
  for (const soul of souls) ledger.daily.soulBrefs[soul.bref] = int(ledger.daily.soulBrefs[soul.bref]) + soul.amount;
  pruneLedger(ledger);

  if (!account) {
    const axp = awardAccountXp(null, xp, { source: "challengeReward", key, storage });
    record.levelBefore = axp.levelBefore;
    record.levelAfter = axp.levelAfter;
    if (!writeGuestLedger(storage, ledger)) {
      return { ok: false, reason: "storage", key, tier, outcome, guest: true, taper, granted: { xp: axp.gained, gold: 0, souls: [] }, base };
    }
    career.challengeRewardSettlement = record;
    return { ...resultFromRecord(record, axp.duplicate), granted: { ...granted, xp: axp.gained } };
  }

  const snapshot = {
    gold: account.gold,
    axp: account.axp ? structuredClone(account.axp) : undefined,
    gacha: account.gacha ? structuredClone(account.gacha) : undefined,
    challengeRewards: account.challengeRewards ? structuredClone(account.challengeRewards) : undefined,
  };
  const axp = getAxp(account);
  const levelBefore = levelForTotalXp(axp.totalXp).level;
  if (!axp.once[key]) {
    axp.once[key] = "challengeReward";
    pruneDatedKeys(axp.once, today);
    axp.totalXp += xp;
  } else {
    granted.xp = 0;
  }
  const levelAfter = levelForTotalXp(axp.totalXp).level;
  record.levelBefore = levelBefore;
  record.levelAfter = levelAfter;
  account.axp = axp;
  account.gold = (Number(account.gold) || 0) + gold;
  if (souls.length) {
    const gacha = { ...(account.gacha || {}) };
    gacha.souls = { ...(gacha.souls || {}) };
    for (const soul of souls) gacha.souls[soul.bref] = int(gacha.souls[soul.bref]) + soul.amount;
    account.gacha = gacha;
  }
  account.challengeRewards = ledger;
  if (!trySaveAccount(account)) {
    account.gold = snapshot.gold;
    account.axp = snapshot.axp;
    account.gacha = snapshot.gacha;
    account.challengeRewards = snapshot.challengeRewards;
    return { ok: false, reason: "storage", key, tier, outcome, guest: false, taper, granted: { xp: 0, gold: 0, souls: [] }, base };
  }
  career.challengeRewardSettlement = record;
  return resultFromRecord(record, false);
}


/**
 * Settle a finished Legends Cup through the same module/ledger as the Gold ladder (B239 seam).
 * The cup is duck-typed ({ userId, cup: { rounds, championId }, reward }) so this module does
 * not import the cup mode; `players` is the user's historical roster (for bref/name lookup --
 * appearance rows are the fallback). Wins/losses/finals are read from the bracket itself, so
 * an old save with no recorded evidence still pays XP/gold honestly; only soul tickets come
 * from recorded standout evidence, and games played before recording existed are reported as
 * unknown evidence, never as "no standout". The settlement record is written back onto
 * `cup.reward.settlement`, which the cup save persists; the shared ledger key
 * (runId + "legends" + outcome) makes re-fire/refresh/archive-retry idempotent and the
 * seeded rolls cannot be re-drawn. Returns null while the cup is still being played.
 */
export function settleLegendsCupReward({ account = null, cup: t, players = null, today = todayKey(), now = Date.now(), storage } = {}) {
  if (!t?.cup?.rounds || !t.userId) return null;
  const mine = t.cup.rounds.flat().filter((m) => m.winner && (m.a === t.userId || m.b === t.userId));
  const champion = t.cup.championId === t.userId;
  const eliminated = mine.some((m) => m.winner !== t.userId);
  if (!champion && !eliminated) return null;
  if (!mine.length) return null;
  const reward = t.reward && typeof t.reward === "object" ? t.reward : (t.reward = {});
  const runId = typeof reward.runId === "string" && reward.runId ? reward.runId : t.cup.id;
  const roster = Array.isArray(players) && players.length
    ? players
    : Object.values(reward.appearance || {}).map((row) => ({
        id: row.playerId, bref: row.bref, name: row.name, nameEn: row.nameEn,
      }));
  const finalsRound = t.cup.rounds.length;
  const career = {
    runId,
    challengeTier: "legends",
    finals: mine.some((m) => m.round === finalsRound),
    team: { name: t.userId, players: roster },
    bracketLog: [{ matches: mine.map((m) => ({
      yours: true, done: true,
      winner: { bracketId: m.winner === t.userId ? "you" : m.winner },
      loser: { bracketId: m.winner === t.userId ? (m.a === t.userId ? m.b : m.a) : "you" },
    })) }],
    challengeStandoutEvidence: Array.isArray(reward.evidence) ? reward.evidence : [],
    challengeRewardSettlement: reward.settlement || null,
    evidenceComplete: !(Number(reward.unrecordedGames) > 0),
  };
  const result = settleChallengeReward({
    account, career, outcome: champion ? "champion" : "eliminated", today, now, storage,
  });
  if (career.challengeRewardSettlement) reward.settlement = career.challengeRewardSettlement;
  return result;
}

/** Bilingual result-screen line. Only amounts actually granted are named. */
export function challengeRewardNote(result, lang = "zh") {
  if (!result) return "";
  const en = lang === "en";
  if (!result.ok) {
    return en
      ? "Challenge rewards could not be saved yet; press Continue to retry before leaving."
      : "挑战结算奖励还没能保存；点继续时会先重试，保存成功才离开。";
  }
  const granted = result.granted || { xp: 0, gold: 0, souls: [] };
  const parts = [];
  if (granted.xp > 0) parts.push(en ? `Account XP +${granted.xp}` : `账号经验 +${granted.xp}`);
  if (granted.gold > 0) parts.push(en ? `Account gold +¤${granted.gold}` : `账号金币 +¤${granted.gold}`);
  if (granted.souls?.length) {
    const names = granted.souls.map((s) => `${en ? s.nameEn || s.name : s.name} ×${s.amount}`).join(en ? ", " : "、");
    parts.push(en ? `Standout-performance souls: ${names}` : `精彩表现球魂：${names}`);
  }
  let note = parts.length
    ? en ? `Challenge settlement: ${parts.join(" · ")}.` : `挑战结算：${parts.join(" · ")}。`
    : en ? "Challenge settlement recorded." : "挑战结算已记录。";
  const soulOutcome = result.soulOutcome;
  if (!granted.souls?.length && soulOutcome?.status === "no-standout" && soulOutcome.evidenceComplete === false) {
    note += en
      ? " No headline standout performance was recorded in the games on record, so no soul chance was earned; games played before recording existed cannot be counted."
      : " 有记录的比赛里没有头条级精彩表现，因此没有获得球魂机会；记录功能上线前已打的比赛无法追溯。";
  } else if (!granted.souls?.length && soulOutcome?.status === "no-standout") {
    note += en
      ? " No headline standout performance this run, so no soul chance was earned."
      : " 本次没有头条级精彩表现，因此没有获得球魂机会。";
  } else if (!granted.souls?.length && soulOutcome?.status === "miss") {
    note += en
      ? ` ${soulOutcome.tickets} standout performance${soulOutcome.tickets === 1 ? "" : "s"} earned a soul chance, but none of the rolls hit this time.`
      : ` 本次有 ${soulOutcome.tickets} 次精彩表现获得球魂机会，但这次都没有抽中。`;
  } else if (!granted.souls?.length && soulOutcome?.status === "daily-cap") {
    note += en
      ? " Standout performances were recorded, but today's challenge-soul cap was already reached."
      : " 本次有精彩表现，但今日挑战球魂上限已达。";
  }
  if (result.guest) {
    note += en
      ? " Account gold and player souls require an account and were not banked for this guest run."
      : " 账号金币和球员球魂需要账号，本次访客结算没有存入。";
  } else if (result.taper < 1) {
    note += en ? " Daily repeat taper applied." : " 已应用今日重复挑战递减。";
  }
  return note;
}
