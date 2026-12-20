// B266: corrupt/imported saves can carry non-numeric souls/gold (strings,
// null). NaN comparisons are all false, so the insufficient-funds checks in
// starUpWithSouls / craftWishCard used to pass and grant free stars/cards,
// and a null souls map crashed pulls outright. Corrupt balances must read
// as 0 — never as "enough", never as a crash.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { craftWishCard, drawOneCard, setWishlist, starUpWithSouls } =
  await import("../js/data/accountGacha.js");

function card(id, ovr) {
  const [bref, season] = id.split("-");
  return { id, bref, season: Number(season), team: "DEN", ovr2k: ovr, ratingSource: "anchor", skills: [], intangibles: { winningImpact: 70, ceiling: 60, systemAdapt: 60, composure: 55, chemistryMagnet: 55 } };
}
const JOKIC_2020 = card("jokic-2020", 90);
const JOKIC_2021 = card("jokic-2021", 95);
const DATE = new Date(Date.UTC(2026, 9, 21));
const account = (extra = {}) => ({ id: "acc-test", playerIds: [], cardMods: {}, gold: 0, ...extra });

test("non-numeric souls do not buy a free star", () => {
  const acc = account({ playerIds: ["jokic-2021"], gacha: { souls: { jokic: "abc" } } });
  assert.throws(() => starUpWithSouls(acc, "jokic-2021", { pool: [JOKIC_2021] }), /球魂不足/);
  assert.equal(acc.cardMods["jokic-2021"]?.merges || 0, 0);
});

test("non-numeric gold does not craft a free wishlist card", () => {
  const acc = account({ gold: "abc" });
  setWishlist(acc, "jokic");
  assert.throws(() => craftWishCard(acc, "jokic-2021", { pool: [JOKIC_2021] }), /金币不足/);
  assert.deepEqual(acc.playerIds, []);
});

test("null souls map does not crash a pull; duplicate still converts to souls", () => {
  const acc = account({
    playerIds: ["jokic-2020"],
    cardMods: { "jokic-2020": { merges: 5, skills: [], roll: 5 } },
    gacha: { souls: null, wishlist: null },
  });
  const result = drawOneCard(acc, { pool: [JOKIC_2020], rng: () => 0.5, date: DATE });
  assert.equal(result.outcome, "soulConvert");
  assert.equal(acc.gacha.souls.jokic, 2);
});

test("non-numeric gold does not turn into NaN after a pull's gold gain", () => {
  const acc = account({ gold: "abc" });
  drawOneCard(acc, { pool: [JOKIC_2020], rng: () => 0.5, date: DATE });
  assert.ok(Number.isFinite(acc.gold), `gold must stay finite, got ${acc.gold}`);
});

test("valid balances still work exactly as before", () => {
  const acc = account({ playerIds: ["jokic-2021"], gold: 5000, gacha: { souls: { jokic: 3 } } });
  assert.equal(starUpWithSouls(acc, "jokic-2021", { pool: [JOKIC_2021] }).stars, 1);
  assert.equal(acc.gacha.souls.jokic, 0);
  setWishlist(acc, "jokic");
  const { cost } = craftWishCard(acc, "jokic-2020", { pool: [JOKIC_2020] });
  assert.equal(acc.gold, 5000 - cost);
});
