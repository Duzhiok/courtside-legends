/**
 * B160 C4a: the way back for a hero the coach has stopped playing. A weekly tryout (one real GameSim, goals that fit what he is) that
 * pays a limited amount of trust and two games one tier up when passed, takes nothing when failed, and counts for no stats, awards or
 * honours. No trust floor, no promised minutes.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { playTryout } from "../js/reborn/tryout.js";
import { GOALS_NEEDED, STREAK_NEEDED, TRYOUT_BOOST_GAMES, TRYOUT_TRUST, evaluateTryout, tryoutBlocker, tryoutBoostLeft, tryoutType, unplayedStreak } from "../js/reborn/tryoutRules.js";
import { expectedGameScore } from "../js/reborn/trust.js";
import { recoveryHtml } from "../js/ui/reborn/recoveryView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;
const cold = (reborn, year, n = 3) => ({ ...reborn, player: { ...reborn.player, seasonLog: Array.from({ length: n }, (_, i) => ({ year, game: i + 1, min: 0 })) } });
const fresh = (tag) => {
  const reborn = createRebornState(`tryout-${tag}`, ROWS);
  const season = { ...buildSeason(reborn, ROWS), league: false };
  return { reborn, season, year: season.year };
};
const line = (o = {}) => ({ min: 28, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fgm: 0, fga: 0, gs: 0, ...o });

test("1. a tryout is offered only after three games in a row too short to be judged, and once a week", () => {
  assert.equal(STREAK_NEEDED, 3);
  assert.equal(unplayedStreak([]), 0);
  assert.equal(unplayedStreak([{ min: 20 }, { min: 0 }, { min: 2 }]), 2, "only the trailing run counts");
  assert.equal(unplayedStreak([{ min: 0 }, { min: 0 }, { min: 9 }]), 0, "one real game ends it");
  assert.equal(unplayedStreak([{ min: 2.9 }, { min: 3 }]), 0, "3 minutes is enough to be judged");
  const r = (log, tryout) => ({ player: { seasonLog: log, tryout } });
  const cold3 = [{ min: 0 }, { min: 0 }, { min: 1 }];
  assert.equal(tryoutBlocker(r(cold3.slice(1)), { year: 1997, week: 2 }), "no-streak");
  assert.equal(tryoutBlocker(r(cold3), { year: 1997, week: 2 }), null);
  assert.equal(tryoutBlocker(r(cold3, { year: 1997, week: 2 }), { year: 1997, week: 2 }), "used", "this week's is taken");
  assert.equal(tryoutBlocker(r(cold3, { year: 1997, week: 2 }), { year: 1997, week: 3 }), null, "next week");
  assert.equal(tryoutBlocker(r(cold3, { year: 1997, week: 2 }), { year: 1998, week: 2 }), null, "the same week number of another season is another week");
});

test("2. what he is judged on fits what he is: a defender is not asked to score", () => {
  const big = { pos: "C", scoring: 40, defense: 70 };
  assert.equal(tryoutType(big), "big");
  const defender = { pos: "SG", scoring: 45, three: 45, mid: 45, paint: 45, pass: 40, handle: 40, defense: 70, perimDef: 75, steal: 75, block: 40 };
  const playmaker = { pos: "PG", scoring: 50, three: 50, mid: 50, paint: 50, pass: 85, handle: 85, defense: 40, perimDef: 40, steal: 40, block: 20 };
  const scorer = { pos: "SG", scoring: 80, three: 80, mid: 80, paint: 70, pass: 50, handle: 50, defense: 40, perimDef: 40, steal: 40, block: 20 };
  assert.deepEqual([tryoutType(defender), tryoutType(playmaker), tryoutType(scorer)], ["defender", "playmaker", "scorer"]);
  const d = evaluateTryout("defender", line({ pts: 0, stl: 2, blk: 1, tov: 1, pf: 2 }));
  assert.equal(d.passed, true, "no points at all, and he passes on stocks and clean play");
  assert.ok(!d.goals.some((g) => g.id === "pts"), "a defender has no scoring goal");
  assert.equal(evaluateTryout("scorer", line({ pts: 20, fgm: 8, fga: 9, gs: 15 })).passed, true);
  assert.equal(evaluateTryout("scorer", line({ pts: 9, fgm: 2, fga: 12, gs: 1 })).passed, false, "one goal of three is not enough");
  assert.equal(GOALS_NEEDED, 2);
  assert.equal(evaluateTryout("scorer", line({ pts: 9 })).goals.filter((g) => g.met).length, 1);
  assert.equal(evaluateTryout("big", line({ reb: 10, stl: 1, blk: 2 })).passed, true);
  assert.equal(evaluateTryout("playmaker", line({ ast: 6, tov: 5, gs: 3 })).passed, false, "assists alone: one goal of three");
});

test("3. a tryout is one real game, and it counts for nothing: only trust and its own record change, in a copy", async () => {
  const { reborn, season, year } = fresh("iso-1");
  const start = cold(reborn, year);
  const beforeRun = structuredClone(start);
  const beforeSeason = structuredClone(season);
  const out = await playTryout(start, season, ROWS, 1);
  assert.deepEqual(start, beforeRun, "the run it was given is not touched");
  assert.deepEqual(season, beforeSeason, "no season, no standings, no schedule moved");
  assert.ok(out.report.line.min >= 20, `he plays real minutes (${out.report.line.min})`);
  assert.ok(out.report.score.a > 40 && out.report.score.b > 40, "a real game was played");
  const gain = out.report.passed ? TRYOUT_TRUST : 0;
  assert.equal(out.reborn.player.coachTrust, Math.min(100, start.player.coachTrust + gain));
  const strip = (r) => ({ ...r, player: { ...r.player, coachTrust: 0, tryout: null } });
  assert.deepEqual(strip(out.reborn), strip(start), "everything else (season log, honours, awakening, proficiency, fragments, relationships) is exactly as it was");
  assert.deepEqual(out.reborn.player.seasonLog, start.player.seasonLog, "not a line in his career log");
  assert.deepEqual([out.reborn.player.tryout.week, out.reborn.player.tryout.passed, out.reborn.player.tryout.boostLeft], [1, out.report.passed, out.report.passed ? TRYOUT_BOOST_GAMES : 0]);
  const again = await playTryout(start, season, ROWS, 1);
  assert.deepEqual(again.report.line, out.report.line, "same run, same week: the same game (no re-rolling by reloading)");
});

test("4. passing pays limited trust and failing takes nothing; one a week; both outcomes happen", async () => {
  const seen = { pass: null, fail: null };
  for (let h = 1; h <= 40 && !(seen.pass && seen.fail); h++) {
    const { reborn, season, year } = fresh(`mix-${h}`);
    const out = await playTryout(cold(reborn, year), season, ROWS, 1);
    seen[out.report.passed ? "pass" : "fail"] ??= { out, before: reborn.player.coachTrust, year, season, reborn };
  }
  assert.ok(seen.pass && seen.fail, "a real hero can pass and a real hero can fail: it is not a given either way");
  assert.equal(seen.pass.out.reborn.player.coachTrust, seen.pass.before + TRYOUT_TRUST);
  assert.equal(seen.pass.out.report.trustAfter - seen.pass.out.report.trustBefore, TRYOUT_TRUST);
  assert.equal(seen.fail.out.reborn.player.coachTrust, seen.fail.before, "a failed tryout costs nothing");
  assert.equal(seen.fail.out.reborn.player.tryout.boostLeft, 0);
  const { out, year, season } = seen.pass;
  await assert.rejects(() => playTryout(cold(out.reborn, year), season, ROWS, 1), /tryout unavailable: used/, "once a week");
  const next = await playTryout(cold(out.reborn, year), season, ROWS, 2);
  assert.equal(next.report.week, 2, "next week it is open again");
  await assert.rejects(() => playTryout(fresh("none").reborn, season, ROWS, 1), /no-streak/, "no tryout without the streak");
  const top = fresh("cap");
  const rich = cold({ ...top.reborn, player: { ...top.reborn.player, coachTrust: 99 } }, top.year);
  const capped = await playTryout(rich, top.season, ROWS, 1);
  assert.ok(capped.reborn.player.coachTrust <= 100, "trust never passes its ceiling");
});

test("5. the games after a passed tryout are played one tier up but judged at his real tier, for the number of games promised", async () => {
  const { reborn, year, season } = fresh("boost-1");
  const base = { ...reborn, player: { ...reborn.player, coachTrust: 31, seasonLog: [] } }; // bench tier
  const boosted = { ...base, player: { ...base.player, tryout: { year, week: 1, passed: true, boostLeft: 2 } } };
  const a = await playGame(boosted, season, ROWS, {});
  assert.deepEqual([a.report.tryoutBoost.baseRole, a.report.tryoutBoost.role, a.report.tryoutBoost.left], ["bench", "rotation", 1]);
  assert.equal(tryoutBoostLeft(a.reborn), 1, "one boosted game is used up");
  const perf = a.report.trustParts.find((p) => p.kind === "performance");
  assert.ok(perf, "he played enough to be judged");
  assert.equal(perf.expected, expectedGameScore("bench"), "judged at the real tier, not the lifted one");
  assert.notEqual(expectedGameScore("rotation"), expectedGameScore("bench"), "the two tiers really differ, so this check can fail");
  const b = await playGame(a.reborn, { ...season, index: season.index + 1 }, ROWS, {});
  assert.equal(b.report.tryoutBoost.left, 0);
  const c = await playGame(b.reborn, { ...season, index: season.index + 2 }, ROWS, {});
  assert.equal(c.report.tryoutBoost, null, "after the promised games it is over");
  const plain = await playGame(base, season, ROWS, {});
  assert.equal(plain.report.tryoutBoost, null);
});

test("6. the recovery card: where he stands, what he is judged on, what passing and failing do; in both languages, escaped, no promise", async () => {
  const { reborn, year, season } = fresh("view-1");
  const card = { pos: "SG", scoring: 45, three: 45, mid: 45, paint: 45, pass: 40, handle: 40, defense: 70, perimDef: 75, steal: 75, block: 40 };
  assert.equal(recoveryHtml({ reborn, year, week: 1, card, lang: "zh" }), "", "no streak, nothing to recover from: no card");
  const c = cold(reborn, year);
  const zh = recoveryHtml({ reborn: c, year, week: 1, card, lang: "zh" });
  assert.match(zh, /data-testid="recovery"/);
  assert.match(zh, /连续 3 场上场不足 3 分钟/);
  assert.match(zh, /防守型球员/);
  assert.match(zh, /data-tryout="1"/);
  assert.match(zh, /不计入正式数据、奖项或荣誉，也不保证任何上场时间/);
  assert.match(zh, /没通过：什么都不会扣/);
  const en = recoveryHtml({ reborn: c, year, week: 1, card, lang: "en" });
  assert.match(en, /3 games in a row under 3 minutes/);
  assert.match(en, /a defensive player/);
  assert.match(en, /promises no minutes/);
  assert.ok(!CJK.test(en), `English is English: ${(en.match(CJK) || [""])[0]}`);
  const used = { ...c, player: { ...c.player, tryout: { year, week: 1, passed: false, boostLeft: 0 } } };
  const usedHtml = recoveryHtml({ reborn: used, year, week: 1, card, lang: "en" });
  assert.ok(!/data-tryout/.test(usedHtml), "this week's is taken: no button");
  assert.match(usedHtml, /come back next week/);
  const out = await playTryout(c, season, ROWS, 1);
  const done = recoveryHtml({ reborn: out.reborn, year, week: 1, card, report: out.report, lang: "en" });
  assert.match(done, /data-testid="recovery-result"/);
  assert.ok(!/data-tryout/.test(done));
  assert.match(done, out.report.passed ? /one tier up/ : /Nothing is taken/);
  assert.ok(!CJK.test(done));
  const boostOnly = recoveryHtml({ reborn: { ...reborn, player: { ...reborn.player, seasonLog: [], tryout: { year, week: 1, passed: true, boostLeft: 2 } } }, year, week: 2, card, lang: "zh" });
  assert.match(boostOnly, /data-testid="recovery-boost"/, "while the promised games are still to come the card says so, even once he is playing");
  const evil = recoveryHtml({ reborn: c, year, week: 1, card: { ...card, pos: "<img src=x onerror=alert(1)>" }, lang: "en" });
  assert.ok(!/<img/.test(evil), "nothing from a card is injected raw");
});
