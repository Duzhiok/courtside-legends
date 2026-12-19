import test from "node:test";
import assert from "node:assert/strict";
import { styleOfSide, resultStyleLine } from "../js/ui/resultStyle.js";
import { realTeam } from "./helpers/realGame.js";
import { GameSim } from "../js/engine/sim.js";
import { rotationOf, usageOf } from "../js/engine/tally.js";
import { styleLine } from "../js/ui/styleLine.js";
import { COACHES, coachName } from "../js/data/coaches.js";

// GameSim takes `rng` (a function); a `seed:` option is silently ignored.
const lcg = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
const play = (seed) => { const sim = new GameSim({ home: realTeam("SEA", 2008), away: realTeam("BOS", 2008), youSide: "home", rng: lcg(seed), injuries: false }); sim.runFast(); return sim; };

test("a finished real game gives each side its own counts", () => {
  const sim = play(7);
  const home = styleOfSide(sim, "home"), away = styleOfSide(sim, "away");
  assert.ok(home.poss > 60 && home.poss < 140, `poss ${home.poss}`);
  assert.ok(Object.keys(home.tactics).length > 0);
  assert.deepEqual(home.tactics, sim.tally.home.tactics);
  assert.notEqual(home, away);
  assert.equal(away.poss, sim.tally.away.poss);
});

test("away means away: the line is about the side the player was on", () => {
  const sim = play(8);
  sim.tally.away.poss = 999;
  assert.equal(styleOfSide(sim, "away").poss, 999);
  assert.notEqual(styleOfSide(sim, "home").poss, 999);
});

test("the stored copy is detached: later changes to the tally do not rewrite a saved result", () => {
  const sim = play(9);
  const sty = styleOfSide(sim, "home");
  const id = Object.keys(sty.tactics)[0], before = sty.tactics[id];
  sim.tally.home.tactics[id] += 100;
  assert.equal(sty.tactics[id], before);
});

test("nothing counted -> null and an empty line (a quick game with no tally never prints a made-up sentence)", () => {
  assert.equal(styleOfSide(null, "home"), null);
  assert.equal(styleOfSide({}, "home"), null);
  assert.equal(styleOfSide({ tally: { home: { poss: 0, tactics: {}, doubles: 0 } } }, "home"), null);
  assert.equal(resultStyleLine(null, "zh"), "");
});

test("the sentence reads in both languages, English has no Chinese, and no JS accident text", () => {
  const sty = styleOfSide(play(10), "home");
  const zh = resultStyleLine(sty, "zh"), en = resultStyleLine(sty, "en");
  assert.ok(zh.startsWith("节奏 ") && en.startsWith("pace "));
  assert.ok(!/回合\/场|a game/.test(zh + en), "one game: not a per-game average");
  assert.ok(!/[\u3400-\u9fff]/.test(en), en);
  assert.ok(!/\[object|undefined|NaN|null/.test(zh + en));
});

test("counting is free: same rng, same score, with or without reading the tally", () => {
  const a = play(11), b = play(11);
  styleOfSide(b, "home"); resultStyleLine(styleOfSide(b, "away"), "en");
  assert.equal(JSON.stringify(a.score), JSON.stringify(b.score));
});

// ── a game resumed from a save ─────────────────────────────────────────────
const midGame = (seed, possessions = 40) => {
  const sim = new GameSim({ home: realTeam("SEA", 2008), away: realTeam("BOS", 2008), youSide: "home", rng: lcg(seed), injuries: false, speed: 3, onEvent() {}, onTick() {}, onEnd() {} });
  sim.setPaused?.(false);
  let guard = 0;
  while (sim.tally.home.poss + sim.tally.away.poss < possessions && guard++ < 500) sim.step();
  return sim;
};
const resume = (data) => GameSim.fromSave(structuredClone(data), { onEvent() {}, onTick() {}, onEnd() {} });

test("a save carries the tally, and the restored game has exactly it", () => {
  const sim = midGame(21);
  const data = sim.exportState();
  assert.ok(data.tally.home.poss > 10, `half-played: ${data.tally.home.poss}`);
  const back = resume(data);
  assert.deepEqual(back.tally, sim.tally);
  assert.ok(!back.tallyPartial);
  assert.deepEqual(styleOfSide(back, "home"), styleOfSide(sim, "home"));
});

test("the finished resumed game counts the whole game: the first half is still in it", () => {
  const sim = midGame(22);
  const savedHome = sim.tally.home.poss;
  const back = resume(sim.exportState());
  back.runFast();
  assert.ok(styleOfSide(back, "home").poss > savedHome, "more than the saved half");
  assert.ok(styleOfSide(back, "home").poss > 60, `a whole game's possessions, not a half's: ${styleOfSide(back, "home").poss}`);
});

test("an OLD save (no tally) is flagged, and then no sentence is made up for it", () => {
  const data = midGame(23).exportState();
  delete data.tally;
  const back = resume(data);
  assert.equal(back.tallyPartial, true);
  back.runFast();
  assert.equal(styleOfSide(back, "home"), null);
  assert.equal(resultStyleLine(styleOfSide(back, "home"), "zh"), "");
});

test("a broken tally in a save counts as no tally (never trusted into a report)", () => {
  for (const bad of [null, 5, "x", { home: { poss: -3, tactics: {} }, away: { poss: 4, tactics: {} } }, { home: { poss: 4, tactics: {} } }, { home: { poss: NaN, tactics: {} }, away: { poss: 1, tactics: {} } }]) {
    const data = midGame(24, 20).exportState();
    data.tally = bad;
    const back = resume(data);
    assert.equal(back.tallyPartial, true, JSON.stringify(bad));
  }
});

test("saving and resuming does not change the game: same rng, same finished score with or without an export in the middle", () => {
  const a = midGame(25, 30), b = midGame(25, 30);
  b.exportState();
  a.runFast(); b.runFast();
  assert.equal(JSON.stringify(a.score), JSON.stringify(b.score));
  assert.deepEqual(a.tally, b.tally);
});

// B212 slice 5: the first man's minutes, the men at 10+, and who was on the bench: all of it the box score's and the bench's own, never the personality's.
test("core minutes and rotation depth are the box score's, side by side with each side's own roster", () => {
  const sim = play(7);
  for (const side of ["home", "away"]) {
    const mins = sim[side].roster.map((p) => Math.round((p.stats?.min || 0) * 10) / 10).filter((m) => m > 0);
    const got = styleOfSide(sim, side);
    assert.equal(got.core, Math.max(...mins), `${side} first man`);
    assert.equal(got.deep, mins.filter((m) => m >= 10).length, `${side} men at 10+`);
    assert.ok(got.core > 20 && got.core <= 48, `${side} core ${got.core}`);
  }
  // Two benches, two answers: each side reads its OWN roster. (Not "the two cores differ" —
  // rotation targets cap both first men at 32 in most seeds, B240 CI 50413804615 included, so
  // equality proves nothing. Move one bench's top man and only that side's answer may move.)
  const homeCore = styleOfSide(sim, "home").core;
  const awayTop = [...sim.away.roster].sort((a, b) => (b.stats?.min || 0) - (a.stats?.min || 0))[0];
  awayTop.stats.min = 41.3;
  assert.equal(styleOfSide(sim, "away").core, 41.3, "away reads the away roster");
  assert.equal(styleOfSide(sim, "home").core, homeCore, "home is untouched by the away bench (not one side's number printed twice)");
});

test("rotationOf: nobody played is no rotation; the 10-minute line is inclusive; usage leaves out the men who never got on", () => {
  assert.equal(rotationOf([]), null);
  assert.deepEqual(rotationOf([{ min: 38.2 }, { min: 10 }, { min: 9.9 }, { min: 2 }]), { core: 38.2, deep: 2 });
  const side = { roster: [{ id: "a", stats: { min: 30.04, pts: 12 } }, { id: "b", stats: { min: 0 } }, { id: "c" }] };
  assert.deepEqual(usageOf(side), [{ id: "a", min: 30, pts: 12 }], "rounded to a tenth, DNP and no-stats men out");
});

test("the sentence gains the two facts only when a game gives them: a hosted summary over days passes none and reads as before", () => {
  const base = { pace: 94, doubles: 3, tactics: [{ id: "iso", share: 0.4 }] };
  assert.doesNotMatch(styleLine(base, { lang: "zh", perGame: false }), /核心|轮换/);
  assert.match(styleLine({ ...base, core: 38.24, deep: 8 }, { lang: "zh", perGame: false }), /包夹 3 次 · 核心出场 38\.2 分钟 · 轮换 8 人$/);
  assert.match(styleLine({ ...base, core: 38.24, deep: 8 }, { lang: "en", perGame: false }), /3 doubles · top man 38\.2 min · 8-man rotation$/);
  assert.doesNotMatch(styleLine({ ...base, core: 0, deep: 0 }, { lang: "zh" }), /核心|轮换/, "zeroes are not facts");
});

test("the coach on the bench is named in both languages, and nobody is named when there was no coach", () => {
  const sim = play(7);
  assert.equal("coach" in styleOfSide(sim, "home"), false, "this test team has no coach: no key, not an empty name");
  const thibs = COACHES.find((c) => c.id === "thibs-2011-chi");
  sim.home.coach = thibs;
  const got = styleOfSide(sim, "home");
  assert.equal(got.coach.zh, coachName(thibs, "zh"));
  assert.equal(got.coach.en, coachName(thibs, "en"));
  assert.ok(got.coach.zh && got.coach.en && got.coach.zh !== got.coach.en);
  assert.equal("coach" in styleOfSide(sim, "away"), false, "the other bench is not named for him");
  assert.ok(styleOfSide(sim, "home").poss > 0, "the counts do not depend on the coach");
});

test("a game where nobody has minutes still reports the counts and says nothing about a rotation", () => {
  const sim = play(7);
  for (const p of sim.home.roster) p.stats = { ...p.stats, min: 0 };
  const got = styleOfSide(sim, "home");
  assert.ok(got.poss > 0);
  assert.equal("core" in got || "deep" in got, false);
  assert.doesNotMatch(resultStyleLine(got, "zh"), /核心|轮换/);
});
