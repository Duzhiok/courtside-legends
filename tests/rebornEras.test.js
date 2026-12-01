/**
 * Reborn eras: the era table, the stable team id of a historical row (the inverse of the roster code), and a 2001 start for every kind of hero.
 * The end-to-end proof of an era (full season, playoffs, rollover) is scripts/qa/reborn-era.mjs; these are the fast guards under it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ERAS, REBORN_START_YEARS } from "../js/reborn/eras.js";
import { FRANCHISE_CODES, rosterCode, stableTeamId } from "../js/reborn/teamCodes.js";
import { rosterCode as rosterCodeViaFranchises } from "../js/reborn/franchises.js";
import { REBORN_TEAM_IDS, benchPool, identityForRow, buildPlayerCard, seasonForStartYear } from "../js/reborn/identity.js";
import { creationChoices, createRebornFromChoice, creationHtml } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { ROSTER_DATA_LAST_SEASON, rosterCards, rosterSeason } from "../js/reborn/rosters.js";
import { FOUNDING_SEASONS, leagueLayout } from "../js/reborn/franchises.js";
import { historicalSeason } from "../js/data/historicalSeasons.js";
import { generateSchedule } from "../js/engine/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

test("every era row has words in both languages, and the offered start years are exactly the table's rows", () => {
  assert.deepEqual(REBORN_START_YEARS, Object.keys(ERAS).map(Number).sort((a, b) => a - b));
  for (const [year, era] of Object.entries(ERAS)) {
    assert.ok(era.background.zh && era.background.en, `${year} background`);
    if (era.limits) assert.ok(era.limits.zh && era.limits.en, `${year} limits`);
  }
  assert.ok(ERAS[2001].limits, "2001 states its honest limits (uniform rules, no division schedule)");
});

test("stableTeamId is the exact inverse of rosterCode for every franchise in every season from 1997 on", () => {
  const ids = [...REBORN_TEAM_IDS, "CHA"];
  for (let season = 1997; season <= 2025; season += 1) {
    for (const id of ids) {
      if (id === "CHA" && season < 2005) continue;   // the expansion club does not exist before it joins
      assert.equal(stableTeamId(rosterCode(id, season), season), id, `${id} in ${season}`);
    }
  }
  assert.equal(rosterCodeViaFranchises, rosterCode, "franchises.js re-exports the same function");
  assert.ok(FRANCHISE_CODES.VAN);
});

test("the codes that changed are mapped back for the years a Reborn start can name", () => {
  assert.equal(stableTeamId("MEM", 2002), "VAN");
  assert.equal(stableTeamId("WAS", 2002), "WSB");
  assert.equal(stableTeamId("NOH", 2004), "CHH");
  assert.equal(stableTeamId("LAL", 2002), "LAL", "an unchanged club is its own id");
  assert.equal(stableTeamId("NBA", 2002), "NBA", "the stray bucket is not turned into a club");
});

test("every 2001-02 bench player belongs to a stable franchise id, in the identity and on the creation screen", () => {
  const pool = benchPool(ROWS, 2002);
  assert.ok(pool.length >= 60);
  for (const row of pool) assert.ok(REBORN_TEAM_IDS.includes(identityForRow(row, 2002).team), `${row.bref} @ ${row.team}`);
  const listed = creationChoices(ROWS, "era-seed", 2001);
  assert.equal(listed.season, 2002);
  // The screen shows the club's abbreviation of THAT season (MEM, WAS), not the stable franchise id (VAN, WSB).
  assert.ok(listed.historical.every((c) => c.team !== "VAN" && c.team !== "WSB"));
  assert.ok(listed.historical.some((c) => c.team === "MEM") && listed.historical.some((c) => c.team === "WAS"));
  assert.ok(listed.fictional.length >= 10);
});

test("a 2001 career can start as any kind of hero, and a later season falls back to the card of the season he started in", () => {
  const pool = creationChoices(ROWS, "era-seed", 2001);
  const kinds = {
    historical: { destiny: "historical", bref: pool.historical[0].bref },
    fictional: { destiny: "fictional", bref: pool.fictional[0].bref },
    custom: { destiny: "custom", spec: { ...newSpec({}), name: "Era Tester" } },
  };
  for (const [kind, choice] of Object.entries(kinds)) {
    const reborn = createRebornFromChoice({ seed: "era-seed", rows: ROWS, choice: { startYear: 2001, ...choice } });
    assert.equal(reborn.startYear, 2001);
    assert.equal(reborn.identity.season, 2002);
    assert.ok(REBORN_TEAM_IDS.includes(reborn.identity.team), kind);
    const card = buildPlayerCard(reborn.identity, ROWS, { growth: {}, season: 2002 });
    const later = buildPlayerCard(reborn.identity, ROWS, { growth: {}, season: 2045 });   // a career longer than the real one
    assert.equal(later.bref, card.bref);
  }
});

test("the creation screen offers 2001, names the era and states its limits", () => {
  const html = creationHtml({ rows: ROWS, seed: "s", startYear: 2001, lang: "en" });
  assert.ok(html.includes('data-reborn-year="2001"'));
  assert.ok(html.includes("2001–02"));
  assert.ok(html.includes("division schedule is not reproduced"));
  assert.ok(!creationHtml({ rows: ROWS, seed: "s", startYear: 1996, lang: "en" }).includes("division schedule"));
  assert.throws(() => seasonForStartYear(1985), /not offered/);   // opened only when it passes the era gate
});

test("the 31st roster code in 2016 and 2023 is the stray NBA bucket, not a club, and no hero is drawn from it", () => {
  for (const season of [2016, 2023]) {
    const codes = new Set(ROWS.filter((r) => r.season === season).map((r) => r.team));
    assert.ok(codes.has("NBA"), `${season} still has the NBA bucket (if this fails the data changed: re-audit)`);
    assert.ok(benchPool(ROWS, season).every((r) => r.team !== "NBA"));
  }
});

test("past the last season of the roster data the league is that last season, not empty teams", () => {
  const last = Math.max(...ROWS.map((r) => Number(r.season)));
  assert.equal(ROSTER_DATA_LAST_SEASON, last, "the roster data changed: update ROSTER_DATA_LAST_SEASON (reborn/rosters.js)");
  const lal = rosterCards(ROWS, "LAL", last);
  assert.ok(lal.length >= 8);
  assert.deepEqual(rosterCards(ROWS, "LAL", last + 3).map((c) => c.id), lal.map((c) => c.id));
  assert.equal(rosterCards(ROWS, "VAN", last + 1).length >= 8, true, "a moved franchise resolves through its latest code");
  assert.equal(rosterSeason(1999), 1999, "a season inside the data is untouched");
});

test("every league from 1986 to 2025 has the club count the history records, a full roster for each club, and nothing else but the NBA bucket", () => {
  const codesBySeason = new Map();
  for (const r of ROWS) {
    if (!codesBySeason.has(r.season)) codesBySeason.set(r.season, new Map());
    const m = codesBySeason.get(r.season);
    m.set(r.team, (m.get(r.team) || 0) + 1);
  }
  for (let season = 1986; season <= 2025; season += 1) {
    const layout = leagueLayout(season);
    assert.equal(layout.teamIds.length, historicalSeason(season).teamCount, `${season} club count`);
    assert.equal(new Set(layout.teamIds).size, layout.teamIds.length);
    for (const id of layout.teamIds) assert.ok(rosterCards(ROWS, id, season).length >= 8, `${season}: ${id} has no full roster`);
    const real = new Set(layout.teamIds.map((id) => rosterCode(id, season)));
    const stray = [...codesBySeason.get(season).keys()].filter((c) => !real.has(c));
    assert.ok(stray.every((c) => c === "NBA"), `${season}: unexplained roster codes ${stray}`);
  }
  for (const [id, from] of Object.entries(FOUNDING_SEASONS)) {
    assert.ok(rosterCards(ROWS, id, from).length >= 8, `${id} exists in ${from}`);
    assert.equal(rosterCards(ROWS, id, from - 1).length, 0, `${id} does not exist the season before`);
  }
});

test("a schedule for every league size the early eras have (23, 25, 27, 29 clubs) gives each club about 82 games, only against clubs of that league", () => {
  for (const season of [1987, 1989, 1990, 1996]) {
    const layout = leagueLayout(season);
    const nights = generateSchedule(layout.teamIds, 12345 + season, { eastIds: layout.eastIds, westIds: layout.westIds, confById: layout.confById });
    const games = Object.fromEntries(layout.teamIds.map((id) => [id, 0]));
    for (const night of nights) for (const g of night) {
      assert.ok(g.homeId in games && g.awayId in games, `${season}: a club outside the league`);
      games[g.homeId] += 1;
      games[g.awayId] += 1;
    }
    for (const [id, n] of Object.entries(games)) assert.ok(n >= 76 && n <= 82, `${season}: ${id} plays ${n}`);
  }
});
