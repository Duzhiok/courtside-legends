// B212 slice 2: Reborn's game report says what the hero's team actually ran tonight (pace, offence, doubles), from the engine's own count.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { GameSim } from "../js/engine/sim.js";
import { styleOf, sharesOf } from "../js/engine/tally.js";
import { describeTeamStyle } from "../js/ui/reborn/teamStyleView.js";
import { rebornReportHtml } from "../js/ui/reborn/rebornView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const strip = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** Play real Reborn games, keeping the GameSim each one used so the report can be checked against the engine's own tally. */
async function playGames(count) {
  const start = createRebornFromChoice({ seed: "team-style", rows: ROWS, choice: { startYear: 1996, destiny: "custom", spec: { ...newSpec({ origin: "rookie", archetype: "scorer" }), name: "Wang Cai" }, look: { skin: "warm" } } });
  const base = { ...buildSeason(start, ROWS), league: false };
  const real = GameSim.prototype._resolvePossession;
  let seen = null;
  GameSim.prototype._resolvePossession = function patched(...a) { seen = this; return real.apply(this, a); };
  const games = [];
  try {
    let reborn = start;
    for (let g = 0; g < count; g += 1) {
      const out = await playGame(reborn, { ...base, index: g }, ROWS, {});
      reborn = out.reborn;
      games.push({ report: out.report, sim: seen });
    }
  } finally { GameSim.prototype._resolvePossession = real; }
  return games;
}

test("the report carries the hero's own side's count: every possession under one offence, equal to the engine's tally of his side", async () => {
  const games = await playGames(6);
  let otherSideDiffered = 0;
  for (const { report, sim } of games) {
    const mine = sim.tally[sim.youSide];
    const other = sim.tally[sim.youSide === "home" ? "away" : "home"];
    assert.deepEqual(report.team, styleOf(sim, sim.youSide), "the hero's side, not always home");
    assert.ok(report.team.poss > 60 && report.team.poss < 130, `a real game's pace: ${report.team.poss}`);
    assert.equal(Object.values(report.team.tactics).reduce((a, b) => a + b, 0), report.team.poss, "each possession counted under exactly one offence");
    assert.ok(Number.isInteger(report.team.doubles) && report.team.doubles >= 0);
    if (JSON.stringify(mine.tactics) !== JSON.stringify(other.tactics) || mine.doubles !== other.doubles) otherSideDiffered += 1;
  }
  assert.ok(otherSideDiffered >= 3, `the other side's count differs in most games, so the equality above can tell the sides apart (${otherSideDiffered}/6)`);
});

test("styleOf picks the side asked for, and sharesOf ranks the offences by use", () => {
  const sim = { tally: { home: { poss: 90, tactics: { a: 90 }, doubles: 1 }, away: { poss: 91, tactics: { b: 60, c: 31 }, doubles: 7 } } };
  assert.deepEqual(styleOf(sim, "away"), { poss: 91, tactics: { b: 60, c: 31 }, doubles: 7 });
  assert.deepEqual(styleOf(sim), { poss: 90, tactics: { a: 90 }, doubles: 1 }, "home by default");
  assert.notEqual(styleOf(sim, "away").tactics, sim.tally.away.tactics, "a copy: a report must not alias the live counter");
  assert.deepEqual(sharesOf({ b: 60, c: 30 }).map((t) => [t.id, Math.round(t.share * 100)]), [["b", 67], ["c", 33]]);
  assert.deepEqual(sharesOf({}), []);
  assert.deepEqual(sharesOf(undefined), []);
});

test("the line reads in both languages as one game's figures, leaves out a tactic under 15%, and says nothing about doubles when there were almost none", () => {
  const team = { poss: 98, tactics: { grind: 70, motion: 20, balanced: 8 }, doubles: 9 };
  const zh = strip(describeTeamStyle(team, "zh")[0]);
  assert.match(zh, /^球队今晚的打法：节奏 98 回合 · 主要进攻：.+ 71%、.+ 20% · 包夹 9 次$/);
  assert.doesNotMatch(zh, /8%|回合\/场|次\/场/, "one game, not a per-game average; a 8% tactic is not a habit");
  assert.match(strip(describeTeamStyle(team, "en")[0]), /^How the team played: pace 98 possessions · main offence: .+ 71%, .+ 20% · 9 doubles$/);
  assert.doesNotMatch(strip(describeTeamStyle({ ...team, doubles: 0 }, "zh")[0]), /包夹/);
});

test("a report saved before it was counted, or with no possessions, shows no line instead of an invented one", () => {
  for (const team of [undefined, null, {}, { poss: 0, tactics: {}, doubles: 0 }]) assert.deepEqual(describeTeamStyle(team, "zh"), []);
});

test("the Reborn report shows it from a real game, and not at all on an old report", async () => {
  const [{ report }] = await playGames(1);
  const html = rebornReportHtml({ report, lang: "zh" });
  assert.match(html, /data-testid="team-style"/);
  assert.match(strip(html), new RegExp(`球队今晚的打法：节奏 ${report.team.poss} 回合`));
  const old = { ...report };
  delete old.team;
  assert.doesNotMatch(rebornReportHtml({ report: old, lang: "zh" }), /team-style/);
  assert.match(strip(rebornReportHtml({ report, lang: "en" })), new RegExp(`How the team played: pace ${report.team.poss} possessions`));
});
