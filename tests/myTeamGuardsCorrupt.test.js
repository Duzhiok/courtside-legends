// B335: B334 recorded findings 1-6 (trivial subset). Pure corrupt-input
// guards across js/myteam/: prototype-key (__proto__/constructor/toString)
// own-key lookups, duplicate-id dedupe, null/NaN/Infinity/string-number
// fallbacks to existing default/empty/refusal shapes. Valid inputs are
// byte-identical; nothing invents a player, score, gold or result.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();
const { realCards } = await import("./helpers/realGame.js");
const { PLAYERS, overall, seasonToCard } = await import("../js/data/players.js");
const { buildCareerSpanIndex } = await import("../js/data/careerArc.js");
const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
PLAYERS.push(...ROWS.map(seasonToCard));

const { COACHES } = await import("../js/data/coaches.js");
const { analyzeTeam } = await import("../js/myteam/coachDrivenAnalysis.js");
const { lineupUtility, tradeoffs } = await import("../js/myteam/lineupRecommendations.js");
const { counterStrategies } = await import("../js/myteam/counterStrategy.js");
const { assumedStarters, scoutOpponent } = await import("../js/myteam/opponentScouting.js");
const { autoLineup, sanitizeDraft, validateMyTeamLineup } = await import("../js/myteam/lineup.js");
const { seasonObjectives, objectiveText, objectivesLine, seasonReport } = await import("../js/myteam/seasonReport.js");
const { buildMyTeamSeason } = await import("../js/myteam/mySeason.js");

const pick = (b, y) => realCards(b).find((c) => c.season === y) || realCards(b).at(-1);
const FIVE = [pick("doncilu01", 2024), pick("hardati02", 2019), pick("dragigo01", 2013), pick("millspa01", 2013), pick("mutomdi01", 1998)];
const ROSTER = [...FIVE, pick("curryst01", 2016), pick("jordami01", 1996), pick("jamesle01", 2013)];
const coach = COACHES.find((c) => c.id === "kerr-2016-gsw");
const distinct = (ids) => new Set(ids).size === ids.length;
const scout = scoutOpponent({ name: "OPP", players: ROSTER });

test("anchor: valid myteam inputs behave exactly as before", () => {
  const a = analyzeTeam({ coach, tacticalSystem: "pnr_spam", starters: FIVE });
  assert.equal(Object.keys(a.playerRoleFits).length, 5);
  assert.ok(lineupUtility(coach, "balanced", FIVE).U > 0);
  assert.deepEqual(tradeoffs(a, a, [], []), { gains: [], losses: [], benchedStars: [], ovrDrop: 0 });
  assert.equal(objectiveText({ id: "title", status: "done" }, "en"), "Win the title");
  assert.equal(objectivesLine([{ id: "title", status: "done" }], "en"), "✓ Win the title");
  assert.deepEqual(autoLineup(null), { rosterIds: [], starterIds: [] });
});

test("1: __proto__ player keeps its roleFit entry; tradeoffs read it back", () => {
  const proto = { ...pick("jamesle01", 2013), id: "__proto__" };
  const five = [proto, ...FIVE.slice(1)];
  const a = analyzeTeam({ coach, tacticalSystem: "balanced", starters: five });
  assert.equal(Object.keys(a.playerRoleFits).length, 5);
  assert.ok(Object.hasOwn(a.playerRoleFits, "__proto__"));
  assert.equal(Object.getPrototypeOf(a.playerRoleFits), Object.prototype);
  const t = tradeoffs(a, a, [proto], [FIVE[0]]);
  assert.equal(t.benchedStars.length, 1);
  assert.equal(t.benchedStars[0].role, a.playerRoleFits["__proto__"].natural.id);
});

test("2: duplicate ids never fill a five (counter + scouting)", () => {
  const dupRoster = [ROSTER[0], ROSTER[0], ROSTER[0], ROSTER[0], ROSTER[0], ROSTER[1], ROSTER[2], ROSTER[3]];
  assert.equal(counterStrategies({ coach, roster: dupRoster, opponent: scout }), null, "4 distinct players is no roster");
  const r = counterStrategies({ coach, roster: [...ROSTER, ROSTER[0], ROSTER[0]], opponent: scout, currentIds: [FIVE[0].id, FIVE[0].id, FIVE[1].id, FIVE[2].id, FIVE[3].id] });
  for (const plan of r.plans) assert.ok(distinct(plan.ids), plan.id);
  assert.equal(scoutOpponent({ name: "x", players: dupRoster }), null);
  const starters = assumedStarters([...ROSTER, ROSTER[0]], []);
  assert.ok(distinct(starters.map((p) => p.id)));
  const s2 = scoutOpponent({ name: "x", players: [...ROSTER, ROSTER[0], ROSTER[0]] });
  assert.ok(distinct(s2.starters));
  assert.ok(distinct(s2.threats.map((t) => t.id)));
});

test("3: lineup rules=null / NaN / string fields fall back to MY_TEAM_RULES", () => {
  assert.deepEqual(autoLineup(null, null), { rosterIds: [], starterIds: [] });
  assert.deepEqual(autoLineup(null, { minRoster: NaN, maxRoster: "x", starters: Infinity }), { rosterIds: [], starterIds: [] });
  assert.deepEqual(sanitizeDraft(null, { rosterIds: ["x"], starterIds: [] }, null), { draft: { rosterIds: [], starterIds: [] }, dropped: 1 });
  const v = validateMyTeamLineup({ playerIds: [] }, { rosterIds: [], starterIds: [] }, null);
  assert.ok(v.issues.some((i) => i.code === "roster_small" && i.min === 8));
  const v2 = validateMyTeamLineup({ playerIds: [] }, { rosterIds: [], starterIds: [] }, { minRoster: "8", maxRoster: NaN, starters: -1 });
  assert.ok(v2.issues.some((i) => i.code === "roster_small" && i.min === 8));
  assert.ok(v2.issues.some((i) => i.code === "starters_count" && i.need === 5));
});

test("4: seasonReport corrupt games / prototype objective+status / corrupt mvp", () => {
  const st = (over = {}) => ({
    userTeamId: "LAS", phase: "done", standings: { LAS: { w: 0, l: 0 } }, playerSeason: {},
    myTeam: { rules: { seasonLength: 20 } }, ...over,
  });
  for (const rsGames of [Infinity, -5, NaN, "82"]) {
    const o = seasonObjectives(st({ rsGames }))[0];
    assert.equal(o.target, 12, `rsGames=${String(rsGames)}`);
    assert.equal(o.status, "open");
  }
  assert.equal(seasonObjectives(st({ rsGames: "x", myTeam: { rules: { seasonLength: 82 } } }))[0].target, 50);
  for (const id of ["constructor", "__proto__", "toString"]) assert.equal(objectiveText({ id }), id);
  assert.equal(objectivesLine([{ id: "title", status: "constructor" }], "en"), "· Win the title");
  assert.equal(objectivesLine([{ id: "title", status: "__proto__" }], "en"), "· Win the title");
  const rep = seasonReport(st({ awards: { mvp: { name: { x: 1 }, ppg: "30", teamId: "GSW" } } }));
  assert.deepEqual(rep.mvp, { name: null, mine: false, ppg: 0 });
});

test("5: mySeason opts=null; corrupt seed/tacticId fall back to defaults", () => {
  assert.deepEqual(buildMyTeamSeason(null, null), { ok: false, reason: "guest" });
  const STARS = ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01", "olajuha01", "garneke01"];
  const peak = (b) => PLAYERS.filter((p) => p.bref === b).sort((x, y) => overall(y) - overall(x))[0];
  const acct = { id: "acc-b335", name: "Zed", playerIds: STARS.map((b) => peak(b).id), cardMods: {}, gold: 5, tacticId: "constructor" };
  const r = buildMyTeamSeason(acct, { variant: "quick", seed: "not-a-seed" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(Number.isFinite(r.season.seed));
  assert.equal(r.season.myTeam.start.tacticId, "balanced");
  assert.equal(r.season.teams[r.season.userTeamId].coach.specialTactics[0], "balanced");
});

test("6: lineupUtility/tradeoffs tolerate null five / null analysis / non-array players", () => {
  for (const five of [null, undefined, "abc", 42, [null, ...FIVE.slice(0, 4)]]) {
    const u = lineupUtility(coach, "balanced", five);
    assert.ok(Number.isFinite(u.U), String(five));
  }
  assert.deepEqual(tradeoffs(null, null, null, null), { gains: [], losses: [], benchedStars: [], ovrDrop: 0 });
  assert.deepEqual(tradeoffs({}, {}, "abc", 42), { gains: [], losses: [], benchedStars: [], ovrDrop: 0 });
  const a = analyzeTeam({ coach, tacticalSystem: "balanced", starters: FIVE });
  assert.deepEqual(tradeoffs(a, null, [null], [null]).benchedStars, []);
});
