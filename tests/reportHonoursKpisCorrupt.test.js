// B438: corrupt-input review of js/ui/myTeamReportView.js +
// js/ui/myTeamHonoursView.js + js/ui/timeTravel/kpis.js. Valid input stays
// byte-identical; corrupt input falls back to each module's existing
// empty/default shape and never fabricates a record, a count, or a meter.
import test from "node:test";
import assert from "node:assert/strict";
import { objectivesHtml, reportHtml } from "../js/ui/myTeamReportView.js";
import { honoursHtml } from "../js/ui/myTeamHonoursView.js";
import { kpiStripHtml } from "../js/ui/timeTravel/kpis.js";

const throwing = (key, rest = {}) => Object.defineProperty({ ...rest }, key, { enumerable: true, get() { throw new Error("boom"); } });
const trapArray = () => new Proxy([], { get() { throw new Error("trap"); } });
const five = ["PG", "SG", "SF", "PF", "C"].map((pos, i) => ({ id: `p${i}`, bref: "", name: `Star${i}`, pos, ovr: 90 + i, season: "2025", team: "LAL" }));
const champion = { seasonId: "s1", variant: "quick", w: 18, l: 2, champion: true, finish: "champion", finishedAt: Date.UTC(2026, 0, 15), lineup: five };

test("anchor: valid report, honours, and KPI input behave exactly as before", () => {
  const html = reportHtml({
    report: {
      finish: "champion", w: 60, l: 22, rank: 1, teams: 30,
      players: [{ name: "Ace", pos: "G", gp: 82, mpg: 34.5, ppg: 25.1, rpg: 6, apg: 7 }],
      star: { name: "Ace", ppg: 25.1, rpg: 6, apg: 7 },
      mvp: { name: "Ace", mine: true },
      objectives: [{ id: "title", status: "done" }],
    },
    gold: { total: 278, parts: { games: 88, completion: 40, playoffs: 30, champion: 120 } },
    lang: "en",
  });
  assert.match(html, /Champions/);
  assert.match(html, /60W 22L/);
  assert.match(html, /Rank 1\/30/);
  assert.match(html, /\+¤278/);
  assert.match(html, /<td>82<\/td>/);
  assert.match(html, /25\.1 PTS/);
  assert.match(objectivesHtml([{ id: "title", status: "done" }], "en"), /is-done/);
  const honours = honoursHtml({ seasons: [champion], playoffs: 1, finals: 1, played: 1 }, "en");
  assert.match(honours, /Star0/);
  assert.match(honours, /OVR 94/);
  assert.match(honours, /1 playoff runs · 1 Finals · 1 seasons played/);
  const kpis = kpiStripHtml({ trust: 72, pressure: 40, divergence: 20, knowledge: 3, cash: 1234.6 }, "en");
  assert.match(kpis, /data-kpi="trust" data-tone="good"/);
  assert.match(kpis, /<strong>72<\/strong><span class="tt-kpi-word">Secure<\/span>/);
  assert.match(kpis, /aria-valuenow="72"/);
  assert.match(kpis, /<strong>¤1235<\/strong>/);
  assert.equal((kpis.match(/<i class="on"><\/i>/g) || []).length, 3);
  assert.doesNotMatch(kpiStripHtml({ trust: 10 }, "en"), /data-kpi="cash"/, "absent cash still omits the tile");
});

test("myTeamReportView: objectives and players scans are bounded and trap-safe", () => {
  const many = Array.from({ length: 5000 }, () => ({ id: "title", status: "done" }));
  const chips = objectivesHtml(many, "en");
  assert.ok((chips.match(/mtg-chip/g) || []).length <= 100, "objective chips capped");
  assert.equal(objectivesHtml(trapArray()), "");
  const players = Array.from({ length: 5000 }, () => ({ name: "P", pos: "PG", gp: 1, mpg: 1, ppg: 1, rpg: 1, apg: 1 }));
  const html = reportHtml({ report: { finish: "pending", w: 1, l: 1, players } });
  assert.equal((html.match(/mtr-name/g) || []).length, 8, "player rows still capped at 8");
  assert.doesNotThrow(() => reportHtml({ report: { finish: "pending", players: trapArray() } }));
  assert.doesNotMatch(reportHtml({ report: { finish: "pending", players: trapArray() } }), /mtr-table/);
});

test("myTeamReportView: counts are non-negative integers, rank must fit the league", () => {
  const html = reportHtml({
    report: { finish: "champion", w: -3.5, l: 2.5, rank: 1.5, teams: 2.5 },
    gold: { total: -50, parts: { games: -1, completion: 1.5 } },
    lang: "en",
  });
  assert.match(html, /0W 2L/);
  assert.match(html, /Rank 1\/2/, "fractional rank/teams floor like other counts");
  assert.doesNotMatch(html, /Season gold/);
  const over = reportHtml({ report: { finish: "pending", w: 1, l: 1, rank: 99, teams: 30 }, lang: "en" });
  assert.doesNotMatch(over, /Rank 99\/30/);
  const neg = reportHtml({
    report: { finish: "pending", players: [{ name: "P", pos: "PG", gp: -2.5, mpg: -1, ppg: -5, rpg: 2, apg: 3 }] },
    lang: "en",
  });
  assert.doesNotMatch(neg, /-\d/, "negative player stats read as 0");
  const asArray = [];
  asArray.report = { finish: "champion", w: 60, l: 22 };
  assert.equal(reportHtml(asArray), "", "an array is not a params record");
});

test("myTeamHonoursView: seasons scan is bounded, trap-safe, and needs a record state", () => {
  const many = Array.from({ length: 5000 }, () => ({ variant: "quick", w: 1, l: 2 }));
  const html = honoursHtml({ seasons: many, playoffs: 0, finals: 0, played: 5000 }, "en");
  assert.ok((html.match(/mtc-season"/g) || []).length <= 1000, "season rows capped");
  assert.match(honoursHtml({ seasons: trapArray() }, "en"), /No season records yet/);
  const asArray = [];
  asArray.seasons = [champion];
  asArray.played = 1;
  assert.match(honoursHtml(asArray, "en"), /No season records yet/, "an array is not a state record");
});

test("kpis: non-record model and throwing getters fall back to the zero strip", () => {
  for (const bad of [null, undefined, 42, "trust", [72], true]) {
    const html = kpiStripHtml(bad, "en");
    assert.match(html, /<strong>0<\/strong><span class="tt-kpi-word">On the brink<\/span>/, String(typeof bad));
    assert.doesNotMatch(html, /data-kpi="cash"/);
  }
  const html = kpiStripHtml(throwing("trust", { pressure: 40, cash: 10 }), "en");
  assert.match(html, /<strong>0<\/strong><span class="tt-kpi-word">On the brink<\/span>/);
  assert.match(html, /<strong>40<\/strong>/, "sibling fields still render");
  assert.match(html, /<strong>¤10<\/strong>/);
});

test("kpis: string/boolean/array/toString meters never fabricate a value or word", () => {
  const html = kpiStripHtml({
    trust: "70", pressure: true, divergence: [40], knowledge: "5", cash: "123.6",
  }, "en");
  assert.doesNotMatch(html, /Secure|Intense|Butterfly|Available/);
  assert.doesNotMatch(html, /<strong>(70|40|5|¤124)<\/strong>/);
  assert.doesNotMatch(html, /data-kpi="cash"/, "string cash omits the tile");
  const coerced = kpiStripHtml({ trust: { toString: () => "99" }, knowledge: { valueOf: () => 5 } }, "en");
  assert.doesNotMatch(coerced, /Secure|Available|<strong>99<\/strong>/);
});

test("kpis: non-finite and exotic meters read as the existing defaults, never throw", () => {
  const html = kpiStripHtml({ trust: NaN, pressure: Infinity, divergence: -Infinity, knowledge: NaN, cash: Infinity }, "en");
  assert.doesNotMatch(html, /NaN|Infinity/);
  assert.doesNotMatch(html, /data-kpi="cash"/);
  assert.match(html, /On the brink/);
  assert.match(html, /Calm/);
  assert.match(html, /Ripples/);
  assert.match(html, /Spent/);
  for (const bad of [Symbol("c"), 100n, { valueOf() { throw new Error("boom"); } }]) {
    assert.doesNotThrow(() => kpiStripHtml({ trust: bad, cash: bad }, "en"));
    assert.doesNotMatch(kpiStripHtml({ cash: bad }, "en"), /data-kpi="cash"/);
  }
});
