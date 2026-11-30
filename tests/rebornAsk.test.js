/**
 * B160 C5a: talk to the coach, ask for more minutes. The coach answers from real facts (no dice): a clearly good run earns a short chance
 * (the C4a lift, judged at the real tier), a mixed run or a trained-but-unseen hero earns a tryout, the rest are refused with a reason; an
 * ask costs a cooldown, talking is free, no trust is ever handed out.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPlayerCard, createRebornState } from "../js/reborn/identity.js";
import { competitionSummary, competitionView } from "../js/reborn/competition.js";
import { rosterRows } from "../js/reborn/rosters.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { ASK_BOOST_GAMES, ASK_COOLDOWN_GAMES, RIVAL_GAP, applyAsk, askBoostLeft, askFacts, assessAsk, describeAsk } from "../js/reborn/ask.js";
import { expectedGameScore, describeNextTier, trainingTrust } from "../js/reborn/trust.js";
import { TRYOUT_BOOST_GAMES, TRYOUT_TRUST, tryoutBlocker, tryoutOffered, tryoutTrust } from "../js/reborn/tryoutRules.js";
import { playTryout } from "../js/reborn/tryout.js";
import { askHtml } from "../js/ui/reborn/askView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;
const base = { trust: 31, role: "bench", expected: 4, judged: 0, meanGs: null, trainedWeeks: 0, rivalName: null, rivalGap: null, cooldownLeft: 0, chanceLeft: 0, tryoutUsed: false };
const g = (extra) => ({ ...base, ...extra });
const game = (n, min, gs, extra = {}) => ({ year: 1997, game: n, min, gs, ...extra });
const runWith = (log, trust = 31, extra = {}) => {
  const r = createRebornState("ask-1", ROWS);
  return { ...r, player: { ...r.player, coachTrust: trust, seasonLog: log, ...extra } };
};

test("1. the answer follows the facts: grant, tryout, refuse (with its reason), wait, top", () => {
  assert.deepEqual(assessAsk(g({ judged: 4, meanGs: 7, expected: 4 })), { verdict: "grant", reason: "excellent" }, "clearly above his tier: a chance");
  assert.deepEqual(assessAsk(g({ judged: 4, meanGs: 4.5 })), { verdict: "tryout", reason: "unstable" }, "around his tier: show it in a tryout");
  assert.equal(assessAsk(g({ judged: 4, meanGs: 4.9 })).verdict, "tryout", "just under +1 over the tier's 4: not yet a chance");
  assert.equal(assessAsk(g({ judged: 4, meanGs: 5 })).verdict, "grant", "+1 over the tier's expectation is enough (it was +2: reached in 4% of weeks)");
  assert.equal(assessAsk(g({ judged: 4, meanGs: 2.1 })).verdict, "tryout", "and the way down is still 2 under: 1.9 under is not poor");
  assert.equal(assessAsk(g({ judged: 4, meanGs: 1.9 })).reason, "poor");
  assert.deepEqual(assessAsk(g({ judged: 1, trainedWeeks: 2 })), { verdict: "tryout", reason: "trained" }, "trains, but nothing to judge: a tryout");
  assert.deepEqual(assessAsk(g({ judged: 4, meanGs: 0.5 })), { verdict: "refuse", reason: "poor" }, "clearly below his tier: play your role first");
  assert.deepEqual(assessAsk(g({ judged: 4, meanGs: 0.5, rivalGap: RIVAL_GAP })), { verdict: "refuse", reason: "rival" }, "and a clearly stronger man ahead: said so");
  assert.deepEqual(assessAsk(g({ judged: 4, meanGs: 4.5, rivalGap: 26 })), { verdict: "tryout", reason: "unstable" }, "a mixed run behind a far stronger man still gets the tryout: he proves it himself");
  assert.deepEqual(assessAsk(g({ role: "dnp", trust: 10 })), { verdict: "refuse", reason: "low-trust" });
  assert.deepEqual(assessAsk(g({ judged: 1 })), { verdict: "refuse", reason: "no-evidence" });
  assert.deepEqual(assessAsk(g({ role: "starter", trust: 70 })), { verdict: "top", reason: "starter" });
  assert.equal(RIVAL_GAP, 10);
});

test("2. what blocks an ask, and what does not: a good run beats a strong rival, nothing beats the cooldown", () => {
  assert.equal(assessAsk(g({ judged: 4, meanGs: 8, rivalGap: 25 })).verdict, "grant", "a rival ahead on paper never outweighs a clearly good run");
  assert.deepEqual(assessAsk(g({ judged: 4, meanGs: 8, cooldownLeft: 2 })), { verdict: "wait", reason: "cooldown" });
  assert.deepEqual(assessAsk(g({ judged: 4, meanGs: 8, chanceLeft: 1 })), { verdict: "wait", reason: "chance" }, "a chance is still running");
  assert.deepEqual(assessAsk(g({ judged: 4, meanGs: 4.5, tryoutUsed: true })), { verdict: "wait", reason: "tryout-used" }, "this week's tryout is already taken");
  assert.equal(assessAsk(g({ judged: 4, meanGs: 8, tryoutUsed: true })).verdict, "grant", "a grant does not need the tryout");
});

test("3. the facts are read from the run: judged games, the training record, the cooldown across seasons; old logs are unknown, not zero", () => {
  const log = [game(1, 0, 0), game(2, 20, 9), game(3, 2, 1), game(4, 18, 7), game(5, 22, 5, { trained: true }), game(6, 16, 6)];
  const f = askFacts(runWith(log), {});
  assert.equal(f.judged, 4, "only games with 3+ minutes are judged");
  assert.equal(f.meanGs, 6.8, "(9+7+5+6)/4 = 6.75, one decimal");
  assert.equal(f.trainedWeeks, 1);
  assert.equal(f.expected, expectedGameScore("bench"));
  const old = askFacts(runWith([{ year: 1996, game: 1, min: 20 }, { year: 1996, game: 2, min: 20 }]), {});
  assert.deepEqual([old.judged, old.meanGs, old.trainedWeeks], [0, null, 0], "a log from before has no gs and no training flag: nothing to judge, no record");
  const asked = runWith(log, 31, { ask: { atLog: 4, verdict: "refuse", reason: "poor", facts: {} } });
  assert.equal(askFacts(asked, {}).cooldownLeft, ASK_COOLDOWN_GAMES - 2, "two games since the ask");
  const longAgo = runWith([...log, ...Array.from({ length: 6 }, (_, i) => game(7 + i, 10, 3))], 31, { ask: { atLog: 4 } });
  assert.equal(askFacts(longAgo, {}).cooldownLeft, 0, "the cooldown counts games, not the calendar: it carries over a new season");
  assert.equal(askFacts(runWith(log, 31, { tryout: { year: 1997, week: 2, boostLeft: 1 } }), { year: 1997, week: 2 }).tryoutUsed, true);
  assert.equal(askFacts(runWith(log, 31, { tryout: { year: 1997, week: 2, boostLeft: 1 } }), { year: 1997, week: 3 }).tryoutUsed, false);
  assert.equal(askFacts(runWith(log, 31, { tryout: { boostLeft: 2 } }), {}).chanceLeft, 2);
});

test("4. asking costs a cooldown whatever the answer, hands out no trust, and a wait or a top costs nothing", () => {
  const log = [game(1, 20, 9), game(2, 20, 9), game(3, 20, 9)];
  const r = runWith(log);
  const before = structuredClone(r);
  const granted = applyAsk(r, { year: 1997, week: 1, facts: g({ judged: 3, meanGs: 9 }) });
  assert.deepEqual(r, before, "the input run is never touched");
  assert.equal(granted.reborn.player.coachTrust, r.player.coachTrust, "no trust is handed out");
  assert.deepEqual([granted.reborn.player.ask.verdict, askBoostLeft(granted.reborn), granted.reborn.player.ask.atLog], ["grant", ASK_BOOST_GAMES, 3]);
  const refused = applyAsk(r, { year: 1997, week: 1, facts: g({ judged: 1 }) });
  assert.equal(refused.result.verdict, "refuse");
  assert.equal(refused.reborn.player.ask.atLog, 3, "a refusal still costs the cooldown: asking is a decision");
  assert.equal(askBoostLeft(refused.reborn), 0);
  assert.equal(applyAsk(r, { year: 1997, week: 1, facts: g({ cooldownLeft: 3 }) }).reborn, r, "wait: the very same run, no cooldown spent");
  assert.equal(applyAsk(r, { year: 1997, week: 1, facts: g({ role: "starter", trust: 70 }) }).reborn, r, "top: nothing to ask, nothing spent");
});

test("5. a tryout the coach arranged needs no DNP streak, only this week, and is still once a week", () => {
  const r = runWith([game(1, 20, 5), game(2, 20, 5)]);
  assert.equal(tryoutBlocker(r, { year: 1997, week: 1 }), "no-streak", "without the ask there is nothing to recover from");
  const out = applyAsk(r, { year: 1997, week: 1, facts: g({ judged: 4, meanGs: 4.5 }) }).reborn;
  assert.equal(out.player.ask.tryoutWeek.week, 1);
  assert.equal(tryoutOffered(out, 1997, 1), true);
  assert.equal(tryoutBlocker(out, { year: 1997, week: 1 }), null, "offered: it can be taken");
  assert.equal(tryoutBlocker(out, { year: 1997, week: 2 }), "no-streak", "only for the week it was arranged");
  const taken = { ...out, player: { ...out.player, tryout: { year: 1997, week: 1, passed: false, boostLeft: 0 } } };
  assert.equal(tryoutBlocker(taken, { year: 1997, week: 1 }), "used", "and still once a week");
});

test("6. in a real game a granted chance plays one tier up, is judged at the real tier, counts down, and never stacks with a tryout's", async () => {
  const start = createRebornState("ask-chance-1", ROWS);
  const season = { ...buildSeason(start, ROWS), league: false };
  const bench = { ...start, player: { ...start.player, coachTrust: 31, seasonLog: [] } };
  const asked = { ...bench, player: { ...bench.player, ask: { atLog: 0, verdict: "grant", boostLeft: 2, facts: {} } } };
  const a = await playGame(asked, season, ROWS, {});
  assert.deepEqual([a.report.askBoost.baseRole, a.report.askBoost.role, a.report.askBoost.left], ["bench", "rotation", 1]);
  assert.equal(askBoostLeft(a.reborn), 1);
  const perf = a.report.trustParts.find((p) => p.kind === "performance");
  assert.ok(perf, "he played enough to be judged");
  assert.equal(perf.expected, expectedGameScore("bench"), "judged at the real tier, not the lifted one");
  const b = await playGame(a.reborn, { ...season, index: season.index + 1 }, ROWS, {});
  const c = await playGame(b.reborn, { ...season, index: season.index + 2 }, ROWS, {});
  assert.equal(c.report.askBoost, null, "after the promised games it is over");
  const both = { ...asked, player: { ...asked.player, tryout: { year: 1997, week: 1, passed: true, boostLeft: 2 } } };
  const d = await playGame(both, season, ROWS, {});
  assert.equal(d.report.askBoost.role, "rotation", "a tryout's chance and an ask's together: still one tier, not two");
  assert.equal(askBoostLeft(d.reborn), 1);
  assert.equal(d.reborn.player.tryout.boostLeft, 1, "and each counts down once");
});

test("7. the log keeps what the coach reads: the rest of the line, and the weeks trained (only when the week was really trained)", async () => {
  const start = createRebornState("ask-log-1", ROWS);
  let reborn = { ...start, player: { ...start.player, training: { week: 1, focus: "shooting" } } };
  const season = { ...buildSeason(start, ROWS), league: false };
  for (let i = 0; i < 4; i++) reborn = (await playGame(reborn, season, ROWS, { trainingDone: true })).reborn;
  const log = reborn.player.seasonLog;
  assert.deepEqual(log.map((e) => !!e.trained), [false, false, false, true], "paid and flagged at the week's end, not every game");
  for (const e of log) for (const k of ["stl", "blk", "tov", "fgm", "fga"]) assert.ok(Number.isFinite(e[k]), `${k} is recorded`);
  assert.equal(askFacts(reborn, {}).trainedWeeks, 1);
});

test("8. the card and the words: both languages, escaped, honest about the cooldown and the chance, no promise of a role", () => {
  const facts = g({ judged: 4, meanGs: 8, rivalName: "<img src=x onerror=alert(1)>", rivalGap: 12 });
  const run = runWith([game(1, 20, 8), game(2, 20, 8), game(3, 20, 8), game(4, 20, 8)]);
  const zh = askHtml({ reborn: run, facts, lang: "zh" });
  assert.match(zh, /data-ask="talk"/);
  assert.match(zh, /data-ask="minutes"(?! disabled)/, "he can ask");
  assert.match(zh, /不保证升档/);
  const en = askHtml({ reborn: run, facts, lang: "en", last: { kind: "ask", result: { verdict: "grant", reason: "excellent" }, facts } });
  const text = (html) => html.replace(/<[^>]*>/g, " ").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  assert.match(text(en), /The coach's answer: Your last 4 games averaged 8, above the 4 the "End of bench" tier is expected to give\. Your next 2 games are one tier up\. It is a chance, not a promotion/);
  assert.ok(!CJK.test(en), `English is English: ${(en.match(CJK) || [""])[0]}`);
  const talk = askHtml({ reborn: run, facts, lang: "en", last: { kind: "talk", result: { verdict: "refuse", reason: "rival" }, facts } });
  assert.match(talk, /If you asked now: &lt;img src=x onerror=alert\(1\)&gt; is 12 OVR above you/, "a name from the data is escaped");
  assert.ok(!/<img/.test(talk));
  const cooling = askHtml({ reborn: run, facts: g({ cooldownLeft: 3 }), lang: "en" });
  assert.match(cooling, /data-ask="minutes" disabled/);
  assert.match(cooling, /ask again after 3 more games/);
  assert.match(askHtml({ reborn: runWith([], 31, { ask: { boostLeft: 2, facts: {}, atLog: 0, verdict: "grant", reason: "excellent" } }), facts: g({ chanceLeft: 2, cooldownLeft: 5 }), lang: "en" }), /2 games one tier up still to come/);
  assert.match(describeAsk({ reason: "low-trust" }, g({ trust: 10, role: "dnp" }), "zh"), /信任 \+4/, "the quoted training bonus is the rule's own");
  assert.equal(trainingTrust("dnp"), 4);
  assert.equal(trainingTrust("bench"), 2);
  assert.match(describeNextTier(25, "en"), /\(\+2 a week\)/);
  assert.match(describeNextTier(10, "en"), /\(\+4 a week\)/);
});

test("9. a tryout the coach arranged for a hero who is playing pays no trust; a cold bench's still pays its +5 (measured: +5 for both was farmed every 6 games)", async () => {
  const start = createRebornState("ask-tryout-pay-1", ROWS);
  const season = { ...buildSeason(start, ROWS), league: false };
  const playing = [game(1, 20, 6), game(2, 20, 6), game(3, 18, 6), game(4, 20, 6)];
  const cold = [game(1, 0, 0), game(2, 0, 0), game(3, 1, 0), game(4, 0, 0)];
  assert.equal(tryoutTrust(runWith(playing)), 0);
  assert.equal(tryoutTrust(runWith(cold)), TRYOUT_TRUST);
  const arranged = (log, week) => ({ ...runWith(log, 31), identity: start.identity, player: { ...runWith(log, 31).player, teamId: start.player.teamId, ask: { tryoutWeek: { year: season.year, week } } } });
  let passedPlaying = 0;
  let passedCold = 0;
  for (let week = 1; week <= 10; week++) {
    const a = await playTryout(arranged(playing, week), season, ROWS, week);
    assert.equal(a.report.trustAfter, a.report.trustBefore, `week ${week}: a playing hero's tryout never moves trust`);
    assert.equal(a.reborn.player.tryout.boostLeft, a.report.passed ? TRYOUT_BOOST_GAMES : 0, "but a pass still earns the lift");
    passedPlaying += a.report.passed ? 1 : 0;
    const c = await playTryout(arranged(cold, week), season, ROWS, week);
    assert.equal(c.report.trustAfter - c.report.trustBefore, c.report.passed ? TRYOUT_TRUST : 0, `week ${week}: a cold bench still gets +5 on a pass`);
    passedCold += c.report.passed ? 1 : 0;
  }
  assert.ok(passedPlaying > 0 && passedCold > 0, `both kinds passed at least once, so the checks above were not vacuous (${passedPlaying}/${passedCold})`);
});

test("10. the rotation line tells the truth while a chance is on him: the tier he plays these games, how many are left, and that tier's minutes", () => {
  const start = createRebornState("ask-line-1", ROWS);
  const year = start.identity.season;
  const card = buildPlayerCard(start.identity, ROWS, { season: year });
  const rows = rosterRows(ROWS, start.player.teamId, year);
  const view = (player) => competitionView({ reborn: { ...start, player: { ...start.player, coachTrust: 50, seasonLog: [], ...player } }, rows, year, card });
  const plain = view({});
  assert.equal(plain.chance, null);
  assert.equal(plain.target, 18, "a rotation hero aims at the rotation's 18");
  assert.doesNotMatch(competitionSummary(plain, "en"), /chance/);
  const asked = view({ ask: { boostLeft: 2 } });
  assert.deepEqual(asked.chance, { role: "starter", left: 2 });
  assert.equal(asked.target, 30, "and at a starter's 30 while the chance lasts");
  assert.match(competitionSummary(asked, "en"), /Rotation: Rotation → Starter \(a chance, 2 games left\) · target about 30 min/);
  assert.match(competitionSummary(asked, "zh"), /轮换: 轮换 → 首发（机会，还剩 2 场）/);
  assert.equal(view({ tryout: { boostLeft: 1 } }).chance.left, 1, "a passed tryout's lift reads the same");
  assert.equal(view({ ask: { boostLeft: 2 }, tryout: { boostLeft: 1 } }).chance.left, 2, "never stacked: the larger of the two");
  assert.equal(view({ coachTrust: 80, ask: { boostLeft: 2 } }).chance, null, "a starter has no tier above: nothing to announce");
});
