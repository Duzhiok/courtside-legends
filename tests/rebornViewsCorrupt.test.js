// B407: corrupt-input guards for the three small Reborn views (competitionView / trainingBrief /
// teamStyleView). Corrupt input degrades to each module's existing empty/default rendering; valid
// input is byte-identical.
import assert from "node:assert/strict";
import test from "node:test";
import { competitionHtml } from "../js/ui/reborn/competitionView.js";
import { trainingBriefHtml } from "../js/ui/reborn/trainingBrief.js";
import { describeTeamStyle, teamStyleTitle } from "../js/ui/reborn/teamStyleView.js";

const boom = () => { throw new Error("boom"); };
const row = (id, pos, mpg) => ({ id, name: `N-${id}`, pos, mpg, gp: 70, season: 1997, team: "CHH", bref: id, fg: 0.45, tp: 0.35, ft: 0.75, ppg: 10, rpg: 4, apg: 2, spg: 1, bpg: 0.5, tpg: 1.5, fga: 9, tpa: 2 });
const comp = (over = {}) => competitionHtml({
  reborn: { player: { teamId: "CHH", coachTrust: 32, seasonLog: [] } },
  rows: [row("a", "SF", 33)], year: 1997, card: { id: "me", pos: "SF", ovr: 70 }, lang: "en", ...over,
});

test("anchor: valid competition panel, training brief and team style are unchanged", () => {
  const panel = comp();
  assert.match(panel, /<details class="reborn-competition" data-testid="competition"><summary>Rotation: End of bench · target about 10 min<\/summary>/);
  assert.match(panel, /N-a/);
  assert.match(trainingBriefHtml({ canTrain: true, pay: 2, catchUp: false, lang: "en" }), /\+2 trust · optional/);
  assert.match(trainingBriefHtml({ canTrain: true, pay: 4, catchUp: true, lang: "en" }), /\+4 trust, doubled/);
  assert.match(trainingBriefHtml({ canTrain: false, focusLabel: "Shooting", lang: "en" }), /data-state="picked"/);
  assert.equal(trainingBriefHtml({ canTrain: false, focusLabel: null, lang: "en" }), "");
  assert.equal(teamStyleTitle({ coach: { zh: "菲尔", en: "Phil" } }, "en"), "Coach report · Phil");
  assert.equal(teamStyleTitle({}, "en"), "Coach report");
  const line = describeTeamStyle({ poss: 98, tactics: { grind: 70, motion: 20, balanced: 8 }, doubles: 9, core: 36.5, deep: 8 }, "en");
  assert.equal(line.length, 1);
  assert.match(line[0], /pace 98 possessions/);
  assert.match(line[0], /9 doubles/);
  assert.match(line[0], /top man 36\.5 min/);
  assert.match(line[0], /8-man rotation/);
  assert.deepEqual(describeTeamStyle({ poss: 0, tactics: {}, doubles: 0 }, "en"), []);
});

test("trainingBrief: corrupt params and truthy non-booleans fabricate no state", () => {
  for (const bad of [null, undefined, 42, "x", [], Symbol("x")]) assert.equal(trainingBriefHtml(bad), "");
  assert.equal(trainingBriefHtml({ get canTrain() { boom(); } }), "");
  for (const canTrain of ["false", 1, {}, []]) {
    assert.equal(trainingBriefHtml({ canTrain, pay: 2, lang: "en" }), "", `canTrain ${String(canTrain)} is not true`);
  }
  const notDoubled = trainingBriefHtml({ canTrain: true, pay: 2, catchUp: "false", lang: "en" });
  assert.match(notDoubled, /\+2 trust · optional/);
  assert.doesNotMatch(notDoubled, /doubled/);
});

test("trainingBrief: corrupt pay and focus label degrade to the defaults", () => {
  for (const pay of [NaN, Infinity, -5, "999", true, {}, Symbol("x"), 2n]) {
    const html = trainingBriefHtml({ canTrain: true, pay, lang: "en" });
    assert.match(html, /\+0 trust · optional/, `pay ${String(pay)}`);
    assert.doesNotMatch(html, /NaN|Infinity|999|\+-/);
  }
  for (const focusLabel of [123, true, {}, [], Symbol("x"), { toString: () => "Fake" }]) {
    assert.equal(trainingBriefHtml({ canTrain: false, focusLabel, lang: "en" }), "");
  }
  assert.equal(trainingBriefHtml({ canTrain: false, get focusLabel() { boom(); }, lang: "en" }), "");
});

test("teamStyleTitle: only a real string coach name is printed", () => {
  for (const team of [null, undefined, 42, "x", [], { coach: "Phil" }, { coach: { en: 123 } },
    { coach: { en: { toString: () => "Fake" } } }, { coach: { en: Symbol("x") } },
    { get coach() { boom(); } }, { coach: { get en() { boom(); } } }]) {
    assert.equal(teamStyleTitle(team, "en"), "Coach report");
  }
});

test("describeTeamStyle: corrupt counts fabricate no pace or clauses", () => {
  for (const team of [null, undefined, 42, "x", [], { poss: "98" }, { poss: Infinity }, { poss: NaN },
    { poss: -98 }, { poss: true }, { get poss() { boom(); } }]) {
    assert.deepEqual(describeTeamStyle(team, "en"), []);
  }
  const line = describeTeamStyle({ poss: 98, tactics: {}, doubles: "9", core: "36", deep: "8" }, "en")[0];
  assert.match(line, /pace 98 possessions$/);
  const neg = describeTeamStyle({ poss: 98, tactics: {}, doubles: -9, core: Infinity, deep: 2.5 }, "en")[0];
  assert.match(neg, /pace 98 possessions$/);
});

test("describeTeamStyle: corrupt tactics fabricate no offence and poison no shares", () => {
  const unknown = describeTeamStyle({ poss: 98, tactics: { bogus: 98, constructor: 98 }, doubles: 0 }, "en")[0];
  assert.doesNotMatch(unknown, /bogus|Object|main offence/);
  const mixed = describeTeamStyle({ poss: 98, tactics: { grind: "70", motion: 20, balanced: Infinity }, doubles: 0 }, "en")[0];
  assert.match(mixed, /main offence: .+ 100%/);
  assert.doesNotMatch(mixed, /NaN|Infinity/);
  for (const tactics of ["grind", 42, [], { get grind() { boom(); } }]) {
    assert.match(describeTeamStyle({ poss: 98, tactics, doubles: 0 }, "en")[0], /pace 98 possessions$/);
  }
});

test("competitionHtml: corrupt params, reborn or card render nothing", () => {
  for (const bad of [null, undefined, 42, "x", [], Symbol("x")]) assert.equal(competitionHtml(bad), "");
  assert.equal(competitionHtml({ get reborn() { boom(); } }), "");
  for (const reborn of ["x", 42, [], {}, { player: null }, { player: "x" }, { player: [] }]) {
    assert.equal(comp({ reborn }), "");
  }
  for (const card of ["x", 42, [], {}, { id: "me" }, { pos: "SF" }, { id: 7, pos: "SF" }, { id: "me", pos: 7 }]) {
    assert.equal(comp({ card }), "");
  }
});

test("competitionHtml: corrupt trust, year or team fabricate no role or roster", () => {
  for (const coachTrust of ["95", NaN, Infinity, true, null, undefined]) {
    assert.equal(comp({ reborn: { player: { teamId: "CHH", coachTrust, seasonLog: [] } } }), "", `trust ${String(coachTrust)}`);
  }
  for (const year of ["1997", 1997.5, NaN, Infinity, null]) assert.equal(comp({ year }), "");
  for (const teamId of [["CHH"], 42, null, { toString: () => "CHH" }]) {
    assert.equal(comp({ reborn: { player: { teamId, coachTrust: 32, seasonLog: [] } } }), "");
  }
});

test("competitionHtml: corrupt rows, season and log degrade, never throw", () => {
  const noRows = comp({ rows: "x" });
  assert.match(noRows, /data-testid="competition"/);
  assert.doesNotMatch(noRows, /N-a/);
  const badSeason = comp({ season: "x" });
  assert.match(badSeason, /N-a/, "a corrupt season only loses the out-tonight marks");
  assert.match(comp({ season: { games: "x", index: 0 } }), /N-a/);
  for (const seasonLog of ["x", 42, [null, null, null], [{}, null]]) {
    assert.match(comp({ reborn: { player: { teamId: "CHH", coachTrust: 32, seasonLog } } }), /N-a/);
  }
  assert.equal(comp({ rows: [{ get team() { boom(); } }] }), "", "an unreadable row degrades to no panel, not a throw");
});
