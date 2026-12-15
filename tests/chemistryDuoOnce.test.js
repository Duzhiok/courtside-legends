// B174 V1: a famous duo (DUO_COMBOS) is paid ONCE, by its skill in skills.js. teamChemistry no longer pays a second copy.
// Measured (chemistry-design.md section 11/12): in real lineups the chemistry copy was eaten by the 95 cap (96 of 98 combo lineups
// were already capped), so it only ever double-paid hand-built lineups.
import test from "node:test";
import assert from "node:assert/strict";
import { teamChemistry } from "../js/engine/chemistry.js";
import { activeDuoIds, syncTeamDuoSkills } from "../js/data/skills.js";

const POS = ["PG", "SG", "SF", "PF", "C"];
// Same neutral floor as chemistryZeroValues.test.js: the ONLY thing that differs between the lineups below is who the duo is.
function five(brefs) {
  return POS.map((pos, i) => ({
    id: `p${i}-${brefs[i]}`, bref: brefs[i], name: brefs[i], pos, playPos: pos, season: 2000, team: `T${i}`,
    pass: 50, iq: 50, personality: { ego: 50, team: 50, fiery: 50 }, intangibles: {}, skills: [],
  }));
}
const DUO = ["stockjo01", "x1", "x2", "x3", "malonka01"]; // Stockton + Malone: the "pick_roll_twins" pair
const NO_DUO = ["nobody01", "x1", "x2", "x3", "nobody02"];

test("the fixture really holds an active duo (otherwise the tests below prove nothing)", () => {
  assert.deepEqual(activeDuoIds(five(DUO)), ["pick_roll_twins"]);
  assert.deepEqual(activeDuoIds(five(NO_DUO)), []);
});

test("V1: an active duo adds nothing to teamChemistry", () => {
  assert.equal(teamChemistry(five(DUO)), teamChemistry(five(NO_DUO)));
});

test("V1: two duos at once still add nothing (the old term grew with the count, capped at +14)", () => {
  // splash_bros (curryst01 + thompkl01) and pick_roll_twins (stockjo01 + malonka01) share one five
  const two = ["curryst01", "thompkl01", "x1", "stockjo01", "malonka01"];
  assert.equal(activeDuoIds(five(two)).length, 2);
  assert.equal(teamChemistry(five(two)), teamChemistry(five(["nobody01", "nobody02", "x1", "nobody03", "nobody04"])));
});

test("the duo's real effect is untouched: the pair still gets its combo skill, the broken-up pair does not", () => {
  const withPair = syncTeamDuoSkills(five(DUO));
  assert.ok(withPair[0].skills.includes("pick_roll_twins"), "Stockton has the combo skill");
  assert.ok(withPair[4].skills.includes("pick_roll_twins"), "Malone has the combo skill");
  const apart = syncTeamDuoSkills(five(NO_DUO));
  assert.ok(apart.every((p) => !p.skills.includes("pick_roll_twins")));
});
