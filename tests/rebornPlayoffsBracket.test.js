// Reborn playoffs on the shared bracket views (js/ui/bracketTree.js): the state in, the tree and "my road" out, nothing invented.
import test from "node:test";
import assert from "node:assert/strict";
import { advanceLeague, leagueStandings } from "../js/reborn/league.js";
import { involves, nextUserGame, recordGame, settleOtherSeries, startPlayoffs } from "../js/reborn/playoffs.js";
import { playoffsBracketData, playoffsPanelHtml } from "../js/ui/reborn/playoffsView.js";
import { ROWS, coin, fakeUserLog, playRun, poSim, run, userAlways } from "./helpers/rebornLeagueFixtures.js";

const YEAR = 2009;
function fresh(seed) {
  const state = run(seed, YEAR);
  fakeUserLog(state, YEAR, userAlways(state, true));
  advanceLeague(state, ROWS, { year: YEAR, simulate: coin });
  const po = startPlayoffs(leagueStandings(state, YEAR), { year: YEAR, userId: state.player.teamId });
  return { state, po };
}
/** The player's club wins the series it is in (round 1 by default), the rest of the bracket follows. */
function winSeriesOf(po, round) {
  while (nextUserGame(po)?.round === round) {
    const n = nextUserGame(po), uh = n.homeId === po.userId;
    recordGame(po, n.seriesId, { n: n.n, homeId: n.homeId, awayId: n.awayId, homeScore: uh ? 100 : 90, awayScore: uh ? 90 : 100, user: true });
    settleOtherSeries(po, poSim);
  }
}
const stepsOf = (d) => d.steps.map((s) => s.state);

test("a fresh run: 8-4-2-1 series over four rounds, exactly one of them is yours and next, and the road is next + three to qualify for", () => {
  const { po } = fresh("pb-fresh");
  const d = playoffsBracketData(po);
  assert.deepEqual(d.rounds.map((r) => r.games.length), [8, 4, 2, 1]);
  assert.deepEqual(d.rounds.map((r) => r.name), ["首轮", "分区半决赛", "分区决赛", "总决赛"]);
  const all = d.rounds.flatMap((r) => r.games);
  assert.equal(all.length, po.series.length);
  assert.equal(all.filter((g) => g.yours).length, 1);
  assert.equal(all.filter((g) => g.next).length, 1);
  assert.equal(all.find((g) => g.next).id, nextUserGame(po).seriesId);
  assert.deepEqual(stepsOf(d), ["next", "todo", "todo", "todo"]);
  assert.equal(new Set(d.rounds[0].games.flatMap((g) => [g.a, g.b])).size, 16, "sixteen different clubs in round one");
  assert.ok(all.every((g) => g.score === null || /^\d+-\d+$/.test(g.score)));
});

test("the bracket is the state: a series with both clubs set shows exactly them, its winner and its score; one that has not started has no score", () => {
  const { po } = fresh("pb-state");
  settleOtherSeries(po, poSim);
  for (const g of playoffsBracketData(po).rounds.flatMap((r) => r.games)) {
    const s = po.series.find((x) => x.id === g.id);
    assert.equal(g.winner, s.winner || null);
    assert.equal(g.score, s.winsHigh + s.winsLow > 0 ? `${s.winsHigh}-${s.winsLow}` : null);
    if (s.high && s.low) assert.deepEqual([g.a, g.b], [s.high, s.low]);
  }
});

test("a club that has advanced shows as 'CHI vs TBD' before its opponent is known - only ever the real winners of the feeder series", () => {
  const { po } = fresh("pb-tbd");
  settleOtherSeries(po, poSim);
  const d = playoffsBracketData(po);
  const half = d.rounds.slice(1).flatMap((r) => r.games).filter((g) => (g.a === null) !== (g.b === null));
  assert.ok(half.length > 0, "after the other series are played at least one later series has exactly one club known");
  for (const g of half) {
    const s = po.series.find((x) => x.id === g.id);
    assert.ok(!s.high && !s.low, "the engine has not set the series up yet: this is derived");
    const winners = s.feeds.map((f) => po.series.find((x) => x.id === f).winner).filter(Boolean);
    assert.equal(winners.length, 1, "exactly one feeder is decided");
    assert.equal(g.a ?? g.b, winners[0], "and the club shown is that feeder's winner");
  }
  const none = d.rounds.slice(1).flatMap((r) => r.games).filter((g) => !g.a && !g.b);
  assert.ok(none.every((g) => g.feeds.every((f) => !po.series.find((x) => x.id === f).winner)), "TBD vs TBD only where no feeder is decided");
});

test("the joins and the conferences are the engine's: feeds are the real feeder ids, groups are the real conference, the Finals has none", () => {
  const { po } = fresh("pb-feeds");
  const d = playoffsBracketData(po);
  for (const g of d.rounds.flatMap((r) => r.games)) {
    const s = po.series.find((x) => x.id === g.id);
    assert.deepEqual(g.feeds, s.feeds);
    assert.equal(g.group, s.conf === "east" ? "东部" : s.conf === "west" ? "西部" : "");
  }
  assert.equal(d.rounds[3].games[0].group, "");
  assert.deepEqual(d.rounds[3].games[0].feeds, ["CF-E", "CF-W"]);
  assert.equal(playoffsBracketData(po, "en").rounds[0].games[0].group, "East");
});

test("one game in: the running series score shows on my series and nowhere else is invented", () => {
  const { po } = fresh("pb-running");
  const n = nextUserGame(po), uh = n.homeId === po.userId;
  recordGame(po, n.seriesId, { n: n.n, homeId: n.homeId, awayId: n.awayId, homeScore: uh ? 100 : 90, awayScore: uh ? 90 : 100, user: true });
  const mine = playoffsBracketData(po).rounds[0].games.find((g) => g.yours);
  const s = po.series.find((x) => x.id === mine.id);
  assert.equal(mine.score, `${s.winsHigh}-${s.winsLow}`);
  assert.ok(mine.next && mine.winner === null, "still my series, still undecided");
  assert.deepEqual(stepsOf(playoffsBracketData(po)), ["next", "todo", "todo", "todo"]);
});

test("round one won: the road is won, next, then two still to qualify for; the won step carries my series score", () => {
  const { po } = fresh("pb-won1");
  winSeriesOf(po, 1);
  const d = playoffsBracketData(po);
  assert.deepEqual(stepsOf(d), ["won", "next", "todo", "todo"]);
  assert.match(d.steps[0].score, /^\d+-\d+$/);
  const [w, l] = d.steps[0].score.split("-").map(Number);
  assert.ok(w > l, "a won series has more wins than losses");
  assert.equal(d.rounds[1].games.filter((g) => g.next).length, 1, "round two is now where the next game is");
});

for (const lostIn of [1, 2, 3, 4]) {
  test(`out in round ${lostIn}: the road stops at the loss (no steps to qualify for), the club that beat me is marked winner`, () => {
    const { po } = fresh(`pb-out-${lostIn}`);
    playRun(po, lostIn - 1);
    assert.equal(po.status, "eliminated");
    const d = playoffsBracketData(po);
    assert.deepEqual(stepsOf(d), [...Array(lostIn - 1).fill("won"), "lost"]);
    const mine = d.rounds[lostIn - 1].games.find((g) => g.yours);
    assert.ok(mine.winner && mine.winner !== po.userId && !mine.next);
    assert.equal(d.rounds.flatMap((r) => r.games).filter((g) => g.next).length, 0);
  });
}

test("champion: four won steps, no next, and I am the winner of the Finals", () => {
  const { po } = fresh("pb-champ");
  playRun(po, 4);
  assert.equal(po.status, "champion");
  const d = playoffsBracketData(po);
  assert.deepEqual(stepsOf(d), ["won", "won", "won", "won"]);
  assert.equal(d.rounds[3].games[0].winner, po.userId);
  assert.equal(d.rounds.flatMap((r) => r.games).filter((g) => g.next).length, 0);
});

test("the panel draws the shared views in every state, in both languages, with the real round names", () => {
  for (const lang of ["zh", "en"]) {
    const act = fresh("pb-panel-a"), out = fresh("pb-panel-o"), champ = fresh("pb-panel-c");
    playRun(out.po, 1);
    playRun(champ.po, 4);
    for (const [label, { state, po }] of [["active", act], ["eliminated", out], ["champion", champ]]) {
      const html = playoffsPanelHtml({ reborn: { ...state, playoffs: po, honors: [] }, year: YEAR, lang });
      assert.equal((html.match(/class="bt-round"/g) || []).length, 4, `${label}: four columns`);
      assert.ok(html.includes("bt-path"), `${label}: my road`);
      assert.ok(!html.includes("reborn-bracket"), `${label}: the old flat list is gone`);
      if (lang === "en") assert.ok(!/[一-鿿]/.test(html), `${label}: no Chinese in the English panel`);
    }
    const act2 = playoffsPanelHtml({ reborn: { ...act.state, playoffs: act.po, honors: [] }, year: YEAR, lang });
    assert.equal((act2.match(/aria-current="step"/g) || []).length, 2, "one next step in the road and one next game in the tree");
    assert.ok(act2.includes(lang === "en" ? "First round" : "首轮"));
  }
});

test("involves() and the tree agree on which series are mine", () => {
  const { po } = fresh("pb-involves");
  winSeriesOf(po, 1);
  const mineIds = po.series.filter((s) => s.high && involves(s, po.userId)).map((s) => s.id).sort();
  const treeIds = playoffsBracketData(po).rounds.flatMap((r) => r.games).filter((g) => g.yours).map((g) => g.id).sort();
  assert.deepEqual(treeIds, mineIds);
});
