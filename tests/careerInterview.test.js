/** B401 follow-up (GM6 interview): a private interview costs a point, is held once per prospect per year, and reads his real character. */
import test from "node:test";
import assert from "node:assert/strict";
import { createLeagueCareer } from "../js/modes/leagueCareer.js";
import { scoutingBoard, scoutingBudget, scoutProspect } from "../js/modes/careerScouting.js";
import { inviteWorkout } from "../js/modes/careerWorkout.js";
import { follow, recordMeeting, recruitingBoard } from "../js/modes/careerRecruiting.js";
import { league } from "./helpers/freeAgencyFixture.js";
import { MAN } from "./helpers/recruitingFixture.js";
import { interviewBlock, interviewProspect } from "../js/modes/careerInterview.js";
import { INTERVIEW_COST, interviewRead } from "../js/engine/draftInterview.js";
import { playerNeeds } from "../js/engine/playerNeeds.js";
import { prospectTruth } from "../js/engine/draftScouting.js";
import { scoutingBoardHtml } from "../js/ui/draftScoutingHtml.js";
import { CONTRACT_RULE } from "../js/engine/contractTerms.js";
import { recruitingState } from "../js/modes/careerRecruiting.js";
import { countedMeetings, knownNeeds, levelOf } from "../js/career/recruiting.js";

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

// A prospect you sit down with or work out is a real meeting: it goes in the manager's book under his stable id, so it is there when he is in the league.
const withRule = () => { const c = career(); return { ...c, season: { ...c.season, contractRule: CONTRACT_RULE } }; };
const sources = (c, bref) => countedMeetings(recruitingState(c).bonds[bref]).map((event) => event.source);

test("an interview and a workout are each one meeting in the book, under his stable id, once a season", () => {
  const c = withRule();
  const { prospect } = rowsOf(c)[0];
  const talked = interviewProspect(c, prospect.prospectId);
  assert.deepEqual(sources(talked, prospect.bref), ["interview"]);
  assert.equal(recruitingState(talked).people[prospect.bref], prospect.name, "he is a contact by name");
  assert.equal(levelOf(recruitingState(talked).bonds[prospect.bref]), 1, "acquaintance: you may read his single most striking want");
  const both = inviteWorkout(talked, prospect.prospectId);
  assert.deepEqual(sources(both, prospect.bref).sort(), ["interview", "workout"]);
  assert.equal(levelOf(recruitingState(both).bonds[prospect.bref]), 2, "familiar: you may read all that stands out about him");
  const focus = interviewRead(prospect).focus;
  assert.deepEqual(knownNeeds(focus, 2), focus);
  // Another season's meeting counts again; the same season's does not, however often it is asked for.
  const nextYear = { ...both, season: { ...both.season, year: 2031 } };
  const later = recordMeeting(nextYear, { bref: prospect.bref, name: prospect.name, source: "interview" });
  assert.equal(countedMeetings(recruitingState(later).bonds[prospect.bref]).length, 3);
  assert.equal(recordMeeting(later, { bref: prospect.bref, name: prospect.name, source: "interview" }), later, "the same season again adds nothing");
  assert.equal(recordMeeting(c, { bref: prospect.bref, name: "x", source: "chat-with-nobody" }), c, "a source the rules do not know is never written");
});

test("no contracts rule = no book: the interview still works and the career gains no recruiting state", () => {
  const c = career();
  const { prospect } = rowsOf(c)[0];
  const next = interviewProspect(c, prospect.prospectId);
  assert.equal(next.management.recruiting, undefined);
  assert.ok(rowsOf(next)[0].interview || rowsOf(next).find((r) => r.prospect.prospectId === prospect.prospectId).interview);
});

test("a refused interview writes nothing in the book", () => {
  const c = withRule();
  const id = firstId(c);
  const once = interviewProspect(c, id);
  assert.throws(() => interviewProspect(once, id), /held/);
  assert.equal(sources(once, rowsOf(c)[0].prospect.bref).length, 1);
});

test("a bond made before he was in the league is there when you follow him afterwards", () => {
  // MAN stands in for a prospect who has since been drafted by another club: the book is keyed by his stable id, not by where he is.
  const met = recordMeeting(league(), { bref: MAN, name: "Him", source: "interview" });
  const entry = recruitingBoard(follow(met, MAN)).entries[0];
  assert.equal(entry.levelId, "acquaintance");
  assert.equal(recruitingBoard(follow(league(), MAN)).entries[0].levelId, "stranger", "without the earlier meeting he is a stranger");
});
