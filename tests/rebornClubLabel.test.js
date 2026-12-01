/**
 * What a player sees for a club in a season (reborn/clubLabel.js): abbreviation and name by year, over stable ids that never change.
 * The history was checked against the roster data; the Charlotte and New Orleans lineage is the one the product owner asked to be exact.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLUB_HISTORY, clubCode, clubName } from "../js/reborn/clubLabel.js";
import { FRANCHISE_CODES, rosterCode } from "../js/reborn/teamCodes.js";
import { leagueLayout } from "../js/reborn/franchises.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const en = (id, season) => `${clubName(id, season, "en")} (${clubCode(id, season)})`;

test("Charlotte and New Orleans: the same two franchises under their names of each era", () => {
  // CHH is the stable id of the original Charlotte Hornets, who became the New Orleans club; CHA is the expansion club that was the Bobcats.
  assert.equal(en("CHH", 1996), "Charlotte Hornets (CHH)");
  assert.equal(en("CHH", 2002), "Charlotte Hornets (CHH)");
  assert.equal(en("CHH", 2003), "New Orleans Hornets (NOH)");
  assert.equal(en("CHH", 2007), "New Orleans/Oklahoma City Hornets (NOK)");
  assert.equal(en("CHH", 2009), "New Orleans Hornets (NOH)");
  assert.equal(en("CHH", 2016), "New Orleans Pelicans (NOP)");
  assert.equal(en("CHA", 2005), "Charlotte Bobcats (CHA)");
  assert.equal(en("CHA", 2009), "Charlotte Bobcats (CHA)", "the data's own code for these years is CHR; the player sees the club's abbreviation");
  assert.equal(en("CHA", 2014), "Charlotte Bobcats (CHA)");
  assert.equal(en("CHA", 2016), "Charlotte Hornets (CHA)", "the data's own code is CHO");
  assert.equal(clubName("CHA", 2016, "zh"), "夏洛特黄蜂");
  assert.equal(clubName("CHH", 2003, "zh"), "新奥尔良黄蜂");
});

test("the other moves and renames, by the season the roster data changes the code", () => {
  assert.equal(en("WSB", 1997), "Washington Bullets (WSB)");
  assert.equal(en("WSB", 1998), "Washington Wizards (WAS)");
  assert.equal(en("VAN", 2001), "Vancouver Grizzlies (VAN)");
  assert.equal(en("VAN", 2002), "Memphis Grizzlies (MEM)");
  assert.equal(en("SEA", 2008), "Seattle SuperSonics (SEA)");
  assert.equal(en("SEA", 2009), "Oklahoma City Thunder (OKC)");
  assert.equal(en("NJN", 2012), "New Jersey Nets (NJN)");
  assert.equal(en("NJN", 2013), "Brooklyn Nets (BRK)");
});

test("a club that never moved is its id and its nickname; unknown things never throw", () => {
  assert.equal(clubCode("LAL", 2002), "LAL");
  assert.equal(clubName("LAL", 2002, "en"), "Lakers");
  assert.equal(clubName("LAL", 2002, "zh"), "湖人");
  assert.equal(clubCode("VAN"), "VAN", "no season: the franchise's first name");
  assert.equal(clubCode("XYZ", 2002), "XYZ");
  assert.equal(clubName("XYZ", 2002), "XYZ");
  assert.equal(clubCode(null, 2002), "");
});

test("the label table follows the roster-code table: same seasons, same abbreviations (Charlotte's codes aside)", () => {
  for (const [id, steps] of Object.entries(FRANCHISE_CODES)) {
    for (const [from, code] of steps) {
      if (id === "CHA") assert.equal(clubCode(id, from), "CHA");
      else assert.equal(clubCode(id, from), code, `${id} ${from}`);
    }
  }
  assert.deepEqual(Object.keys(CLUB_HISTORY).sort(), Object.keys(FRANCHISE_CODES).sort(), "every moved club has labels and every labelled club has a roster lineage");
});

test("every club of every league 1997-2025 has a name, and the abbreviation is the roster's own code (or Charlotte's CHA)", () => {
  const codesBySeason = new Map();
  for (const r of ROWS) {
    if (!codesBySeason.has(r.season)) codesBySeason.set(r.season, new Set());
    codesBySeason.get(r.season).add(r.team);
  }
  for (let season = 1997; season <= 2025; season += 1) {
    for (const id of leagueLayout(season).teamIds) {
      const code = clubCode(id, season);
      assert.ok(clubName(id, season, "en") && clubName(id, season, "zh"), `${id} ${season}`);
      const real = rosterCode(id, season);
      assert.ok(code === real || (code === "CHA" && ["CHR", "CHO"].includes(real)), `${id} ${season}: shows ${code}, roster says ${real}`);
      assert.ok(codesBySeason.get(season)?.has(real), `${season}: roster data has no ${real}`);
    }
  }
});
