/**
 * AS8: Catch-and-Shoot (splash_spot) awakens from FED threes - made when somebody else created the shot (made - self-created in the shot log). Never from the threes a man
 * makes off his own dribble, never from points, never faked from an old report; and the part of the evidence that came in garbage time does not count toward the key game.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { AWAKENING_RULES, ZONE_MOVES, createAwakeningState, evidenceFromReport, recordGame } from "../js/career/player/signatureAwakening.js";
import { createDecidedTracker } from "../js/reborn/decided.js";

const RULE = AWAKENING_RULES.find((r) => r.skillId === "splash_spot");
const SHOOTER = { id: "s1", bref: "sh01", skills: [], three: 72, mid: 55, paint: 40, handle: 40, strength: 40, athlete: 50, speed: 60, pos: "SG", playPos: "SG" };
const game = (n, over = {}) => ({ game: n, year: 2001, min: 28, blk: 0, reb: 3, ast: 1, tov: 1, oreb: 0, screenScored: 0, clutchMade: false, clutchGameWinner: false, ...over });
const zones = (three) => ({ paint: { a: 0, m: 0, sa: 0, sm: 0 }, mid: { a: 0, m: 0, sa: 0, sm: 0 }, three });
const report = (three, extra = {}) => ({ game: 1, year: 2001, line: { min: 30, pts: 12, reb: 3, ast: 1, blk: 0, tov: 1, zones: zones(three) }, takeover: null, score: { home: 100, away: 90 }, won: true, ...extra });

test("1. the evidence is the FED threes: made minus self-created; an old report has none (unknown, never a zero)", () => {
  const ev = evidenceFromReport(report({ a: 6, m: 4, sa: 2, sm: 1 }));
  assert.equal(ev.threeCatchMade, 3, "4 made, 1 of them his own creation -> 3 were fed");
  assert.equal(ev.threeCatchAtt, 4);
  assert.equal(ev.paintCatchMade, 0);
  const old = evidenceFromReport({ game: 1, year: 2001, line: { min: 30, pts: 12, reb: 3, ast: 1, blk: 0, tov: 1 }, score: { home: 1, away: 0 }, won: true });
  assert.equal("threeCatchMade" in old, false, "no shot log -> no field");
});

test("2. a game counts on fed makes, not on self-created ones, not on points, not on an old report", () => {
  assert.ok(RULE, "splash_spot has a rule");
  assert.ok(RULE.qualifies(game(1, { threeCatchMade: 1 })), "one fed make is a game that counts (a real hero has one in only 17% of his games)");
  assert.ok(!RULE.qualifies(game(1, { threeCatchMade: 0 })), "none is not");
  assert.ok(!RULE.qualifies(game(1, { threeSelfMade: 6, threeSelfAtt: 9, threeCatchMade: 0 })), "six threes off his own dribble and none fed: that is the step-back man, not this one");
  assert.ok(!RULE.qualifies(game(1, { tpm: 9, pts: 40 })), "points and a made-three total are not evidence");
  assert.ok(!RULE.qualifies(game(1)), "an old report with no zone log is unknown, never a zero that counts");
  assert.ok(RULE.keyGame(game(1, { threeCatchMade: 1 })), "the key game is the same game");
  assert.ok(!RULE.keyGame(game(1, { threeCatchMade: 0 })));
  assert.match(ZONE_MOVES.splash_spot.evidence, /接球/);
  assert.equal(ZONE_MOVES.splash_spot.nameEn, "Splash Spot-Up", "the one English name the skill library and the skill list already use");
});

test("3. the rating gate: a shooter, not a hope", () => {
  assert.equal(RULE.abilityMet({ three: 63 }), false);
  assert.equal(RULE.abilityMet({ three: 64 }), true);
  assert.equal(RULE.abilityMet({}), false);
  assert.match(RULE.abilityLabelEn({ three: 50 }), /Three 50 \/ 64/);
});

test("4. played through the real recordGame: a fed three in 3 of the last 5 games awakens it; the same games of a self-created shooter awaken nothing", () => {
  const fed = [game(1, { threeCatchMade: 1 }), game(2, { threeCatchMade: 0 }), game(3, { threeCatchMade: 2 }), game(4, { threeCatchMade: 1 })];
  let s = createAwakeningState(2001);
  const fired = [];
  for (const e of fed) { const out = recordGame(s, { evidence: e, card: SHOOTER }); s = out.state; fired.push(...out.awakened); }
  assert.deepEqual(fired.map((f) => f.skillId), ["splash_spot"]);
  let t = createAwakeningState(2001);
  const none = [];
  for (const e of fed.map((x, i) => game(i + 1, { threeSelfMade: x.threeCatchMade, threeSelfAtt: 5, threeCatchMade: 0 }))) { const out = recordGame(t, { evidence: e, card: SHOOTER }); t = out.state; none.push(...out.awakened.filter((a) => a.skillId === "splash_spot")); }
  assert.deepEqual(none, []);
  const weak = { ...SHOOTER, three: 60 };
  let w = createAwakeningState(2001);
  const blocked = [];
  for (const e of fed) { const out = recordGame(w, { evidence: e, card: weak }); w = out.state; blocked.push(...out.awakened); }
  assert.deepEqual(blocked.filter((a) => a.skillId === "splash_spot"), [], "the evidence is there but the rating gate is not");
});

test("5. garbage time: fed makes that came there do not count toward the key game (a game whose only fed three came there is not one)", () => {
  const three = { a: 6, m: 4, sa: 0, sm: 0 };
  const garbage = (made) => ({ decided: { minutes: 8, gameScore: 3, counts: { blk: 0, reb: 0, ast: 0, tov: 0, threeSelfAtt: 0, threeSelfMade: 0, threeCatchAtt: made, threeCatchMade: made } } });
  const whole = evidenceFromReport(report(three));
  assert.equal(whole.threeCatchMade, 4);
  assert.equal(whole.key, undefined, "no decided time: the key view is the whole game");
  const some = evidenceFromReport(report(three, garbage(3)));
  assert.equal(some.threeCatchMade, 4, "ordinary evidence keeps the whole game");
  assert.equal(some.key.threeCatchMade, 1, "the key view loses the three that came in garbage time");
  assert.ok(RULE.keyGame({ ...some, ...some.key }), "one fed three outside garbage time is still a key game");
  const all = evidenceFromReport(report(three, garbage(4)));
  assert.equal(all.key.threeCatchMade, 0);
  assert.ok(RULE.qualifies(all), "the game still counts as an ordinary game (growth and the ordinary evidence are not garbage-time weighted)");
  assert.ok(!RULE.keyGame({ ...all, ...all.key }), "but a game whose every fed three came in garbage time is not a key game");
});

test("6. the decided tracker counts the fed makes of the decided stretch", () => {
  const hero = { id: "h", stats: { min: 0 }, shotLog: { paint: { a: 0, m: 0, sa: 0, sm: 0 }, mid: { a: 0, m: 0, sa: 0, sm: 0 }, three: { a: 0, m: 0, sa: 0, sm: 0 } } };
  const sim = { youSide: "home", home: { roster: [hero] }, away: { roster: [] }, quarter: 4, score: { home: 100, away: 70 } };
  const tr = createDecidedTracker(sim, "h");
  tr.before();
  hero.stats.min += 3; // the stretch: 2 fed makes and one self-created make of 4 attempts
  hero.shotLog.three = { a: 4, m: 3, sa: 1, sm: 1 };
  tr.after();
  const out = tr.result();
  assert.equal(out.counts.threeCatchMade, 2);
  assert.equal(out.counts.threeCatchAtt, 3);
  assert.equal(out.counts.threeSelfMade, 1);
});
