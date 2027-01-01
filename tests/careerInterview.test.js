/** B401 follow-up (GM6 interview): a private interview costs a point, is held once per prospect per year, and reads his real character. */
import test from "node:test";
import assert from "node:assert/strict";
import { createLeagueCareer } from "../js/modes/leagueCareer.js";
import { scoutingBoard, scoutingBudget, scoutProspect } from "../js/modes/careerScouting.js";
import { inviteWorkout } from "../js/modes/careerWorkout.js";
import { interviewBlock, interviewProspect } from "../js/modes/careerInterview.js";
import { INTERVIEW_COST, interviewRead } from "../js/engine/draftInterview.js";
import { playerNeeds } from "../js/engine/playerNeeds.js";
import { prospectTruth } from "../js/engine/draftScouting.js";
import { scoutingBoardHtml } from "../js/ui/draftScoutingHtml.js";

const STAT = ["scoring", "three", "mid", "paint", "pass", "defense", "rebound", "steal", "block", "speed", "strength", "stamina", "iq", "clutch"];
const card = (id, base) => ({ id, bref: id, name: id, pos: "SF", age: 26, season: 2030, overall: base, ...Object.fromEntries(STAT.map((key) => [key, base])) });
function career({ games = 82, role = "GM" } = {}) {
  const ids = Array.from({ length: 30 }, (_, i) => `T${i}`);
  const mk = (id, n) => ({ id, name: id, players: Array.from({ length: n }, (_, i) => card(`${id}-p${i}`, 80 - i * 3)) });
  return createLeagueCareer({
    kind: "franchise", role, careerId: "iv",
    season: {
      phase: "regular", year: 2030, userTeamId: "T3", league: { teamIds: ids },
      teams: Object.fromEntries(ids.map((id) => [id, mk(id, id === "T3" ? 8 : 10)])),
      standings: Object.fromEntries(ids.map((id) => [id, { w: Math.ceil(games / 2), l: Math.floor(games / 2), pf: 0, pa: 0 }])),
      freeAgents: [],
    },
  });
}
const rowsOf = (c) => scoutingBoard(c).rows;
const firstId = (c) => rowsOf(c)[0].prospect.prospectId;

test("an interview costs its point, shows his character, and is held once", () => {
  const c = career();
  const id = firstId(c);
  const before = scoutingBudget(c).available;
  assert.equal(rowsOf(c)[0].interview, null);
  assert.equal(rowsOf(c)[0].interviewCost, INTERVIEW_COST);
  const next = interviewProspect(c, id);
  const row = rowsOf(next).find((r) => r.prospect.prospectId === id);
  assert.equal(scoutingBudget(next).available, before - INTERVIEW_COST);
  assert.equal(row.interviewCost, null);
  assert.equal(row.interview.focus.length, 2);
  assert.equal(c.management.scouting, undefined, "the input career is untouched");
  assert.equal(interviewBlock(next, id), "held");
  assert.throws(() => interviewProspect(next, id), /held/);
  assert.deepEqual(scoutingBudget(interviewProspect(c, id)), scoutingBudget(next), "holding it again changes nothing: no way to farm it");
});

test("what he says is his real character: the same focus the contract rules read, off his own card", () => {
  const c = career();
  const row = rowsOf(interviewProspect(career(), firstId(c)))[0];
  const { prospect } = row;
  const expected = playerNeeds(prospect.player, { overall: prospectTruth(prospect).current }).focus;
  assert.deepEqual(row.interview.focus, expected);
  assert.deepEqual(interviewRead(prospect).focus, expected);
});

test("it never touches the man: same prospect, same card, before and after", () => {
  const c = career();
  const id = firstId(c);
  const before = JSON.stringify(rowsOf(c).find((r) => r.prospect.prospectId === id).prospect);
  const after = JSON.stringify(rowsOf(interviewProspect(c, id)).find((r) => r.prospect.prospectId === id).prospect);
  assert.equal(after, before);
});

test("scouts, workouts and interviews keep each other's records, in any order", () => {
  const c = career();
  const [a, b] = rowsOf(c).map((r) => r.prospect.prospectId);
  for (const order of [["scout", "workout", "interview"], ["interview", "scout", "workout"], ["workout", "interview", "scout"]]) {
    let next = c;
    for (const step of order) {
      if (step === "scout") next = scoutProspect(next, a);
      if (step === "workout") next = inviteWorkout(next, b);
      if (step === "interview") next = interviewProspect(next, a);
    }
    const saved = next.management.scouting;
    assert.equal(saved.levels[a], 1, order.join());
    assert.ok(saved.workouts[b], order.join());
    assert.equal(saved.interviews[a], true, order.join());
  }
});

test("refusals: not enough points, not a scout, not in the class, a forged prototype key; each changes nothing", () => {
  const broke = career({ games: 0 });
  assert.equal(scoutingBudget(broke).available, 2);
  const one = interviewProspect(broke, firstId(broke));
  const two = interviewProspect(one, rowsOf(one)[1].prospect.prospectId);
  assert.equal(scoutingBudget(two).available, 0);
  assert.equal(interviewBlock(two, rowsOf(two)[2].prospect.prospectId), "points");
  const c = career();
  assert.equal(interviewBlock(c, "nobody"), "not-in-class");
  assert.equal(interviewBlock(career({ role: "PLAYER" }), firstId(c)), "role");
  assert.equal(interviewBlock(career({ role: "COACH" }), firstId(c)), null, "a coach may suggest the draft, so the front office may interview for him");
  const forged = { ...c, management: { ...c.management, scouting: { year: 2030, levels: {}, workouts: {}, interviews: { __proto__: true, constructor: true } } } };
  assert.equal(interviewBlock(forged, firstId(c)), null, "a forged key is not a held interview for a real prospect");
  assert.equal(scoutingBudget(forged).spent, 0, "and a forged prototype key is not spent points");
});

test("another year's interviews count as none", () => {
  const c = career();
  const next = interviewProspect(c, firstId(c));
  const stale = { ...next, season: { ...next.season, year: 2031 } };
  assert.equal(scoutingBudget(stale).spent, 0);
});

test("the board: a button with its cost before, his character after (both languages), disabled when the points are gone", () => {
  const c = career();
  const id = firstId(c);
  for (const lang of ["zh", "en"]) {
    const before = scoutingBoardHtml(scoutingBoard(c), { lang });
    assert.match(before, new RegExp(`data-action="interview" data-prospect-id="${id}"`));
    assert.match(before, lang === "zh" ? /私人访谈 · 1 点/ : /Interview · 1 pt/);
    assert.doesNotMatch(before, /data-interview-read/);
    const after = scoutingBoardHtml(scoutingBoard(interviewProspect(c, id)), { lang });
    assert.equal((after.match(/data-interview-read/g) || []).length, 1, "only the man who was interviewed");
    assert.match(after, lang === "zh" ? /私人访谈: 性格倾向（游戏推断）/ : /Interview: Character \(game inference\)/);
  }
  const broke = career({ games: 0 });
  const spent = interviewProspect(interviewProspect(broke, firstId(broke)), rowsOf(broke)[1].prospect.prospectId);
  const html = scoutingBoardHtml(scoutingBoard(spent), { lang: "en" });
  const untouched = html.split("</article>").filter((card) => card.includes('data-action="interview"'));
  assert.ok(untouched.length > 0);
  for (const card of untouched) assert.match(card.match(/<button[^>]*data-action="interview"[^>]*>/)[0], /disabled/);
});
