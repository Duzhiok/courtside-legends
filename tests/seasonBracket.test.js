// My Team playoffs on the shared bracket views. Hand-built states and finished series only: no GameSim runs here, so a
// recalibration cannot move these. The engine only records what a round was (po.history); nothing about how it is decided changed.
import test from "node:test";
import assert from "node:assert/strict";
import { setLang } from "../js/i18n.js";
import { advancePlayoffs } from "../js/engine/season.js";
import { seasonBracketData } from "../js/ui/seasonBracket.js";
import { playoffsHtml } from "../js/ui/seasonPlayoffsView.js";
import { bracketPaths } from "../js/ui/bracketLinks.js";

setLang("zh");

const SEED_ORDER = [[0, 7], [3, 4], [1, 6], [2, 5]]; // 1v8, 4v5, 2v7, 3v6 - the engine's own first-round order
const club = (conf, i) => ({ id: `${conf[0].toUpperCase()}${i + 1}`, name: `${conf} ${i + 1}`, pct: 0.9 - i * 0.1 });
const done = (id, round, high, low, winsHigh, winsLow) => ({ id, round, high, low, winsHigh, winsLow, done: true, winnerId: winsHigh > winsLow ? high.id : low.id, games: [] });

/** Both conferences' first rounds, all decided with the better seed winning (the user, E1, 4-1 in the East). */
function afterRoundOne(over = {}) {
  const block = (conf) => ({
    round: 1,
    finalist: null,
    series: SEED_ORDER.map(([h, l], i) => done(`r1-${i}`, 1, club(conf, h), club(conf, l), 4, conf === "east" && i === 0 ? 1 : 2)),
  });
  const teams = {};
  for (const conf of ["east", "west"]) for (let i = 0; i < 8; i++) teams[club(conf, i).id] = { name: club(conf, i).name };
  const st = { phase: "playoffs", year: 2024, userTeamId: "E1", teams, standings: {}, playerSeason: {}, playoffs: { east: block("east"), west: block("west"), finals: null, championId: null }, ...over };
  advancePlayoffs(st); // both conferences move to the semifinals; every series was already done, so nothing is simulated
  return st;
}

test("advancing a round keeps the finished one in po.history (conference tagged, a copy) and changes nothing else", () => {
  const st = afterRoundOne();
  const po = st.playoffs;
  assert.equal(po.history.length, 8);
  assert.deepEqual(po.history.map((h) => h.conf).sort(), [...Array(4).fill("east"), ...Array(4).fill("west")]);
  assert.ok(po.history.every((h) => h.round === 1 && h.done && h.winnerId));
  assert.equal(po.east.round, 2);
  assert.deepEqual(po.east.series.map((s) => s.id), ["sf-0", "sf-1"]);
  po.east.series[0].winsHigh = 3;
  assert.ok(po.history.every((h) => h.round === 1), "later changes to the live round do not touch the record");
});

test("the bracket has all four rounds as 4-2-1 per conference and the Finals, unique ids, the conferences as groups", () => {
  const st = afterRoundOne();
  const { rounds } = seasonBracketData(st, "zh");
  assert.deepEqual(rounds.map((r) => r.games.length), [8, 4, 2, 1]);
  assert.deepEqual(rounds.map((r) => r.name), ["首轮", "分区半决赛", "分区决赛", "总决赛"]);
  const ids = rounds.flatMap((r) => r.games.map((g) => g.id));
  assert.equal(new Set(ids).size, ids.length, "east and west both have r1-0: they must not collide");
  assert.deepEqual([...new Set(rounds[0].games.map((g) => g.group))], ["东部", "西部"]);
  assert.equal(rounds[3].games[0].group, "");
  assert.equal(seasonBracketData(st, "en").rounds[0].games[0].group, "East");
});

test("finished rounds show their real result; the joins are the series whose winners really meet - not a guess from position", () => {
  const st = afterRoundOne();
  const { rounds } = seasonBracketData(st, "zh");
  const r1 = Object.fromEntries(rounds[0].games.map((g) => [g.id, g]));
  assert.equal(r1["east:r1-0"].score, "4-1");
  assert.equal(r1["east:r1-0"].winner, "E1");
  const r2 = Object.fromEntries(rounds[1].games.map((g) => [g.id, g]));
  // re-seeded by record: E1 vs E4 and E2 vs E3 - fed by r1-0 + r1-1 and r1-2 + r1-3, because those are where those winners came from
  assert.deepEqual(r2["east:sf-0"].feeds.sort(), ["east:r1-0", "east:r1-1"]);
  assert.deepEqual(r2["east:sf-1"].feeds.sort(), ["east:r1-2", "east:r1-3"]);
  assert.deepEqual(rounds[2].games[0].feeds ?? rounds[2].games.find((g) => g.id === "east:cf").feeds, ["east:sf-0", "east:sf-1"]);
  assert.deepEqual(rounds[3].games[0].feeds, ["east:cf", "west:cf"]);
  assert.equal(r1["east:r1-0"].feeds, undefined, "the first round is fed by nothing");
});

test("not yet played slots are empty (TBD vs TBD), and the next flag is only the user's open series", () => {
  const st = afterRoundOne();
  const { rounds } = seasonBracketData(st, "zh");
  const cf = rounds[2].games.find((g) => g.id === "east:cf");
  assert.deepEqual([cf.a, cf.b, cf.winner, cf.score], [null, null, null, null]);
  const next = rounds.flatMap((r) => r.games).filter((g) => g.next);
  assert.deepEqual(next.map((g) => g.id), ["east:sf-0"]);
  assert.ok(next[0].yours);
});

test("my road: the won first round with its score, the open semifinal, then what is still to qualify for", () => {
  const { steps } = seasonBracketData(afterRoundOne(), "zh");
  assert.deepEqual(steps, [
    { name: "首轮", state: "won", score: "4-1" },
    { name: "分区半决赛", state: "next", score: "0-0" },
    { name: "分区决赛", state: "todo" },
    { name: "总决赛", state: "todo" },
  ]);
});

test("a lost series ends the road; a club that never made it has no road", () => {
  const st = afterRoundOne({ userTeamId: "E4" });
  st.playoffs.east.series[0].done = true;
  st.playoffs.east.series[0].winnerId = "E1";
  st.playoffs.east.series[0].winsHigh = 4;
  const { steps } = seasonBracketData(st, "zh");
  assert.deepEqual(steps.map((s) => s.state), ["won", "lost"]);
  assert.deepEqual(seasonBracketData({ ...st, userTeamId: "nobody" }, "zh").steps, []);
});

test("a save from before po.history starts the tree at the round it was in: no empty first-round column pretending nothing happened", () => {
  const st = afterRoundOne();
  delete st.playoffs.history;
  const { rounds, steps } = seasonBracketData(st, "zh");
  assert.deepEqual(rounds.map((r) => r.name), ["分区半决赛", "分区决赛", "总决赛"]);
  assert.deepEqual(steps.map((s) => s.name), ["分区半决赛", "分区决赛", "总决赛"]);
});

test("a bye shows no invented 4-0", () => {
  const st = afterRoundOne();
  const bye = { id: "__bye_e_0", name: "轮空", bye: true, pct: -1 };
  st.playoffs.history[0] = { ...st.playoffs.history[0], low: bye, winsHigh: 4, winsLow: 0 };
  const g = seasonBracketData(st, "zh").rounds[0].games.find((x) => x.id === "east:r1-0");
  assert.equal(g.score, null);
});

test("the tab leads with the next game, then the road; the full bracket is folded away until the season is over", () => {
  const st = afterRoundOne();
  st.playoffs.east.series[0].winsHigh = 1; // E1 leads the semifinal 1-0 and is home for game 2
  const html = playoffsHtml(st);
  const at = (s) => html.indexOf(s);
  assert.ok(at("你的下一场比赛") > -1 && at("第 2 场 · 主场") > -1, html.slice(0, 200));
  assert.ok(at("你的下一场比赛") < at("id=\"btn-season-night-po\"") && at("id=\"btn-season-night-po\"") < at("我的晋级之路") && at("我的晋级之路") < at("完整联盟对阵"));
  assert.match(html, /<details class="season-bracket">/, "closed while the playoffs are on");
  assert.ok(at("各系列逐场比分") > at("完整联盟对阵"), "the game-by-game lists are still there, folded below");
  const over = { ...st, phase: "done", playoffs: { ...st.playoffs, championId: "E1", finals: { id: "finals", round: 4, high: club("east", 0), low: club("west", 0), winsHigh: 4, winsLow: 2, done: true, winnerId: "E1", games: [] } } };
  assert.match(playoffsHtml(over), /<details class="season-bracket" open>/);
  assert.match(playoffsHtml(over), /你们是总冠军/);
});

test("in English the new parts name clubs in English (the head and the bracket labels)", () => {
  setLang("en");
  try {
    const st = afterRoundOne();
    const sf = st.playoffs.east.series[0]; // E1 (me) vs E4: the semifinal that is live, so its names are what the page shows
    sf.low = { ...sf.low, name: "尼克斯" };
    const html = playoffsHtml(st);
    assert.match(html, /Your next game/);
    assert.match(html, /vs Knicks/, "the opponent in the head");
    const tree = html.slice(html.indexOf('class="season-bracket"'), html.indexOf("season-series-detail"));
    assert.match(tree, /Knicks/);
    assert.doesNotMatch(tree, /尼克斯/, "the bracket labels");
  } finally { setLang("zh"); }
});

test("only a tree with joins gets the wide column gap: a tree with ids but no feeds (the Legends Cup) is unchanged", async () => {
  const { bracketTreeHtml } = await import("../js/ui/bracketTree.js");
  const plain = bracketTreeHtml({ rounds: [{ name: "R", games: [{ id: "x", a: "A", b: "B", winner: "A", score: "4-1" }] }] });
  const linked = bracketTreeHtml({ rounds: [{ name: "R", games: [{ id: "x", feeds: ["y", "z"], a: "A", b: "B", winner: "A", score: "4-1" }] }] });
  assert.match(plain, /<div class="bt" role="group"/);
  assert.match(linked, /<div class="bt bt-linked" role="group"/);
  assert.match(plain, /data-id="x"/);
  assert.doesNotMatch(plain, /data-feeds/);
});

test("bracketPaths: one elbow per feeder, from its right edge to the target's left edge; the road lights up only where both ends are mine", () => {
  const items = [
    { id: "a", feeds: [], left: 0, right: 100, mid: 20, yours: true },
    { id: "b", feeds: [], left: 0, right: 100, mid: 80, yours: false },
    { id: "t", feeds: ["a", "b", "ghost"], left: 140, right: 240, mid: 50, yours: true },
  ];
  const paths = bracketPaths(items);
  assert.equal(paths.length, 2, "a feeder that is not on the page is skipped");
  assert.deepEqual(paths.map((p) => p.d), ["M100 20H114V50H140", "M100 80H114V50H140"]);
  assert.deepEqual(paths.map((p) => p.mine), [true, false]);
});

test("bracketPaths: two joins whose feeders interleave do not share a vertical line (a re-seeded round)", () => {
  const f = (id, mid) => ({ id, feeds: [], left: 0, right: 100, mid, yours: false });
  const items = [f("a", 20), f("b", 60), f("c", 100), f("d", 140),
    { id: "t0", feeds: ["a", "c"], left: 140, right: 240, mid: 60, yours: false },
    { id: "t1", feeds: ["b", "d"], left: 140, right: 240, mid: 100, yours: false }];
  const bus = (p) => Number(p.d.match(/H(\d+)V/)[1]);
  const paths = bracketPaths(items);
  const xs = (ids) => paths.filter((_, i) => ids.includes(i)).map(bus);
  assert.equal(new Set(xs([0, 1])).size, 1, "both feeders of one target meet on one line");
  assert.equal(new Set(xs([2, 3])).size, 1);
  assert.notEqual(xs([0])[0], xs([2])[0], "the two targets use different lines");
  assert.ok(paths.every((p) => bus(p) > 100 && bus(p) < 140), "and both stay inside the gap");
});
