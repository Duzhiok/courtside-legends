/**
 * B326: corrupt-input guards for the B325 recorded findings 1-6 (loadout, rosters,
 * enforcerEgg, defense, season, summerGain). Pure guards only: prototype-key own-key
 * lookups, null / non-array / NaN / Infinity / string-number inputs fall back to the
 * existing default / empty / refusal shapes. Valid inputs stay byte-identical.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { equipSkill, loadoutOf, recordUsage, syncLoadout, usageOf } from "../js/reborn/loadout.js";
import { bestFive } from "../js/reborn/rosters.js";
import { findEggPair } from "../js/reborn/enforcerEgg.js";
import { buildDefenseContext, defenseStakes } from "../js/reborn/defense.js";
import { attemptTakeover, buildSeason, takeoverEligible } from "../js/reborn/season.js";
import { summerBoostGain } from "../js/reborn/summerGain.js";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const OWNED = ["dream_shake", "fadeaway", "stepback", "teardrop"];

test("anchor: valid loadout / bestFive / egg / stakes / season inputs are unchanged", async () => {
  const l0 = syncLoadout(loadoutOf({}), OWNED);
  assert.deepEqual(l0.equipped, ["dream_shake", "fadeaway", "stepback"]);
  const l1 = recordUsage(l0, "g1", { dream_shake: { u: 3, m: 2 } });
  assert.deepEqual(usageOf(l1, "dream_shake"), { u: 3, m: 2 });
  assert.equal(usageOf(l1, "fadeaway"), null);
  const cards = [90, 80, 70, 60, 55, 50].map((v, i) => ({ id: `p${i}`, three: v, mid: v, paint: v, pass: v, handle: v, steal: v, block: v, defReb: v, offReb: v, speed: v, stamina: v }));
  assert.deepEqual(bestFive(cards), ["p0", "p1", "p2", "p3", "p4"]);
  const pair = findEggPair([{ id: "e", skills: ["enforcer"] }], [{ id: "r", bref: "rival1" }], ["rival1"]);
  assert.equal(pair.enforcer.id, "e");
  assert.equal(pair.rival.id, "r");
  assert.equal(defenseStakes({ gamble: -0.12, stay: 0 }), 0.12);
  assert.equal(defenseStakes({ stay: 0 }), 0);
  const season = buildSeason({ startYear: 1996, seed: "s", player: { seasonYear: 1997, teamId: "CHI" } }, ROWS, { games: [{ homeId: "CHI", awayId: "NYK" }] });
  assert.deepEqual(season, { year: 1997, teamId: "CHI", games: [{ homeId: "CHI", awayId: "NYK" }], index: 0 });
  const sim = { running: true, quarter: 4, clock: 60, score: { home: 90, away: 88 }, possession: "home", youSide: "home", home: { onCourt: [{ id: "me" }] }, away: { onCourt: [] }, clutchDecision: null };
  assert.equal(takeoverEligible(sim, "me"), true);
  const taken = await attemptTakeover(sim, "me", async () => ({ choiceId: "follow" }), undefined, { options: ["follow", "pass"] });
  assert.equal(taken.kind, "plan");
  const reborn = createRebornFromChoice({ seed: "b326", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec: { ...newSpec({ archetype: "allround", origin: "rookie" }), name: "B326", age: 20 } } });
  reborn.player.fragments = { balance: 40 };
  reborn.player.seasonLog = Array.from({ length: 82 }, (_, g) => ({ year: reborn.player.seasonYear, game: g + 1, min: 28, pts: 14, reb: 5, ast: 3, stl: 1, blk: 0.5, gs: 10 }));
  const gain = summerBoostGain(reborn, { year: 2001, players: ROWS });
  assert.ok(Number.isFinite(gain.points) && Number.isFinite(gain.steps));
});

test("1. loadout: corrupt owned / equipped / known / settled read as empty, never throw or spread per character", () => {
  const l0 = loadoutOf({});
  assert.deepEqual(syncLoadout(l0, null).equipped, []);
  assert.deepEqual(syncLoadout(l0, "abc").equipped, [], "a string owned list equips nobody, not 'a','b','c'");
  assert.deepEqual(syncLoadout(l0, { dream_shake: true }).equipped, []);
  assert.deepEqual(syncLoadout(null, OWNED).equipped, ["dream_shake", "fadeaway", "stepback"]);
  assert.deepEqual(syncLoadout({ equipped: "dream_shake", known: 42 }, OWNED).equipped, ["dream_shake", "fadeaway", "stepback"]);
  assert.equal(equipSkill(l0, null, "dream_shake").reason, "not-owned");
  assert.equal(equipSkill(l0, "dream_shake", "dream").reason, "not-owned", "no substring ownership");
  assert.equal(recordUsage(null, "g1", { dream_shake: { u: 1, m: 1 } }), null);
  const settledCorrupt = recordUsage({ ...l0, settled: "g1" }, "g1", { dream_shake: { u: 2, m: 1 } });
  assert.deepEqual(usageOf(settledCorrupt, "dream_shake"), { u: 2, m: 1 }, "a string settled ledger is not a substring match");
});

test("1. loadout: prototype keys never read inherited values or poison the ledger", () => {
  const l0 = loadoutOf({});
  assert.equal(usageOf(l0, "constructor"), null);
  assert.equal(usageOf(l0, "__proto__"), null);
  assert.equal(usageOf(null, "dream_shake"), null);
  assert.equal(usageOf({}, "dream_shake"), null);
  const sig = JSON.parse('{"constructor":{"u":2,"m":1},"__proto__":{"u":2,"m":1},"dream_shake":{"u":1,"m":1}}');
  const l1 = recordUsage(l0, "g1", sig);
  assert.deepEqual(usageOf(l1, "dream_shake"), { u: 1, m: 1 });
  assert.equal(usageOf(l1, "constructor"), null, "no NaN ledger entry under a prototype key");
  assert.equal(Object.getPrototypeOf(l1.stats), Object.prototype, "stats prototype untouched");
  assert.equal(Object.getPrototypeOf(l1.xp), Object.prototype, "xp prototype untouched");
});

test("2. bestFive: null / non-array / null entries read as an empty five, real cards still start", () => {
  assert.deepEqual(bestFive(null), []);
  assert.deepEqual(bestFive("abcde"), []);
  assert.deepEqual(bestFive([null, undefined, 42]), []);
  const cards = [null, { id: "a", three: 90, mid: 90, paint: 90 }, { id: "b", three: 50, mid: 50, paint: 50 }];
  assert.deepEqual(bestFive(cards), ["a", "b"]);
});

test("3. enforcerEgg: string/object skills never substring-match, corrupt courts read as empty", () => {
  const rival = [{ id: "r", bref: "rival1" }];
  assert.equal(findEggPair([{ id: "e", skills: "enforcer" }], rival, ["rival1"]), null, "a string skills field is not an enforcer");
  assert.equal(findEggPair([{ id: "e", skills: { enforcer: true } }], rival, ["rival1"]), null);
  assert.equal(findEggPair("enforcer", rival, ["rival1"]), null);
  assert.equal(findEggPair([{ id: "e", skills: ["enforcer"] }], rival, "rival1"), null, "a string rival list is not split per character");
  assert.equal(findEggPair([{ id: "e", skills: ["enforcer"] }], null, ["rival1"]), null);
});

test("4. defense: NaN/Infinity/string stakes never pass through, corrupt moves read as no moves", () => {
  assert.equal(defenseStakes({ gamble: NaN, stay: 0 }), 0);
  assert.equal(defenseStakes({ gamble: Infinity, stay: 0 }), 0);
  assert.equal(defenseStakes({ gamble: "0.5", stay: 0 }), 0);
  assert.equal(defenseStakes({ gamble: -0.2, box: NaN, stay: 0 }), 0.2);
  const sim = { clock: 60, quarter: 2, youSide: "home", score: { home: 40, away: 40 }, home: { onCourt: [{ id: "me", steal: 80, stats: {} }] }, away: { onCourt: [] } };
  const ctx = buildDefenseContext(sim, "me", { decisionId: "d1", moves: "gamble" });
  assert.deepEqual(ctx.options, ["gamble", "stay"]);
  const ctx2 = buildDefenseContext(sim, "me", { decisionId: "d1", moves: [null, 42] });
  assert.deepEqual(ctx2.options, ["gamble", "stay"]);
});

test("5. season: corrupt reborn/player/games read as an empty season, never throw or spread per character", () => {
  assert.deepEqual(buildSeason(null, ROWS), { year: null, teamId: null, games: [], index: 0 });
  assert.deepEqual(buildSeason({}, ROWS), { year: null, teamId: null, games: [], index: 0 });
  assert.deepEqual(buildSeason({ startYear: 1996, seed: "s" }, ROWS), { year: 1997, teamId: null, games: [], index: 0 });
  const ok = { startYear: 1996, seed: "s", player: { seasonYear: 1997, teamId: "CHI" } };
  assert.deepEqual(buildSeason(ok, ROWS, { games: "abc" }).games, []);
  assert.deepEqual(buildSeason(ok, ROWS, { games: 42 }).games, []);
});

test("5. takeover: missing score / corrupt window / corrupt options refuse, never throw or substring-match", async () => {
  const sim = { running: true, quarter: 4, clock: 60, possession: "home", youSide: "home", home: { onCourt: [{ id: "me" }] }, away: { onCourt: [] }, clutchDecision: null };
  assert.equal(takeoverEligible(sim, "me"), false, "no score, no takeover window");
  assert.equal(takeoverEligible({ ...sim, score: { home: NaN, away: 88 } }, "me"), false);
  assert.equal(takeoverEligible({ ...sim, score: { home: 90, away: 88 } }, "me", null), true, "a corrupt window falls back to the default window");
  const live = { ...sim, score: { home: 90, away: 88 } };
  assert.equal(await attemptTakeover(live, "me", async () => ({ choiceId: "follow" }), undefined, { options: "follow" }), null, "no substring option match");
  assert.equal(await attemptTakeover(live, "me", async () => ({ choiceId: "follow" }), undefined, { options: 42 }), null);
  assert.equal(await attemptTakeover(null, "me", async () => ({ choiceId: "follow" }), undefined, { options: ["follow"] }, true), null);
  const proto = await attemptTakeover(live, "me", async () => ({ choiceId: "constructor" }), undefined, { options: ["constructor"] });
  assert.equal(proto.kind, "pass", "a prototype choiceId is not a choice kind");
});

test("6. summerGain: a missing reborn/player reads as no summer, never throws", () => {
  assert.equal(summerBoostGain(null, { year: 2001, players: ROWS }), null);
  assert.equal(summerBoostGain({}, { year: 2001, players: ROWS }), null);
});
