// B239: challenge runs pay account progress even without a title. XP/gold are progress
// based; souls are not — only a headline standout performance earns a 20% chance ticket.
// These tests pin that distinction, the anti-farm caps, guest honesty, deterministic
// rolls, and one-settlement-per-run idempotency across re-fire and storage failure.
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
  CHALLENGE_STANDOUT_SOUL_CHANCE,
  challengeStandoutRoll,
  challengeStandoutTickets,
  rollChallengeSouls,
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

const standoutEvidence = (runId) => [
  { gameId: `${runId}:1`, seq: 1, playerId: players[0].id, bref: players[0].bref, name: players[0].name, nameEn: players[0].nameEn, types: ["scoring_hot"], facts: [{ k: "pts", v: 38 }], min: 36 },
  { gameId: `${runId}:2`, seq: 2, playerId: players[1].id, bref: players[1].bref, name: players[1].name, nameEn: players[1].nameEn, types: ["all_round"], facts: [{ k: "pts", v: 24 }], min: 35 },
  { gameId: `${runId}:3`, seq: 3, playerId: players[2].id, bref: players[2].bref, name: players[2].name, nameEn: players[2].nameEn, types: ["glass"], facts: [{ k: "reb", v: 19 }], min: 33 },
];
const withStandouts = (career) => {
  career.challengeStandoutEvidence = standoutEvidence(career.runId);
  return career;
};

test("formula: early exit, finals loss, champion and tier scaling stay inside existing economy anchors", () => {
  assert.deepEqual(calculateChallengeReward({ tier: "gold", outcome: "eliminated", wins: 0, losses: 2 }),
    { xp: 25, gold: 15, soulCount: 1, games: 2, wins: 0, losses: 2 }, "0-2 exit: one quick game's XP, ranked-loss gold, soul cap 1 if a standout ticket hits");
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

test("soul tickets: aggregate production alone earns nothing; only headline standouts qualify", () => {
  assert.equal(CHALLENGE_STANDOUT_SOUL_CHANCE, 0.2);
  assert.deepEqual(challengeStandoutTickets(run({ runId: "run-production-only" })), [],
    "a full allTeamBoard of minutes/production with no standout performance is not a soul ticket");

  const career = withStandouts(run({ runId: "run-tickets" }));
  career.challengeStandoutEvidence.push(
    { ...career.challengeStandoutEvidence[0] }, // duplicate game+player: still one ticket
    { gameId: "run-tickets:4", seq: 4, playerId: players[0].id, bref: players[0].bref, types: ["efficient", "connector", "defensive_duty", "offense_only", "defense_only", "steady"], min: 34 },
    { gameId: "run-tickets:5", seq: 5, playerId: "traded-away", bref: "traded01", types: ["scoring_hot"], min: 34 },
    { gameId: "run-tickets:6", seq: 6, playerId: players[4].id, bref: players[4].bref, types: ["scoring_hot"], min: 34 },
    { gameId: "run-tickets:7", seq: 7, playerId: players[3].id, bref: players[3].bref, types: ["scoring_hot"], min: 0 },
    { gameId: "old-tier:1", seq: 1, playerId: players[0].id, bref: players[0].bref, types: ["scoring_hot"], min: 34 },
  );
  assert.deepEqual(challengeStandoutTickets(career).map((t) => [t.bref, t.types]), [
    ["jordami01", ["scoring_hot"]],
    ["pippsc01", ["all_round"]],
    ["rodmade01", ["glass"]],
  ], "ordinary/mixed types, traded-away, generated bref, DNP and previous-tier evidence are excluded");

  const legacy = run({ runId: "run-legacy", allTeamBoard: {}, team: { name: "Hawks", players: [
    { ...players[0], highlights: [
      { gameId: "old-tier:9", opp: "A", won: true, played: true, min: 34, type: "scoring_hot", facts: [{ k: "pts", v: 40 }], secondary: [] },
      { gameId: "run-legacy:1", opp: "B", won: true, played: true, min: 34, type: "scoring_hot", facts: [{ k: "pts", v: 38 }], secondary: [] },
    ] },
    { ...players[1], highlights: [
      { gameId: "run-legacy:2", opp: "B", won: true, played: true, min: 32, type: "steady", facts: [{ k: "pts", v: 18 }], secondary: ["streak"] },
    ] },
    { ...players[2], highlights: [
      { gameId: "run-legacy:2", opp: "B", won: true, played: true, min: 30, type: "efficient", facts: [{ k: "pts", v: 22 }], secondary: ["glass"] },
    ] },
    { ...players[3], highlights: [{ gameId: "run-legacy:2", opp: "B", won: true, played: false, min: 0, type: "dnp", facts: [], secondary: [] }] },
  ] } });
  assert.deepEqual(challengeStandoutTickets(legacy).map((t) => [t.bref, t.types]), [
    ["jordami01", ["scoring_hot"]],
    ["pippsc01", ["takeover"]],
  ], "old-save fallback counts qualifying main/rich-secondary types only, from this run only");
});

test("standout rolls are deterministic: a ticket can miss, can hit, and repeats raise only that player's chance", () => {
  const missCareer = withStandouts(run({ runId: "run-reward-1" }));
  const missTickets = challengeStandoutTickets(missCareer);
  assert.ok(missTickets.every((t) => challengeStandoutRoll(t, { runId: "run-reward-1", tier: "gold" }) >= CHALLENGE_STANDOUT_SOUL_CHANCE));
  assert.deepEqual(rollChallengeSouls(missTickets, { runId: "run-reward-1", tier: "gold", cap: 2 }).souls, [],
    "three standout performances can all miss; no soul is guaranteed");

  const hitCareer = withStandouts(run({ runId: "run-farm-1" }));
  const hit = rollChallengeSouls(challengeStandoutTickets(hitCareer), { runId: "run-farm-1", tier: "gold", cap: 2 });
  assert.deepEqual(hit.souls.map((s) => s.bref), ["jordami01"]);
  assert.deepEqual(hit.souls[0].types, ["scoring_hot"], "the granted soul carries its standout evidence");

  const multi = [1, 2, 3].map((seq) => ({
    gameId: `run-multi-1:${seq}`, seq, playerId: players[0].id, bref: players[0].bref,
    name: players[0].name, nameEn: players[0].nameEn, types: ["scoring_hot"], facts: [],
  }));
  assert.ok(challengeStandoutRoll(multi[0], { runId: "run-multi-1", tier: "gold" }) >= CHALLENGE_STANDOUT_SOUL_CHANCE, "first standout misses");
  assert.deepEqual(rollChallengeSouls(multi.slice(0, 1), { runId: "run-multi-1", tier: "gold", cap: 4 }).souls, []);
  assert.deepEqual(rollChallengeSouls(multi, { runId: "run-multi-1", tier: "gold", cap: 4 }).souls.map((s) => s.bref), ["jordami01"],
    "later standout games add tickets, but the person still receives at most one soul");
  assert.deepEqual(rollChallengeSouls(multi, { runId: "run-multi-1", tier: "gold", cap: 4, excludedBrefs: new Set(["jordami01"]) }).souls, [],
    "daily per-person cap excludes before rolling");
});

test("account settlement grants XP/gold and only the standout soul that hit, once per run/tier/outcome", () => {
  const acc = createAccount("Rewards");
  const career = withStandouts(run({ runId: "run-farm-1" })); // 3 wins, 2 losses; Jordan's ticket hits, the other two miss
  const first = settleChallengeReward({ account: acc, career, outcome: "eliminated", today: "2026-12-18", now: 1000 });
  assert.equal(first.ok, true);
  assert.deepEqual(first.granted, {
    xp: 55,
    gold: 45,
    souls: [
      { bref: "jordami01", name: "Michael Jordan", nameEn: "Michael Jordan", amount: 1, types: ["scoring_hot"], gameId: "run-farm-1:1" },
    ],
  });
  assert.equal(first.soulOutcome.status, "hit");
  assert.equal(first.soulOutcome.tickets, 3);
  const saved = getAccount(acc.id);
  assert.equal(saved.axp.totalXp, 55);
  assert.equal(saved.gold, 45, "account gold, distinct from the run's c.gold budget");
  assert.deepEqual(saved.gacha.souls, { jordami01: 1 });
  assert.equal(career.gold, 520, "in-run budget is untouched by settlement");

  const refire = settleChallengeReward({ account: getAccount(acc.id), career, outcome: "eliminated", today: "2026-12-18", now: 2000 });
  assert.equal(refire.duplicate, true);
  assert.deepEqual(refire.granted, first.granted, "re-fire reports the original grant and cannot reroll");
  const after = getAccount(acc.id);
  assert.equal(after.axp.totalXp, 55);
  assert.equal(after.gold, 45);
  assert.deepEqual(after.gacha.souls, { jordami01: 1 });

  const note = challengeRewardNote(first, "zh");
  assert.match(note, /挑战结算：账号经验 \+55 · 账号金币 \+¤45 · 精彩表现球魂：Michael Jordan ×1。/);
  assert.match(challengeRewardNote(first, "en"), /Standout-performance souls: Michael Jordan ×1/);
  assert.doesNotMatch(challengeRewardNote(first, "en"), /[\u4e00-\u9fff]/);
});

test("standout miss and no-standout champion still pay XP/gold, but no souls, with honest copy", () => {
  const missAcc = createAccount("Miss");
  const miss = settleChallengeReward({
    account: missAcc,
    career: withStandouts(run({ runId: "run-reward-1" })),
    outcome: "eliminated",
    today: "2026-12-18",
    now: 1500,
  });
  assert.deepEqual([miss.granted.xp, miss.granted.gold, miss.granted.souls], [55, 45, []]);
  assert.equal(miss.soulOutcome.status, "miss");
  assert.match(challengeRewardNote(miss, "zh"), /3 次精彩表现获得球魂机会，但这次都没有抽中/);
  assert.match(challengeRewardNote(miss, "en"), /3 standout performances earned a soul chance, but none of the rolls hit/);
  assert.deepEqual(getAccount(missAcc.id).gacha?.souls || {}, {});

  const champAcc = createAccount("QuietChampion");
  const champ = settleChallengeReward({
    account: champAcc,
    career: run({ runId: "run-quiet-champ" }), // production board only, no standout evidence
    outcome: "champion",
    today: "2026-12-18",
    now: 1600,
  });
  assert.ok(champ.granted.xp > 55 && champ.granted.gold > 45, "champion XP/gold still pay");
  assert.deepEqual(champ.granted.souls, [], "a title alone does not manufacture a soul");
  assert.equal(champ.soulOutcome.status, "no-standout");
  assert.match(challengeRewardNote(champ, "zh"), /没有头条级精彩表现，因此没有获得球魂机会/);
  assert.match(challengeRewardNote(champ, "en"), /No headline standout performance/);
});

test("daily taper and soul caps stop repeated short-run farming", () => {
  const acc = createAccount("Farmer");
  const results = [];
  for (let i = 0; i < 5; i++) {
    results.push(settleChallengeReward({
      account: getAccount(acc.id),
      career: withStandouts(run({ runId: `run-farm-${i}` })),
      outcome: "eliminated",
      today: "2026-12-18",
      now: 3000 + i,
    }));
  }
  assert.deepEqual(results.map((r) => r.granted.xp), [55, 55, 27, 27, 13]);
  assert.deepEqual(results.map((r) => r.granted.gold), [45, 45, 22, 22, 11]);
  assert.deepEqual(results.map((r) => r.granted.souls.map((s) => s.bref)), [
    ["rodmade01"],
    ["jordami01"],
    ["pippsc01"],
    [],
    [],
  ], "standout hits land on different people; later repeats are blocked by the per-person daily cap / settlement limit");
  const saved = getAccount(acc.id);
  assert.equal(Object.values(saved.gacha.souls).reduce((a, b) => a + b, 0), 3, "three standout hits, each person at most once today");
  assert.match(challengeRewardNote(results[2], "zh"), /今日重复挑战递减/);
});

test("guest gets local XP only and the UI says gold/souls were not banked", () => {
  const storage = createMemoryStorage();
  const career = withStandouts(run({ runId: "run-guest-1" }));
  const first = settleChallengeReward({ account: null, career, outcome: "eliminated", today: "2026-12-18", now: 4000, storage });
  assert.equal(first.ok, true);
  assert.deepEqual(first.granted, { xp: 55, gold: 0, souls: [] });
  assert.equal(getGuestAxp(storage).totalXp, 55);
  assert.ok(storage.getItem(GUEST_CHALLENGE_REWARDS_KEY), "guest settlement ledger is stored for idempotency/taper");
  const refire = settleChallengeReward({ account: null, career, outcome: "eliminated", today: "2026-12-18", now: 5000, storage });
  assert.equal(refire.duplicate, true);
  assert.equal(getGuestAxp(storage).totalXp, 55, "guest XP does not double-pay");
  assert.equal(first.soulOutcome.status, "guest");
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

test("legacy run without runId: gold:-prefixed standout evidence still earns its soul chance (B244)", () => {
  // A run started before runId existed records evidence/highlights under "gold:<seq>".
  // Settlement stamps a fresh runId; reading tickets after that mint used to filter every
  // legacy ticket out as another run's rows (false "no standout", chance silently lost).
  const legacy = () => {
    const career = run({ bracketLog: [{ matches: [won("A"), lost("B")] }], pods: [] });
    delete career.runId;
    career.challengeStandoutEvidence = [
      { gameId: "gold:1", seq: 1, playerId: players[0].id, bref: players[0].bref, name: players[0].name, nameEn: players[0].nameEn, types: ["scoring_hot"], facts: [{ k: "pts", v: 38 }], min: 36 },
    ];
    return career;
  };
  assert.equal(challengeStandoutTickets(legacy()).length, 1, "legacy evidence is a ticket before settlement");

  const acc = createAccount("LegacyRun");
  const career = legacy();
  const first = settleChallengeReward({ account: acc, career, outcome: "eliminated", today: "2026-12-19", now: 8000 });
  assert.equal(first.ok, true);
  assert.equal(first.soulOutcome.tickets, 1, "settlement counts the legacy standout ticket");
  assert.equal(first.soulOutcome.status, "hit", "the gold:-seeded roll (0.027) hits at the 20% chance");
  assert.deepEqual(first.granted.souls.map((s) => [s.bref, s.amount]), [["jordami01", 1]]);
  assert.deepEqual(getAccount(acc.id).gacha.souls, { jordami01: 1 });
  assert.ok(career.runId, "the legacy run is stamped with a runId at settlement");

  const refire = settleChallengeReward({ account: getAccount(acc.id), career, outcome: "eliminated", today: "2026-12-19", now: 9000 });
  assert.equal(refire.duplicate, true, "re-fire stays idempotent");
  assert.deepEqual(getAccount(acc.id).gacha.souls, { jordami01: 1 }, "no double soul");

  // A reload that lost the minted runId (storage-failure retry) re-settles the same legacy
  // evidence under a different minted id: the roll is seeded by the recorded "gold:"
  // prefix, so the outcome is identical -- never a re-draw.
  const acc2 = createAccount("LegacyReload");
  const retry = settleChallengeReward({ account: acc2, career: legacy(), outcome: "eliminated", today: "2026-12-19", now: 9500 });
  assert.deepEqual(retry.granted.souls.map((s) => s.bref), ["jordami01"], "same legacy evidence, same roll");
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
