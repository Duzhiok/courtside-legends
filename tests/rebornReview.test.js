/**
 * B160 C5b: compete for a start. A rotation hero asks; the coach watches the next five games on four goals (three must be met), read per
 * 28 minutes and by the hero's type; a pass is three games as a starter (the C5a lift, judged at his real tier) and hands out no trust, a
 * failure changes nothing, too little to judge is inconclusive. Everything is read from the season log, so it survives a reload.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { askBoostLeft, askFacts, assessAsk } from "../js/reborn/ask.js";
import { REVIEW_COOLDOWN_GAMES, REVIEW_GAMES, START_TRIAL_GAMES, evaluateReview, reviewCooldown, reviewLeft, reviewLine, settleReview } from "../js/reborn/review.js";
import { applyStart, assessStart, describeStart } from "../js/reborn/start.js";
import { expectedGameScore } from "../js/reborn/trust.js";
import { askHtml } from "../js/ui/reborn/askView.js";
import { reviewHtml, reviewOutcomeText } from "../js/ui/reborn/reviewView.js";
import { rebornOpportunityHtml } from "../js/ui/reborn/rebornView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;
const base = { trust: 50, role: "rotation", expected: 7, judged: 4, meanGs: 8, reviewLeft: 0, reviewCooldown: 0, chanceLeft: 0, cooldownLeft: 0 };
const f = (extra) => ({ ...base, ...extra });
/** A game of `min` minutes whose per-28 line is `per28` (so the totals are easy to read back). */
const night = (min, per28 = {}) => {
  const k = min / 28;
  const line = { pts: 12, reb: 4, ast: 3, stl: 1, blk: 0, tov: 2, pf: 2, fgm: 5, fga: 11, gs: 11, ...per28 };
  const out = { year: 1997, game: 1, min };
  for (const [key, v] of Object.entries(line)) out[key] = v * k;
  return out;
};
const withRun = (log, trust = 50, player = {}) => {
  const r = createRebornState("review-1", ROWS);
  return { ...r, player: { ...r.player, coachTrust: trust, seasonLog: log, ...player } };
};
const review = (extra = {}) => ({ status: "active", type: "scorer", startLog: 0, trust0: 50, year: 1997, ...extra });

test("1. only a rotation hero who has been seen and is not playing under his tier gets a review; everything else is said plainly", () => {
  assert.deepEqual(assessStart(f({})), { verdict: "review", reason: "open" });
  assert.deepEqual(assessStart(f({ role: "starter", trust: 70 })), { verdict: "top", reason: "starter" });
  for (const role of ["bench", "garbage", "dnp"]) assert.deepEqual(assessStart(f({ role })), { verdict: "refuse", reason: "not-rotation" }, `${role}: one tier at a time`);
  assert.deepEqual(assessStart(f({ judged: 2 })), { verdict: "refuse", reason: "no-evidence" });
  assert.deepEqual(assessStart(f({ meanGs: 4.5 })), { verdict: "refuse", reason: "poor" }, "more than 2 under the rotation's 7");
  assert.equal(assessStart(f({ meanGs: 5 })).verdict, "review", "within the band is enough to be reviewed");
  assert.deepEqual(assessStart(f({ reviewLeft: 3 })), { verdict: "wait", reason: "review" });
  assert.deepEqual(assessStart(f({ chanceLeft: 1 })), { verdict: "wait", reason: "chance" });
  assert.deepEqual(assessStart(f({ reviewCooldown: 4 })), { verdict: "wait", reason: "review-cooldown" });
});

test("2. the evidence is per 28 minutes over the judged games: a short night counts for what it was, a night under 3 minutes not at all", () => {
  const line = reviewLine([night(28, { pts: 10 }), night(14, { pts: 10 }), { min: 2, pts: 40, gs: 30 }, night(0)]);
  assert.equal(line.judged, 2, "the 2-minute and the 0-minute nights are not judged");
  assert.equal(line.minutes, 42);
  assert.equal(line.pts, 10, "(10 + 5) points over 42 minutes, per 28");
  assert.deepEqual(reviewLine([]), { judged: 0, minutes: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fgm: 0, fga: 0, gs: 0 });
});

test("3. four goals, three needed, read by type: a defender is not asked to score, a playmaker may lose the ball a little more, trust must not fall", () => {
  const games = Array.from({ length: 5 }, () => night(18, { pts: 3, reb: 5, ast: 1, stl: 2, blk: 1, tov: 2, pf: 2, fgm: 1, fga: 4, gs: 11 }));
  const def = evaluateReview({ type: "defender", trust0: 50, trust: 52, games });
  assert.equal(def.passed, true, "stocks, clean play and rebounds carry a defender with 3 points a night");
  assert.deepEqual(def.goals.map((g) => g.met), [true, true, true, true]);
  const asScorer = evaluateReview({ type: "scorer", trust0: 50, trust: 52, games });
  assert.equal(asScorer.goals.find((g) => g.id === "type").met, false, "the same games fail a scorer's standard (8 points, shooting)");
  assert.equal(asScorer.passed, true, "but three of the four goals are still met");
  const loose = Array.from({ length: 5 }, () => night(18, { tov: 2.8, ast: 6, gs: 11 }));
  assert.equal(evaluateReview({ type: "playmaker", trust0: 50, trust: 50, games: loose }).goals.find((g) => g.id === "security").met, true, "2.8 turnovers is fine for a playmaker (cap 3)");
  assert.equal(evaluateReview({ type: "scorer", trust0: 50, trust: 50, games: loose }).goals.find((g) => g.id === "security").met, false, "and not for anyone else (cap 2.5)");
  const falling = evaluateReview({ type: "defender", trust0: 50, trust: 49, games });
  assert.equal(falling.goals.find((g) => g.id === "trust").met, false);
  assert.equal(falling.passed, true, "one missed goal still passes: three of four");
  const weak = evaluateReview({ type: "defender", trust0: 50, trust: 49, games: games.map((g) => ({ ...g, gs: 3, tov: 6 })) });
  assert.equal(weak.passed, false);
});

test("4. asking opens the review once, records where it began, and costs nothing else", () => {
  const log = [night(18), night(18), night(18)];
  const run = withRun(log);
  const before = structuredClone(run);
  const out = applyStart(run, { year: 1997, card: { pos: "C" }, facts: f({}) });
  assert.deepEqual(run, before, "the input run is never touched");
  assert.deepEqual([out.reborn.player.review.status, out.reborn.player.review.type, out.reborn.player.review.startLog, out.reborn.player.review.trust0], ["active", "big", 3, 50]);
  assert.equal(out.reborn.player.coachTrust, 50, "no trust is handed out");
  assert.equal(reviewLeft(out.reborn), REVIEW_GAMES);
  assert.equal(applyStart(run, { year: 1997, card: { pos: "C" }, facts: f({ role: "bench" }) }).reborn, run, "a refusal changes nothing, not even the cooldown");
  assert.equal(assessAsk(askFacts(out.reborn, {})).reason, "review", "while it runs a minutes ask waits: no lift on top of a review");
});

test("5. it closes on its own last game: a pass is the starter trial, a miss changes nothing, too few judged games is inconclusive, too few games is nothing yet", () => {
  const strong = Array.from({ length: 5 }, () => night(20, { gs: 13, pts: 12, tov: 1.5 }));
  const weak = Array.from({ length: 5 }, () => night(20, { gs: 3, pts: 2, tov: 5, ast: 0, fgm: 1, fga: 8 }));
  const ghost = [night(20), night(20), night(0), night(0), night(0)];
  const closed = (log, trust = 50) => { const r = structuredClone(withRun(log, trust, { review: review() })); return { r, out: settleReview(r) }; };
  let c = closed(strong, 52);
  assert.equal(c.out.status, "passed");
  assert.deepEqual([askBoostLeft(c.r), c.r.player.ask.trial, c.r.player.review.status, c.r.player.review.endedAtLog], [START_TRIAL_GAMES, true, "passed", 5]);
  assert.equal(c.r.player.coachTrust, 52, "the pass hands out no trust of its own");
  c = closed(weak, 45);
  assert.equal(c.out.status, "failed");
  assert.deepEqual([askBoostLeft(c.r), c.r.player.ask], [0, undefined], "a miss grants nothing");
  assert.equal(closed(ghost).out.status, "inconclusive", "2 judged games: no reward, no penalty");
  assert.equal(closed(strong.slice(0, 4)).out, null, "four games: still running");
  const done = withRun(strong, 50, { review: review({ status: "passed" }) });
  assert.equal(settleReview(done), null, "a closed review is not settled twice");
  assert.equal(reviewCooldown(c.r), REVIEW_COOLDOWN_GAMES, "the cooldown starts when it closes");
  c.r.player.seasonLog.push(...Array.from({ length: 4 }, () => night(10)));
  assert.equal(reviewCooldown(c.r), REVIEW_COOLDOWN_GAMES - 4, "counted in games");
});

test("6. in real games the review counts down, only the fifth game reports it, no lift runs under it, and the trial that follows a pass is judged at his real tier", async () => {
  const start = createRebornState("review-real-1", ROWS);
  const season = { ...buildSeason(start, ROWS), league: false };
  let reborn = { ...start, player: { ...start.player, coachTrust: 50, seasonLog: [], review: review({ type: "scorer", startLog: 0 }) } };
  const reports = [];
  for (let i = 0; i < REVIEW_GAMES; i++) {
    const out = await playGame(reborn, { ...season, index: season.index + i }, ROWS, {});
    reborn = out.reborn;
    reports.push(out.report);
    assert.equal(reviewLeft(reborn), REVIEW_GAMES - 1 - i, `after game ${i + 1}`);
  }
  assert.deepEqual(reports.map((r) => !!r.review), [false, false, false, false, true], "only the game that closes it reports the outcome");
  assert.ok(reports.every((r) => r.askBoost === null), "no lift ran under the review");
  assert.ok(["passed", "failed", "inconclusive"].includes(reborn.player.review.status));
  assert.equal(reports[4].review.status, reborn.player.review.status);
  const forced = { ...reborn, player: { ...reborn.player, ask: { boostLeft: START_TRIAL_GAMES, trial: true }, coachTrust: 50 } };
  const trial = await playGame(forced, { ...season, index: season.index + 5 }, ROWS, {});
  assert.deepEqual([trial.report.askBoost.baseRole, trial.report.askBoost.role, trial.report.askBoost.left], ["rotation", "starter", START_TRIAL_GAMES - 1]);
  const perf = trial.report.trustParts.find((p) => p.kind === "performance");
  if (perf) assert.equal(perf.expected, expectedGameScore("rotation"), "judged at the real tier, not the starter's bar");
});

test("7. the card: three buttons, the running review with its numbers, the last result while the cooldown lasts, both languages, no promise", () => {
  const running = withRun([night(20, { gs: 13 }), night(20, { gs: 9 })], 50, { review: review({ type: "defender" }) });
  const facts = askFacts(running, {});
  const zh = askHtml({ reborn: running, facts, lang: "zh" });
  for (const k of ["talk", "minutes", "start"]) assert.match(zh, new RegExp(`data-ask="${k}"`));
  assert.match(zh, /data-ask="start" disabled/, "a review is running: nothing more to ask for");
  assert.match(zh, /首发考核：第 2\/5 场/);
  const en = reviewHtml({ reborn: running, lang: "en" });
  assert.match(en, /Start review: game 2 of 5/);
  for (const id of ["perf", "type", "security", "trust"]) assert.match(en, new RegExp(`data-goal="${id}"`));
  assert.match(en, /Overall line per 28 minutes: 11 \(10\+ needed\)/, "the number the rule compares");
  assert.match(en, /Defender standard: /);
  assert.ok(!CJK.test(en.replace(/<[^>]*>/g, "")), `English is English: ${(en.match(CJK) || [""])[0]}`);
  const noGame = reviewHtml({ reborn: withRun([], 50, { review: review() }), lang: "en" });
  assert.match(noGame, /has not seen a game he can judge yet/);
  const lines = Array.from({ length: 5 }, () => night(20, { gs: 3, tov: 5 }));
  const finished = withRun(lines, 45, { review: review({ status: "failed", endedAtLog: 5, result: evaluateReview({ type: "scorer", trust0: 50, trust: 45, games: lines }) }) });
  const done = reviewHtml({ reborn: finished, lang: "en" });
  assert.match(done, /The last start review/);
  assert.match(done, /not passed \(\d\/4 goals, 3 needed\)/);
  const later = withRun(lines.concat(Array.from({ length: 10 }, () => night(10))), 45, { review: finished.player.review });
  assert.equal(reviewHtml({ reborn: later, lang: "en" }), "", "gone once the cooldown is over");
  for (const status of ["passed", "failed", "inconclusive"]) {
    const result = { goals: [{ met: true }, { met: true }, { met: false }, { met: false }] };
    for (const lang of ["zh", "en"]) assert.ok(reviewOutcomeText({ status, result }, lang).length > 10);
    assert.ok(!CJK.test(reviewOutcomeText({ status, result }, "en")));
  }
  assert.equal(rebornOpportunityHtml({ report: null, lang: "en" }), "", "a new run has no report yet: the card draws nothing instead of failing");
  const result = { goals: [{ met: true }, { met: true }, { met: true }, { met: false }] };
  assert.match(rebornOpportunityHtml({ report: { review: { status: "passed", result } }, lang: "en" }), /data-testid="review-outcome">Start review passed \(3\/4 goals\)/, "the game that closes a review says so in the chance card");
  assert.match(describeStart({ reason: "open" }, f({}), "en"), /no trust and no rating handed out/);
  assert.match(describeStart({ reason: "not-rotation" }, f({ role: "bench" }), "en"), /jumping two tiers is not a review/);
  assert.ok(!CJK.test(describeStart({ reason: "poor" }, f({ meanGs: 3 }), "en")));
});
