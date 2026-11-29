/**
 * B160 C1: a real roster vacancy. Reborn plays with `injuries: false`, so the only honest "a teammate is out" is history's games
 * played; it opens a tier for the hero only on the next-man-up rule (a short-handed team, a rotation player he can cover, real
 * minutes to take), only for that game, and it never moves the default path. Each test that lets an opening happen also
 * proves the cases where it must NOT.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MIN_DRESSED, MIN_ABSENT_MPG, MIN_MISSED_GAMES, POSITION_LINE, ROTATION_MPG, SHORT_BY,
  NOMINAL_SCHEDULE, absenceWindow, absentRows, coversPosition, describeVacancy, openingEnded, scheduleLengthFor, teamGamesOf, vacancyFor,
} from "../js/reborn/availability.js";
import { ROLE_MINUTES, roleForTrust, roleRank, updateTrust } from "../js/reborn/trust.js";
import { rebornOpportunityHtml, rebornReportHtml } from "../js/ui/reborn/rebornView.js";
import { createRebornState } from "../js/reborn/identity.js";
import { rosterRows } from "../js/reborn/rosters.js";
import { buildSeason, playGame } from "../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const SCHED = 82;

/** A synthetic team-season: `n` rotation men, each with the given gp, plus the rest of the bench. */
function team(spec) {
  return spec.map(([id, pos, mpg, gp], i) => ({ id, bref: id, name: id, pos, mpg, gp, season: 2000, team: "T", order: i }));
}
const FULL = team([
  ["a", "PG", 34, 82], ["b", "SG", 33, 82], ["c", "SF", 32, 82], ["d", "PF", 30, 82], ["e", "C", 29, 82],
  ["f", "PG", 22, 82], ["g", "SG", 20, 82], ["h", "SF", 18, 82], ["i", "PF", 16, 82], ["j", "C", 14, 82], ["k", "SG", 12, 82], ["l", "SF", 11, 82],
]);

test("1. position fit: neighbours on the PG-SG-SF-PF-C line cover each other, strangers do not, an unknown position never matches", () => {
  assert.deepEqual(POSITION_LINE, ["PG", "SG", "SF", "PF", "C"]);
  assert.ok(coversPosition("PG", "SG") && coversPosition("SG", "PG") && coversPosition("SF", "PF") && coversPosition("PF", "C"));
  assert.ok(coversPosition("SG", "SG"), "the same position covers itself");
  assert.ok(!coversPosition("PG", "C") && !coversPosition("PG", "SF") && !coversPosition("C", "SG"));
  assert.ok(!coversPosition("G", "SG") && !coversPosition(undefined, "PG"), "no guessing about a label the data does not use");
});

test("2. the schedule follows the team: a lockout season is shorter, and a man who played all of it missed nothing", () => {
  assert.equal(teamGamesOf(FULL), 82);
  const lockout = FULL.map((r) => ({ ...r, gp: Math.min(r.gp, 50) }));
  assert.equal(teamGamesOf(lockout), 50);
  assert.equal(absenceWindow(lockout[0], 50, SCHED, { seed: "s", year: 1999 }), null, "50 of 50 games: he was there");
  assert.equal(teamGamesOf([]), 0);
});

test("3. an absence window: real length, scaled to the schedule, contiguous, inside the season, deterministic, none for a rest night", () => {
  const out = { ...FULL[2], gp: 41 }; // missed half of 82
  const w = absenceWindow(out, 82, SCHED, { seed: "s", year: 2000 });
  assert.equal(w.len, 41);
  assert.ok(w.from >= 0 && w.from + w.len <= SCHED, "the whole window sits inside the schedule");
  assert.deepEqual(absenceWindow(out, 82, SCHED, { seed: "s", year: 2000 }), w, "the same seed gives the same window");
  const others = new Set(["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"].map((s) => absenceWindow(out, 82, SCHED, { seed: s, year: 2000 }).from));
  assert.ok(others.size > 1, "a different seed puts it somewhere else");
  assert.equal(absenceWindow({ ...FULL[2], gp: 82 - (MIN_MISSED_GAMES - 1) }, 82, SCHED, { seed: "s", year: 2000 }), null, "under the minimum: a rest night, not a gap");
  assert.ok(absenceWindow({ ...FULL[2], gp: 82 - MIN_MISSED_GAMES }, 82, SCHED, { seed: "s", year: 2000 }));
  const short = absenceWindow({ ...FULL[2], gp: 25 }, 50, SCHED, { seed: "s", year: 1999 });
  assert.equal(short.len, 41, "25 of a 50-game year is half the season: 41 of 82 on this schedule");
});

/**
 * Six rotation men who played every game and eight who each played half of them (a churned roster), plus a deep bench: on some nights
 * only two or fewer of the half-timers are there, and the team is two men thinner than its usual ten.
 */
const THIN = team([
  ["a", "PG", 34, 82], ["h", "SF", 18, 82], ["i", "PF", 16, 82], ["j", "C", 14, 82], ["k", "SG", 12, 82], ["l", "SF", 11, 82],
  ["b", "SG", 33, 41], ["c", "SF", 32, 41], ["d", "PF", 30, 41], ["e", "C", 29, 41], ["f", "PG", 22, 41], ["g", "SG", 20, 41], ["m", "SG", 17, 41], ["n", "SF", 15, 41],
  ["o", "PG", 8, 82], ["p", "SG", 6, 82], ["q", "SF", 5, 82], ["r", "C", 3, 82],
]);
const scan = (rows, opts = {}) => Array.from({ length: SCHED }, (_, gameIndex) => absentRows(rows, { seed: "s", year: 2000, gameIndex, scheduleLength: SCHED, ...opts }));

test("4. a team with plenty of rotation men is NEVER changed by an absence (the default path stays put)", () => {
  const depth = team([...FULL.map((r) => [r.id, r.pos, r.mpg, r.gp]), ["m", "SG", 16, 82], ["n", "SF", 15, 82], ["o", "PF", 14, 40]]);
  // 15 rotation men, one of them (o) really missed 42 games: he is out on his window, yet 14 healthy men remain: nothing changes
  assert.ok(scan(depth).every((out) => out.length === 0), "no game of a deep team is altered");
  assert.ok(scan(FULL).every((out) => out.length === 0), "and nobody missed anything on the full-strength team");
});

test("5. a short-handed team really loses its missing men, never the hero, never below the dressed minimum, the same way every time", () => {
  const games = scan(THIN);
  const altered = games.filter((out) => out.length);
  assert.ok(altered.length > 5 && altered.length < SCHED, `some games, not all (${altered.length})`);
  const rotation = THIN.filter((r) => r.mpg >= ROTATION_MPG);
  const usual = rotation.reduce((sum, r) => sum + r.gp / 82, 0);
  for (const out of altered) {
    const healthy = rotation.filter((r) => !out.includes(r)).length;
    assert.ok(healthy <= usual - SHORT_BY, `an altered game is one where the team is ${SHORT_BY}+ men thinner than its usual ${usual.toFixed(1)} (${healthy} healthy)`);
  }
  const quiet = games.filter((out) => !out.length);
  assert.ok(quiet.length > altered.length, "and most nights are still ordinary nights");
  assert.deepEqual(scan(THIN), games, "replayable");
  assert.ok(scan(THIN, { exceptId: "b" }).every((out) => !out.some((r) => r.id === "b")), "the hero is never out, even when his own row says he missed games");
  const crowded = team([...THIN.map((r) => [r.id, r.pos, r.mpg, 5]), ["z", "C", 5, 82]]); // everyone but one missed nearly all of it
  assert.ok(scan(crowded).every((out) => crowded.length - out.length >= MIN_DRESSED), `a team always dresses ${MIN_DRESSED}`);
});

test("6. a vacancy is next-man-up: a covering rotation player out, with real minutes to take; the wrong position or a minor role opens nothing", () => {
  const sg = { ...FULL[1], mpg: 24 };
  assert.deepEqual(vacancyFor("PG", [sg], ROLE_MINUTES.garbage).map((r) => r.id), ["b"], "an SG out opens a PG rookie's door");
  assert.deepEqual(vacancyFor("C", [sg], ROLE_MINUTES.garbage), [], "...but not a center's: wrong position");
  assert.deepEqual(vacancyFor("SG", [{ ...sg, mpg: MIN_ABSENT_MPG - 1 }], ROLE_MINUTES.garbage), [], "a deep-bench man leaves no real minutes");
  assert.deepEqual(vacancyFor("SG", [{ ...sg, mpg: 16 }], ROLE_MINUTES.rotation), [], "16 minutes is not more than a rotation player already gets");
  assert.equal(vacancyFor("SG", [{ ...sg, mpg: 28 }], ROLE_MINUTES.rotation).length, 1, "a starter's minutes are");
  assert.deepEqual(vacancyFor("SG", [], 4), []);
});

test("7. one tier, the existing rule: a vacancy lifts the role one step and never past starter", () => {
  assert.equal(roleForTrust(25), "garbage");
  assert.equal(roleForTrust(25, { vacancy: true }), "bench");
  assert.equal(roleForTrust(40, { vacancy: true }), "rotation");
  assert.equal(roleForTrust(60, { vacancy: true }), "starter");
  assert.equal(roleForTrust(90, { vacancy: true }), "starter");
});

test("8. practice pays by where the coach has him, not by tonight's loan: an opening never costs a DNP his catch-up bonus", () => {
  const dnpNormal = updateTrust(10, { gameScore: 2, role: "dnp", trainingDone: true, minutes: 5 });
  const dnpLifted = updateTrust(10, { gameScore: 2, role: "garbage", standing: "dnp", trainingDone: true, minutes: 5 });
  const parts = (r) => r.parts.find((p) => p.kind === "training").delta;
  assert.equal(parts(dnpNormal), 4);
  assert.equal(parts(dnpLifted), 4, "he still earns the DNP bonus tonight");
  assert.equal(parts(updateTrust(40, { gameScore: 2, role: "bench", trainingDone: true, minutes: 5 })), 2, "standing defaults to role: old calls unchanged");
  const perf = (r) => r.parts.find((p) => p.kind === "performance").expected;
  assert.equal(perf(dnpLifted), 2, "but the game is still judged against the tier he actually played (garbage)");
});

/** The hero's real team, with six real rotation teammates given a 30-game year so their windows overlap. */
function worldWithAbsences(seed) {
  const reborn = createRebornState(seed, ROWS);
  const season = { ...buildSeason(reborn, ROWS), league: false }; // only the hero's own games: no catching the whole league up to the day
  const mine = rosterRows(ROWS, reborn.player.teamId, season.year);
  const names = new Set(mine.filter((r) => r.mpg >= 14).slice(0, 9).map((r) => r.id));
  const rows = ROWS.map((r) => (names.has(r.id) ? { ...r, gp: 20 } : r));
  return { reborn, season, rows, mine };
}

/**
 * Every team that season has nine rotation men (all but its busiest) at 20 games: a world where openings are common, on BOTH sides.
 * The busiest keeps his games: the team's schedule is the most any player appeared in, so lowering everybody would shorten the year.
 */
function thinWorld(seed) {
  const reborn = createRebornState(seed, ROWS);
  const season = { ...buildSeason(reborn, ROWS), league: false }; // only the hero's own games: no catching the whole league up to the day
  const byTeam = new Map();
  for (const r of ROWS.filter((x) => x.season === season.year && x.mpg >= 14)) {
    if (!byTeam.has(r.team)) byTeam.set(r.team, []);
    byTeam.get(r.team).push(r);
  }
  const thin = new Set([...byTeam.values()].flatMap((rs) => rs.sort((a, b) => b.mpg - a.mpg).slice(1, 10).map((r) => r.id)));
  return { reborn, season, rows: ROWS.map((r) => (thin.has(r.id) ? { ...r, gp: 20 } : r)) };
}

test("9. in a real Reborn season: openings appear, lift exactly one tier, name who is out, are flagged in the log, and the unaltered world stays rare", async () => {
  const { reborn: r0, season, rows } = worldWithAbsences("vacancy-it-1");
  let reborn = r0;
  const reports = [];
  const ended = () => reports.some((r) => r.vacancyEnded);
  for (let i = 0; i < 40 && (reports.filter((r) => r.vacancy).length < 3 || !ended()); i++) {
    const out = await playGame(reborn, season, rows, {});
    reborn = out.reborn;
    reports.push(out.report);
  }
  const opened = reports.filter((r) => r.vacancy);
  assert.ok(opened.length >= 1, `with nine rotation men on a 20-game year some game opens a tier (${opened.length} of ${reports.length})`);
  for (const r of opened) {
    assert.equal(r.roleBefore, r.vacancy.role, "the report's role is the lifted one");
    assert.equal(roleForTrust(r.trustBefore, { vacancy: true }), r.vacancy.role, "exactly the one-tier rule from his trust");
    assert.notEqual(r.vacancy.baseRole, r.vacancy.role);
    assert.ok(r.vacancy.by.length >= 1 && r.vacancy.by.every((b) => b.name && b.gp < 82 && b.mpg >= MIN_ABSENT_MPG), "who is out, with their real minutes and games");
  }
  for (const [i, r] of reports.entries()) {
    if (!r.vacancyEnded) continue;
    assert.ok(i > 0 && reports[i - 1].vacancy && !r.vacancy, "it only appears on the first game after an opening");
    let n = 0;
    while (reports[i - 1 - n]?.vacancy) n += 1;
    assert.equal(r.vacancyEnded.games, n, "and counts the run of openings before it");
    assert.equal(r.vacancyEnded.to, roleForTrust(r.trustBefore), "the role it names is the one his trust gives him now");
    assert.equal(r.vacancyEnded.kept, roleRank(r.vacancyEnded.to) > roleRank(r.vacancyEnded.from));
  }
  assert.ok(reports.filter((r) => r.vacancy).every((r) => !r.vacancyEnded), "an opening game is never also the end of one");
  const logged = reborn.player.seasonLog.filter((g) => g.open).length;
  assert.equal(logged, opened.length, "the season log flags exactly the games that had an opening");
  assert.ok(reports.filter((r) => !r.vacancy).every((r) => r.roleBefore === roleForTrust(r.trustBefore)), "every other game: his role is his trust, as ever");

  // The real, unmodified data over two other rookies: an opening is an event, not a state (measured 4-13% of games by era).
  let plainOpen = 0;
  let plainGames = 0;
  for (const seed of ["vacancy-plain-1", "vacancy-plain-2"]) {
    let p = createRebornState(seed, ROWS);
    const plainSeason = { ...buildSeason(p, ROWS), league: false };
    for (let i = 0; i < 25; i++) {
      const out = await playGame(p, plainSeason, ROWS, {});
      p = out.reborn;
      plainGames += 1;
      if (out.report.vacancy) plainOpen += 1;
    }
  }
  assert.ok(plainOpen / plainGames <= 0.25, `with the real data most games open nothing (${plainOpen} of ${plainGames}): a chance is an event, not a state`);
});

test("10. replaying a game is the same game: the same opening, the same lift, the same result", async () => {
  const { reborn, season, rows } = worldWithAbsences("vacancy-it-2");
  let state = reborn;
  let pick = null;
  for (let i = 0; i < 30 && !pick; i++) {
    const before = structuredClone(state);
    const idx = season.index;
    const out = await playGame(state, season, rows, {});
    state = out.reborn;
    if (out.report.vacancy) pick = { before, idx, report: out.report };
  }
  assert.ok(pick, "an opening came up");
  const again = structuredClone(pick.before);
  const season2 = { ...structuredClone(season), index: pick.idx };
  const replay = await playGame(again, season2, rows, {});
  assert.deepEqual(replay.report.vacancy, pick.report.vacancy);
  assert.equal(replay.report.line.min, pick.report.line.min);
  assert.deepEqual(replay.report.score, pick.report.score);
});

test("11. an opening ends honestly: it only counts a run of openings, and `kept` is the coach's own ladder, not the loan", () => {
  const g = (open, role) => ({ open, role });
  assert.equal(openingEnded([], "garbage", "garbage"), null);
  assert.equal(openingEnded([g(false, "garbage")], "garbage", "garbage"), null, "the last game was not an opening: nothing ended");
  const kept = openingEnded([g(false, "garbage"), g(true, "bench"), g(true, "bench")], "bench", "garbage");
  assert.deepEqual(kept, { games: 2, from: "garbage", to: "bench", kept: true });
  const back = openingEnded([g(false, "garbage"), g(true, "bench")], "garbage", "garbage");
  assert.deepEqual(back, { games: 1, from: "garbage", to: "garbage", kept: false });
  assert.equal(openingEnded([g(true, "bench")], "garbage", "garbage").from, "garbage", "an opening from the first game of the log falls back to where he began");
  assert.equal(openingEnded([g(false, "x"), g(true, "bench"), g(false, "bench"), g(true, "bench")], "bench", "garbage").games, 1, "only the run right before this game");
});

test("12. what he does with the loan decides whether it stays: a strong stretch keeps the tier, a poor one gives it back (the existing trust rule)", () => {
  // trust 26 = garbage; an opening plays him as bench. The bench game is judged against the bench expectation (4).
  const play = (trust, scores) => scores.reduce((t, gs) => updateTrust(t, { gameScore: gs, role: roleForTrust(t, { vacancy: true }), standing: roleForTrust(t), minutes: 16 }).trust, trust);
  const strong = play(26, [9, 8]);
  assert.ok(roleRank(roleForTrust(strong)) > roleRank(roleForTrust(26)), `two strong games lift his standing without any loan (trust ${strong} = ${roleForTrust(strong)})`);
  const poor = play(26, [0, 1]);
  assert.ok(roleRank(roleForTrust(poor)) <= roleRank(roleForTrust(26)), `two poor games and the teammate's return puts him back (trust ${poor})`);
  assert.ok(poor < 26 && strong > 26, "performance moves the number both ways");
});

test("13. the feedback lines: who is out and what it did, the loan said plainly; an ended opening says kept or back; English is English", () => {
  const report = { vacancy: { baseRole: "garbage", role: "bench", by: [{ name: "Ray <b>Allen</b>", pos: "SG", mpg: 30, gp: 41 }] } };
  const zh = describeVacancy(report, "zh");
  assert.equal(zh.length, 1);
  assert.match(zh[0], /替补机会：Ray <b>Allen<\/b>（本赛季只出战 41 场）缺阵.*从「垃圾时间」提到「轮换末端」.*临时机会，不是升职/);
  const en = describeVacancy(report, "en")[0];
  assert.match(en, /Opening: Ray <b>Allen<\/b> \(41 games this season\) out.*from Garbage time to End of bench for tonight.*a loan, not a promotion/);
  assert.ok(!/[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/.test(en), "no Chinese character or full-width punctuation in the English line");
  const keptLine = describeVacancy({ vacancyEnded: { games: 3, from: "garbage", to: "bench", kept: true } }, "zh")[0];
  assert.match(keptLine, /机会期结束.*3 场.*「轮换末端」.*自己挣来的，空缺结束不会收回它/);
  const keptEn = describeVacancy({ vacancyEnded: { games: 3, from: "garbage", to: "bench", kept: true } }, "en")[0];
  assert.match(keptEn, /that was earned, and the opening ending does not take it away\./);
  assert.ok(!/it stays|会保留/.test(keptEn + keptLine), "no promise that the role is permanent: his trust still decides it");
  const backLine = describeVacancy({ vacancyEnded: { games: 1, from: "garbage", to: "garbage", kept: false } }, "en")[0];
  assert.match(backLine, /The opening is over after 1 game and you are back at Garbage time/);
  assert.deepEqual(describeVacancy({}, "zh"), [], "an ordinary game has nothing to say");
  assert.deepEqual(describeVacancy(null, "en"), []);
  const two = describeVacancy({ vacancy: { baseRole: "bench", role: "rotation", by: [{ name: "A", gp: 30, mpg: 20 }, { name: "B", gp: 20, mpg: 15 }] } }, "zh")[0];
  assert.match(two, /A（本赛季只出战 30 场）、B（本赛季只出战 20 场）缺阵/);
  const four = { vacancy: { baseRole: "bench", role: "rotation", by: [{ name: "C", gp: 5, mpg: 14 }, { name: "A", gp: 30, mpg: 30 }, { name: "D", gp: 7, mpg: 12 }, { name: "B", gp: 20, mpg: 22 }] } };
  const fourZh = describeVacancy(four, "zh")[0];
  assert.match(fourZh, /A（本赛季只出战 30 场）、B（本赛季只出战 20 场）等 2 人缺阵/, "the two who played most, then a count");
  assert.ok(!/[CD]（/.test(fourZh), "the others are counted, not listed");
  const fourEn = describeVacancy(four, "en")[0];
  assert.match(fourEn, /Opening: A \(30 games this season\), B \(20 games this season\) and 2 more out/);
  assert.ok(!/[\u4e00-\u9fff]/.test(fourEn.replace(/\uff1a/g, "")), "English count line is English");
});

test("14. on the report screen the opening shows, escaped, and an ordinary game shows nothing new", () => {
  const base = { trustAfter: 30, trustDelta: 2, roleAfter: "bench", trustParts: [], line: { min: 14, pts: 6, reb: 2, ast: 1, stl: 0, blk: 0, tov: 1 }, won: true, score: { home: 100, away: 90 }, opp: "BOS", home: true, growth: [] };
  const html = rebornOpportunityHtml({ report: { ...base, vacancy: { baseRole: "garbage", role: "bench", by: [{ name: "Ray <img src=x>", gp: 41 }] } }, lang: "zh" });
  assert.match(html, /data-testid="vacancy-feedback"/);
  assert.ok(!html.includes("<img src=x>") && html.includes("&lt;img src=x&gt;"), "a name from the data is escaped");
  const opening = { ...base, vacancy: { baseRole: "garbage", role: "bench", by: [{ name: "Ray", gp: 41 }] } };
  assert.match(html, /class="reborn-opportunity"/, "its own card");
  assert.ok(!/vacancy-feedback/.test(rebornReportHtml({ report: opening, lang: "zh" })), "and no longer buried in the report body at the bottom of the page");
  assert.equal(rebornOpportunityHtml({ report: base, lang: "zh" }), "", "no opening: no card at all");
  // the trust line names the role he was judged as tonight (the lifted one), with that role's own expectation
  const judged = { ...base, roleBefore: "rotation", roleAfter: "bench", trustParts: [{ kind: "performance", delta: -1, gameScore: 5.9, expected: 7 }] };
  assert.match(rebornReportHtml({ report: judged, lang: "zh" }), /（轮换预期 7）/);
  assert.ok(!/轮换末端预期 7/.test(rebornReportHtml({ report: judged, lang: "zh" })), "never 'end of bench expected 7'");
  assert.match(rebornReportHtml({ report: judged, lang: "en" }), /expected 7 for this role/);
  assert.match(rebornReportHtml({ report: { ...judged, roleBefore: undefined }, lang: "zh" }), /（轮换末端预期 7）/, "an older report without roleBefore reads as it always did");
});

/** The game indexes of this schedule where `pick(game)` names rows that are out (the windows are runs, so a fixed early stretch can be empty). */
function nightsWith(rows, season, reborn, pick) {
  return season.games
    .map((game, idx) => ({ idx, game, gone: absentRows(pick(game, rows), { seed: reborn.seed, year: season.year, gameIndex: idx, scheduleLength: season.games.length }) }))
    .filter((n) => n.gone.length);
}

test("15. a man who is out is really not on the floor: no absent opponent ever appears in the game's box score", async () => {
  const { reborn, season, rows } = thinWorld("vacancy-floor-1");
  const oppRows = (game, rs) => rosterRows(rs, game.homeId === reborn.player.teamId ? game.awayId : game.homeId, season.year);
  const nights = nightsWith(rows, season, reborn, oppRows).slice(0, 6);
  assert.ok(nights.length >= 3, `real absent opponents exist in this world (${nights.length} nights): the check is not vacuous`);
  for (const n of nights) {
    const out = await playGame(structuredClone(reborn), { ...structuredClone(season), index: n.idx }, rows, {});
    const played = new Set(out.report.opponents.map((o) => o.id));
    assert.ok(out.report.opponents.length >= 5, "the opponent really played");
    for (const g of n.gone) assert.ok(!played.has(g.id), `${g.name} was out on game ${n.idx + 1} and still played`);
  }
  // the same nights with the real, unaltered rows: those men are not out, so (when they play at all) they are in the box score
  const untouched = await playGame(structuredClone(reborn), { ...structuredClone(season), index: nights[0].idx }, ROWS, {});
  assert.ok(untouched.report.opponents.length >= 5);
});

test("16. an opening that lifts nothing is not reported: a hero the coach already starts gets no flag, no line, no log entry", async () => {
  const { reborn, season, rows } = thinWorld("vacancy-starter-1");
  reborn.player.coachTrust = 90;
  const myRows = (_game, rs) => rosterRows(rs, reborn.player.teamId, season.year);
  const nights = nightsWith(rows, season, reborn, myRows).slice(0, 5);
  assert.ok(nights.length >= 3, `teammates really are out on ${nights.length} nights: the check is not vacuous`);
  for (const n of nights) {
    const out = await playGame(structuredClone(reborn), { ...structuredClone(season), index: n.idx }, rows, {});
    assert.equal(out.report.vacancy, null, "a starter has no tier to be lifted to");
    assert.equal(out.report.roleBefore, "starter");
    assert.ok(!out.reborn.player.seasonLog.at(-1).open, "and nothing is logged as an opening");
  }
});

test("17. in a real game, an opening never costs a DNP his weekly practice bonus: +4 by where the coach has him, not +2 by tonight's loan", async () => {
  let found = null;
  for (const seed of ["vacancy-train-1", "vacancy-train-2", "vacancy-train-3", "vacancy-train-4"]) {
    const { reborn, season, rows } = thinWorld(seed);
    reborn.player.coachTrust = 10; // DNP standing: the catch-up bonus is +4
    const myRows = (_game, rs) => rosterRows(rs, reborn.player.teamId, season.year);
    // the week's last game (the 4th, 8th...) is the only one that pays the bonus
    for (const n of nightsWith(rows, season, reborn, myRows).filter((x) => x.idx % 4 === 3).slice(0, 6)) {
      const at = () => ({ ...structuredClone(season), index: n.idx });
      const without = await playGame(structuredClone(reborn), at(), rows, { trainingDone: false });
      if (!without.report.vacancy) continue;
      const withBonus = await playGame(structuredClone(reborn), at(), rows, { trainingDone: true });
      found = { without: without.report, withBonus: withBonus.report };
      break;
    }
    if (found) break;
  }
  assert.ok(found, "a DNP rookie got an opening on a week's last game in one of these worlds");
  assert.equal(found.without.vacancy.baseRole, "dnp");
  assert.equal(found.without.roleBefore, "garbage", "tonight he was lifted a tier");
  assert.equal(found.withBonus.trustDelta - found.without.trustDelta, 4, "the same game, with the week's training: exactly the DNP bonus");
});

test("18. a short custom schedule is the first games of a normal season, not the whole season: a man who missed 38% is out about 38% of the time, never for certain", () => {
  assert.equal(scheduleLengthFor(1), NOMINAL_SCHEDULE);
  assert.equal(scheduleLengthFor(40), NOMINAL_SCHEDULE);
  assert.equal(scheduleLengthFor(82), 82);
  assert.equal(scheduleLengthFor(90), 90, "a longer schedule keeps its own length");
  assert.equal(scheduleLengthFor(undefined), NOMINAL_SCHEDULE);
  const star = { ...FULL[2], gp: 51 }; // missed 31 of 82
  const outOnGameOne = (i) => {
    const w = absenceWindow(star, 82, scheduleLengthFor(1), { seed: `short-${i}`, year: 1997 });
    return !!w && w.from <= 0 && 0 < w.from + w.len;
  };
  const seeds = 300;
  const out = Array.from({ length: seeds }, (_, i) => i).filter(outOnGameOne).length;
  assert.ok(out / seeds < 0.2, `out for game 1 of a one-game schedule in ${out} of ${seeds} seeds: never for certain`);
  assert.ok(out / seeds < 0.38, "and well under the share of the season he missed");
});
