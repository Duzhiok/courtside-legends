/**
 * B160 C2: garbage time. In a Reborn game the result being decided (4th quarter or overtime, 20+ either way) is told apart from the
 * rest, per possession, for the hero. What he does there counts in full for his stats, growth and ordinary evidence, for HALF in the
 * coach's trust (good and bad alike, and only that part of the game), and not at all for key-game evidence. The engine's own garbage
 * time (leading team's starters sit) is switched on for his games only; every other quiet sim keeps its old rotation.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DECIDED_MARGIN, MIN_DECIDED_SHOWN, createDecidedTracker, describeDecided, isDecided, weighDecided } from "../js/reborn/decided.js";
import { describeAgencyFeedback } from "../js/ui/reborn/agencyView.js";
import { DECIDED_WEIGHT, MIN_JUDGED_MINUTES, describeTrustChange, expectedGameScore, updateTrust } from "../js/reborn/trust.js";
import { createAwakeningState, evidenceFromReport, progressFor, recordGame } from "../js/career/player/signatureAwakening.js";
import { gameScore } from "../js/engine/matchExplain.js";
import { GameSim } from "../js/engine/sim.js";
import { rebornOpportunityHtml, rebornReportHtml } from "../js/ui/reborn/rebornView.js";
import { createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

const simAt = (quarter, home, away) => ({ quarter, score: { home, away } });

test("1. decided means the 4th quarter or later and 20+ either way: not the 3rd, not 19, and a team that is LOSING by 20 is just as decided", () => {
  assert.equal(DECIDED_MARGIN, 20);
  assert.ok(isDecided(simAt(4, 100, 80)), "exactly 20 in the 4th");
  assert.ok(isDecided(simAt(4, 80, 105)), "the other side: losing by 25 is as decided as winning by 25");
  assert.ok(isDecided(simAt(5, 100, 80)), "overtime");
  assert.ok(!isDecided(simAt(3, 100, 60)), "the 3rd quarter is never decided time, however big the lead");
  assert.ok(!isDecided(simAt(4, 99, 80)), "19 is not 20");
  assert.ok(!isDecided(simAt(4, 80, 99)));
});

/** A fake sim whose steps give the hero known counting stats, so the tracker can be checked exactly. */
function fakeSim(steps) {
  const hero = { id: "h", stats: { min: 0, pts: 0, fgm: 0, fga: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, stl: 0, ast: 0, blk: 0, pf: 0, tov: 0 }, shotLog: { paint: { sa: 0, sm: 0 }, mid: { sa: 0, sm: 0 }, three: { sa: 0, sm: 0 } } };
  const sim = { youSide: "home", quarter: 1, score: { home: 0, away: 0 }, home: { roster: [hero] }, away: { roster: [] } };
  sim.step = () => {
    const s = steps.shift();
    sim.quarter = s.quarter ?? sim.quarter;
    sim.score = s.score ?? sim.score;
    // the possession itself changes the score AFTER it started: `before()` has already looked
    for (const [k, v] of Object.entries(s.gain || {})) hero.stats[k] += v;
    for (const [z, v] of Object.entries(s.zones || {})) { hero.shotLog[z].sa += v[0]; hero.shotLog[z].sm += v[1]; }
  };
  return { sim, hero };
}
const step = (sim, tracker) => { tracker.before(); sim.step(); tracker.after(); };

test("2. the tracker adds only what happened in possessions that STARTED decided: before that, and outside the wrapped steps, is ordinary time", () => {
  const { sim, hero } = fakeSim([
    { quarter: 3, score: { home: 80, away: 50 }, gain: { min: 2, pts: 6, fgm: 2, fga: 4 } }, // ordinary: 3rd quarter
    { quarter: 4, score: { home: 82, away: 50 }, gain: { min: 1, pts: 2, fgm: 1, fga: 1, blk: 1, oreb: 1, dreb: 2, ast: 1 }, zones: { paint: [1, 1] } }, // starts decided (3rd-quarter score carries over, now 4th)
    { quarter: 4, score: { home: 82, away: 50 }, gain: { min: 1, pts: 3, fgm: 1, fga: 2, tov: 1, oreb: 1, dreb: 2, ast: 1, blk: 1 }, zones: { three: [1, 1] } },
  ]);
  const t = createDecidedTracker(sim, "h");
  // the first step starts in quarter 1 with score 0-0 -> not decided, even though it ENDS in the 3rd at +30
  step(sim, t);
  assert.equal(t.result(), null, "nothing decided yet: no result, not a fabricated zero");
  hero.stats.min += 5; // minutes gained OUTSIDE any wrapped step must not leak in
  step(sim, t); // starts at 3rd/+30 (the previous step's end state): quarter 3 -> not decided
  step(sim, t); // starts at 4th/+32 -> decided
  const r = t.result();
  assert.ok(r, "he was on the floor for decided time");
  assert.equal(r.minutes, 1, "only the one decided possession's minute");
  assert.equal(r.counts.tov, 1);
  assert.deepEqual([r.counts.reb, r.counts.ast, r.counts.blk], [3, 1, 1], "rebounds are offensive plus defensive, and assists and blocks come across");
  assert.equal(r.counts.three === undefined, true, "no field called three");
  assert.equal(r.counts.threeSelfMade, 1);
  assert.equal(r.counts.paintSelfMade, 0, "the paint make came in a possession that started in the 3rd/ordinary");
  assert.equal(r.gameScore, Math.round(gameScore({ min: 1, pts: 3, fgm: 1, fga: 2, tov: 1, oreb: 1, dreb: 2, ast: 1, blk: 1 }) * 10) / 10, "the decided Game Score is the Game Score of the decided counts");
});

test("2b. decided minutes never exceed the line's whole minutes: a 3.18-minute night, nearly all decided, reports 3 of 3, not 3.2 of 3", () => {
  const { sim, hero } = fakeSim([
    { quarter: 4, score: { home: 60, away: 90 }, gain: { min: 3.18 } }, // starts decided, and it is nearly his whole night
  ]);
  sim.quarter = 4; sim.score = { home: 60, away: 90 }; // already decided when the possession starts
  const t = createDecidedTracker(sim, "h");
  step(sim, t);
  hero.stats.min = Math.round(hero.stats.min); // sim finish() rounds the line's minutes whole
  assert.equal(t.result().minutes, 3, "the part is capped at the whole line it is a part of");
});

test("3. a game with no decided time is judged EXACTLY as before: updateTrust with and without a `decided` of null are identical", () => {
  for (const role of ["dnp", "garbage", "bench", "rotation", "starter"]) {
    for (const gs of [-6, 0, 3, 8, 15, 30]) {
      const old = updateTrust(40, { gameScore: gs, role, minutes: 12 });
      assert.deepEqual(updateTrust(40, { gameScore: gs, role, minutes: 12, decided: null }), old);
      assert.deepEqual(updateTrust(40, { gameScore: gs, role, minutes: 12, decided: { minutes: 0, gameScore: 0 } }), old, "zero decided minutes is no decided time");
    }
  }
});

test("4. all of the game decided: the performance counts for half, a good one and a bad one alike", () => {
  assert.equal(DECIDED_WEIGHT, 0.5);
  const e = expectedGameScore("garbage");
  const good = updateTrust(30, { gameScore: e + 4, role: "garbage", minutes: 5 });
  const goodDecided = updateTrust(30, { gameScore: e + 4, role: "garbage", minutes: 5, decided: { minutes: 5, gameScore: e + 4 } });
  assert.equal(good.parts[0].delta, 5, "+4 over the expectation is +5 in ordinary time (round(4 x 1.2))");
  assert.equal(goodDecided.parts[0].delta, 2, "and +2 in decided time (round(2 x 1.2))");
  const bad = updateTrust(30, { gameScore: e - 4, role: "garbage", minutes: 5 });
  const badDecided = updateTrust(30, { gameScore: e - 4, role: "garbage", minutes: 5, decided: { minutes: 5, gameScore: e - 4 } });
  assert.equal(bad.parts[0].delta, -5);
  assert.equal(badDecided.parts[0].delta, -2, "a poor decided-time game costs half as well: it is a chance, not a trap");
  assert.deepEqual(goodDecided.parts[0].decided, { minutes: 5, weight: 0.5 }, "the part says why, for the screen");
});

test("5. a game that is only partly decided: ONLY that part is cut, not the whole game's change (the owner's 15+5 case)", () => {
  const e = expectedGameScore("bench");
  // 15 ordinary minutes + 5 decided ones. He is brilliant in the decided five and poor in the ordinary fifteen.
  const decided = { minutes: 5, gameScore: 12 };
  const gs = 2 + 12; // ordinary part 2, decided part 12
  const naive = updateTrust(30, { gameScore: gs, role: "bench", minutes: 20 }).parts[0].delta;
  const split = updateTrust(30, { gameScore: gs, role: "bench", minutes: 20, decided }).parts[0].delta;
  const halvedWholeGame = Math.round(naive * 0.5);
  assert.ok(split < naive, "the decided brilliance counts for less");
  const owed = e * (5 / 20);
  const expectedSplit = Math.max(-5, Math.min(7, Math.round((gs - 0.5 * (12 - owed) - e) * 1.2)));
  assert.equal(split, expectedSplit, "exactly: the decided part's surplus over its share of the expectation, cut by half");
  // the decided part is 25% of his minutes: the change is NOT simply halved
  assert.notEqual(split, halvedWholeGame, "the whole game was not just multiplied by 0.5");
  // and the other direction: decided time that was ordinary for him changes nothing
  const flat = updateTrust(30, { gameScore: gs, role: "bench", minutes: 20, decided: { minutes: 5, gameScore: owed } }).parts[0].delta;
  assert.equal(flat, naive, "a decided stretch at exactly the expected pace leaves the judgement alone");
});

test("6. unplayed games, other trust parts and the clamp are untouched; a decided figure larger than the minutes cannot overshoot", () => {
  const unplayed = updateTrust(30, { gameScore: 40, role: "garbage", minutes: MIN_JUDGED_MINUTES - 1, decided: { minutes: 1, gameScore: 9 } });
  assert.equal(unplayed.parts[0].kind, "unplayed");
  assert.equal(unplayed.delta, 0);
  const training = updateTrust(30, { gameScore: 0, role: "dnp", standing: "dnp", trainingDone: true, minutes: 0, decided: { minutes: 1, gameScore: 3 } });
  assert.equal(training.parts.find((p) => p.kind === "training").delta, 4, "practice is by standing, not by game time");
  const clamp = updateTrust(30, { gameScore: 60, role: "bench", minutes: 20, decided: { minutes: 5, gameScore: 40 } });
  assert.ok(clamp.parts[0].delta <= 7 && clamp.parts[0].delta >= -5, "the bounds of one game still hold");
  const over = updateTrust(30, { gameScore: 6, role: "bench", minutes: 4, decided: { minutes: 9, gameScore: 6 } });
  assert.ok(Number.isFinite(over.parts[0].delta), "decided minutes beyond his minutes are clamped to all of them");
});

test("7. the trust line says what was halved, in both languages", () => {
  const e = expectedGameScore("garbage");
  const change = updateTrust(30, { gameScore: e + 4, role: "garbage", minutes: 5, decided: { minutes: 5, gameScore: e + 4 } });
  assert.match(describeTrustChange(change, "zh"), /其中垃圾时间 5 分钟只算一半/);
  assert.match(describeTrustChange(change, "en"), /5 decided-time minutes count half/);
  const plain = updateTrust(30, { gameScore: e + 4, role: "garbage", minutes: 5 });
  assert.ok(!/只算一半|count half/.test(describeTrustChange(plain, "zh") + describeTrustChange(plain, "en")), "an ordinary game says nothing about it");
});

/** A report as playGame builds it, with a 5-block game of which `decBlk` blocks came in decided time. */
const reportWith = (decBlk) => ({
  game: 7, year: 1999, won: true,
  line: { min: 20, blk: 5, reb: 6, ast: 1, tov: 1, zones: { paint: { sa: 2, sm: 1 }, mid: { sa: 0, sm: 0 }, three: { sa: 0, sm: 0 } } },
  ...(decBlk == null ? {} : { decided: { minutes: 5, gameScore: 6, counts: { blk: decBlk, reb: 1, ast: 0, tov: 0, paintSelfAtt: 1, paintSelfMade: 1, midSelfAtt: 0, midSelfMade: 0, threeSelfAtt: 0, threeSelfMade: 0 } } }),
});
const keyMet = (report) => progressFor(recordGame(createAwakeningState(1999), { evidence: evidenceFromReport(report) }).state).some((p) => p.keyMet);

test("8. key-game evidence leaves garbage time out; ordinary evidence keeps the whole line", () => {
  assert.equal(keyMet(reportWith(null)), true, "5 blocks and no decided time: a key game, as before");
  assert.equal(keyMet(reportWith(1)), true, "5 blocks, 1 of them decided: 4 still count: a key game");
  assert.equal(keyMet(reportWith(2)), false, "5 blocks of which 2 came in decided time: 3 is not a key game");
  const ev = evidenceFromReport(reportWith(2));
  assert.equal(ev.blk, 5, "the ordinary evidence is the whole line: blocks are blocks");
  assert.equal(ev.reb, 6);
  assert.equal(ev.key.blk, 3);
  assert.equal(ev.key.reb, 5);
  assert.equal(ev.key.paintSelfMade, 0, "the zone make came in decided time");
  assert.ok(!("key" in evidenceFromReport(reportWith(null))), "no decided time, no `key`: every older stored game reads exactly as before");
});

test("9. the engine's garbage time is opt-in for a quiet sim, and nothing else about it changed", () => {
  const f = GameSim.prototype.isGarbageTime;
  const base = { quarter: 4, score: { home: 100, away: 70 } };
  assert.equal(f.call({ ...base, _quiet: true }, { side: "home" }), false, "a quiet sim (every league game) keeps its old rotation");
  assert.equal(f.call({ ...base, _quiet: true, garbageTimeQuiet: true }, { side: "home" }), true, "opted in: the leading team's starters sit");
  assert.equal(f.call({ ...base, _quiet: true, garbageTimeQuiet: true }, { side: "away" }), true, "and the trailing team's too: a decided game is decided for both benches");
  assert.equal(f.call({ ...base, _quiet: false }, { side: "home" }), true, "a live game is unchanged");
  assert.equal(f.call({ ...base, _quiet: false }, { side: "away" }), false, "and a live game still benches only the leader");
  assert.equal(f.call({ quarter: 3, score: { home: 100, away: 70 }, _quiet: true, garbageTimeQuiet: true }, { side: "home" }), false, "not before the 4th");
});

test("10. the post-game line: shown for a real stretch, says what counts and what does not, in both languages, and nothing for a blip", () => {
  const stretch = { decided: { minutes: 6.4, gameScore: 3 } };
  const zh = describeDecided(stretch, "zh")[0];
  assert.match(zh, /垃圾时间.*分差 20 分以上.*6 分钟/);
  assert.match(zh, /争取轮换位置的机会/);
  assert.match(zh, /信任只算一半/);
  assert.match(zh, /不算关键比赛的证据/);
  const en = describeDecided(stretch, "en")[0];
  assert.match(en, /Garbage time: .*20\+ in the 4th quarter.*6 minutes/);
  assert.match(en, /only half toward the coach's trust/);
  assert.match(en, /not at all toward key-game evidence/);
  assert.ok(!/[\u4e00-\u9fff]/.test(en), "English is English");
  assert.equal(MIN_DECIDED_SHOWN, 2);
  assert.deepEqual(describeDecided({ decided: { minutes: 1.9 } }, "zh"), [], "a possession or two is not a stretch");
  assert.equal(describeDecided({ decided: { minutes: 2 } }, "zh").length, 1, "two minutes is");
  assert.deepEqual(describeDecided({}, "zh"), []);
  const base = { trustAfter: 30, trustDelta: 2, roleAfter: "garbage", trustParts: [], line: { min: 6, pts: 2, reb: 1, ast: 0, stl: 0, blk: 0, tov: 0 }, won: true, score: { home: 100, away: 70 }, opp: "BOS", home: true, growth: [] };
  const card = rebornOpportunityHtml({ report: { ...base, ...stretch }, lang: "zh" });
  assert.match(card, /class="reborn-opportunity"/);
  assert.match(card, /data-testid="decided-feedback"/);
  assert.match(rebornOpportunityHtml({ report: { ...base, ...stretch }, lang: "en" }), /Last game's chance/);
  assert.ok(!/decided-feedback/.test(rebornReportHtml({ report: { ...base, ...stretch }, lang: "zh" })), "not buried in the report body");
  assert.equal(rebornOpportunityHtml({ report: base, lang: "zh" }), "", "no decided time: no card");
});

test("11. real Reborn games: the decided part is a part of his line (never more than it), the sim differs only when garbage time is on, and a game with no decided time is judged as before", async () => {
  const run = async (garbageTime) => {
    let reborn = createRebornState("c2-real-1", ROWS);
    const season = { ...buildSeason(reborn, ROWS), league: false };
    const reports = [];
    for (let i = 0; i < 60; i++) {
      const out = await playGame(reborn, season, ROWS, garbageTime === undefined ? {} : { garbageTime });
      if (!out) break;
      reborn = out.reborn;
      reports.push(out.report);
    }
    return reports;
  };
  const on = await run(true);
  const off = await run(false);
  const byDefault = await run(undefined); // the option omitted
  assert.equal(on.length, off.length);
  const shape = (rs) => JSON.stringify(rs.map((r) => [r.line.min, r.line.pts, r.won, r.margin]));
  assert.notEqual(shape(on), shape(off), "the switch really changes the sim: with it off Reborn plays as it always has");
  assert.equal(shape(byDefault), shape(on), "and a Reborn game has it ON unless told otherwise");
  for (const r of [...on, ...off]) {
    if (!r.decided) continue;
    assert.ok(r.decided.minutes > 0 && r.decided.minutes <= r.line.min + 0.1, `decided ${r.decided.minutes} of ${r.line.min} minutes`);
    assert.ok(r.decided.counts.blk <= r.line.blk && r.decided.counts.reb <= r.line.reb && r.decided.counts.ast <= r.line.ast, "a part never exceeds the whole");
    const perf = r.trustParts?.find((p) => p.kind === "performance");
    if (perf) assert.deepEqual(perf.decided && Object.keys(perf.decided).sort(), ["minutes", "weight"]);
  }
  assert.ok(on.some((r) => r.decided) || off.some((r) => r.decided), "across a real season at least one game ran into decided time");
  // a game with no decided time carries no decided part and no `key`
  const plain = on.find((r) => !r.decided);
  assert.ok(plain && !("decided" in plain));
  assert.ok(!("key" in evidenceFromReport(plain)));
});

test("12. a decision asked once the game was decided is worth half in trust AND autonomy, and nothing else about it changes", () => {
  const grade = { decisionId: "d1", verdict: "free_good", trustDelta: 3, autonomyDelta: -2, followed: false };
  const before = JSON.stringify(grade);
  const halved = weighDecided(grade, { decided: true });
  assert.equal(halved.trustDelta, 3 * DECIDED_WEIGHT);
  assert.equal(halved.autonomyDelta, -2 * DECIDED_WEIGHT, "a loss of autonomy is halved as well: both ways");
  assert.deepEqual({ ...halved, trustDelta: 0, autonomyDelta: 0 }, { ...grade, trustDelta: 0, autonomyDelta: 0 }, "the verdict and the rest are untouched");
  assert.equal(JSON.stringify(grade), before, "the input is not mutated");
  assert.equal(weighDecided(grade, { decided: false }), grade, "an ordinary decision is exactly as graded");
  assert.equal(weighDecided(grade, {}), grade);
  assert.equal(weighDecided(null, { decided: true }), null, "no grade stays no grade");
});

test("13. the coach's line says how many decisions counted half, and the trust line no longer calls every decision 'the clutch'", () => {
  const base = { verdict: "free_good", decisions: 3, trustApplied: 2, autonomyBefore: 10, autonomyAfter: 11 };
  assert.match(describeAgencyFeedback({ ...base, decidedCount: 2 }, "zh"), /本场 3 个决定 · 其中 2 个在垃圾时间，只算一半 · 信任/);
  assert.match(describeAgencyFeedback({ ...base, decidedCount: 2 }, "en"), /3 decisions · 2 in garbage time, counted half · trust/);
  assert.ok(!/垃圾时间/.test(describeAgencyFeedback(base, "zh")), "no decided decisions: nothing said");
  assert.ok(!/[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001]/.test(describeAgencyFeedback({ ...base, decidedCount: 2 }, "en")), "English is English");
  const part = describeTrustChange({ trust: 40, delta: 2, role: "bench", parts: [{ kind: "agency", delta: 2 }] }, "en");
  assert.ok(!/clutch/i.test(part) && /Your reads on court \+2/.test(part), part);
});
