/**
 * B160 C3b: positional minutes. A hero's target minutes are real minutes: what his role asks for beyond what the roster data gives him
 * comes out of the men who play his position (and what he gives back goes to them), the minutes are conserved, a man who is out is not
 * paid, and a hero at the starter tier takes the place of the man at his position. Trust still sets the role; there is no OVR gate.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MIN_RIVAL_TARGET, NEIGHBOUR_WEIGHT, defaultTargetOf, reallocateMinutes, seatStarter } from "../js/reborn/minutes.js";
import { bestFive, rosterCards } from "../js/reborn/rosters.js";
import { GameSim } from "../js/engine/sim.js";
import { seededStream, hashSeed } from "../js/core/seededRandom.js";
import { createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const card = (id, pos, targetMinutes, extra = {}) => ({ id, name: id, pos, targetMinutes, stamina: 85, ...extra });
const HERO = card("hero", "SG", 30);
const TEAM = [card("pg", "PG", 30), card("sg1", "SG", 30), card("sg2", "SG", 18), card("sf", "SF", 24), card("pf", "PF", 30), card("c", "C", 24), HERO];
const target = (r, id) => r.cards.find((c) => c.id === id).targetMinutes;

test("1. what he is asked for beyond his baseline comes out of his position's men, the minutes are conserved, nobody else pays", () => {
  const before = JSON.stringify(TEAM);
  const r = reallocateMinutes(TEAM, HERO, 30, 12); // +18
  assert.equal(r.delta, 18);
  assert.equal(r.moved, 18, "every minute is found");
  assert.equal(r.shortfall, 0);
  const paid = r.moves.reduce((s, m) => s + (m.from - m.to), 0);
  assert.equal(paid, 18, "the rivals' targets fall by exactly what he gained");
  for (const id of ["pf", "c"]) assert.equal(target(r, id), TEAM.find((c) => c.id === id).targetMinutes, "a PF and a C are two positions away: untouched");
  assert.equal(target(r, "hero"), 30, "he is not the one adjusted");
  assert.equal(JSON.stringify(TEAM), before, "the input list and its cards are not mutated");
  const drop = (id) => TEAM.find((c) => c.id === id).targetMinutes - target(r, id);
  assert.ok(drop("sg1") > drop("sf") && drop("pg") > 0 && drop("sf") > 0, "the same position pays most, a neighbour pays too");
  assert.equal(NEIGHBOUR_WEIGHT, 0.5);
});

test("2. a rival is never squeezed below the floor; what nobody can absorb is reported, not hidden", () => {
  const thin = [card("sg1", "SG", MIN_RIVAL_TARGET + 2), HERO];
  const r = reallocateMinutes(thin, HERO, 30, 12);
  assert.equal(target(r, "sg1"), MIN_RIVAL_TARGET);
  assert.equal(r.moved, 2);
  assert.equal(r.shortfall, 16, "16 of the 18 minutes came from nobody at his position");
  const alone = reallocateMinutes([HERO, card("c", "C", 24)], HERO, 30, 12);
  assert.equal(alone.shortfall, 18, "nobody covers his position: it comes out of the rest of the team as it always did");
  assert.equal(alone.cards.find((c) => c.id === "c").targetMinutes, 24);
});

test("3. only a gain is paid for: a hero asked for less than the roster gives him hands nothing to his rivals", () => {
  const r = reallocateMinutes(TEAM, HERO, 4, 12); // -8
  assert.equal(r.delta, 0, "no minutes were gained");
  assert.equal(r.moved, 0);
  assert.equal(r.shortfall, 0);
  assert.equal(r.cards, TEAM, "the very same list: nobody's target moved (squeezing every low-tier hero further cut his late-game chances)");
  assert.equal(reallocateMinutes(TEAM, HERO, 12, 12).cards, TEAM);
});

test("4. a man who is out tonight is not in the list, so he is not paid; no change in role means no change at all", () => {
  const out = TEAM.filter((c) => c.id !== "sg1");
  const r = reallocateMinutes(out, HERO, 30, 12);
  assert.ok(!r.moves.some((m) => m.id === "sg1"));
  assert.equal(r.moved, 18, "the rest of his position pays it");
  const same = reallocateMinutes(TEAM, HERO, 12, 12);
  assert.equal(same.cards, TEAM, "no change in role: the very same list");
  assert.deepEqual([same.delta, same.moved, same.shortfall, same.moves.length], [0, 0, 0, 0]);
});

test("5. a hero at the starter tier takes the place of the man who plays his position, and the five keeps its shape", () => {
  const shape = (cards, five) => five.map((id) => cards.find((c) => c.id === id).pos).sort().join(" ");
  const named = (cards, name) => cards.find((c) => c.name.includes(name));
  const cases = [
    ["CHH", 1997, "Matt Geiger", "Vlade Divac"], // a C comes in: the old rule took out a guard and left two Cs and no guard
    ["CHH", 1997, "Malik Rose", "Glen Rice"],   // a SF: the old rule took out the SG
    ["BOS", 1986, "Sam Vincent", "Dennis Johnson"], // a PG: the old rule left two PGs and took out the SG
    ["CHI", 1997, "Jason Caffey", "Toni Kukoc"],
  ];
  for (const [team, year, heroName, outName] of cases) {
    const cards = rosterCards(ROWS, team, year);
    const hero = named(cards, heroName);
    const five = bestFive(cards);
    const seated = seatStarter(five, cards, hero);
    assert.equal(seated.length, 5);
    assert.equal(new Set(seated).size, 5, "a legal five: nobody twice");
    assert.ok(seated.includes(hero.id));
    const out = five.find((id) => !seated.includes(id));
    assert.equal(cards.find((c) => c.id === out).name.includes(outName), true, `${heroName} takes ${outName}'s place, not the fifth best's`);
    assert.equal(shape(cards, seated), shape(cards, five), `${heroName}: the five keeps its positions`);
  }
  const hero = { id: "hero", pos: "SG" };
  const bigs = seatStarter(["c1", "c2", "c3", "c4", "c5"], ["c1", "c2", "c3", "c4", "c5"].map((id) => ({ id, pos: "C" })), hero);
  assert.deepEqual(bigs, ["c1", "c2", "c3", "c4", "hero"], "nobody covers a guard here: the weakest (the last), as it always was");
  assert.equal(seatStarter(["hero", "x"], [{ id: "x", pos: "C" }], hero)[0], "hero", "already starting: untouched");
});

test("6. the baseline is what his own production earns, whatever role trust has given him since", () => {
  assert.equal(defaultTargetOf({ ppg: 4, raw: { ppg: 4 }, roleExpectation: "starter" }) <= 18, true, "a weak card's own default is small even when trust made him a starter");
  const star = { raw: { ppg: 28 }, roleExpectation: "bench" };
  assert.equal(defaultTargetOf(star), 36, "a 28-a-night card's default is an alpha's, ignoring the tier he was handed");
});

test("7. in the real engine the budget shifts who pays: with it the bigs stop paying for a guard's minutes and his position's men pay instead", () => {
  const GAMES = 160;
  const theirs = rosterCards(ROWS, "CHI", 1997);
  const covers = (pos) => ["PG", "SG", "SF"].includes(pos);
  // Same 160 seeded games each (40 until the B209 organize cap shifted every dice stream: the effect is a few minutes and 40 games leave a standard error of about
  // 1.4 on a difference of two arms, so a margin of 3 was a coin flip on whichever 40 seeds came out; the thresholds below did not move, the sample grew). "base": he plays the minutes the roster data gives him. "plain": his target is raised to 30 and nothing else
  // moves (the old behaviour). "budget": the same, and the difference is taken from his position's men.
  const run = (arm) => {
    const mine = structuredClone(rosterCards(ROWS, "CHH", 1997));
    const hero = mine.find((c) => c.name.includes("Tony Delk"));
    const base = defaultTargetOf(hero);
    hero.targetMinutes = arm === "base" ? base : 30;
    const cards = arm === "budget" ? reallocateMinutes(mine, hero, 30, base).cards : mine;
    const total = {};
    for (let g = 0; g < GAMES; g++) {
      // adaptiveRotation off (B240 AC8): the budget attribution is pinned to the minute brain.
      // Targeted rotation moves minutes by matchup need, so with it on his position's men pay
      // only 2.3 of the 3-minute bar (135.1 -> 132.8, CI 50483811230); off they pay 3.9 and the
      // bigs get 5.2 back. The bars below are unchanged.
      const sim = new GameSim({ home: { name: "CHH", players: cards, starterIds: bestFive(cards) }, away: { name: "CHI", players: theirs, starterIds: bestFive(theirs) }, youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`mmb${g}`)), adaptiveRotation: false, onEvent() {}, onTick() {}, onEnd() {} });
      sim.autoOffense = sim.autoDefense = sim.autoRotation = true;
      sim._quiet = true;
      sim.garbageTimeQuiet = true;
      sim.start();
      let guard = 0;
      while (sim.running && guard++ < 5000) sim.step();
      for (const p of sim.home.roster) total[p.id] = (total[p.id] || 0) + (p.stats.min || 0) / GAMES;
    }
    const sum = (pred) => mine.filter((c) => c.id !== hero.id && pred(c)).reduce((s, c) => s + (total[c.id] || 0), 0);
    return { hero: total[hero.id], rivals: sum((c) => covers(c.pos)), bigs: sum((c) => !covers(c.pos)) };
  };
  const base = run("base");
  const plain = run("plain");
  const budget = run("budget");
  assert.ok(plain.bigs < base.bigs - 4, `the problem: raise a guard's target and the BIGS pay (${base.bigs.toFixed(1)} -> ${plain.bigs.toFixed(1)}) while his position's men do not (${base.rivals.toFixed(1)} -> ${plain.rivals.toFixed(1)})`);
  assert.ok(budget.bigs > plain.bigs + 3, `the budget: the bigs get theirs back (${plain.bigs.toFixed(1)} -> ${budget.bigs.toFixed(1)})`);
  assert.ok(budget.rivals < plain.rivals - 3, `and his position's men pay (${plain.rivals.toFixed(1)} -> ${budget.rivals.toFixed(1)})`);
  assert.ok(Math.abs(budget.hero - plain.hero) < 4, `he plays about the same either way (${plain.hero.toFixed(1)} vs ${budget.hero.toFixed(1)})`);
});

test("8. a real Reborn game tells what moved, and the old behaviour is one switch away", async () => {
  const start = createRebornState("c3b-real-1", ROWS);
  const season = { ...buildSeason(start, ROWS), league: false };
  const low = await playGame(start, season, ROWS, {});
  assert.deepEqual([low.report.minutes.delta, low.report.minutes.moved, low.report.minutes.moves.length], [0, 0, 0], "a low-tier hero asks for less than the roster gives him: nothing moves");
  const starter = { ...start, player: { ...start.player, coachTrust: 80 } }; // his role asks for a starter's 30 against a baseline of about 12
  const out = await playGame(starter, season, ROWS, {});
  const m = out.report.minutes;
  assert.ok(m && m.delta === Math.max(0, m.target - m.baseline) && m.delta > 0, "target over baseline");
  assert.ok(m.moved + m.shortfall === m.delta, "every minute is either moved or reported unmoved");
  assert.ok(m.moves.length > 0 && m.moves.every((x) => x.to < x.from && x.name), "named teammates at his position pay");
  const old = await playGame(starter, season, ROWS, { positional: false });
  assert.equal(old.report.minutes, null, "switched off: nothing moved");
});
