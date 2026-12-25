import test from "node:test";
import assert from "node:assert/strict";
import { evaluateReview, reviewCooldown, reviewLeft, reviewLine, reviewProgress, settleReview, typeStandard } from "../js/reborn/review.js";
import { enterPlayoffs, playPlayoffGame, regularGames } from "../js/reborn/playoffFlow.js";
import { addGameXp, boostOf, levelUps, levelsMap } from "../js/reborn/proficiency.js";
import { reputationLine, reputationReadout } from "../js/reborn/reputation.js";
import { TRYOUT_GOALS } from "../js/reborn/tryoutRules.js";

// B339: the trivially-safe subset of the B338 findings 4-7 (review /
// playoffFlow / proficiency / reputation; eras.js is pure data, nothing to
// fix). Corrupt input falls back to the existing defaults/empty/refusal
// shapes; valid input is byte-identical; nothing fabricates a result.

const night = (min, extra = {}) => ({ min, pts: 10, reb: 5, ast: 3, stl: 1, blk: 1, tov: 1, pf: 2, fgm: 4, fga: 8, gs: 8, ...extra });
const run = (log, review, extra = {}) => ({ player: { seasonLog: log, coachTrust: 50, review, ...extra } });

test("anchor: valid review/proficiency/reputation shapes are unchanged", () => {
  assert.equal(reviewLine([night(28)]).pts, 10);
  assert.equal(typeStandard("big"), TRYOUT_GOALS.big);
  assert.equal(typeStandard("nope"), TRYOUT_GOALS.scorer);
  assert.equal(boostOf(5), 0.04);
  assert.deepEqual(addGameXp({ dream_shake: 10 }, { dream_shake: { u: 2, m: 1 } }), { dream_shake: 15 });
  assert.deepEqual(levelsMap({ dream_shake: 400 }, ["dream_shake"]), { dream_shake: 3 });
  const r = reputationReadout({ player: { coachTrust: 25, seasonYear: 1997, seasonLog: [] }, honors: [{ type: "champion", year: 2024, teamId: "LAL" }] });
  assert.deepEqual(r.championships, [{ year: 2024, teamId: "LAL" }]);
});

test("review: corrupt startLog never closes the review and never reads NaN", () => {
  for (const startLog of [NaN, Infinity, "0", null, undefined]) {
    const reborn = run([night(28), night(28), night(28), night(28), night(28), night(28)], { status: "active", type: "scorer", trust0: 50, startLog });
    assert.equal(settleReview(structuredClone(reborn)), null, `startLog=${String(startLog)} must not settle`);
    assert.equal(reviewLeft(reborn), 5, `startLog=${String(startLog)}`);
    assert.equal(reviewProgress(reborn).played, 0);
  }
  // Non-array seasonLog reads as an empty log everywhere.
  const weird = run("nope", { status: "active", type: "scorer", trust0: 50, startLog: 0 });
  assert.equal(reviewLeft(weird), 5);
  assert.equal(reviewProgress(weird).played, 0);
  assert.equal(settleReview(structuredClone(weird)), null);
  assert.equal(reviewCooldown(run("nope", { status: "passed", endedAtLog: 0 })), 10);
  assert.equal(settleReview(null), null);
  assert.equal(settleReview({}), null);
});

test("review: reviewLine/evaluateReview/typeStandard survive corrupt input", () => {
  assert.equal(reviewLine(null).judged, 0);
  assert.equal(reviewLine("nope").judged, 0);
  const line = reviewLine([null, night(28), { min: Infinity, pts: 99 }, { min: "28", pts: 99 }, night(28, { pts: "10", tov: Infinity })]);
  assert.equal(line.judged, 2, "only finite-number minutes are judged");
  assert.equal(line.pts, 5, "string stats read as missing, not coerced");
  assert.equal(line.tov, 0.5, "Infinity stat reads as missing");
  for (const type of ["__proto__", "constructor", "toString"]) {
    assert.equal(typeStandard(type), TRYOUT_GOALS.scorer, type);
    const ev = evaluateReview({ type, trust0: 50, trust: 50, games: [night(28)] });
    assert.equal(ev.goals.find((g) => g.id === "security").need, 2.5, type);
  }
  assert.equal(evaluateReview(null).passed, false);
  assert.equal(evaluateReview({ type: "scorer", trust0: "9", trust: "10", games: [night(28)] }).goals.find((g) => g.id === "trust").met, false, "string trust never fabricates a met goal");
});

test("playoffFlow: corrupt log/state refuses instead of throwing", async () => {
  assert.deepEqual(regularGames({ player: { seasonLog: "nope" } }, 2024), []);
  assert.deepEqual(regularGames({ player: { seasonLog: [null, { year: 2024 }, { year: 2024, po: {} }, { year: 2023 }] } }, 2024), [{ year: 2024 }]);
  assert.equal(await enterPlayoffs(null, [], null), null);
  const bare = { player: null };
  assert.equal(await enterPlayoffs(bare, [], null), bare);
  assert.equal(await playPlayoffGame(null, [], null), null);
  assert.equal(await playPlayoffGame({ player: { teamId: "LAL" }, playoffs: { status: "active", series: "nope" } }, [], null), null);
  assert.equal(await playPlayoffGame({ player: { teamId: "LAL" }, playoffs: { status: "active", series: [null] } }, [], null), null);
});

test("proficiency: prototype ids keep XP, corrupt multiplier never wipes it", () => {
  assert.equal(boostOf(Infinity), 0);
  assert.equal(boostOf("5"), 0);
  assert.equal(boostOf(NaN), 0);
  const ctor = addGameXp({}, { constructor: { u: 2, m: 1 }, toString: { u: 1, m: 0 } });
  assert.equal(ctor.constructor, 5, "this game's XP is kept, not read off the prototype");
  assert.equal(ctor.toString, 2);
  const proto = addGameXp({}, JSON.parse('{"__proto__":{"u":2,"m":2}}'));
  assert.equal(Object.hasOwn(proto, "__proto__"), true);
  assert.equal(proto["__proto__"], 6);
  assert.equal({}.polluted, undefined);
  for (const multiplier of [Infinity, "3", NaN]) {
    assert.equal(addGameXp({ dream_shake: 100 }, { dream_shake: { u: 2, m: 1 } }, { skillId: "dream_shake", multiplier }).dream_shake, 105, `multiplier=${String(multiplier)} falls back to x1`);
  }
  assert.equal(addGameXp({ dream_shake: "100" }, { dream_shake: { u: 2, m: 1 } }).dream_shake, 5, "corrupt stored XP reads as 0, never string-concatenates");
  assert.deepEqual(addGameXp(null, [{ u: 2, m: 2 }]), {}, "an array sig has no move ids");
  assert.deepEqual(levelUps(null, null), []);
  assert.deepEqual(levelsMap(null, null), {});
  assert.deepEqual(levelsMap({ dream_shake: 400 }, "dream_shake"), {});
  const lv = levelsMap(JSON.parse('{"__proto__":400}'), ["__proto__", "constructor"]);
  assert.equal(Object.hasOwn(lv, "__proto__"), true);
  assert.equal(lv["__proto__"], 3);
});

test("reputation: null/corrupt honours entries never throw or fabricate", () => {
  const reborn = {
    player: { coachTrust: 25, seasonYear: 1997, seasonLog: [] },
    honors: [null, "nope", { type: "champion", year: "2024", teamId: 7 }, { type: "champion", year: 2025, teamId: "LAL" }, null, { type: "finalist", year: NaN, teamId: "LAL" }],
  };
  const r = reputationReadout(reborn);
  assert.equal(r.championships.length, 2);
  assert.deepEqual(r.championships.find((h) => h.year === 2025), { year: 2025, teamId: "LAL" });
  assert.deepEqual(r.championships.find((h) => h.year === null), { year: null, teamId: null }, "string year / non-string team read as missing");
  assert.deepEqual(r.finalsLosses, [{ year: null, teamId: "LAL" }]);
  const line = reputationLine(reborn, "en");
  assert.ok(line.includes("Champion ×2 (2025)"), line);
  assert.ok(!line.includes("NaN") && !line.includes("2024"), line);
});
