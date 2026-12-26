// B415: corrupt-input guards for shotAppetite + awardsTeam + clubLabel. Corrupt input falls back to each
// module's existing default/empty shape; nothing fabricates an appetite, an award factor/winner, or a club label.
import test from "node:test";
import assert from "node:assert/strict";
import { hasRealShotVolume, shotAppetite, shotAppetiteRatio } from "../js/engine/shotAppetite.js";
import { DEFENSE_FACTOR_BEST, coachOfTheYear, teamDefenseFactors, teamStrength } from "../js/engine/awardsTeam.js";
import { CLUB_HISTORY, clubCode, clubName } from "../js/reborn/clubLabel.js";

const boom = () => { throw new Error("boom"); };
const row = (id, w, l, pa = 100) => ({ id, w, l, pct: w / (w + l), pa: pa * (w + l) });

test("anchor: valid appetite, defence factors and club labels are unchanged", () => {
  const mutombo = { raw: { mpg: 37.8, fga: 7.7, gp: 82 } };
  assert.equal(hasRealShotVolume(mutombo), true);
  assert.ok(Math.abs(shotAppetiteRatio(mutombo) - 0.611) < 0.01);
  assert.equal(shotAppetite({ shotTend: 30 }), 0.5);
  assert.equal(shotAppetite({}), 1);
  const f = teamDefenseFactors([row("a", 10, 10, 99), row("b", 10, 10, 112)]);
  assert.equal(f.get("a"), DEFENSE_FACTOR_BEST);
  assert.equal(clubCode("WSB", 1998), "WAS");
  assert.equal(clubName("CHH", 2003, "zh"), "新奥尔良黄蜂");
  assert.equal(clubName("LAL", 2002), "Lakers");
});

test("shotAppetite: coerced raw numbers never fabricate a real season", () => {
  for (const p of [
    { raw: { mpg: "36", fga: 12, gp: 82 } },
    { raw: { mpg: 36, fga: "12", gp: 82 } },
    { raw: { mpg: 36, fga: null, gp: 82 } },
    { raw: { mpg: [36], fga: 12, gp: 82 } },
    { raw: { mpg: Infinity, fga: 12, gp: 82 } },
    { raw: { mpg: 36, fga: Infinity, gp: 82 } },
    { raw: "36" },
    { raw: [36, 12] },
  ]) {
    assert.equal(hasRealShotVolume(p), false);
    assert.equal(shotAppetiteRatio(p), 1, "no real volume and no tendency: neutral");
  }
  assert.equal(shotAppetiteRatio({ raw: { mpg: "36", fga: 12 }, shotTend: 30 }), 0.5, "falls back to the tendency");
});

test("shotAppetite: corrupt gp cannot poison the ratio to NaN; throwing getters are isolated", () => {
  const base = { mpg: 36, fga: 26 };
  for (const gp of [Infinity, "82", NaN, true, null]) {
    const r = shotAppetiteRatio({ raw: { ...base, gp } });
    assert.ok(Number.isFinite(r), `gp=${String(gp)}`);
    assert.equal(r, 1, "corrupt gp counts as no games: prior only");
  }
  assert.equal(shotAppetite({ get raw() { boom(); }, shotTend: 30 }), 0.5);
  assert.equal(shotAppetite({ raw: { get mpg() { boom(); }, fga: 12 } }), 1);
  assert.equal(shotAppetite({ get shotTend() { boom(); } }), 1);
  assert.equal(shotAppetite(null), 1);
  assert.equal(shotAppetite("x"), 1);
});

test("teamDefenseFactors: corrupt list/rows are dropped, never ranked", () => {
  assert.equal(teamDefenseFactors(null).size, 0);
  assert.equal(teamDefenseFactors("abc").size, 0);
  const f = teamDefenseFactors([
    null,
    row("a", 10, 10, 105),
    { id: "b", w: "10", l: 10, pa: 1000 },
    { id: "c", w: 10, l: 10, pa: NaN },
    { id: "d", w: 10, l: 10, pa: -50 },
    { w: 10, l: 10, pa: 1000 },
    row("a", 10, 10, 90), // duplicate id: first row wins, no overwrite
    { id: "e", get w() { boom(); }, l: 10, pa: 1000 },
  ]);
  assert.deepEqual([...f.keys()], ["a"]);
  assert.equal(f.get("a"), DEFENSE_FACTOR_BEST, "the only real row is unranked, not beaten by corrupt rows");
});

test("teamStrength: corrupt team/players read as the existing empty 0", () => {
  assert.equal(teamStrength({ players: "abc" }), 0);
  assert.equal(teamStrength({ get players() { boom(); } }), 0);
  assert.equal(teamStrength({ players: [null, undefined, 42, "x"] }), 0);
  assert.equal(teamStrength(Object.freeze({ players: Object.freeze([]) })), 0);
});

test("coachOfTheYear: corrupt list/rows/st never fabricate a winner or NaN basis", () => {
  assert.equal(coachOfTheYear(null, null), null);
  assert.equal(coachOfTheYear({}, "abc"), null);
  const st = { teams: { a: { players: [] }, b: { players: [] } } };
  const pick = coachOfTheYear(st, [
    { id: "ghost", w: 30, l: 0, pct: "1" },
    { id: "nan", w: 30, l: 0, pct: NaN },
    { id: "over", w: 30, l: 0, pct: 1.5 },
    { id: "boom", w: 30, l: 0, get pct() { boom(); } },
    row("a", 20, 10),
    row("b", 10, 20),
  ]);
  assert.equal(pick.team.id, "a");
  assert.equal(pick.basis.teams, 2);
  assert.ok(Number.isFinite(pick.basis.expectedW) && Number.isFinite(pick.basis.aboveW));
  const noSt = coachOfTheYear(null, [row("a", 20, 10), row("b", 10, 20)]);
  assert.equal(noSt.team.id, "a", "missing st: strengths read 0, record decides");
  const proto = coachOfTheYear(st, [row("__proto__", 20, 10), row("b", 10, 20)]);
  assert.ok(Number.isFinite(proto.basis.expectedW), "prototype id does not read Object.prototype as a team");
});

test("clubLabel: prototype keys are unknown clubs, not inherited tables", () => {
  for (const id of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.equal(clubCode(id, 2000), id);
    assert.equal(clubName(id, 2000), id);
  }
});

test("clubLabel: non-string ids and coerced seasons fabricate nothing", () => {
  assert.equal(clubCode(["WSB"], 2000), "");
  assert.equal(clubName({ toString: () => "WSB" }, 2000), "");
  assert.equal(clubCode(123, 2000), "");
  assert.equal(clubName(Symbol("WSB"), 2000), "");
  assert.equal(clubCode("CHH", "2005"), "CHH", "string season: earliest era, as for no season");
  assert.equal(clubName("WSB", Infinity), "Washington Bullets");
  assert.equal(clubCode("VAN", true), "VAN");
  assert.equal(clubCode("SEA", [2009]), "SEA");
});

test("clubLabel: history rows are deeply frozen", () => {
  assert.ok(Object.isFrozen(CLUB_HISTORY.WSB));
  assert.ok(Object.isFrozen(CLUB_HISTORY.WSB[0]));
});
