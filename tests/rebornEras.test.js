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
  assert.ok(listed.historical.every((c) => REBORN_TEAM_IDS.includes(c.team)));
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
  assert.throws(() => seasonForStartYear(2016), /not offered/);
});

test("the 31st roster code in 2016 and 2023 is the stray NBA bucket, not a club, and no hero is drawn from it", () => {
  for (const season of [2016, 2023]) {
    const codes = new Set(ROWS.filter((r) => r.season === season).map((r) => r.team));
    assert.ok(codes.has("NBA"), `${season} still has the NBA bucket (if this fails the data changed: re-audit)`);
    assert.ok(benchPool(ROWS, season).every((r) => r.team !== "NBA"));
  }
});
