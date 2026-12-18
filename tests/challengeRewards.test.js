// B239: challenge runs pay account progress even without a title. These tests pin the
// formula against the existing XP/gold/soul economy, the anti-farm caps, guest honesty,
// and one-settlement-per-run idempotency across result re-fire and storage failure.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();
const { createAccount, getAccount } = await import("../js/data/account.js");
const { getGuestAxp } = await import("../js/data/accountLevel.js");
const {
  GUEST_CHALLENGE_REWARDS_KEY,
  calculateChallengeReward,
  challengeRewardNote,
  challengeRewardTaper,
  challengeSoulCandidates,
  distributeChallengeSouls,
  settleChallengeReward,
} = await import("../js/data/challengeRewards.js");

const won = (opp) => ({ yours: true, done: true, winner: { name: "Hawks", bracketId: "you" }, loser: { name: opp, bracketId: "x" } });
const lost = (opp) => ({ yours: true, done: true, winner: { name: opp, bracketId: "x" }, loser: { name: "Hawks", bracketId: "you" } });
const players = [
  { id: "jordami01-1996-chi", bref: "jordami01", name: "Michael Jordan", nameEn: "Michael Jordan" },
  { id: "pippsc01-1996-chi", bref: "pippsc01", name: "Scottie Pippen", nameEn: "Scottie Pippen" },
  { id: "rodmade01-1996-chi", bref: "rodmade01", name: "Dennis Rodman", nameEn: "Dennis Rodman" },
  { id: "bench01-1996-chi", bref: "benchx01", name: "Bench", nameEn: "Bench" },
  { id: "generated-2026-1", bref: "generated-2026-1", name: "Generated", nameEn: "Generated" },
];
const board = {
  "jordami01-1996-chi": { id: "jordami01-1996-chi", teamId: "you", bref: "jordami01", name: "Michael Jordan", min: 180, pts: 160, reb: 35, ast: 30, stl: 10, blk: 5 },
  "pippsc01-1996-chi": { id: "pippsc01-1996-chi", teamId: "you", bref: "pippsc01", name: "Scottie Pippen", min: 175, pts: 100, reb: 45, ast: 35, stl: 12, blk: 6 },
  "rodmade01-1996-chi": { id: "rodmade01-1996-chi", teamId: "you", bref: "rodmade01", name: "Dennis Rodman", min: 150, pts: 40, reb: 90, ast: 15, stl: 6, blk: 3 },
  "bench01-1996-chi": { id: "bench01-1996-chi", teamId: "you", bref: "benchx01", name: "Bench", min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 },
  "generated-2026-1": { id: "generated-2026-1", teamId: "you", bref: "generated-2026-1", name: "Generated", min: 90, pts: 80, reb: 20, ast: 20, stl: 4, blk: 2 },
  "opp01": { id: "opp01", teamId: "x", bref: "oppopp01", name: "Opponent", min: 180, pts: 150, reb: 30, ast: 30, stl: 5, blk: 5 },
};
const run = (extra = {}) => ({
  kind: "career",
  challengeTier: "gold",
  stageSize: 8,
  round: 2,
  gold: 520,
  runId: `run-${Math.random().toString(36).slice(2)}`,
  bracketLog: [{ matches: [won("A"), won("B"), won("C"), lost("D")] }],
  pods: [{ openerA: lost("E"), openerB: null, winnersMatch: null, revivalMatch: null, deciderMatch: null }],
  team: { name: "Hawks", players: structuredClone(players) },
  allTeamBoard: structuredClone(board),
  ...extra,
});

test("formula: early exit, finals loss, champion and tier scaling stay inside existing economy anchors", () => {
  assert.deepEqual(calculateChallengeReward({ tier: "gold", outcome: "eliminated", wins: 0, losses: 2 }),
    { xp: 25, gold: 15, soulCount: 0, games: 2, wins: 0, losses: 2 }, "0-2 exit: one quick game's XP, ranked-loss gold, no farmable soul");
  assert.deepEqual(calculateChallengeReward({ tier: "gold", outcome: "eliminated", wins: 1, losses: 2 }),
    { xp: 35, gold: 25, soulCount: 1, games: 3, wins: 1, losses: 2 });
  assert.deepEqual(calculateChallengeReward({ tier: "gold", outcome: "eliminated", wins: 6, losses: 2, finals: true }),
    { xp: 125, gold: 105, soulCount: 4, games: 8, wins: 6, losses: 2 }, "finals loss is meaningful but below a season+playoff XP bundle");
  assert.deepEqual(calculateChallengeReward({ tier: "gold", outcome: "champion", wins: 7, losses: 1, finals: true }),
    { xp: 235, gold: 185, soulCount: 4, games: 8, wins: 7, losses: 1 });
  assert.deepEqual(calculateChallengeReward({ tier: "playoff15", outcome: "champion", wins: 6, losses: 1, finals: true }),
    { xp: 338, gold: 263, soulCount: 5, games: 7, wins: 6, losses: 1 });
  assert.deepEqual(calculateChallengeReward({ tier: "champ7", outcome: "champion", wins: 5, losses: 1, finals: true }),
    { xp: 430, gold: 330, soulCount: 5, games: 6, wins: 5, losses: 1 }, "hardest title approaches, but does not exceed, the 500 championship XP anchor (soul cap is 6)");
  assert.equal(calculateChallengeReward({ tier: "custom", outcome: "champion", wins: 7, losses: 0, finals: true }).xp, 235, "custom budget challenge uses Gold-tier sizing");
  assert.deepEqual(calculateChallengeReward({ tier: "gold", outcome: "eliminated", wins: 0, losses: 0 }),
    { xp: 0, gold: 0, soulCount: 0, games: 0, wins: 0, losses: 0 }, "entering/quitting before a game pays nothing");
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(challengeRewardTaper), [1, 1, 0.5, 0.5, 0.25, 0.25]);
});

test("soul candidates: only final-roster historical players who actually played, weighted deterministically", () => {
  const candidates = challengeSoulCandidates(run());
  assert.deepEqual(candidates.map((c) => c.bref), ["jordami01", "pippsc01", "rodmade01"],
    "bench (0 min), generated bref and opponent are excluded; production orders the rest");
  assert.deepEqual(distributeChallengeSouls(candidates, 2).map((s) => s.bref), ["jordami01", "pippsc01"]);
  assert.deepEqual(distributeChallengeSouls(candidates, 4, { excludedBrefs: new Set(["jordami01"]), dailyRemaining: 1 }).map((s) => s.bref),
    ["pippsc01"], "daily person cap and daily total cap both bind; no repeat fills the gap");
  const legacy = run({ allTeamBoard: {}, team: { name: "Hawks", players: [
    { ...players[0], highlights: [{ played: true, min: 32 }, { played: false, min: 0 }] },
    { ...players[3], highlights: [{ played: false, min: 0 }] },
  ] } });
  assert.deepEqual(challengeSoulCandidates(legacy).map((c) => c.bref), ["jordami01"], "highlights are the old-save fallback; DNP is not participation");
});

test("account settlement grants XP, account gold and named souls once per run/tier/outcome", () => {
  const acc = createAccount("Rewards");
  const career = run({ runId: "run-reward-1" }); // 3 wins, 2 losses
  const first = settleChallengeReward({ account: acc, career, outcome: "eliminated", today: "2026-12-18", now: 1000 });
  assert.equal(first.ok, true);
  assert.deepEqual(first.granted, {
    xp: 55,
    gold: 45,
    souls: [
      { bref: "jordami01", name: "Michael Jordan", nameEn: "Michael Jordan", amount: 1 },
      { bref: "pippsc01", name: "Scottie Pippen", nameEn: "Scottie Pippen", amount: 1 },
    ],
  });
  const saved = getAccount(acc.id);
  assert.equal(saved.axp.totalXp, 55);
  assert.equal(saved.gold, 45, "account gold, distinct from the run's c.gold budget");
  assert.deepEqual(saved.gacha.souls, { jordami01: 1, pippsc01: 1 });
  assert.equal(career.gold, 520, "in-run budget is untouched by settlement");

  const refire = settleChallengeReward({ account: getAccount(acc.id), career, outcome: "eliminated", today: "2026-12-18", now: 2000 });
  assert.equal(refire.duplicate, true);
  assert.deepEqual(refire.granted, first.granted, "re-fire reports the original grant, not a second one");
  const after = getAccount(acc.id);
  assert.equal(after.axp.totalXp, 55);
  assert.equal(after.gold, 45);
  assert.deepEqual(after.gacha.souls, { jordami01: 1, pippsc01: 1 });

  const note = challengeRewardNote(first, "zh");
  assert.match(note, /挑战结算：账号经验 \+55 · 账号金币 \+¤45 · 阵中球员球魂：Michael Jordan ×1、Scottie Pippen ×1。/);
  assert.doesNotMatch(challengeRewardNote(first, "en"), /[\u4e00-\u9fff]/);
});

test("daily taper and soul caps stop repeated short-run farming", () => {
  const acc = createAccount("Farmer");
  const results = [];
  for (let i = 0; i < 5; i++) {
    results.push(settleChallengeReward({
      account: getAccount(acc.id),
      career: run({ runId: `run-farm-${i}` }),
      outcome: "eliminated",
      today: "2026-12-18",
      now: 3000 + i,
    }));
  }
  assert.deepEqual(results.map((r) => r.granted.xp), [55, 55, 27, 27, 13]);
  assert.deepEqual(results.map((r) => r.granted.gold), [45, 45, 22, 22, 11]);
  assert.deepEqual(results.map((r) => r.granted.souls.map((s) => s.bref)), [
    ["jordami01", "pippsc01"],
    ["rodmade01"],
    [],
    [],
    [],
  ], "per-person daily cap spreads souls across the played roster, then no eligible person remains today");
  const saved = getAccount(acc.id);
  assert.equal(Object.values(saved.gacha.souls).reduce((a, b) => a + b, 0), 3, "only three eligible played people exist, each at most once today");
  assert.match(challengeRewardNote(results[2], "zh"), /今日重复挑战递减/);
});

test("guest gets local XP only and the UI says gold/souls were not banked", () => {
  const storage = createMemoryStorage();
  const career = run({ runId: "run-guest-1" });
  const first = settleChallengeReward({ account: null, career, outcome: "eliminated", today: "2026-12-18", now: 4000, storage });
  assert.equal(first.ok, true);
  assert.deepEqual(first.granted, { xp: 55, gold: 0, souls: [] });
  assert.equal(getGuestAxp(storage).totalXp, 55);
  assert.ok(storage.getItem(GUEST_CHALLENGE_REWARDS_KEY), "guest settlement ledger is stored for idempotency/taper");
  const refire = settleChallengeReward({ account: null, career, outcome: "eliminated", today: "2026-12-18", now: 5000, storage });
  assert.equal(refire.duplicate, true);
  assert.equal(getGuestAxp(storage).totalXp, 55, "guest XP does not double-pay");
  assert.match(challengeRewardNote(first, "zh"), /账号金币和球员球魂需要账号，本次访客结算没有存入/);
  assert.match(challengeRewardNote(first, "en"), /require an account and were not banked/);
});

test("zero-game and storage-failure settlements pay nothing and remain retryable", () => {
  const acc = createAccount("Retry");
  const empty = run({ runId: "run-empty", bracketLog: [], pods: [] });
  assert.equal(settleChallengeReward({ account: acc, career: empty, outcome: "eliminated", today: "2026-12-18" }).reason, "no-games");
  assert.equal(getAccount(acc.id).gold || 0, 0);

  const real = globalThis.localStorage;
  const career = run({ runId: "run-storage-fail" });
  globalThis.localStorage = {
    getItem: (k) => real.getItem(k),
    setItem: () => { throw new Error("quota"); },
    removeItem: (k) => real.removeItem(k),
  };
  const failed = settleChallengeReward({ account: getAccount(acc.id), career, outcome: "eliminated", today: "2026-12-18", now: 6000 });
  globalThis.localStorage = real;
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.granted, { xp: 0, gold: 0, souls: [] });
  assert.equal(career.challengeRewardSettlement, undefined, "failed settlement is not marked done on the run");
  assert.equal(getAccount(acc.id).gold || 0, 0, "failed account write grants nothing on disk");

  const retry = settleChallengeReward({ account: getAccount(acc.id), career, outcome: "eliminated", today: "2026-12-18", now: 7000 });
  assert.equal(retry.ok, true);
  assert.equal(getAccount(acc.id).gold, 45, "retry after storage recovers pays exactly once");
});

test("wiring: champion and eliminated result screens settle, and leaving/advancing retries first", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  assert.match(app, /settleFinishedChallengeReward\(c, "champion"\)/);
  assert.match(app, /settleFinishedChallengeReward\(c, "eliminated"\)/);
  assert.match(app, /challengeRewardNote\(rewardResult, getLang\(\)\)/);
  assert.match(app, /if \(!ensureChallengeRewardSettled\(c, "champion"\)\) return;\s+c\.pendingChallenge = null;\s+beginCareerChallengeTier\(nextTier\)/);
  assert.match(app, /if \(ensureChallengeRewardSettled\(c, "eliminated"\)\) leaveFinishedChallenge\(c, "eliminated"\)/);
  assert.match(app, /if \(ensureChallengeRewardSettled\(c, "champion"\)\) leaveFinishedChallenge\(c, "champion"\)/);
});
