// Reborn retirement R1/R2: the choice freezes one record, the account keeps it after a new career, nothing is invented and nothing repeats.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { rolloverSeason } from "../js/reborn/contract.js";
import { buildPlayerCard } from "../js/reborn/identity.js";
import { careerTotals } from "../js/reborn/milestones.js";
import { overall } from "../js/data/players.js";
import { validateReborn } from "../js/data/saveRoot.js";
import { legacyOf } from "../js/career/careerRelationships.js";
import { isRetired, legendsOf, mirrorRetirementToAccount, retireCareer, seasonLines, teamsByYear } from "../js/reborn/retirement.js";
import { retirementHtml } from "../js/ui/reborn/legacyView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

async function play(reborn, games) {
  const base = { ...buildSeason(reborn, ROWS), league: false };
  let cur = reborn;
  for (let g = 0; g < games; g += 1) cur = (await playGame(cur, { ...base, index: g }, ROWS, {})).reborn;
  return cur;
}

/** A sandbox custom hero, 1996 start: 3 games of the 1997 season (1996-97), the rollover, 2 games of 1998. */
async function twoSeasonCareer() {
  const spec = { ...newSpec({ origin: "sandbox", archetype: "playmaker" }), name: "Wang Cai" };
  let reborn = createRebornFromChoice({ seed: "retire-test", rows: ROWS, choice: { startYear: 1996, destiny: "custom", spec, look: { skin: "warm" } } });
  reborn = await play(reborn, 3);
  reborn = rolloverSeason(reborn, { players: ROWS }).reborn;   // his first season is 1997 (the 1996-97 season)
  return play(reborn, 2);
}

const CAREER = await twoSeasonCareer();

test("the rollover leaves the closing season's real card snapshot; retiring freezes a record computed from the run", () => {
  assert.ok(CAREER.player.seasonSnapshots[1997], "the 1997 rollover wrote its snapshot");
  const retired = retireCareer(CAREER, { players: ROWS, year: 1998 });
  const r = retired.retired;
  const card = buildPlayerCard(CAREER.identity, ROWS, { growth: CAREER.player.growth, season: 1998 });
  assert.equal(r.ovr.retire, overall(card));
  assert.deepEqual(Object.keys(r.cards.retire.ratings).length, 14);
  assert.equal(r.ovr.peak, Math.max(r.ovr.retire, CAREER.player.seasonSnapshots[1997].ovr));
  assert.deepEqual(r.ovr.unknownSeasons, [], "every season has a snapshot");
  assert.deepEqual(r.seasons.map((s) => s.year), [1997, 1998]);
  assert.equal(r.totals.pts, careerTotals(CAREER).pts);
  assert.equal(r.seasons.reduce((s, x) => s + x.pts, 0), r.totals.pts, "season lines add up to the career");
  assert.equal(r.seasons[0].team, CAREER.identity.team);
  assert.equal(r.sandbox, true, "a sandbox career keeps its mark");
  assert.equal(r.competitive, false, "a memorial card is collection-only");
  assert.equal(r.look.skin, "warm");
  assert.equal(r.identity.custom, true);
  assert.ok(r.unknown.includes("awards"), "Reborn keeps no individual awards: unknown, not none");
  assert.equal(retired.timeline.events.at(-1).event, "retired");
  assert.ok(isRetired(retired) && !isRetired(CAREER));
  assert.doesNotThrow(() => validateReborn(retired), "a retired run is still a valid save");
});

test("retirement is idempotent and the account copy is added once", () => {
  const retired = retireCareer(CAREER, { players: ROWS, year: 1998 });
  assert.equal(retireCareer(retired, { players: ROWS, year: 1999 }), retired, "a second retire (reload, double click) changes nothing");
  const account = {};
  assert.equal(mirrorRetirementToAccount(account, retired), 1);
  assert.equal(mirrorRetirementToAccount(account, retired), 0);
  assert.equal(legendsOf(account).length, 1);
  assert.equal(legacyOf(account).filter((e) => e.id === "retire:retire-test").length, 1);
  assert.equal(mirrorRetirementToAccount(account, CAREER), 0, "an active run is never archived");
  assert.deepEqual(legendsOf({}), [], "another account sees nothing");
  // The account keeps its own copy: a new career replacing the run does not reach it.
  retired.retired.totals.pts = -1;
  assert.notEqual(legendsOf(account)[0].totals.pts, -1);
});

test("an old save without season snapshots marks those seasons unknown instead of guessing their OVR", () => {
  const old = structuredClone(CAREER);
  delete old.player.seasonSnapshots;
  const r = retireCareer(old, { players: ROWS, year: 1998 }).retired;
  assert.deepEqual(r.ovr.unknownSeasons, [1997]);
  assert.ok(r.unknown.includes("ovrBefore"));
  assert.equal(r.ovr.peakYear, 1998, "the peak is over the seasons on record only");
});

test("teams per season follow the timeline's moves", () => {
  const run = { startYear: 1996, identity: { team: "CHI", season: 1996 }, timeline: { events: [{ year: 1997, event: "season_start" }, { year: 1998, event: "season_start", team: "SEA" }] },
    player: { seasonLog: [{ year: 1996, min: 10, pts: 4 }, { year: 1998, min: 20, pts: 9, po: { round: 1 } }, { year: 1998, min: 0, pts: 0, won: true }] } };
  assert.deepEqual(teamsByYear(run), { 1996: "CHI", 1997: "CHI", 1998: "SEA" });
  const lines = seasonLines(run);
  assert.equal(lines[1].team, "SEA");
  assert.equal(lines[1].gp, 0, "a dressed DNP is not a game played");
  assert.equal(lines[1].playoffs.pts, 9, "playoff games are kept apart");
});

test("the career review shows a Finals loss: career honours are 'finalist', not 'finals'", () => {
  // The verification repro: champion 1998 + runner-up 1999 showed only the title row.
  const record = {
    id: "legacy-finalist-test",
    identity: { name: "Wang Cai", nameEn: "Wang Cai" },
    seasons: [
      { year: 1998, team: "CHI", gp: 82, pts: 1640, reb: 410, ast: 410 },
      { year: 1999, team: "CHI", gp: 82, pts: 1700, reb: 400, ast: 400 },
    ],
    seasonsPlayed: 2, retiredYear: 1999, age: 34, teams: ["CHI"],
    totals: { pts: 3340, reb: 810, ast: 810, games: 164 },
    ovr: { peak: 88, peakYear: 1998, retire: 85, unknownSeasons: [] },
    honors: [{ type: "champion", year: 1998 }, { type: "finalist", year: 1999 }],
    skills: [], milestones: [], rivals: [], mentor: null, look: null, sandbox: false,
  };
  const zh = retirementHtml({ record });
  assert.ok(zh.includes("总冠军 ×1: 1997–98"), "the title row is shown");
  assert.ok(zh.includes("总决赛落败 ×1: 1998–99"), "the Finals-loss row is shown");
  const en = retirementHtml({ record, lang: "en" });
  assert.ok(en.includes("Finals loss ×1: 1998–99"), "the Finals-loss row is shown in English too");
});

test("no competitive mode reads the retired heroes: only the retirement module touches the store", () => {
  const files = [];
  const walk = (dir) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".js") && statSync(p).size < 1e6) files.push(p); } };   // the multi-MB generated data tables hold no code
  walk(new URL("../js", import.meta.url).pathname);
  const readers = files.filter((f) => readFileSync(f, "utf8").includes("rebornLegends")).map((f) => f.split("/js/")[1]);
  assert.deepEqual(readers, ["reborn/retirement.js"]);
});
