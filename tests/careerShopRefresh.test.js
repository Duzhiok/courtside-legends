import test from "node:test";
import assert from "node:assert/strict";
import { seasonToCard, PLAYERS } from "../js/data/players.js";
import {
  buildAffordableShop,
  careerRefreshCost,
  deficitPositions,
  positionCounts,
  primaryPos,
  shopFit,
} from "../js/engine/careerEconomy.js";
import { listBuyableSkillPacks, rollSkillShopOffers } from "../js/data/skills.js";
import { playerPrice } from "../js/data/intangibles.js";
import { withRng } from "../js/core/rng.js";
import { seededStream } from "../js/core/seededRandom.js";

/**
 * T3 refresh-pool tuning (R54): gap-weighted shop, affordable floor,
 * free refresh while short-handed, fit badges, skill-pool binding.
 */
test("deficitPositions: below-target slots, scarcest first", () => {
  const team = [
    { pos: "PG" },
    { pos: "PG" },
    { pos: "SG" },
  ];
  assert.deepEqual(deficitPositions(team), ["SF", "PF", "C", "SG"]);
  assert.equal(positionCounts(team).PG, 2);
  assert.equal(primaryPos({ pos: "PG/SG" }), "PG");
  assert.equal(primaryPos({ playPos: "C", pos: "PF" }), "C");
});

test("shopFit: gap position beats tactic match, otherwise null", () => {
  const thinTeam = [{ pos: "PG" }, { pos: "PG" }, { pos: "SG" }];
  assert.equal(shopFit({ pos: "C", archetype: "connector" }, thinTeam, ["connector"]), "need");
  const fullTeam = [];
  for (const pos of ["PG", "SG", "SF", "PF", "C"]) fullTeam.push({ pos }, { pos });
  assert.equal(shopFit({ pos: "C", archetype: "connector" }, fullTeam, ["connector"]), "tactic");
  assert.equal(shopFit({ pos: "C", archetype: "iso_scorer" }, fullTeam, ["connector"]), null);
  assert.equal(shopFit(null, fullTeam, ["connector"]), null);
});

// B340 deflake: the probabilistic tests below run under
// withRng(seededStream(fixed seed)) -- shelf selection in
// buildAffordableShop / rollSkillShopOffers draws only via core rand(),
// so a fixed seed makes every shelf deterministic. Assertion bounds and
// refresh counts are unchanged; unseeded, "gap position PG never appeared
// in 3 refreshes" flaked in CI run 51770935075 on otherwise-green code.
// (rollSkillShopOffers' final shuffle(picks) still permutes display order
// via Math.random; no assertion here reads order.)
function synthCard(i, pos, ppg) {
  return seasonToCard({
    bref: `shopref${pos}${i}`,
    id: `shopref${pos}${i}-2020-syn`,
    name: `Shop Ref ${pos} ${i}`,
    season: 2020,
    team: "SYN",
    pos,
    gp: 70,
    mpg: 28,
    ppg,
    rpg: 5,
    apg: 3,
    spg: 1,
    bpg: 0.5,
    tpg: 2,
    fg: 0.45,
    tp: 0.35,
    ft: 0.8,
    fga: 12,
    tpa: 4,
    src: "test",
  });
}

test("buildAffordableShop: at least two thirds affordable at low gold", () => withRng(seededStream(20261225), () => {
  const originalLength = PLAYERS.length;
  const synthetic = Array.from({ length: 40 }, (_, i) => synthCard(i, "SF", 4 + i));
  PLAYERS.push(...synthetic);
  try {
    const shop = buildAffordableShop({ gold: 200, used: new Set(), shop: [] }, 12);
    assert.equal(shop.length, 12);
    const affordable = shop.filter((p) => playerPrice(p) <= 200).length;
    assert.ok(affordable >= 8, `affordable ${affordable}/12 at gold 200`);
    const people = shop.map((p) => p.bref).filter(Boolean);
    assert.equal(new Set(people).size, people.length, "no duplicate person on one shelf");
  } finally {
    PLAYERS.splice(originalLength);
  }
}));

test("buildAffordableShop: the shelf is random, not gap-weighted", () => withRng(seededStream(20261226), () => {
  const originalLength = PLAYERS.length;
  const synthetic = [];
  for (const pos of ["PG", "SG", "SF", "PF", "C"]) {
    for (let i = 0; i < 60; i++) synthetic.push(synthCard(2000 + synthetic.length, pos, 1 + (i % 25)));
  }
  PLAYERS.push(...synthetic);
  try {
    // Owner 2026-12-02: no gap-filling, fully random is more fun. The team
    // no longer skews the shelf at all — a team of 11 PGs and an empty team
    // both get mixed shelves, and the gap position is neither forced in nor
    // kept out.
    const guards = Array.from({ length: 11 }, (_, i) => synthCard(3000 + i, "PG", 10 + i));
    const teams = [{ players: guards }, {}];
    for (const team of teams) {
      let sawPG = false;
      for (let r = 0; r < 3; r++) {
        const shop = buildAffordableShop(
          { gold: 600, used: new Set(), shop: [], team },
          12,
        );
        assert.equal(shop.length, 12);
        const counts = {};
        for (const p of shop) {
          const pos = primaryPos(p);
          counts[pos] = (counts[pos] || 0) + 1;
        }
        const most = Math.max(...Object.values(counts));
        assert.ok(most <= 6, `one position took ${most}/12`);
        assert.ok(Object.keys(counts).length >= 2, "single-position shelf");
        if (counts.PG) sawPG = true;
      }
      assert.ok(sawPG, "gap position PG never appeared in 3 refreshes");
    }
  } finally {
    PLAYERS.splice(originalLength);
  }
}));

test("buildAffordableShop: a single deficit position cannot take over the whole shelf", () => withRng(seededStream(20261227), () => {
  const originalLength = PLAYERS.length;
  // 60 cards per position so every price band has every position in stock.
  const synthetic = [];
  for (const pos of ["PG", "SG", "SF", "PF", "C"]) {
    for (let i = 0; i < 60; i++) synthetic.push(synthCard(1000 + synthetic.length, pos, 1 + (i % 25)));
  }
  PLAYERS.push(...synthetic);
  try {
    // Roster full everywhere except PG: PG is the only deficit position.
    // The old uncapped deficit-first fill returned 11–12/12 PGs on every
    // refresh (user report 2026-12-02: gold-challenge market all PG).
    // The shop is fully random now (owner 2026-12-02), so this only pins
    // the remaining guard: no position takes more than half the shelf.
    const team = [];
    for (const pos of ["SG", "SF", "PF", "C"]) team.push({ pos }, { pos });
    let sawPG = false;
    for (let r = 0; r < 5; r++) {
      const shop = buildAffordableShop(
        { gold: 600, used: new Set(), shop: [], team: { players: team } },
        12,
      );
      assert.equal(shop.length, 12);
      const counts = {};
      for (const p of shop) {
        const pos = primaryPos(p);
        counts[pos] = (counts[pos] || 0) + 1;
      }
      const most = Math.max(...Object.values(counts));
      assert.ok(most <= 6, `refresh ${r + 1}: one position took ${most}/12`);
      assert.ok(Object.keys(counts).length >= 2, `refresh ${r + 1}: single-position shelf`);
      if (counts.PG) sawPG = true;
    }
    assert.ok(sawPG, "gap position PG never appeared in 5 refreshes");
  } finally {
    PLAYERS.splice(originalLength);
  }
}));

test("careerRefreshCost: free while short-handed, base otherwise", () => {
  const short = { kind: "career", team: { players: Array(7).fill({}) } };
  const full = { kind: "career", team: { players: Array(8).fill({}) } };
  const duel = { kind: "duel", team: { players: [] } };
  assert.equal(careerRefreshCost(short, 50), 0);
  assert.equal(careerRefreshCost(full, 50), 50);
  assert.equal(careerRefreshCost(duel, 50), 50);
  assert.equal(careerRefreshCost(null, 50), 50);
});

test("rollSkillShopOffers: avoided skills lose to fresh ones", () => withRng(seededStream(20261228), () => {
  const all = listBuyableSkillPacks().map((s) => s.id);
  assert.ok(all.length > 10, `buyable skills ${all.length}`);
  // Keep the durability trio + 3 more un-avoided so the 50% durability
  // fast-path cannot smuggle an avoided skill onto the shelf.
  const trio = ["iron_lungs", "motor_engine", "iron_body"];
  for (const id of trio) assert.ok(all.includes(id), `durability skill buyable: ${id}`);
  const keep = new Set([...trio, ...all.filter((id) => !trio.includes(id)).slice(0, 3)]);
  assert.equal(keep.size, 6);
  const avoid = new Set(all.filter((id) => !keep.has(id)));
  for (let i = 0; i < 5; i++) {
    const offers = rollSkillShopOffers(6, [], avoid);
    assert.equal(offers.length, 6);
    for (const o of offers) assert.ok(keep.has(o.id), `avoided skill offered: ${o.id}`);
  }
}));

test("rollSkillShopOffers: no pack dominates the shelf (the endurance trio used to be on ~52% of shelves)", () => withRng(seededStream(20261229), () => {
  const trio = new Set(["iron_lungs", "motor_engine", "iron_body"]);
  const N = 2000;
  const seen = new Map();
  let withTrio = 0;
  let previous = [];
  for (let i = 0; i < N; i += 1) {
    const shelf = rollSkillShopOffers(6, previous).map((o) => o.id); // a refresh avoids the last shelf, like the game
    previous = shelf;
    if (shelf.some((id) => trio.has(id))) withTrio += 1;
    for (const id of shelf) seen.set(id, (seen.get(id) || 0) + 1);
  }
  // Fair share is ~8% per pack (6 slots / 76 packs). Generous bounds: the old rolls gave 52% / 23%.
  assert.ok(withTrio / N < 0.25, `endurance trio on ${(withTrio / N * 100).toFixed(1)}% of shelves`);
  const most = Math.max(...seen.values()) / N;
  assert.ok(most < 0.2, `most common pack is on ${(most * 100).toFixed(1)}% of shelves`);
}));
