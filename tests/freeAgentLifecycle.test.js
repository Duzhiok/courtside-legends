/**
 * B401: a free agent's life across seasons (pure rules). Pins: no growth without play (on the real cards too, not only an age curve), retirement by the
 * rosters' own rule, ask re-pricing, carried vs filler, and the shelf's de-duplication. Nothing here touches a save.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { PLAYERS, overall, seasonToCard } = await import("../js/data/players.js");
const { buildCareerSpanIndex } = await import("../js/data/careerArc.js");
const { advanceFreeAgentOneYear, advancePlayerOneYear, retiresAfterYear } = await import("../js/engine/develop.js");
const { FREE_TUNING, askAfter, isCarried, markFree, markSigned, rolloverFreeAgents, shelf } = await import("../js/career/freeAgentLifecycle.js");

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const REAL_1995 = ROWS.filter((row) => row.season === 1995).map(seasonToCard);
PLAYERS.push(...ROWS.filter((row) => row.season === 1995 || row.season === 1996).map(seasonToCard));

const STAT = ["scoring", "three", "mid", "paint", "pass", "defense", "rebound", "steal", "block", "speed", "strength", "stamina", "iq", "clutch"];
/** A man with no real history (an invented bref), so the age curve alone moves him. */
const man = (id, base, age, extra = {}) => ({ id, bref: id, name: id, pos: "SF", age, season: 2030, salary: 100, ...Object.fromEntries(STAT.map((k) => [k, base])), ...extra });
const rng = () => 0.5;

test("a year without play never makes a man better: every real 1995 card, held while the clock would have raised him, untouched when it would not", () => {
  let growers = 0;
  let others = 0;
  for (const card of REAL_1995) {
    const played = advancePlayerOneYear(card, { rng });
    const idle = advanceFreeAgentOneYear(card, { rng });
    const before = overall(card);
    assert.ok(overall(idle) <= before + 1, `${card.bref}: ${before} -> ${overall(idle)} (rounding of the derived fields may add one, never more)`);
    if (overall(played) > before) {
      growers += 1;
    } else {
      others += 1;
      assert.equal(overall(idle), overall(played), `${card.bref}: a year that does not raise him goes exactly as the clock says`);
      assert.equal(idle.age, played.age);
    }
  }
  assert.ok(growers >= 100, `the sample is not vacuous: ${growers} men would have grown in play`);
  assert.ok(others >= 100, `and ${others} would not`);
});

test("the clock still runs for him: a year older, next season, and the held card is a fresh object (the input is never touched)", () => {
  const card = REAL_1995.find((row) => row.bref === "jordami01") ?? REAL_1995[0];
  const frozen = JSON.stringify(card);
  const idle = advanceFreeAgentOneYear(card, { rng });
  assert.equal(JSON.stringify(card), frozen);
  assert.equal(idle.age, card.age + 1);
  assert.equal(idle.season, card.season + 1);
  assert.notEqual(idle, card);
});

test("on the age curve alone: a young man does not grow idle (he does in play), an old man declines exactly as in play", () => {
  const young = man("young", 55, 21);
  assert.ok(overall(advancePlayerOneYear(young, { rng })) > overall(young), "control: he grows when he plays");
  assert.ok(overall(advanceFreeAgentOneYear(young, { rng })) <= overall(young), "idle he does not");
  const old = man("old", 70, 36);
  assert.equal(overall(advanceFreeAgentOneYear(old, { rng })), overall(advancePlayerOneYear(old, { rng })));
  assert.ok(overall(advanceFreeAgentOneYear(old, { rng })) < overall(old));
});

test("retirement is the rosters' rule, one function for both: 40 or older, or 36+ and under 45, only when no real card follows", () => {
  const at = (age, base) => ({ evolved: man("r", base, age), prior: man("r", base, age - 1) });
  assert.equal(retiresAfterYear(at(40, 70).evolved, at(40, 70).prior), true);
  assert.equal(retiresAfterYear(at(39, 70).evolved, at(39, 70).prior), false);
  assert.equal(retiresAfterYear(at(36, 44).evolved, at(36, 44).prior), true);
  assert.equal(retiresAfterYear(at(36, 60).evolved, at(36, 60).prior), false);
  const real = REAL_1995.find((row) => PLAYERS.some((p) => p.bref === row.bref && p.season === 1996));
  assert.equal(retiresAfterYear({ ...real, age: 41 }, real), false, "a real card follows: his real career is not over");
});

test("markFree: a walker is free from his own card's season, loses his contract, and a man already carried keeps his original year", () => {
  const walker = man("w", 70, 33, { season: 1996, contract: { kind: "standard", years: 3, yearsRemaining: 0, salary: 90 } });
  const free = markFree(walker);
  assert.equal(free.freeSince, 1996);
  assert.equal(free.contract, undefined);
  assert.equal(walker.contract.years, 3, "the input is not touched");
  assert.equal(markFree({ ...free, season: 1998 }).freeSince, 1996);
  assert.equal(isCarried(free), true);
  assert.equal(isCarried(walker), false);
  const signed = markSigned({ ...free, yearsFree: 2 });
  assert.equal(isCarried(signed), false);
  assert.equal(signed.yearsFree, undefined);
});

test("rolloverFreeAgents: carried men age or retire, filler is handed back untouched, junk is skipped, nobody is lost to a card that cannot move", () => {
  const vet = markFree(man("vet", 66, 33, { season: 1996 }));
  const ancient = markFree(man("ancient", 55, 41, { season: 1996 }));
  const filler = man("filler", 50, 25, { season: 1996 });
  const out = rolloverFreeAgents([vet, ancient, filler, null, "junk", [1]], { rng });
  assert.deepEqual(out.filler.map((c) => c.id), ["filler"]);
  assert.deepEqual(out.retired.map((c) => c.id), ["ancient"]);
  assert.deepEqual(out.carried.map((c) => c.id), ["vet"]);
  const aged = out.carried[0];
  assert.equal(aged.age, 34);
  assert.equal(aged.season, 1997);
  assert.equal(aged.freeSince, 1996, "he is still free since the year he walked");
  assert.equal(aged.yearsFree, 1);
  assert.equal(aged.contract, undefined);
  assert.deepEqual(rolloverFreeAgents(undefined), { carried: [], retired: [], filler: [] });
  assert.deepEqual(rolloverFreeAgents("nope"), { carried: [], retired: [], filler: [] });
});

test("the ask: re-priced by the club's own rule with no production line, then a little less for every full year unsigned, never under the floor", () => {
  assert.equal(askAfter(200, 0), 200);
  assert.equal(askAfter(200, 1), Math.round(200 * FREE_TUNING.askDecayPerYear));
  assert.equal(askAfter(200, 99), Math.round(200 * FREE_TUNING.askFloor));
  const fresh = markFree(man("same", 66, 30, { season: 1996 }));
  const first = rolloverFreeAgents([fresh], { rng }).carried[0];
  const second = rolloverFreeAgents([first], { rng }).carried[0];
  assert.equal(second.yearsFree, 2);
  assert.ok(second.salary < first.salary, `unsigned a second year he asks less (${second.salary} < ${first.salary})`);
});

test("the shelf: carried men first, the rebuilt filler after, and a namesake in the filler never doubles a carried man", () => {
  const carried = [markFree(man("a", 70, 30, { season: 1996 }))];
  const rebuilt = [man("a", 60, 30, { season: 1996 }), man("b", 50, 22, { season: 1996 })];
  assert.deepEqual(shelf(carried, rebuilt).map((c) => `${c.bref}:${c.freeSince ?? "-"}`), ["a:1996", "b:-"]);
  assert.deepEqual(shelf(null, rebuilt).map((c) => c.bref), ["a", "b"]);
  assert.deepEqual(shelf(carried, undefined).map((c) => c.bref), ["a"]);
});
