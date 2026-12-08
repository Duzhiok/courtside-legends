// #6 宿敌深化 — first playable slice (?exp=rivalry): A 档对位目标 + B 档 Heat
// 充能 + C 档系列比分/复仇场. The duel is settled only from numbers the
// post-game report already carries (the meeting's you/rival pts and gs);
// nothing here touches the dice, OVR, or the engine.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { experimentOn } from "../js/core/experiments.js";
import {
  challengeCandidates,
  challengeRival,
  duelGoalFor,
  duelGoalText,
  duelSettlementText,
  rivalryLedger,
  seasonHeadToHead,
  seriesStakesText,
  settleDuel,
} from "../js/reborn/rivalry.js";
import { earnFromGame, fragmentLedger, standoutMargin } from "../js/reborn/fragments.js";
import { expectedGameScore } from "../js/reborn/trust.js";
import { chargeOf, createSurgeMeter } from "../js/reborn/surge.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { createRebornState } from "../js/reborn/identity.js";
import {
  rivalryPregameHtml,
  rivalryReportHtml,
  rivalryTimelineLine,
} from "../js/ui/reborn/rivalryView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const memory = (list) => ({ getItem: () => list, setItem: () => {}, removeItem: () => {} });
const empty = () => fragmentLedger({});

test("the experiment registers: ?exp=rivalry turns it on, ?exp=off clears it, an unknown name never does", () => {
  assert.equal(experimentOn("rivalry", { search: "?exp=rivalry", storage: memory("[]") }), true);
  assert.equal(experimentOn("rivalry", { search: "?exp=off", storage: memory('["rivalry"]') }), false);
  assert.equal(experimentOn("rivalry", { search: "?exp=rival", storage: memory("[]") }), false);
});

// --- S1: the matchup goal, by Build and role ---------------------------------------------------------------

test("duelGoalFor: a starter scorer duels on points; everyone else duels on Game Score; a fringe bench player duels his own expectation", () => {
  assert.deepEqual(duelGoalFor({ build: "scorer", role: "starter" }), { kind: "pts", build: "scorer" });
  assert.deepEqual(duelGoalFor({ build: "shooter", role: "starter" }), { kind: "pts", build: "shooter" });
  assert.equal(duelGoalFor({ build: "scorer", role: "rotation" }).kind, "gs", "a rotation scorer cannot win a points duel (S0: 0/7) — Game Score is the fair fight");
  assert.equal(duelGoalFor({ build: "organizer", role: "starter" }).kind, "gs");
  assert.equal(duelGoalFor({ build: "defender", role: "starter" }).kind, "gs");
  assert.equal(duelGoalFor({ build: "rebounder", role: "starter" }).kind, "gs");
  assert.equal(duelGoalFor({ build: "allround", role: "starter" }).kind, "gs");
  assert.deepEqual(duelGoalFor({ build: "scorer", role: "bench" }), { kind: "expectation", build: "scorer", expected: 4 });
  assert.deepEqual(duelGoalFor({ build: "allround", role: "garbage" }), { kind: "expectation", build: "allround", expected: 2 });
  assert.equal(duelGoalFor().kind, "expectation", "an unknown Build/role is a fringe player, not a scorer");
});

test("settleDuel: only the meeting's own pts and gs judge it; a tie is not a win", () => {
  const meeting = { you: { pts: 24, gs: 18 }, rival: { pts: 18, gs: 12 } };
  assert.deepEqual(settleDuel({ kind: "pts", build: "scorer" }, meeting), { kind: "pts", build: "scorer", won: true, tied: false });
  assert.deepEqual(settleDuel({ kind: "gs", build: "allround" }, meeting), { kind: "gs", build: "allround", won: true, tied: false });
  const tied = { you: { pts: 20, gs: 12 }, rival: { pts: 20, gs: 12 } };
  assert.equal(settleDuel({ kind: "pts", build: "scorer" }, tied).tied, true);
  assert.equal(settleDuel({ kind: "pts", build: "scorer" }, tied).won, false);
  assert.equal(settleDuel({ kind: "gs", build: "allround" }, tied).tied, true);
  const lost = { you: { pts: 8, gs: 4 }, rival: { pts: 30, gs: 22 } };
  assert.equal(settleDuel({ kind: "gs", build: "defender" }, lost).won, false);
  const exp = { kind: "expectation", build: "scorer", expected: 4 };
  assert.equal(settleDuel(exp, { you: { pts: 6, gs: 6 }, rival: { pts: 30, gs: 22 } }).won, true, "beating his own expectation pays even when the rival buries him");
  assert.equal(settleDuel(exp, { you: { pts: 6, gs: 4 }, rival: { pts: 30, gs: 22 } }).tied, true, "exactly the expectation is met, not beaten");
  assert.equal(settleDuel(exp, { you: { pts: 6, gs: 2 }, rival: { pts: 30, gs: 22 } }).won, false);
  assert.equal(settleDuel({ kind: "pts", build: "scorer" }, {}).tied, true, "no numbers at all is a 0-0 tie, never a fabricated win");
});

test("duelGoalText: the line always names what judges it — points, Game Score, or the role expectation", () => {
  assert.equal(duelGoalText({ kind: "pts", build: "scorer" }, "zh"), "今晚的对位：得分赢过他。");
  assert.equal(duelGoalText({ kind: "pts", build: "scorer" }, "en"), "Tonight's duel: outscore him.");
  assert.ok(duelGoalText({ kind: "gs", build: "organizer" }, "zh").includes("Game Score"));
  assert.ok(duelGoalText({ kind: "gs", build: "defender" }, "zh").includes("防守"));
  assert.ok(duelGoalText({ kind: "gs", build: "rebounder" }, "zh").includes("篮板"));
  assert.ok(duelGoalText({ kind: "expectation", build: "scorer", expected: 4 }, "zh").includes("超过 4"));
  assert.equal(duelGoalText(null, "zh"), "");
});

test("duelSettlementText: won, lost and tied, on the meeting's own numbers", () => {
  const meeting = { you: { pts: 24, gs: 18 }, rival: { pts: 18, gs: 12 } };
  assert.equal(duelSettlementText({ kind: "pts", build: "scorer", won: true, tied: false }, meeting, "zh"), "对位赢了：得分 24 比 18");
  assert.equal(duelSettlementText({ kind: "pts", build: "scorer", won: false, tied: false }, meeting, "zh"), "对位输了：得分 24 比 18");
  assert.equal(duelSettlementText({ kind: "gs", build: "allround", won: true, tied: false }, meeting, "en"), "duel won: Game Score 18 to his 12");
  assert.equal(duelSettlementText({ kind: "pts", build: "scorer", won: false, tied: true }, { you: { pts: 20, gs: 0 }, rival: { pts: 20, gs: 0 } }, "zh"), "对位打平：得分都是 20");
  assert.equal(duelSettlementText({ kind: "expectation", build: "scorer", expected: 4, won: true, tied: false }, { you: { pts: 6, gs: 6 }, rival: { pts: 30, gs: 22 } }, "zh"), "超过了角色预期：Game Score 6（预期 4）");
  assert.equal(duelSettlementText({ kind: "expectation", build: "scorer", expected: 4, won: false, tied: false }, { you: { pts: 6, gs: 2 }, rival: { pts: 30, gs: 22 } }, "zh"), "没达到角色预期：Game Score 2（预期 4）");
});

// --- S1: the duel fragment ---------------------------------------------------------------------------------

test("duel-win: a duel won pays even when the team loses; win + duel coexist under the 2-a-game cap", () => {
  // A starter who loses the team game but wins the duel, without a standout (gs 8 < 10 + 3).
  const lost = earnFromGame(empty(), { gameId: "g1", min: 30, gameScore: 8, role: "starter", duelWon: true });
  assert.deepEqual(lost.reasons, ["duel-win"]);
  assert.equal(lost.earned, 1);
  // Team win + duel win + standout: the two rivalry reasons survive, the standout drops (Q8).
  const triple = earnFromGame(empty(), { gameId: "g2", min: 30, gameScore: 25, role: "rotation", rivalryWon: true, duelWon: true });
  assert.deepEqual(triple.reasons, ["rivalry-win", "duel-win"]);
  assert.equal(triple.earned, 2);
  // Standout + duel win, team lost: both pay.
  const two = earnFromGame(empty(), { gameId: "g3", min: 30, gameScore: 25, role: "rotation", duelWon: true });
  assert.deepEqual(two.reasons, ["standout", "duel-win"]);
  // Settling the same game twice awards once.
  const again = earnFromGame(triple.ledger, { gameId: "g2", min: 30, gameScore: 25, role: "rotation", rivalryWon: true, duelWon: true });
  assert.equal(again.earned, 0);
  assert.equal(again.ledger, triple.ledger);
});

// --- S3: the series, derived ---------------------------------------------------------------------------------

test("seasonHeadToHead + seriesStakesText: trailing is a revenge game, tied is pivotal, leading is just a game", () => {
  const rival = { games: [
    { gameId: "a", year: 1997, won: true }, { gameId: "b", year: 1997, won: false },
    { gameId: "c", year: 1996, won: false },
  ] };
  assert.deepEqual(seasonHeadToHead(rival, 1997), { meetings: 2, wins: 1, losses: 1 });
  assert.deepEqual(seasonHeadToHead(rival, 1996), { meetings: 1, wins: 0, losses: 1 });
  assert.deepEqual(seasonHeadToHead(rival, 1998), { meetings: 0, wins: 0, losses: 0 });
  assert.equal(seriesStakesText({ meetings: 2, wins: 0, losses: 2 }, "zh"), "复仇场：本赛季对他 0胜2负，今晚赢回来。");
  assert.ok(seriesStakesText({ meetings: 2, wins: 0, losses: 2 }, "en").includes("Revenge game"));
  assert.equal(seriesStakesText({ meetings: 2, wins: 1, losses: 1 }, "zh"), "天王山：本赛季对他 1胜1负，今晚定胜负。");
  assert.ok(seriesStakesText({ meetings: 2, wins: 1, losses: 1 }, "en").includes("Pivotal game"));
  assert.equal(seriesStakesText({ meetings: 2, wins: 2, losses: 0 }, "zh"), null);
  assert.equal(seriesStakesText({ meetings: 0, wins: 0, losses: 0 }, "zh"), null);
});

// --- S2: rivalry Heat, inside the surge experiment -----------------------------------------------------------

const ZERO = { pts: 0, fgm: 0, fga: 0, ast: 0, stl: 0, blk: 0, tov: 0, reb: 0 };
// A fake sim: just what the meter reads, plus a rival on the other side's floor.
function fakeSim() {
  const hero = { id: "h", stats: { ...ZERO }, fatigue: 0 };
  const rival = { id: "rival", stats: { ...ZERO }, fatigue: 0 };
  const sim = { youSide: "home", quarter: 2, clock: 300, score: { home: 50, away: 48 }, surge: null, stretch: null, home: { roster: [hero], onCourt: [hero] }, away: { roster: [rival], onCourt: [rival] }, garbageTimeQuiet: false };
  return {
    sim,
    hero,
    rival,
    play: (meter, stats) => { meter.before(); Object.assign(hero.stats, stats); meter.after(); },
  };
}

test("surge: a rivalry game charges double from real play while the rival is on the floor — his own kind's table, never a scorer's", () => {
  const scored = { ...ZERO, pts: 2, fgm: 1, fga: 1 };
  const plain = fakeSim();
  const mPlain = createSurgeMeter(plain.sim, "h");
  plain.play(mPlain, scored);
  assert.equal(mPlain.level(), chargeOf(scored, "scoring"));
  const boosted = fakeSim();
  const mBoost = createSurgeMeter(boosted.sim, "h", { rivalry: { rivalIds: ["rival"] } });
  boosted.play(mBoost, scored);
  assert.equal(mBoost.level(), chargeOf(scored, "scoring") * 2, "a bucket while the rival is on the floor charges double");
  assert.equal(mBoost.result().charged, chargeOf(scored, "scoring") * 2);
  // The rival subbed out: the same bucket charges what it always did.
  const benched = fakeSim();
  benched.sim.away.onCourt = [];
  const mBench = createSurgeMeter(benched.sim, "h", { rivalry: { rivalIds: ["rival"] } });
  benched.play(mBench, scored);
  assert.equal(mBench.level(), chargeOf(scored, "scoring"));
  // A different rival id on the floor is not his rival.
  const stranger = fakeSim();
  const mStranger = createSurgeMeter(stranger.sim, "h", { rivalry: { rivalIds: ["someone-else"] } });
  stranger.play(mStranger, scored);
  assert.equal(mStranger.level(), chargeOf(scored, "scoring"));
});

test("surge: the double is the same charge both ways, and a non-scorer's stretch stays his own", () => {
  const miss = { ...ZERO, pts: 2, fgm: 1, fga: 2 }; // the same line plus one miss (the meter reads absolute stats per step)
  const withRival = fakeSim();
  const m = createSurgeMeter(withRival.sim, "h", { rivalry: { rivalIds: ["rival"] } });
  withRival.play(m, { ...ZERO, pts: 2, fgm: 1, fga: 1 });
  assert.equal(m.level(), chargeOf({ ...ZERO, pts: 2, fgm: 1, fga: 1 }, "scoring") * 2);
  withRival.play(m, miss);
  assert.equal(m.level(), chargeOf({ ...ZERO, pts: 2, fgm: 1, fga: 1 }, "scoring") * 2 + chargeOf({ ...ZERO, fga: 1 }, "scoring") * 2, "a miss against him drains double too");
  // A perimeter defender's steal builds a perimeter stretch at the perimeter rate, doubled — not a scoring surge.
  const def = fakeSim();
  const mDef = createSurgeMeter(def.sim, "h", { kind: "perimeter", rivalry: { rivalIds: ["rival"] } });
  def.play(mDef, { ...ZERO, stl: 1 });
  assert.equal(mDef.kind, "perimeter");
  assert.equal(mDef.level(), chargeOf({ ...ZERO, stl: 1 }, "perimeter") * 2);
  const created = fakeSim();
  const mPlay = createSurgeMeter(created.sim, "h", { kind: "perimeter", rivalry: { rivalIds: ["rival"] } });
  created.play(mPlay, { ...ZERO, ast: 1 });
  assert.equal(mPlay.level(), chargeOf({ ...ZERO, ast: 1 }, "perimeter") * 2, "a playmaker's table prices an assist at 0.5, not a scorer's 2 — the rival never turns him into a scorer");
});

// --- the view --------------------------------------------------------------------------------------------------

const scorerCard = { scoring: 90, three: 80, mid: 85, paint: 85, pass: 50, iq: 50, handle: 50, steal: 50, perimDef: 50, block: 50, interiorDef: 50, rebound: 50, defense: 50 };
const organizerCard = { scoring: 60, three: 60, mid: 60, paint: 60, pass: 95, iq: 90, handle: 90, steal: 50, perimDef: 50, block: 50, interiorDef: 50, rebound: 50, defense: 50 };

function rivalrySetup({ role = "starter", games = [{ gameId: "g1", year: null, game: 1, won: false, margin: 9, you: { pts: 10, gs: 6 }, rival: { pts: 20, gs: 14 } }] } = {}) {
  const reborn = createRebornState("rd-view-1", ROWS);
  reborn.player.coachTrust = 80;
  const teamId = reborn.player.teamId;
  const season = buildSeason(reborn, ROWS);
  const year = season.year;
  const opp = ["LAL", "CHI", "UTA"].find((t) => t !== teamId);
  const star = ROWS.find((r) => r.team === opp && Number(r.season) === year);
  const rival = { bref: star.bref, name: star.name, nameEn: star.nameEn, pos: star.pos, team: opp, origin: "challenge", reason: "challenge", since: { year, game: 1, gameId: "g1" }, games: games.map((g) => ({ ...g, year: g.year ?? year })) };
  const withRival = { ...reborn, player: { ...reborn.player, rotationRole: role }, rivalries: { version: 1, watch: {}, rivals: [rival] } };
  return { withRival, teamId, opp, year, star };
}

test("pre-game card: the goal line follows Build and role; the stakes line follows the season series; off, neither appears", () => {
  const { withRival, teamId, opp, year } = rivalrySetup();
  const nextGame = { homeId: teamId, awayId: opp };
  const on = rivalryPregameHtml({ reborn: withRival, rows: ROWS, nextGame, year, lang: "zh", card: scorerCard, rivalry: true });
  assert.ok(on.includes("得分赢过他"), "a starter scorer duels on points");
  assert.ok(on.includes("复仇场"), "0-1 this season is a revenge game");
  const org = rivalryPregameHtml({ reborn: withRival, rows: ROWS, nextGame, year, lang: "zh", card: organizerCard, rivalry: true });
  assert.ok(org.includes("用组织赢他"), "an organizer duels on Game Score, as an organizer");
  const bench = rivalryPregameHtml({ reborn: { ...withRival, player: { ...withRival.player, rotationRole: "bench" } }, rows: ROWS, nextGame, year, lang: "zh", card: scorerCard, rivalry: true });
  assert.ok(bench.includes("超过角色预期"), "a fringe bench player duels his own expectation");
  const off = rivalryPregameHtml({ reborn: withRival, rows: ROWS, nextGame, year, lang: "zh", card: scorerCard });
  assert.ok(!off.includes("对位"), "off, the card is what it always was");
  assert.ok(!off.includes("复仇场"));
  const noCard = rivalryPregameHtml({ reborn: withRival, rows: ROWS, nextGame, year, lang: "zh", rivalry: true });
  assert.ok(!noCard.includes("对位"), "no card, no goal — never guessed");
  const tied = rivalrySetup({ games: [
    { gameId: "g1", year: null, game: 1, won: true, margin: 4, you: { pts: 22, gs: 16 }, rival: { pts: 18, gs: 12 } },
    { gameId: "g2", year: null, game: 2, won: false, margin: 6, you: { pts: 10, gs: 6 }, rival: { pts: 20, gs: 14 } },
  ] });
  assert.ok(rivalryPregameHtml({ reborn: tied.withRival, rows: ROWS, nextGame: { homeId: tied.teamId, awayId: tied.opp }, year: tied.year, lang: "zh", card: scorerCard, rivalry: true }).includes("天王山"));
  const leading = rivalrySetup({ games: [
    { gameId: "g1", year: null, game: 1, won: true, margin: 4, you: { pts: 22, gs: 16 }, rival: { pts: 18, gs: 12 } },
    { gameId: "g2", year: null, game: 2, won: true, margin: 3, you: { pts: 25, gs: 19 }, rival: { pts: 18, gs: 12 } },
  ] });
  const leadHtml = rivalryPregameHtml({ reborn: leading.withRival, rows: ROWS, nextGame: { homeId: leading.teamId, awayId: leading.opp }, year: leading.year, lang: "zh", card: scorerCard, rivalry: true });
  assert.ok(!leadHtml.includes("复仇场") && !leadHtml.includes("天王山"), "leading the series gets no stakes line");
});

test("post-game report: the met line becomes a settlement sentence with the season series; without a duel it is the old line", () => {
  const met = { bref: "bryanko01", name: "科比", nameEn: "Kobe Bryant", gameId: "g2", year: 1997, game: 2, won: true, margin: 5, you: { pts: 24, gs: 18 }, rival: { pts: 18, gs: 12 }, meetings: 3, wins: 2, losses: 1, duel: { kind: "pts", build: "scorer", won: true, tied: false }, season: { meetings: 2, wins: 1, losses: 1 } };
  const report = { rivalry: { formed: [], met: [met], missed: [] }, opponents: [] };
  const html = rivalryReportHtml({ report, reborn: { rivalries: { version: 1, watch: {}, rivals: [] } }, lang: "zh" });
  assert.ok(html.includes("对位赢了：得分 24 比 18"));
  assert.ok(html.includes("本赛季对他 1胜1负（生涯 2胜1负）"));
  const en = rivalryReportHtml({ report, reborn: { rivalries: { version: 1, watch: {}, rivals: [] } }, lang: "en" });
  assert.ok(en.includes("duel won: 24 points to his 18"));
  const old = rivalryReportHtml({ report: { rivalry: { formed: [], met: [{ ...met, duel: undefined, season: undefined }], missed: [] }, opponents: [] }, reborn: { rivalries: { version: 1, watch: {}, rivals: [] } }, lang: "zh" });
  assert.ok(old.includes("现在 2胜1负") && !old.includes("对位"), "a report from before this slice renders the old line");
});

test("timeline: a tied series gets its own line; a birth keeps the old one", () => {
  const tied = rivalryTimelineLine({ event: { year: 1997, event: "rivalry", kind: "series-tied", name: "科比", nameEn: "Kobe Bryant", wins: 1, losses: 1 }, lang: "zh" });
  assert.ok(tied.includes("打平了") && tied.includes("1胜1负"));
  assert.ok(rivalryTimelineLine({ event: { year: 1997, event: "rivalry", kind: "series-tied", name: "科比", nameEn: "Kobe Bryant", wins: 1, losses: 1 }, lang: "en" }).includes("Tied the season series"));
  const born = rivalryTimelineLine({ event: { year: 1997, event: "rivalry", origin: "story", reason: "taunt", name: "科比", nameEn: "Kobe Bryant" }, lang: "zh" });
  assert.ok(born.includes("宿敌诞生"));
});

// --- real games: the default path, bit for bit ------------------------------------------------------------------

test("old saves: no rivalry records read as no rivalry, and a game with the flag on does not crash", async () => {
  const reborn = createRebornState("rd-old-1", ROWS);
  delete reborn.rivalries;
  reborn.player.coachTrust = 80;
  const opp = ["LAL", "CHI", "UTA"].find((t) => t !== reborn.player.teamId);
  const season = buildSeason(reborn, ROWS, { games: [{ homeId: reborn.player.teamId, awayId: opp, day: 1, played: false }] });
  const out = await playGame(reborn, season, ROWS, { rivalry: true });
  assert.deepEqual(out.report.rivalry.met, []);
  assert.equal(out.report.fragments.reasons.includes("duel-win"), false);
});

test("real game, default path bit-for-bit: off, no duel anywhere; on, the same game settles the same duel and nothing else", { timeout: 180000 }, async () => {
  // Take the duel's fragment back out of one entry (a ledger history row, or the report's own `fragments`): `ledger.balance` is where the coin was counted.
  const dropDuelWin = (entry, ledger, report) => {
    if (!entry.reasons.includes("duel-win")) return;
    entry.reasons = entry.reasons.filter((x) => x !== "duel-win");
    entry.earned -= 1;
    ledger.balance -= 1;
    // The cap kept the two rivalry reasons and dropped the standout: put it back when this game earned one.
    if (entry.gameId === report.gameId && (report.line?.min || 0) > 0 && report.gameScore >= expectedGameScore(report.roleBefore) + standoutMargin(report.fragments?.build) && !entry.reasons.includes("standout")) {
      entry.reasons.unshift("standout");
      entry.earned += 1;
      ledger.balance += 1;
    }
  };
  const strip = (reborn, report) => {
    const r = structuredClone(reborn);
    delete r.playtest; // the playtest ledger records WHICH experiments a game ran with (js/reborn/playtest.js): a record of the switch, not game state
    const rep = structuredClone(report);
    for (const m of rep.rivalry?.met || []) { delete m.duel; delete m.season; }
    if (r.timeline) r.timeline.events = r.timeline.events.filter((e) => e.kind !== "series-tied");
    const f = r.player.fragments;
    if (f?.history) {
      for (const h of f.history) dropDuelWin(h, f, report);
      // An entry left with no reasons is purely an artifact of the strip (earnFromGame never stores one).
      f.history = f.history.filter((h) => h.reasons.length > 0);
    }
    // The report carries the same fragments (this game's), and a duel WON is in them: the seed that used to be found here lost its duel, so this half was never compared.
    if (rep.fragments) {
      rep.fragments.gameId = report.gameId; // (a ledger row has one; the report's own is this game's by definition)
      dropDuelWin(rep.fragments, rep.fragments, report);
      delete rep.fragments.gameId;
    }
    return { reborn: r, report: rep };
  };
  // Find a seed where the challenged rival really plays the second game.
  let found = null;
  for (const seed of ["rd-1", "rd-2", "rd-3", "rd-4", "rd-5"]) {
    const probe = createRebornState(seed, ROWS);
    probe.player.coachTrust = 80;
    const teamId = probe.player.teamId;
    const opp = ["LAL", "CHI", "UTA"].find((t) => t !== teamId);
    const season = buildSeason(probe, ROWS, { games: [1, 2].map((day) => ({ homeId: teamId, awayId: opp, day, played: false })) });
    const one = await playGame(probe, season, ROWS);
    const target = challengeCandidates(rivalryLedger(one.reborn), one.report)[0];
    if (!target) continue;
    const challenged = { ...one.reborn, rivalries: challengeRival(rivalryLedger(one.reborn), one.report, target.bref).ledger };
    const seasonAfterOne = structuredClone(season); // index 1: game 2 is next
    const two = await playGame(challenged, season, ROWS);
    if (two.report.rivalry.met.find((m) => m.bref === target.bref)) { found = { challenged, seasonAfterOne, target }; break; }
  }
  assert.ok(found, "a seed where the rival plays game 2");
  const off = await playGame(structuredClone(found.challenged), structuredClone(found.seasonAfterOne), ROWS, {});
  const on = await playGame(structuredClone(found.challenged), structuredClone(found.seasonAfterOne), ROWS, { rivalry: true });
  const mOff = off.report.rivalry.met.find((m) => m.bref === found.target.bref);
  const mOn = on.report.rivalry.met.find((m) => m.bref === found.target.bref);
  assert.ok(mOff && mOn, "the meeting is recorded either way");
  assert.equal(mOff.duel, undefined, "off: no duel on the report");
  assert.equal(mOff.season, undefined, "off: no season series on the report");
  assert.equal(off.reborn.timeline.events.some((e) => e.kind === "series-tied"), false, "off: no tied-series line");
  assert.equal(off.report.fragments.reasons.includes("duel-win"), false, "off: no duel fragment");
  // On: the duel is settled from the meeting's own numbers, and the series is the ledger's.
  assert.ok(mOn.duel && ["pts", "gs", "expectation"].includes(mOn.duel.kind));
  if (mOn.duel.kind === "pts") assert.equal(mOn.duel.won, mOn.you.pts > mOn.rival.pts);
  if (mOn.duel.kind === "gs") assert.equal(mOn.duel.won, mOn.you.gs > mOn.rival.gs);
  if (mOn.duel.kind === "expectation") assert.equal(mOn.duel.won, mOn.you.gs > mOn.duel.expected);
  const rivalOn = rivalryLedger(on.reborn).rivals.find((r) => r.bref === found.target.bref);
  assert.deepEqual(mOn.season, seasonHeadToHead(rivalOn, on.report.year));
  if (mOn.duel.won) {
    assert.ok(on.report.fragments.reasons.includes("duel-win"), "a duel won pays a fragment");
    assert.ok(on.report.fragments.reasons.length <= 2, "still at most 2 a game");
  }
  if (mOn.season.wins > 0 && mOn.season.wins === mOn.season.losses) {
    assert.ok(on.reborn.timeline.events.some((e) => e.kind === "series-tied" && e.bref === found.target.bref), "a tied series is on the timeline");
  }
  const stripped = strip(on.reborn, on.report);
  const offState = structuredClone(off.reborn);
  delete offState.playtest; // (see strip: the ledger records the switch itself)
  assert.deepEqual(stripped.reborn, offState, "on settles the duel and nothing else");
  assert.deepEqual(stripped.report, off.report, "the reports match apart from the duel lines");
});
