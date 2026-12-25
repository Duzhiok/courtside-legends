/**
 * B368: B367 residuals ⑥-⑪ trivial subset. Corrupt inputs must not throw, coerce into a minted
 * template/offer/title, or fabricate a signature; valid inputs stay byte-identical (anchor).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { exchangeTemplate, legacyTemplate, listJerseyCatalog, NATIONAL_TEAMS } from "../js/collectibles/jerseyCatalog.js";
import { cosmetics, equipTitle, mirrorUnlocksToAccount } from "../js/collectibles/legacyCosmetics.js";
import { getJerseyProvenance, mirrorJerseysToAccount } from "../js/collectibles/jerseyCollection.js";
import { endYearOf, ERAS, UNIFORM_FAMILIES } from "../js/collectibles/jerseyEras.js";
import { acceptJerseyExchange, offersForGame } from "../js/collectibles/jerseyExchange.js";
import { directMatchup } from "../js/reborn/rivalry.js";

test("anchor: valid story template, catalog, eras, cosmetics, matchup unchanged", () => {
  const t = exchangeTemplate({ bref: "jordami01", name: "Michael Jordan", nameEn: "Michael Jordan", team: "CHI", year: 1997 });
  assert.equal(t.id, "exchange:jordami01:1997");
  assert.equal(t.season, 1997);
  assert.equal(legacyTemplate({ bref: "me01", name: "Me", team: "CHI", year: 2001 }).id, "legacy:me01:2001");
  assert.equal(listJerseyCatalog({ category: "national" }).length, 12);
  assert.equal(endYearOf("1995-96"), 1996);
  assert.equal(endYearOf("1999-00"), 2000);
  assert.equal(endYearOf(1992), 1992);
  assert.equal(endYearOf("1992"), 1992);
  const account = {};
  assert.equal(mirrorUnlocksToAccount(account, ["title:reborn"]), 1);
  assert.deepEqual(equipTitle(account, "title:reborn"), { ok: true });
  assert.equal(cosmetics(account).title, "title:reborn");
  const opp = { bref: "x01", pos: "SG", ovr: 66, min: 33 };
  assert.equal(directMatchup({ you: { pos: "SG", ovr: 62 }, line: { min: 28 }, opponents: [opp] }), opp);
});

test("⑥ storyTemplate/listJerseyCatalog: null and coerced fields mint nothing, inner data frozen", () => {
  assert.equal(exchangeTemplate(null), null);
  assert.equal(exchangeTemplate("jordami01"), null);
  assert.equal(exchangeTemplate({ bref: "jordami01", year: "abc" }), null);
  assert.equal(exchangeTemplate({ bref: "jordami01", year: true }), null);
  assert.equal(exchangeTemplate({ bref: "jordami01", year: Infinity }), null);
  assert.equal(exchangeTemplate({ bref: "jordami01", year: 1997.5 }), null);
  assert.equal(exchangeTemplate({ bref: 42, year: 1997 }), null);
  assert.equal(exchangeTemplate({ bref: ["jordami01"], year: 1997 }), null);
  const t = exchangeTemplate({ bref: "jordami01", name: 42, nameEn: {}, team: 42, year: 1997 });
  assert.equal(t.playerName, "jordami01");
  assert.equal(t.teamCode, null);
  assert.equal(listJerseyCatalog(null).length, listJerseyCatalog().length);
  assert.equal(listJerseyCatalog("junk").length, listJerseyCatalog().length);
  const first = listJerseyCatalog()[0];
  assert.equal(Object.isFrozen(first.colors), true);
  assert.equal(Object.isFrozen(first.variants), true);
  assert.equal(Object.isFrozen(first.teamName), true);
  assert.equal(Object.isFrozen(NATIONAL_TEAMS.USA_1992), true);
  assert.equal(Object.isFrozen(NATIONAL_TEAMS.USA_1992.roster), true);
  assert.equal(Object.isFrozen(NATIONAL_TEAMS.USA_1992.roster[0]), true);
});

test("⑦ legacyCosmetics: non-array/duplicate ids, null account, frame cannot pose as worn title", () => {
  const account = {};
  assert.equal(mirrorUnlocksToAccount(account, "title:reborn"), 0);
  assert.equal(mirrorUnlocksToAccount(account, { 0: "title:reborn" }), 0);
  assert.equal(mirrorUnlocksToAccount(account, ["title:reborn", "title:reborn"]), 1, "duplicate counts once");
  assert.deepEqual(account.cosmetics.unlocks, ["title:reborn"]);
  assert.equal(mirrorUnlocksToAccount(null, ["title:reborn"]), 0);
  assert.deepEqual(equipTitle(null, "title:reborn"), { ok: false, reason: "not-owned" });
  assert.deepEqual(equipTitle(null, null), { ok: false, reason: "not-owned" });
  assert.equal(cosmetics({ cosmetics: { unlocks: ["frame:reborn"], title: "frame:reborn" } }).title, null);
});

test("⑧ jerseyCollection: corrupt provenance cannot overwrite source/signed, merge tolerates corrupt incoming", () => {
  const instance = {
    id: "exchange:o1", source: "exchange", signed: false,
    template: { id: "exchange:x01:1997" },
    provenance: { source: "legacy", signed: true, template: { id: "fake" }, fromBref: "x01" },
  };
  const prov = getJerseyProvenance({ shop: {}, jerseyCollection: [instance] }, "exchange:o1");
  assert.equal(prov.source, "exchange");
  assert.equal(prov.signed, false, "corrupt provenance does not fabricate a signature");
  assert.equal(prov.template.id, "exchange:x01:1997");
  assert.equal(prov.fromBref, "x01");
  const account = {};
  assert.equal(mirrorJerseysToAccount(account, { collection: { id: "x" } }), 0);
  assert.equal(mirrorJerseysToAccount(account, { collection: [{ id: "a", f: () => 1 }, { id: "b" }] }), 1, "uncloneable entry skipped, valid one kept");
  assert.deepEqual(account.jerseyCollection.map((j) => j.id), ["b"]);
});

test("⑨ endYearOf: coerced seasons have no era, era tables deep-frozen", () => {
  assert.equal(endYearOf("1940-39"), null);
  assert.equal(endYearOf("1995-97"), null);
  assert.equal(endYearOf("0x7cc"), null);
  assert.equal(endYearOf([1996]), null);
  assert.equal(endYearOf(true), null);
  assert.equal(endYearOf(" 1995-96 "), 1996);
  assert.equal(Object.isFrozen(UNIFORM_FAMILIES.classic_short), true);
  assert.equal(Object.isFrozen(ERAS[0]), true);
});

const offer = (overrides = {}) => ({
  id: "jersey-offer:g1:x01", type: "JERSEY_EXCHANGE", status: "pending", gameId: "g1",
  fromBref: "x01", fromName: "X", templateId: "exchange:x01:1997",
  template: { id: "exchange:x01:1997", releaseLevel: "story", playerName: "X", season: 1997 },
  signed: false, evidence: { id: "g1", settled: true, year: 1997, game: 3, won: true, margin: 2 },
  ...overrides,
});

test("⑩ jerseyExchange: corrupt rule caps fall back, array template refused, signed never fabricated", () => {
  const report = {
    gameId: "g9", year: 1997, game: 9, won: true, margin: 3, line: { min: 28, pts: 20 }, gameScore: 18,
    you: { pos: "SG", ovr: 62 }, opponents: [{ bref: "x01", pos: "SG", ovr: 66, min: 33, pts: 22, gs: 19 }],
  };
  const ledger = { rivals: [{ bref: "x01", name: "X", team: "CHI", games: [{ margin: 2, you: { gs: 15 }, rival: { gs: 15 } }, { margin: 2, you: { gs: 15 }, rival: { gs: 15 } }, { margin: 2, you: { gs: 15 }, rival: { gs: 15 } }] }], watch: {} };
  const corrupt = offersForGame(null, { report, ledger, rivalry: { met: [] }, rules: { MAX_PER_SEASON: "99", MAX_OFFERS: Infinity } });
  assert.equal(corrupt.created.length, 1, "corrupt caps fall back to shipped caps, valid offer still opens");
  const zero = offersForGame(null, { report, ledger, rivalry: { met: [] }, rules: { MAX_OFFERS: -1 } });
  assert.equal(zero.created.length, 0, "negative cap opens nothing instead of slicing from the end");
  const arr = acceptJerseyExchange({ version: 1, offers: [offer({ template: Object.assign([], { id: "exchange:x01:1997" }) })], collection: [] }, "jersey-offer:g1:x01");
  assert.equal(arr.ok, false);
  assert.equal(arr.reason, "INVALID_OFFER");
  const signed = acceptJerseyExchange({ version: 1, offers: [offer({ signed: true })], collection: [] }, "jersey-offer:g1:x01");
  assert.equal(signed.ok, true);
  assert.equal(signed.jersey.signed, false, "a swap is never a signature, even from a corrupt offer");
});

test("⑪ directMatchup: corrupt opponents/minutes/ovr invent no matchup and do not throw", () => {
  const you = { pos: "SG", ovr: 62 };
  assert.equal(directMatchup(null), null);
  assert.equal(directMatchup({ you, line: { min: "28" }, opponents: [{ bref: "x01", pos: "SG", ovr: 66, min: 33 }] }), null);
  assert.equal(directMatchup({ you, line: { min: 28 }, opponents: "x01" }), null);
  assert.equal(directMatchup({ you, line: { min: 28 }, opponents: [null, "x01", { bref: "x01", pos: "SG", ovr: 66, min: "33" }] }), null);
  assert.equal(directMatchup({ you: { pos: "SG", ovr: "62" }, line: { min: 28 }, opponents: [{ bref: "x01", pos: "SG", ovr: 66, min: 33 }] }), null);
  const opp = { bref: "x01", pos: "SG", ovr: 66, min: 33 };
  assert.equal(directMatchup({ you, line: { min: 28 }, opponents: [null, opp] }), opp);
});
