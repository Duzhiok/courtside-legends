import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { overall } = await import("../js/data/players.js");
const { EXPERIMENTS, experimentOn } = await import("../js/core/experiments.js");
const {
  BREAKTHROUGH_TIERS,
  breakthroughFootHtml,
  breakthroughReadout,
  cultivationRecord,
  soulsOf,
  starsOf,
  tierOfCard,
  tierPrice,
  versionsOf,
} = await import("../js/data/soulBreakthrough.js");

function card(id, ovr) {
  const [bref, season] = id.split("-");
  return {
    id, bref, season: Number(season), team: "DEN", pos: "C",
    ovr2k: ovr, ratingSource: "anchor", skills: [],
  };
}

// LeBron has 3 versions in this pool; Rodman 1; Willis 2.
const LEBRON_2013 = card("jamesle01-2013", 99);
const LEBRON_2018 = card("jamesle01-2018", 97);
const LEBRON_2020 = card("jamesle01-2020", 96);
const RODMAN_1996 = card("rodmade01-1996", 82);
const WILLIS_1987 = card("willike02-1987", 72);
const WILLIS_1990 = card("willike02-1990", 70);
const POOL = [LEBRON_2013, LEBRON_2018, LEBRON_2020, RODMAN_1996, WILLIS_1987, WILLIS_1990];

function richAccount() {
  return {
    id: "acc-test",
    playerIds: ["jamesle01-2013", "jamesle01-2018", "rodmade01-1996"],
    gacha: { souls: { jamesle01: 7, rodmade01: 5 } },
    cardMods: {
      "jamesle01-2013": {
        merges: 3,
        form: [
          { min: 30, pts: 12, reb: 14, ast: 2, stl: 1, blk: 2, tpm: 0, twoPm: 5 },
          { min: 28, pts: 10, reb: 11, ast: 3, stl: 0, blk: 1, tpm: 0, twoPm: 4 },
          { min: 32, pts: 14, reb: 13, ast: 1, stl: 2, blk: 3, tpm: 1, twoPm: 6 },
        ],
        growth: { levels: 2, xp: 40, path: "rebounder" },
        training: { attrs: { rebound: 2 }, xp: {}, skills: [], progress: {} },
        epiphany: ["board_man"],
      },
      "rodmade01-1996": { merges: 5 },
    },
    training: {
      log: [{ sessionId: "tr-1", playerId: "jamesle01-2013", campId: "inside", attr: "rebound", claimedAt: 1 }],
      sessions: [],
    },
  };
}

test("experiment 'breakthrough' is registered and switches on by URL", () => {
  assert.ok(Object.hasOwn(EXPERIMENTS, "breakthrough"));
  assert.equal(experimentOn("breakthrough", { search: "?exp=breakthrough", storage: createMemoryStorage() }), true);
  assert.equal(experimentOn("breakthrough", { search: "?exp=off", storage: createMemoryStorage() }), false);
  assert.equal(experimentOn("breakthrough", { search: "", storage: createMemoryStorage() }), false);
});

test("tier mapping: every gacha band maps to the proposed tier + price", () => {
  const cases = [
    [99, "legend", 12], [95, "legend", 12], [93, "legend", 12],
    [91, "allstar", 8], [88, "allstar", 8], [85, "allstar", 8],
    [82, "elite", 5], [76, "elite", 5], [74, "elite", 5],
    [70, "common", 3], [40, "common", 3],
  ];
  for (const [ovr, tier, price] of cases) {
    const c = card(`testxx01-2000`, ovr);
    assert.equal(tierOfCard(c, overall), tier, `OVR ${ovr}`);
    assert.equal(tierPrice(tier), price, `tier ${tier}`);
  }
  assert.equal(Object.keys(BREAKTHROUGH_TIERS).length, 4);
});

test("souls and stars read from the account, missing -> 0", () => {
  const acc = richAccount();
  assert.equal(soulsOf(acc, "jamesle01"), 7);
  assert.equal(soulsOf(acc, "nobody01"), 0);
  assert.equal(soulsOf({}, "jamesle01"), 0);
  assert.equal(soulsOf(null, "jamesle01"), 0);
  assert.equal(starsOf(acc, "jamesle01-2013"), 3);
  assert.equal(starsOf(acc, "rodmade01-1996"), 5);
  assert.equal(starsOf(acc, "jamesle01-2018"), 0);
  assert.equal(starsOf({}, "jamesle01-2013"), 0);
});

test("versions owned/total count season cards of the same person", () => {
  const acc = richAccount();
  assert.deepEqual(versionsOf(acc, "jamesle01", POOL), { owned: 2, total: 3 });
  assert.deepEqual(versionsOf(acc, "rodmade01", POOL), { owned: 1, total: 1 });
  assert.deepEqual(versionsOf(acc, "willike02", POOL), { owned: 0, total: 2 });
  assert.deepEqual(versionsOf({}, "jamesle01", POOL), { owned: 0, total: 3 });
});

test("cultivation: form averages, strongest contribution, growth, training, epiphany", () => {
  const c = cultivationRecord(richAccount(), "jamesle01-2013");
  assert.equal(c.hasRecord, true);
  assert.equal(c.games, 3);
  assert.equal(c.perGame.pts, 12);
  assert.equal(c.perGame.reb, 12.666666666666666);
  assert.equal(c.topStat.key, "reb");
  assert.equal(c.growthLevels, 2);
  assert.equal(c.trained, true);
  assert.equal(c.trainingLog, 1);
  assert.equal(c.epiphany, 1);
});

test("cultivation: a card with no mod is 'no record', never zeros-as-history", () => {
  const c = cultivationRecord(richAccount(), "jamesle01-2018");
  assert.equal(c.hasRecord, false);
  assert.equal(c.games, 0);
  assert.equal(c.perGame, null);
  assert.equal(c.topStat, null);
  assert.equal(c.growthLevels, 0);
  assert.equal(c.trained, false);
  assert.equal(c.epiphany, 0);
});

test("readout: ★5 + enough souls passes both legs; shortfall is exact", () => {
  const acc = richAccount();
  const rodman = breakthroughReadout(acc, RODMAN_1996, { pool: POOL, ovrOf: overall });
  assert.equal(rodman.tier, "elite");
  assert.equal(rodman.price, 5);
  assert.equal(rodman.stars, 5);
  assert.equal(rodman.souls, 5);
  assert.equal(rodman.soulsShort, 0);
  assert.deepEqual(rodman.legs, { stars: true, souls: true, cultivation: "none" });

  const lebron = breakthroughReadout(acc, LEBRON_2013, { pool: POOL, ovrOf: overall });
  assert.equal(lebron.tier, "legend");
  assert.equal(lebron.price, 12);
  assert.equal(lebron.stars, 3);
  assert.equal(lebron.souls, 7);
  assert.equal(lebron.soulsShort, 5);
  assert.deepEqual(lebron.legs, { stars: false, souls: false, cultivation: "recorded" });
  assert.equal(lebron.versionsOwned, 2);
  assert.equal(lebron.versionsTotal, 3);
});

test("readout: a person with souls but not enough shows the shortfall", () => {
  const acc = richAccount();
  acc.gacha.souls.jamesle01 = 11; // 1 short of legend price 12
  const r = breakthroughReadout(acc, LEBRON_2013, { pool: POOL, ovrOf: overall });
  assert.equal(r.souls, 11);
  assert.equal(r.soulsShort, 1);
  assert.equal(r.legs.souls, false);
});

test("readout: an old save with partial logs never crashes and shows no record", () => {
  const oldSave = { id: "acc-old", playerIds: ["willike02-1987"] }; // no gacha, no cardMods, no training
  const r = breakthroughReadout(oldSave, WILLIS_1987, { pool: POOL, ovrOf: overall });
  assert.equal(r.stars, 0);
  assert.equal(r.souls, 0);
  assert.equal(r.soulsShort, 3);
  assert.equal(r.tier, "common");
  assert.equal(r.cultivation.hasRecord, false);
  const html = breakthroughFootHtml(oldSave, WILLIS_1987, { pool: POOL, ovrOf: overall, on: true, lang: "zh" });
  assert.match(html, /无记录/);
  assert.match(html, /★0\/5/);
  assert.match(html, /球魂 0\/3/);
});

test("readout is derived only: it never mutates the account", () => {
  const acc = richAccount();
  const before = JSON.stringify(acc);
  breakthroughReadout(acc, LEBRON_2013, { pool: POOL, ovrOf: overall });
  breakthroughFootHtml(acc, LEBRON_2013, { pool: POOL, ovrOf: overall, on: true, lang: "zh" });
  breakthroughFootHtml(acc, LEBRON_2013, { pool: POOL, ovrOf: overall, on: true, lang: "en" });
  assert.equal(JSON.stringify(acc), before);
});

test("foot HTML: off returns exactly empty; on returns only the readout", () => {
  const acc = richAccount();
  const off = breakthroughFootHtml(acc, LEBRON_2013, { pool: POOL, ovrOf: overall, on: false, lang: "zh" });
  assert.equal(off, "");
  const on = breakthroughFootHtml(acc, LEBRON_2013, { pool: POOL, ovrOf: overall, on: true, lang: "zh" });
  assert.ok(on.startsWith('<div class="breakthrough-readout">'));
  assert.match(on, /突破 · 传奇 12球魂/);
  assert.match(on, /★3\/5/);
  assert.match(on, /球魂 7\/12（还差 5）/);
  assert.match(on, /版本 2\/3/);
  assert.match(on, /最近3场 场均 12分 12.7板 2助/);
  assert.match(on, /最强：篮板/);
  assert.match(on, /本命 Lv\.2/);
  assert.match(on, /已训练/);
  assert.match(on, /领悟 1 技/);
  // A ★5 card with enough souls reads maxed on both legs.
  const maxed = breakthroughFootHtml(acc, RODMAN_1996, { pool: POOL, ovrOf: overall, on: true, lang: "zh" });
  assert.match(maxed, /★5 已满/);
  assert.match(maxed, /球魂 5\/5/);
  assert.doesNotMatch(maxed, /还差/);
});

test("foot HTML: English copy has no Chinese residue", () => {
  const acc = richAccount();
  const en = breakthroughFootHtml(acc, LEBRON_2013, { pool: POOL, ovrOf: overall, on: true, lang: "en" });
  assert.match(en, /Breakthrough · Legend 12 souls/);
  assert.match(en, /Souls 7\/12 \(need 5 more\)/);
  assert.match(en, /Versions 2\/3/);
  assert.match(en, /Strongest: rebounding/);
  assert.match(en, /Favourite Lv\.2/);
  assert.doesNotMatch(en, /[\u4e00-\u9fff]/);
  const none = breakthroughFootHtml(acc, RODMAN_1996, { pool: POOL, ovrOf: overall, on: true, lang: "en" });
  assert.match(none, /Growth: no record yet/);
});
