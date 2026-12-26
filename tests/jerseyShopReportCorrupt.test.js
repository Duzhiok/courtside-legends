import test from "node:test";
import assert from "node:assert/strict";
import { jerseySvg } from "../js/ui/collectibles/jerseySvg.js";
import { furnitureSvgFor, furnitureViewBox, roomPreviewSvg } from "../js/ui/shopFurniture.js";
import { objectivesHtml, reportHtml } from "../js/ui/myTeamReportView.js";

const throwing = (key, rest = {}) => Object.defineProperty({ ...rest }, key, { enumerable: true, get() { throw new Error("boom"); } });
const validReport = () => ({
  report: {
    finish: "champion", w: 60, l: 22, rank: 1, teams: 30,
    players: [{ name: "Ace", pos: "G", gp: 82, mpg: 34.5, ppg: 25.1, rpg: 6, apg: 7 }],
    star: { name: "Ace", ppg: 25.1, rpg: 6, apg: 7 },
    mvp: { name: "Ace", mine: true },
    objectives: [{ id: "wins", status: "done", target: 50 }],
  },
  gold: { total: 278, parts: { games: 88, completion: 40, playoffs: 30, champion: 120 } },
  lang: "en",
});

test("anchor: valid jersey/shop/report inputs are unchanged", () => {
  const svg = jerseySvg({ family: "retro_80s", colors: { primary: "#6A2C91", secondary: "#2EC4B6", trim: "#FFFFFF" }, number: "23", label: { zh: "霓虹" } }, { size: 96, label: "Neon" });
  assert.match(svg, /width="64" height="96"/);
  assert.match(svg, /aria-label="Neon"/);
  assert.match(svg, /fill="#6A2C91"/);
  assert.match(svg, /<text[^>]*>23</);
  assert.doesNotMatch(jerseySvg({ number: null }), /<text/);
  assert.ok(furnitureSvgFor("sofa").length > 0);
  assert.match(furnitureViewBox("sofa"), /^-?\d+ -?\d+ \d+ \d+$/);
  assert.ok(roomPreviewSvg(["sofa", "rug"]).length > 0);
  const html = reportHtml(validReport());
  assert.match(html, /Champions/);
  assert.match(html, /60W 22L/);
  assert.match(html, /Rank 1\/30/);
  assert.match(html, /\+¤278/);
  assert.match(html, /<td>82<\/td>/);
  assert.match(objectivesHtml([{ id: "wins", status: "done", target: 50 }], "en"), /is-done/);
});

test("jerseySvg: prototype family, corrupt size/number/label fall back, never inject or throw", () => {
  for (const family of ["constructor", "toString", "__proto__", 42, null]) {
    const svg = jerseySvg({ family, number: "7" });
    assert.doesNotMatch(svg, /NaN|function/, `family ${String(family)}`);
    assert.match(svg, /<text[^>]*>7</);
  }
  for (const size of ['96" onload="evil', "96", true, NaN, Infinity, null, { toString: () => "96" }]) {
    const svg = jerseySvg(null, { size });
    assert.match(svg, /width="64" height="96"/, `size ${String(size)}`);
    assert.doesNotMatch(svg, /onload|NaN|Infinity/);
  }
  assert.doesNotThrow(() => jerseySvg(null, null));
  assert.match(jerseySvg(null, null), /height="96"/);
  assert.match(jerseySvg(throwing("family", { number: "7" }), throwing("size", { label: "L" })), /aria-label="L"/);
  for (const number of [123, 7.5, -1, true, { toString: () => "23" }, ["23"], "123", " 7"]) {
    assert.doesNotMatch(jerseySvg({ number }), /<text/, `number ${String(number)} does not fabricate`);
  }
  assert.match(jerseySvg({ number: 7 }), /<text[^>]*>7</, "integer number still drawn");
  const labelled = jerseySvg({ label: { zh: 42 }, playerName: { toString: () => "Fake" } }, { label: 42 });
  assert.match(labelled, /aria-label=""/, "non-string labels do not coerce");
  assert.doesNotThrow(() => jerseySvg(throwing("colors", { number: "7" })));
  assert.doesNotThrow(() => jerseySvg({ colors: throwing("primary"), number: { toString() { throw new Error("boom"); } } }));
});

test("shopFurniture: non-string ids and corrupt room inputs never fabricate furniture", () => {
  for (const id of [["sofa"], { toString: () => "sofa" }, 42, null, "constructor", "__proto__"]) {
    assert.equal(furnitureSvgFor(id), "", `id ${String(id)}`);
    assert.equal(furnitureViewBox(id), "0 0 100 100", `id ${String(id)}`);
  }
  assert.doesNotThrow(() => furnitureSvgFor({ toString() { throw new Error("boom"); } }));
  assert.doesNotThrow(() => furnitureViewBox(Symbol("sofa")));
  const empty = roomPreviewSvg([]);
  assert.equal(roomPreviewSvg("sofa-rug"), empty, "string list does not fabricate owned furniture");
  assert.equal(roomPreviewSvg(null), empty);
  assert.equal(roomPreviewSvg([42, null, ["sofa"]]), empty, "non-string entries dropped");
  assert.doesNotThrow(() => roomPreviewSvg(["sofa"], throwing("items")));
  assert.doesNotThrow(() => roomPreviewSvg(["sofa"], "junk", 42));
});

test("myTeamReportView: corrupt status/finish/numbers never inject, fabricate or throw", () => {
  const evil = objectivesHtml([{ id: "wins", status: 'x" onmouseover="evil', target: 1 }]);
  assert.doesNotMatch(evil, /onmouseover|undefined/);
  assert.match(evil, /is-open/, "unknown status falls back to open");
  const proto = objectivesHtml([{ id: "wins", status: "constructor", target: 1 }]);
  assert.doesNotMatch(proto, /function|is-constructor/);
  assert.equal(objectivesHtml("abc"), "");
  assert.equal(objectivesHtml(null), "");
  assert.doesNotMatch(objectivesHtml([null, 42, "x"]), /undefined|NaN/);
  assert.doesNotThrow(() => objectivesHtml([throwing("status", { id: "wins", target: 1 })]));

  assert.equal(reportHtml(null), "");
  assert.equal(reportHtml({}), "");
  assert.equal(reportHtml({ report: "junk", gold: null }), "");
  const protoFinish = reportHtml({ report: { finish: "constructor", w: 1, l: 2, players: [] }, gold: null });
  assert.match(protoFinish, /赛季进行中/, "prototype finish falls back to pending");
  const injected = reportHtml({
    report: {
      finish: "pending", w: "<b>9", l: "2", rank: "<i>1", teams: 30,
      players: [{ name: { toString: () => "Fake" }, pos: 42, gp: "<i>1", mpg: "34", ppg: Infinity, rpg: true, apg: 7 }, null, "junk"],
      star: { name: "Ace", ppg: "<u>9", rpg: 6, apg: 7 },
      mvp: { name: "Ace", mine: "false" },
      objectives: "junk",
    },
    gold: { total: "<script>x", parts: { games: "<u>1", completion: 2, playoffs: "3", champion: true } },
  });
  assert.doesNotMatch(injected, /<script|<b>9|<i>1|<u>|Fake|你的球员/);
  assert.doesNotMatch(injected, /NaN|Infinity|undefined/);
  assert.doesNotThrow(() => reportHtml({ report: { finish: "pending", w: 1, l: 2 }, gold: null }), "missing players tolerated");
  assert.doesNotThrow(() => reportHtml(throwing("report")));
  assert.doesNotThrow(() => reportHtml({ report: throwing("players", { finish: "pending", w: 1, l: 2 }), gold: throwing("total") }));
});
