import test from "node:test";
import assert from "node:assert/strict";
import { styleOfSide, resultStyleLine } from "../js/ui/resultStyle.js";
import { realTeam } from "./helpers/realGame.js";
import { GameSim } from "../js/engine/sim.js";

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
