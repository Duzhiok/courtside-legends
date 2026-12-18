/**
 * Challenge progress rewards (B239): a finished Gold League / Historical Playoff /
 * Historical Champions / custom budget run pays account progress even when it ends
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
 * - Souls (球魂): a duplicate version pays 1 and a max-star duplicate pays 2;
 *   breakthrough costs 3 / 5 / 8 / 12 by tier. A run pays at most 4-6 souls in
 *   total, at most one to any person per day, and at most four challenge souls
 *   per day, so a chosen legend cannot be farmed to a 12-soul breakthrough in
 *   under twelve days through this route alone.
 *
 * Anti-farm taper: the first two challenge settlements each day pay full XP/gold,
 * the next two pay half, later ones a quarter. Souls additionally stop after the
 * first three settlements of the day (and at the daily caps above). Entering,
 * quitting or abandoning before a completed game pays nothing.
 */
import { pruneDatedKeys, todayKey, trySaveAccount } from "./account.js";
import { getAxp, levelForTotalXp, awardAccountXp } from "./accountLevel.js";
import { challengeArchiveEntry, makeRunId } from "./challengeArchive.js";

export const GUEST_CHALLENGE_REWARDS_KEY = "cls_challenge_rewards_v1";
export const CHALLENGE_REWARD_DAILY_SOUL_CAP = 4;
export const CHALLENGE_REWARD_DAILY_PERSON_SOUL_CAP = 1;

const TIER = Object.freeze({
  gold: { multiplier: 1, soulCap: 4 },
  custom: { multiplier: 1, soulCap: 4 },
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
 * completed games; zero games is not a finish and pays nothing. Souls require
 * at least one win, so intentionally losing twice cannot farm a roster soul.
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
  const soulCount = w < 1
    ? 0
    : Math.min(meta.soulCap, 1 + Math.floor((w - 1) / 2) + (finals ? 1 : 0) + (champion ? 1 : 0));
  return { xp, gold, soulCount, games, wins: w, losses: l };
}

function highlightMinutes(player) {
  return (player?.highlights || []).reduce((sum, row) => sum + (row?.played ? Number(row.min) || 0 : 0), 0);
}

/**
 * Roster players who actually played, weighted by minutes + production.
 * The all-tournament board is the whole-run evidence; stored highlights are the
 * fallback for older saves without a board. Bench players (0 minutes), players
 * traded away before the finish, and generated/custom players without a stable
 * historical bref are excluded.
 */
export function challengeSoulCandidates(career) {
  const roster = career?.team?.players || [];
  const board = career?.allTeamBoard || {};
  const byId = new Map(roster.filter((p) => p?.id).map((p) => [p.id, p]));
  const rows = [];
  for (const row of Object.values(board)) {
    if (!row || row.teamId !== "you" || !(Number(row.min) > 0)) continue;
    const player = byId.get(row.id);
    if (!player || !HISTORICAL_BREF.test(String(player.bref || ""))) continue;
    const min = Number(row.min) || 0;
    const weight = min + (Number(row.pts) || 0) + 1.2 * (Number(row.reb) || 0)
      + 1.5 * (Number(row.ast) || 0) + 3 * (Number(row.stl) || 0) + 3 * (Number(row.blk) || 0);
    rows.push({ bref: player.bref, name: player.name || row.name || player.bref, nameEn: player.nameEn || player.name || row.name || player.bref, min, weight });
  }
  if (!rows.length) {
    for (const player of roster) {
      const min = highlightMinutes(player);
      if (!(min > 0) || !HISTORICAL_BREF.test(String(player.bref || ""))) continue;
      rows.push({ bref: player.bref, name: player.name || player.bref, nameEn: player.nameEn || player.name || player.bref, min, weight: min });
    }
  }
  // One entry per person: the same bref can appear as two season cards.
  const bestByBref = new Map();
  for (const row of rows) {
    const prev = bestByBref.get(row.bref);
    if (!prev || row.weight > prev.weight) bestByBref.set(row.bref, row);
  }
  return [...bestByBref.values()].sort((a, b) => b.weight - a.weight || b.min - a.min || a.bref.localeCompare(b.bref));
}

/**
 * Deterministic soul distribution: highest participation/production first,
 * distinct people only. The daily per-person cap is applied by the caller via
 * `excludedBrefs`; repeats are never used to reach the count, because that is
 * exactly the specific-legend farm the daily cap exists to prevent.
 */
export function distributeChallengeSouls(candidates, count, { excludedBrefs = new Set(), dailyRemaining = Infinity } = {}) {
  const wanted = Math.min(int(count), Math.max(0, Math.floor(dailyRemaining) || 0));
  const out = [];
  for (const candidate of candidates || []) {
    if (out.length >= wanted) break;
    if (!candidate?.bref || excludedBrefs.has(candidate.bref)) continue;
    out.push({ bref: candidate.bref, name: candidate.name, nameEn: candidate.nameEn, amount: 1 });
  }
  return out;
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

function rewardRecord({ key, tier, outcome, entry, base, taper, granted, guest, today, now }) {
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
  const soulEligible = account && prior < 3;
  const excluded = new Set(Object.entries(ledger.daily.soulBrefs)
    .filter(([, n]) => int(n) >= CHALLENGE_REWARD_DAILY_PERSON_SOUL_CAP)
    .map(([bref]) => bref));
  const souls = soulEligible
    ? distributeChallengeSouls(challengeSoulCandidates(career), base.soulCount, {
        excludedBrefs: excluded,
        dailyRemaining: CHALLENGE_REWARD_DAILY_SOUL_CAP - ledger.daily.souls,
      })
    : [];
  const granted = { xp, gold, souls };
  const record = rewardRecord({ key, tier, outcome, entry, base, taper, granted, guest: !account, today, now });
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
    parts.push(en ? `Player souls: ${names}` : `阵中球员球魂：${names}`);
  }
  let note = parts.length
    ? en ? `Challenge settlement: ${parts.join(" · ")}.` : `挑战结算：${parts.join(" · ")}。`
    : en ? "Challenge settlement recorded." : "挑战结算已记录。";
  if (result.guest) {
    note += en
      ? " Account gold and player souls require an account and were not banked for this guest run."
      : " 账号金币和球员球魂需要账号，本次访客结算没有存入。";
  } else if (result.taper < 1) {
    note += en ? " Daily repeat taper applied." : " 已应用今日重复挑战递减。";
  }
  return note;
}
