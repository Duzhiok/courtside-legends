// Player Reborn endorsement #14, S1 first slice (?exp=endorse): a pure
// derived readout — market value + the tier this season qualifies for — on
// the player card. No new field, no money issued, no settle, no engine
// change; a rookie with nothing yet shows his value + role only, never a
// fabricated deal. The S0 candidate gates are used minus their standout
// clauses: the standout count is not persisted anywhere the card can read
// (see js/reborn/endorsement.js), so the tier comes from persisted signals
// only (10-pt games, 20-pt games, honours).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { experimentOn } from "../js/core/experiments.js";
import { endorsementLine, endorsementReadout } from "../js/reborn/endorsement.js";
import { rebornIdentityHtml } from "../js/ui/reborn/rebornView.js";
import { createRebornState, buildPlayerCard } from "../js/reborn/identity.js";
import { playerPrice, marketMeta } from "../js/data/intangibles.js";

const ROWS = JSON.parse(
  readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8"),
).players;
// Ed Pinckney, 1997 MIA bench: the S0 anchor card — raw-row market 0.56× /
// $1.3M / ¤115, the same numbers scripts/measure/endorsement-s0.mjs prints.
const PINCKNEY = ROWS.find((p) => p.id === "pincked01-1997-mia");

/** One regular-season log line; the defaults are a 20-minute night. */
const g = (game, { year = 1997, pts = 0, po = null } = {}) =>
  ({ year, game, gameId: `g${year}-${game}`, started: false, opp: "LAL", home: true, min: 20, pts, reb: 0, ast: 0, stl: 0, blk: 0, won: false, ...(po ? { po } : {}) });

/** A bare run whose log is exactly `entries` (no engine, no bracket), as Ed Pinckney. */
const logged = (entries, extra = {}) => ({ seed: "end-test", identity: { cardId: PINCKNEY.id }, player: { teamId: "MIA", coachTrust: 25, seasonYear: 1997, seasonLog: entries }, timeline: { events: [] }, ...extra });

/** A stored honour, as settlePlayoffSeason writes it (only type/year are read here). */
const honor = (type, year) => ({ id: `${type}:${year}`, type, year, teamId: "MIA" });

const memory = (json = "[]") => {
  let value = json;
  return { getItem: () => value, setItem: (_, v) => { value = v; }, removeItem: () => { value = "[]"; } };
};

test("the experiment registers: ?exp=endorse turns it on, ?exp=off clears it, an unknown name never does", () => {
  assert.equal(experimentOn("endorse", { search: "?exp=endorse", storage: memory() }), true);
  assert.equal(experimentOn("endorse", { search: "?exp=off", storage: memory('["endorse"]') }), false);
  assert.equal(experimentOn("endorse", { search: "?exp=typo", storage: memory() }), false);
});

test("a rookie with nothing yet shows market value + role only, never a fabricated deal", () => {
  const reborn = logged([]);
  const r = endorsementReadout(reborn, ROWS);
  assert.equal(r.role, "garbage", "trust 25 is the camp start: garbage time");
  assert.deepEqual(r.signals, { pts10: 0, pts20: 0, champion: 0, finalist: 0 });
  assert.equal(r.tier, null);
  // The market value is the S0 anchor, read through the same two accessors
  // the S0 script used — never re-derived here.
  assert.equal(r.market.goldPrice, playerPrice(PINCKNEY));
  assert.equal(r.market.metaEn, marketMeta(PINCKNEY, "en"));
  assert.deepEqual(
    { salaryEst: r.market.salaryEst, leagueAvg: r.market.leagueAvg, mult: r.market.mult },
    { salaryEst: 1300000, leagueAvg: 2400000, mult: 0.56 },
  );
  assert.equal(endorsementLine(reborn, "zh", ROWS), "代言：垃圾时间 · 身价 ¤115 · 估年薪 1.3M（当季均薪 2.4M · 0.56×）");
  assert.equal(endorsementLine(reborn, "en", ROWS), "Endorsement: Garbage time · Worth ¤115 · Est. salary 1.3M (league avg 2.4M · 0.56×)");
});

test("a fictional generated draw reads his value from the generated prospect, not the roster", () => {
  const reborn = createRebornState("rep-fp-1", ROWS);
  assert.equal(reborn.identity.kind, "fictional");
  const r = endorsementReadout(reborn, ROWS);
  assert.equal(r.market.goldPrice, playerPrice(reborn.identity.generated));
  assert.equal(r.market.mult, 0.56, "a generated rookie is the same flat bench anchor as a historical one");
  assert.equal(r.tier, null);
  const worth = playerPrice(reborn.identity.generated);   // a function of the generated card: derived, not pinned to one seed
  assert.equal(endorsementLine(reborn, "zh", ROWS), `代言：垃圾时间 · 身价 ¤${worth} · 估年薪 1.3M（当季均薪 2.4M · 0.56×）`);
  assert.equal(endorsementLine(reborn, "en", ROWS), `Endorsement: Garbage time · Worth ¤${worth} · Est. salary 1.3M (league avg 2.4M · 0.56×)`);
});

test("tier thresholds, each gate clause: local on 10-pt games, regional on 20-pt games or a Finals loss, national on a title or 15 20-pt games", () => {
  const ten = Array.from({ length: 10 }, (_, i) => g(i + 1, { pts: 11 }));
  assert.equal(endorsementReadout(logged(ten), ROWS).tier, "local");
  assert.equal(endorsementLine(logged(ten), "zh", ROWS), "代言：垃圾时间 · 身价 ¤115 · 估年薪 1.3M（当季均薪 2.4M · 0.56×） · 本地代言 · 10分场 10");
  assert.equal(endorsementLine(logged(ten), "en", ROWS), "Endorsement: Garbage time · Worth ¤115 · Est. salary 1.3M (league avg 2.4M · 0.56×) · Local endorsement · 10-pt games 10");
  assert.equal(endorsementReadout(logged(ten.slice(0, 9)), ROWS).tier, null, "9 ten-point games clear nothing");

  const five20 = Array.from({ length: 5 }, (_, i) => g(i + 1, { pts: 21 }));
  assert.equal(endorsementReadout(logged(five20), ROWS).tier, "regional");
  assert.equal(endorsementLine(logged(five20), "zh", ROWS), "代言：垃圾时间 · 身价 ¤115 · 估年薪 1.3M（当季均薪 2.4M · 0.56×） · 区域代言 · 10分场 5 · 20分场 5");

  const finalist = logged([g(1, { pts: 8 })], { honors: [honor("finalist", 1997)] });
  assert.equal(endorsementReadout(finalist, ROWS).tier, "regional", "a Finals loss is a regional gate on its own");
  assert.equal(endorsementLine(finalist, "zh", ROWS), "代言：垃圾时间 · 身价 ¤115 · 估年薪 1.3M（当季均薪 2.4M · 0.56×） · 区域代言 · 总决赛落败 ×1");

  const champion = logged([g(1, { pts: 8 })], { honors: [honor("champion", 1997)] });
  assert.equal(endorsementReadout(champion, ROWS).tier, "national", "a title is a national gate on its own");
  assert.equal(endorsementLine(champion, "zh", ROWS), "代言：垃圾时间 · 身价 ¤115 · 估年薪 1.3M（当季均薪 2.4M · 0.56×） · 全国代言 · 总冠军 ×1");
  assert.equal(endorsementLine(champion, "en", ROWS), "Endorsement: Garbage time · Worth ¤115 · Est. salary 1.3M (league avg 2.4M · 0.56×) · National endorsement · Champion ×1");
  assert.ok(!endorsementLine(champion, "zh").includes("总决赛落败"), "a title is never written as a Finals loss");

  const fifteen20 = Array.from({ length: 15 }, (_, i) => g(i + 1, { pts: 22 }));
  assert.equal(endorsementReadout(logged(fifteen20), ROWS).tier, "national");
  assert.equal(endorsementLine(logged(fifteen20), "zh", ROWS), "代言：垃圾时间 · 身价 ¤115 · 估年薪 1.3M（当季均薪 2.4M · 0.56×） · 全国代言 · 10分场 15 · 20分场 15");
});

test("the tier is this season's: last season's games and honours do not carry over, and playoff games do not count toward the gates", () => {
  const entries = [g(1, { year: 1996, pts: 25 }), g(2, { year: 1997, pts: 25, po: { round: 1, series: 1, n: 1 } })];
  const r = endorsementReadout(logged(entries, { honors: [honor("champion", 1996)] }), ROWS);
  assert.deepEqual(r.signals, { pts10: 0, pts20: 0, champion: 0, finalist: 0 }, "a 1996 title, a 1996 25-point night and a 1997 playoff 25-point night are all outside this season's regular-season gates");
  assert.equal(r.tier, null);
  const thisYear = logged([g(1, { pts: 25 })], { honors: [honor("finalist", 1997)] });
  assert.equal(endorsementReadout(thisYear, ROWS).tier, "regional");
});

test("old saves missing fields do not crash: no trust, no log, no honours, no identity, no card, no player at all", () => {
  for (const reborn of [{}, { player: {} }, { player: { coachTrust: 80 } }, null, undefined]) {
    const r = endorsementReadout(reborn, ROWS);
    assert.equal(r.role, reborn?.player?.coachTrust === 80 ? "starter" : "garbage", "missing trust reads as the camp start");
    assert.equal(r.market, null, "no identity, no card: the value is omitted, never guessed");
    assert.equal(r.tier, null);
    assert.equal(typeof endorsementLine(reborn, "zh", ROWS), "string");
  }
  // A malformed log / honours list reads as none, never a crash; an
  // unknown cardId falls back to no card (no generated prospect either).
  assert.deepEqual(endorsementReadout(logged([], { honors: "not-a-list" }), ROWS).signals, { pts10: 0, pts20: 0, champion: 0, finalist: 0 });
  assert.equal(endorsementReadout({ identity: { cardId: "no-such-card" }, player: { coachTrust: 25, seasonYear: 1997, seasonLog: "not-a-list" } }, ROWS).market, null);
  assert.equal(endorsementLine({ identity: { cardId: "no-such-card" }, player: { coachTrust: 25 } }, "zh", ROWS), "代言：垃圾时间");
});

test("the readout is pure: it never writes to the run", () => {
  const reborn = logged(
    [g(1, { pts: 22 })],
    { honors: [honor("champion", 1997)] },
  );
  const before = structuredClone(reborn);
  endorsementReadout(reborn, ROWS);
  endorsementLine(reborn, "zh", ROWS);
  endorsementLine(reborn, "en", ROWS);
  assert.deepEqual(reborn, before, "read-only: the run is exactly as it was");
});

test("default-path fingerprint: flag off is bit-for-bit the old render; flag on adds only the readout and its hint", () => {
  const reborn = createRebornState("rep-fp-1", ROWS);
  const card = buildPlayerCard(reborn.identity, ROWS);
  const off = rebornIdentityHtml({ reborn, card, lang: "zh" });
  assert.ok(!off.includes('data-testid="endorsement"'), "off: no readout line");
  assert.ok(!off.includes('data-testid="exp-endorse"'), "off: no hint line");
  const on = rebornIdentityHtml({ reborn, card, lang: "zh", rows: ROWS, experiments: { endorse: true } });
  assert.ok(on.includes('data-testid="endorsement"'), "on: the readout line is there");
  assert.ok(on.includes(`代言：垃圾时间 · 身价 ¤${playerPrice(reborn.identity.generated)}`), "on: the fictional rookie's value-only line");
  assert.ok(on.includes('data-testid="exp-endorse"'), "on: the hint line is there");
  const strip = (html) => html
    .replace(/<p class="reborn-endorsement" data-testid="endorsement">.*?<\/p>/, "")
    .replace(/<p class="reborn-hint" data-testid="exp-endorse">.*?<\/p>/, "");
  assert.equal(strip(on), off, "on minus the two added lines is bit-for-bit the off render");
  const en = rebornIdentityHtml({ reborn, card, lang: "en", rows: ROWS, experiments: { endorse: true } });
  assert.ok(en.includes(`Endorsement: Garbage time · Worth ¤${playerPrice(reborn.identity.generated)}`) && en.includes("Experiment on: Endorsement"));
});
