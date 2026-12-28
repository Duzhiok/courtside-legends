/** B400-R1: the manager's watch-list and the bonds that grow from real meetings (career/recruiting.js, modes/careerRecruiting.js). */
import test from "node:test";
import assert from "node:assert/strict";
import { RECRUIT, countedMeetings, knownNeeds, levelOf } from "../js/career/recruiting.js";
import { follow, recruitInfo, recruitingBoard, recruitingState, settleRecruiting, unfollow } from "../js/modes/careerRecruiting.js";
import { createLeagueCareer } from "../js/modes/leagueCareer.js";
import { league, titleChaser } from "./helpers/freeAgencyFixture.js";

const MAN = "T0-p1"; // on T0, a CPU club; T3 is the user's.

/** A copy of the career with real schedule nights ([home, away, played]) and the stat rows the season engine writes ({club, bref, gp}). */
function playing(career, { nights = [], rows = [], dayIndex = nights.length, year = career.season.year } = {}) {
  const next = structuredClone(career);
  next.season.year = year;
  next.season.dayIndex = dayIndex;
  next.season.schedule = nights.map((night) => night.map(([homeId, awayId, played]) => ({ homeId, awayId, played })));
  next.season.playerSeason = Object.fromEntries(rows.map(([teamId, bref, gp]) => [`${teamId}:${bref}`, { teamId, bref, stats: { gp, min: gp * 20, pts: gp * 10, reb: gp * 4, ast: gp * 2 } }]));
  return next;
}
const faceT0 = { nights: [[["T3", "T0", true]]], rows: [["T0", MAN, 1]] };

test("following: one man once, and stopping is clean", () => {
  const career = league();
  const watching = follow(career, MAN);
  assert.deepEqual(recruitingState(watching).watch.map((entry) => entry.bref), [MAN]);
  assert.equal(follow(watching, MAN), watching, "following him again changes nothing and adds no second entry");
  assert.deepEqual(recruitingState(career).watch, [], "the career you started from is untouched");
  assert.equal(unfollow(career, MAN), career, "stopping a man you do not follow changes nothing");
  assert.deepEqual(recruitingState(unfollow(watching, MAN)).watch, []);
});

test("following the wrong man, or past the list, is refused with a reason", () => {
  const career = league();
  assert.throws(() => follow(career, "T3-p0"), /your own club/, "your own man is not a recruit");
  assert.throws(() => follow(career, "nobody"), /not a man you can follow/);
  const noRule = createLeagueCareer({ kind: "franchise", careerId: "plain", season: { ...league().season, contractRule: undefined } });
  assert.throws(() => follow(noRule, MAN), /no contracts rule/);
  const others = ["T0-p0", "T0-p1", "T0-p2", "T0-p3", "T1-p0", "T1-p1", "T1-p2", "T1-p3"];
  const full = others.reduce(follow, career);
  assert.equal(recruitingState(full).watch.length, RECRUIT.maxWatch);
  assert.throws(() => follow(full, "T2-p0"), /full/);
  assert.equal(recruitingBoard(full).full, true);
});

test("a meeting is a real game: his club played yours after you began following him, and he played for that club", () => {
  const watching = follow(league(), MAN);
  assert.equal(settleRecruiting(watching), watching, "nothing played: nothing learned");
  assert.equal(recruitingBoard(watching).entries[0].level, 0);
  const metOnce = settleRecruiting(playing(watching, faceT0));
  assert.deepEqual(countedMeetings(recruitingState(metOnce).bonds[MAN]).map((event) => event.source), ["faced"]);
  assert.equal(recruitingBoard(metOnce).entries[0].levelId, "acquaintance");
  assert.equal(settleRecruiting(metOnce), metOnce, "settling again, or after a reload, adds nothing");
  const more = playing(metOnce, { nights: [[["T3", "T0", true]], [["T0", "T3", true]], [["T3", "T0", true]]], rows: [["T0", MAN, 3]] });
  assert.equal(settleRecruiting(more), more, "more games against the same club this season are not more meetings");
  const other = playing(watching, { nights: [[["T3", "T1", true]]], rows: [["T0", MAN, 1]] });
  assert.equal(settleRecruiting(other), other, "his club did not face you");
  const benched = playing(watching, { nights: [[["T3", "T0", true]]], rows: [["T0", MAN, 0]] });
  assert.equal(settleRecruiting(benched), benched, "he never played for them");
  const unplayed = playing(watching, { nights: [[["T3", "T0", false]]], rows: [["T0", MAN, 1]] });
  assert.equal(settleRecruiting(unplayed), unplayed, "a game still to come is not a meeting");
});

test("a game before you began following him does not count: you cannot follow everyone after the fact", () => {
  const playedAlready = playing(league(), { nights: [[["T3", "T0", true]]], rows: [["T0", MAN, 1]] });
  const late = follow(playedAlready, MAN);
  assert.equal(recruitingState(late).watch[0].sinceDay, 1);
  assert.equal(settleRecruiting(late), late, "the only game against him was before");
  const later = playing(late, { nights: [[["T3", "T0", true]], [["T0", "T3", true]]], rows: [["T0", MAN, 2]], dayIndex: 2 });
  assert.equal(countedMeetings(recruitingState(settleRecruiting(later)).bonds[MAN]).length, 1, "the next game does");
});

test("the bond deepens season by season and decides how much of his character you may read", () => {
  let career = settleRecruiting(playing(follow(league(), MAN), faceT0));
  assert.equal(levelOf(recruitingState(career).bonds[MAN]), 1);
  career = settleRecruiting(playing(career, { ...faceT0, year: career.season.year + 1 }));
  const entry = recruitingBoard(career).entries[0];
  assert.equal(entry.levelId, "familiar");
  assert.deepEqual(entry.metYears, [2031, 2032]);
  const focus = ["championship", "financial", "stability"];
  assert.deepEqual(knownNeeds(focus, 0), [], "a stranger: nothing");
  assert.deepEqual(knownNeeds(focus, 1), ["championship"], "an acquaintance: the one thing that stands out most");
  assert.deepEqual(knownNeeds(focus, 2), focus, "familiar: all that stands out");
  assert.deepEqual(knownNeeds(["not-a-need", "financial"], 3), ["financial"], "only real needs");
  assert.deepEqual(knownNeeds(null, 3), []);
});

test("the list follows the man, not his card or his club: a trade, a deal running out, the pool, a retirement", () => {
  const traded = structuredClone(follow(league(), MAN));
  const [moved] = traded.season.teams.T0.players.splice(1, 1);
  moved.contract = { salary: 100, yearsRemaining: 1 };
  traded.season.teams.T1.players.push(moved);
  const onT1 = recruitingBoard(traded).entries[0];
  assert.deepEqual([onT1.status, onT1.teamId, onT1.yearsLeft], ["team", "T1", 1], "he moved and you still follow him; his deal is read off his card");

  const pool = structuredClone(traded);
  pool.season.teams.T1.players = pool.season.teams.T1.players.filter((card) => card.bref !== MAN);
  pool.season.freeAgents = [moved];
  assert.equal(recruitingBoard(pool).entries[0].status, "free");

  const retired = structuredClone(pool);
  retired.season.freeAgents = [];
  const gone = recruitingBoard(retired).entries[0];
  assert.equal(gone.status, "gone", "on no roster and not in the pool: his recruiting is over");
  assert.equal(gone.needs, undefined, "and nothing is offered about him");
  assert.deepEqual(recruitingState(unfollow(retired, MAN)).watch, [], "you can still take him off the list");

  const yours = structuredClone(traded);
  yours.season.teams.T1.players = yours.season.teams.T1.players.filter((card) => card.bref !== MAN);
  yours.season.teams.T3.players.push(moved);
  assert.equal(recruitingBoard(yours).entries[0].status, "yours", "he signed with you: nothing left to recruit");
});

test("the bond is his, kept when you stop following him and when he changes clubs", () => {
  const met = settleRecruiting(playing(follow(league(), MAN), faceT0));
  const stopped = unfollow(met, MAN);
  assert.deepEqual(recruitingBoard(stopped).entries, []);
  assert.equal(recruitingBoard(follow(stopped, MAN)).entries[0].levelId, "acquaintance", "follow him again and the years you spent are still there");
});

test("the list and the bonds survive a save, and a career never reads another career's list", () => {
  const met = settleRecruiting(playing(follow(league(), MAN), faceT0));
  const reloaded = JSON.parse(JSON.stringify(met));
  assert.deepEqual(recruitingBoard(reloaded).entries[0].levelId, "acquaintance");
  assert.equal(settleRecruiting(reloaded), reloaded, "a reload does not count the same meeting twice");
  const other = league();
  assert.deepEqual(recruitingState(other).watch, [], "another career starts with an empty list");
});

test("a damaged save reads as an honest empty list, never a crash", () => {
  const damaged = structuredClone(league());
  damaged.management = { recruiting: { watch: [null, 7, { bref: 5 }, { bref: MAN, name: "x" }, { bref: MAN }], bonds: [] } };
  assert.deepEqual(recruitingState(damaged).watch.map((entry) => entry.bref), [MAN]);
  assert.deepEqual(recruitingState(damaged).bonds, {});
  const odd = structuredClone(damaged);
  odd.management.recruiting.bonds = { [MAN]: [null, { year: "x", source: "faced" }, { year: 2031, source: "bribe" }, { year: 2031, source: "faced" }, { year: 2031, source: "faced" }] };
  assert.equal(recruitingBoard(odd).entries[0].levelId, "acquaintance", "one real meeting; an unknown source and a repeat count for nothing");
});

test("what he lets you know shows in the free-agent window's own men, and only for men you follow", () => {
  const chaser = { ...titleChaser("star"), bref: "star" };
  const career = structuredClone(league({ free: [chaser] }));
  assert.equal(recruitInfo(career, chaser), null, "a man you do not follow: nothing extra");
  const watching = follow(career, "star");
  assert.deepEqual([recruitInfo(watching, chaser).levelId, recruitInfo(watching, chaser).needs], ["stranger", []]);
  const familiar = structuredClone(watching);
  familiar.management.recruiting.bonds.star = [{ year: 2030, source: "faced" }, { year: 2031, source: "faced" }];
  assert.ok(recruitInfo(familiar, chaser).needs.includes("championship"), "a title-minded man you know well: you know he wants a title");
});
