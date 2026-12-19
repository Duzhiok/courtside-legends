// B239 Legends Cup seam: the cup records appearance/production + whole-cup standout
// evidence in its own save and settles through the shared challenge-reward module.
// Souls stay a 20% seeded chance on headline performances only -- never deterministic
// for minutes/production, never guaranteed by a title, never re-drawn on re-settle.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";
import { PLAYERS, seasonToCard } from "../js/data/players.js";
import {
  POOL, teamOf, newLegendsCup, pendingMatch, applyGame, statusOf,
  exportLegendsCup, restoreLegendsCup,
} from "../js/modes/legendsCup.js";

globalThis.localStorage = createMemoryStorage();
const { createAccount, getAccount } = await import("../js/data/account.js");
const { getGuestAxp } = await import("../js/data/accountLevel.js");
const {
  calculateChallengeReward, challengeRewardNote, challengeStandoutRoll,
  CHALLENGE_STANDOUT_SOUL_CHANCE, settleLegendsCupReward,
} = await import("../js/data/challengeRewards.js");

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
for (const year of new Set(POOL.map((d) => d.year))) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
}

const USER = "1996-CHI";
const players = () => teamOf(USER).players;
const quiet = { min: 30, pts: 14, reb: 5, ast: 4, stl: 1, blk: 0, tov: 2, fgm: 6, fga: 13 };
const headline = { min: 36, pts: 46, reb: 8, ast: 6, stl: 2, blk: 1, tov: 3, fgm: 17, fga: 26 };
const dnp = { min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, fgm: 0, fga: 0 };

/** A finished-game snapshot: player[0] gets `starLine`, player[1] a quiet night, the rest DNP. */
function snap(m, youWin, starLine = quiet) {
  const roster = players().map((p, i) => ({ id: p.id, stats: i === 0 ? starLine : i === 1 ? quiet : dnp }));
  const mine = { roster };
  const theirs = { roster: [] };
  const youHome = m.youSide === "home";
  return {
    score: youHome === youWin ? { home: 110, away: 100 } : { home: 100, away: 110 },
    home: youHome ? mine : theirs,
    away: youHome ? theirs : mine,
  };
}

/** Play a 4-team cup to the title (or out in the semi), one star line per round. */
function playCup(seed, { winAll = true, lines = [headline, headline] } = {}) {
  let t = newLegendsCup({ userId: USER, size: 4, seed });
  let round = 0;
  while (pendingMatch(t)) {
    const m = pendingMatch(t);
    t = applyGame(t, m.id, snap(m, winAll, lines[Math.min(round, lines.length - 1)])).t;
    round += 1;
    if (!winAll) break;
  }
  return t;
}

const exp = (t) => JSON.parse(JSON.stringify(exportLegendsCup(t)));
const settle = (account, t, extra = {}) => settleLegendsCupReward({
  account, cup: t, players: players(), today: "2026-12-18", now: 1000, ...extra,
});

test("formula: Legends Cup is priced like Gold/custom (multiplier 1, soul cap 4), finals/title mapped from the bracket", () => {
  assert.deepEqual(calculateChallengeReward({ tier: "legends", outcome: "eliminated", wins: 0, losses: 1 }),
    { xp: 25, gold: 15, soulCount: 1, games: 1, wins: 0, losses: 1 }, "first-round exit: one quick game's XP, ranked-loss gold");
  assert.deepEqual(calculateChallengeReward({ tier: "legends", outcome: "eliminated", wins: 1, losses: 1, finals: true }),
    { xp: 75, gold: 55, soulCount: 2, games: 2, wins: 1, losses: 1 }, "losing the final still pays the finals step");
  assert.deepEqual(calculateChallengeReward({ tier: "legends", outcome: "champion", wins: 2, losses: 0, finals: true }),
    { xp: 185, gold: 135, soulCount: 3, games: 2, wins: 2, losses: 0 }, "4-team title");
  assert.deepEqual(calculateChallengeReward({ tier: "legends", outcome: "champion", wins: 4, losses: 0, finals: true }),
    { xp: 205, gold: 155, soulCount: 4, games: 4, wins: 4, losses: 0 },
    "16-team title stays under a Gold title (235 XP) and far under champ7 (430)");
});

test("evidence accumulates across rounds, appearance is per-player, and both survive export/restore", () => {
  const t = playCup("accum-1");
  assert.equal(statusOf(t), "champion");
  const star = players()[0];
  assert.equal(t.reward.runId, t.cup.id);
  assert.equal(t.reward.evidence.length, 2, "one standout ticket per headline game");
  assert.deepEqual(t.reward.evidence.map((r) => [r.gameId, r.playerId]),
    [[`${t.cup.id}:r1`, star.id], [`${t.cup.id}:r2`, star.id]]);
  assert.ok(t.reward.evidence.every((r) => r.types.length >= 1 && r.bref === star.bref && r.min === 36));
  const app = t.reward.appearance[star.id];
  assert.deepEqual([app.games, app.min, app.pts], [2, 72, 92], "appearance/production accumulates over the whole cup");
  assert.equal(t.reward.appearance[players()[1].id].games, 2, "the quiet starter also accumulated");
  assert.equal(t.reward.appearance[players()[2].id], undefined, "DNP is not an appearance");
  assert.equal(t.reward.unrecordedGames, 0);

  const back = restoreLegendsCup(exp(t));
  assert.deepEqual(back.reward, t.reward, "the reward block round-trips through the cup save");
  // Re-applying a settled match records nothing twice.
  const again = applyGame(back, back.cup.rounds[0].find((m) => m.a === USER || m.b === USER).id, snap(pendingMatch(t) || { youSide: "home" }, true));
  assert.equal(again.settled, false);
  assert.equal(again.t.reward.evidence.length, 2);
});

test("champion settlement pays XP/gold once; the soul is the seeded standout chance and cannot re-draw", () => {
  // Find a seed whose star tickets hit, and one whose miss, by the module's own roll.
  const rollOf = (t) => Math.min(...t.reward.evidence.map((ticket) =>
    challengeStandoutRoll(ticket, { runId: t.reward.runId, tier: "legends" })));
  let hitCup = null;
  let missCup = null;
  for (let i = 0; i < 200 && (!hitCup || !missCup); i++) {
    const t = playCup(`seed-${i}`);
    if (rollOf(t) < CHALLENGE_STANDOUT_SOUL_CHANCE) hitCup = hitCup || t;
    else missCup = missCup || t;
  }
  assert.ok(hitCup && missCup, "both a hit and a miss exist in seed space (no guarantee either way)");

  const acc = createAccount("CupHit");
  const first = settle(acc, hitCup);
  assert.equal(first.ok, true);
  assert.equal(first.tier, "legends");
  assert.deepEqual([first.granted.xp, first.granted.gold], [185, 135]);
  assert.deepEqual(first.granted.souls.map((s) => [s.bref, s.amount]), [[players()[0].bref, 1]],
    "two headline games raise the chance but the person still receives at most one soul");
  assert.equal(first.soulOutcome.status, "hit");
  assert.equal(hitCup.reward.settlement.key, first.key, "the settlement marker is stored on the cup");
  const saved = getAccount(acc.id);
  assert.deepEqual([saved.axp.totalXp, saved.gold, saved.gacha.souls[players()[0].bref]], [185, 135, 1]);

  const refire = settle(getAccount(acc.id), restoreLegendsCup(exp(hitCup)));
  assert.equal(refire.duplicate, true, "refresh/restore re-settle is a duplicate read");
  assert.deepEqual(refire.granted, first.granted, "the original grant is reported, never re-rolled");
  assert.equal(getAccount(acc.id).gold, 135, "no second payout");

  const missAcc = createAccount("CupMiss");
  const miss = settle(missAcc, missCup);
  assert.deepEqual([miss.granted.xp, miss.granted.gold, miss.granted.souls], [185, 135, []],
    "a champion whose tickets all miss still gets XP/gold and no soul");
  assert.equal(miss.soulOutcome.status, "miss");
  assert.match(challengeRewardNote(miss, "zh"), /精彩表现获得球魂机会，但这次都没有抽中/);
  assert.doesNotMatch(challengeRewardNote(miss, "en"), /[一-鿿]/);
});

test("no standout evidence: XP/gold still pay, zero souls, honest bilingual copy", () => {
  const t = playCup("quiet-1", { lines: [quiet, quiet] });
  assert.equal(t.reward.evidence.length, 0, "quiet nights and aggregate production earn no ticket");
  const acc = createAccount("CupQuiet");
  const result = settle(acc, t);
  assert.deepEqual([result.granted.xp, result.granted.gold, result.granted.souls], [185, 135, []]);
  assert.equal(result.soulOutcome.status, "no-standout");
  assert.equal(result.soulOutcome.evidenceComplete, true);
  assert.match(challengeRewardNote(result, "zh"), /没有头条级精彩表现，因此没有获得球魂机会/);
  assert.match(challengeRewardNote(result, "en"), /No headline standout performance this run/);
});

test("old save without the reward block restores, plays on, and never fabricates evidence for earlier games", () => {
  let t = newLegendsCup({ userId: USER, size: 4, seed: "legacy-1" });
  const semi = pendingMatch(t);
  t = applyGame(t, semi.id, snap(semi, true, headline)).t; // a headline semi, played pre-recording
  const raw = exp(t);
  delete raw.reward; // the save shape from before this seam
  const back = restoreLegendsCup(raw);
  assert.ok(back, "an old cup save still restores");
  assert.equal(back.reward.unrecordedGames, 1, "the semi is unknown evidence, not a quiet night");
  assert.deepEqual(back.reward.evidence, [], "no evidence is invented for the unrecorded game");
  assert.deepEqual(back.reward.appearance, {});

  const fin = pendingMatch(back);
  const done = applyGame(back, fin.id, snap(fin, true, quiet)).t;
  assert.equal(statusOf(done), "champion");
  const acc = createAccount("CupLegacy");
  const result = settle(acc, done);
  assert.deepEqual([result.granted.xp, result.granted.gold, result.granted.souls], [185, 135, []],
    "XP/gold pay in full from the bracket; the unrecorded headline semi earns no ticket");
  assert.equal(result.soulOutcome.evidenceComplete, false);
  assert.match(challengeRewardNote(result, "zh"), /记录功能上线前已打的比赛无法追溯/);
  assert.match(challengeRewardNote(result, "en"), /games played before recording existed cannot be counted/);
});

test("eliminated guest: local XP only, gold/souls honestly not banked, no double-pay; mid-cup settles nothing", () => {
  const storage = createMemoryStorage();
  const t = playCup("guest-1", { winAll: false, lines: [headline] });
  assert.equal(statusOf(t), "out");
  const first = settle(null, t, { storage });
  assert.equal(first.ok, true);
  assert.deepEqual(first.granted, { xp: 25, gold: 0, souls: [] });
  assert.equal(first.soulOutcome.status, "guest");
  assert.match(challengeRewardNote(first, "zh"), /账号金币和球员球魂需要账号，本次访客结算没有存入/);
  const refire = settle(null, restoreLegendsCup(exp(t)), { storage });
  assert.equal(refire.duplicate, true);
  assert.equal(getGuestAxp(storage).totalXp, 25, "guest XP does not double-pay");

  const mid = newLegendsCup({ userId: USER, size: 4, seed: "mid-1" });
  assert.equal(settle(null, mid, { storage }), null, "a cup still being played settles nothing");
});

test("corrupt reward rows are cleaned, not fatal; foreign/non-standout evidence is dropped", () => {
  const t = playCup("corrupt-1");
  const raw = exp(t);
  raw.reward.evidence.push(
    { gameId: "someone-else:1", seq: 1, playerId: players()[0].id, types: ["scoring_hot"], min: 36 },
    { gameId: `${t.cup.id}:r9`, seq: 9, playerId: players()[0].id, types: ["efficient", "steady"], min: 36 },
    { gameId: `${t.cup.id}:r1`, seq: 1, playerId: players()[0].id, types: ["scoring_hot"], min: 36 }, // duplicate ticket
    "garbage",
  );
  raw.reward.appearance.junk = { nope: true };
  raw.reward.settlement = { nope: true };
  const back = restoreLegendsCup(raw);
  assert.ok(back, "the cup itself still restores");
  assert.equal(back.reward.evidence.length, 2, "only this cup's deduped headline tickets survive");
  assert.equal(back.reward.appearance.junk, undefined);
  assert.equal(back.reward.settlement, null, "a settlement without a key is not trusted");
});
