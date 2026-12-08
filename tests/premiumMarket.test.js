import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLAYERS, cardForRow, overall } from "../js/data/players.js";
import { COACHES, isLegendCoach } from "../js/data/coaches.js";
import { skillRarity, listBuyableSkillPacks, offerFromPack } from "../js/data/skills.js";
import { buySkillOffer } from "../js/engine/skillShopPurchase.js";
import { playerPrice } from "../js/data/intangibles.js";
import {
  PREMIUM_KINDS,
  PREMIUM_KIND_IDS,
  previewPremium,
  bandCheapest,
  premiumBlocker,
  featuredCoachIds,
  refreshPremium,
  storedPremium,
  takePremium,
} from "../js/career/premiumMarket.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
if (!PLAYERS.length) PLAYERS.push(...ROWS.map(cardForRow)); // node never loads the pool lazily

const lcg = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); };
const career = (gold, extra = {}) => ({ kind: "career", gold, team: { players: [] }, used: new Set(), ...extra });

test("the table is complete: six kinds, each with a positive fee and a guarantee size", () => {
  assert.deepEqual([...PREMIUM_KIND_IDS].sort(), ["coach_famous", "coach_legend", "player_allstar", "player_legend", "skill_legend", "skill_premium"]);
  for (const id of PREMIUM_KIND_IDS) {
    assert.ok(PREMIUM_KINDS[id].fee > 0 && PREMIUM_KINDS[id].count >= 1, id);
  }
});

test("fees are owner-calibrated (2026-12-06): legend players ¤300, all-stars ¤100", () => {
  assert.equal(PREMIUM_KINDS.player_legend.fee, 300);
  assert.equal(PREMIUM_KINDS.player_allstar.fee, 100);
});

test("players: a premium refresh re-rolls the ordinary shelf and adds ONE featured card of the band (owner 2026-12-06)", () => {
  const oldShop = PLAYERS.slice(0, 8);
  const c = career(5000, { shop: oldShop.map((p) => ({ ...p })) });
  const first = refreshPremium(c, "player_allstar", { rng: lcg(7) });
  assert.ok(first.ok);
  assert.equal(first.offer.items.length, 1, "one featured card, not a shelf of two");
  const featured = first.offer.items[0];
  assert.ok(PREMIUM_KINDS.player_allstar.inBand(featured.item), "the featured card is of the band");
  assert.ok(featured.affordable && featured.price <= 5000 - PREMIUM_KINDS.player_allstar.fee, "affordable after the full fee");
  assert.equal(c.gold, 5000 - PREMIUM_KINDS.player_allstar.fee, "each refresh charges once");
  assert.equal(c.shop.length, 8, "the ordinary shelf is re-rolled to its usual 8");
  assert.ok(!c.shop.some((p) => p.id === featured.id), "the featured card is not on the ordinary shelf");
  assert.ok(!c.shop.some((p) => p.bref && p.bref === featured.item.bref), "not even another season of the same man");
  assert.ok(!c.shop.some((p) => oldShop.some((o) => o.id === p.id)), "the new shelf is a fresh roll, not the old one");
  assert.deepEqual(storedPremium(c, "player_allstar").items.map((x) => x.id), [featured.id]);
  assert.equal(c.premium.player_allstar.refreshes, 1);
});

test("players: after buying the featured card, a refresh rolls a fresh featured card and re-rolls the shelf again", () => {
  const c = career(5000);
  const first = refreshPremium(c, "player_legend", { rng: lcg(3) });
  assert.equal(first.offer.items.length, 1);
  assert.ok(takePremium(c, "player_legend", first.offer.items[0].id));
  const second = refreshPremium(c, "player_legend", { rng: lcg(4) });
  assert.ok(second.ok);
  assert.equal(second.offer.items.length, 1);
  assert.equal(c.premium.player_legend.refreshes, 2);
  assert.equal(c.gold, 5000 - 2 * PREMIUM_KINDS.player_legend.fee);
  assert.equal(c.shop.length, 8);
});

test("players: when the band is empty the refresh is refused without charging — and the ordinary shelf is left alone", () => {
  const c = career(5000, { shop: PLAYERS.slice(0, 8).map((p) => ({ ...p })) });
  const before = c.shop.map((p) => p.id);
  const r = refreshPremium(c, "player_legend", { rng: lcg(2), pool: [] });
  assert.deepEqual([r.ok, r.error, c.gold], [false, "band-exhausted", 5000]);
  assert.deepEqual(c.shop.map((p) => p.id), before, "a refused refresh changes nothing");
  // one person left in the band is not "exhausted": the same featured card may show again (the shelf still re-rolls)
  const one = [PLAYERS.find(PREMIUM_KINDS.player_legend.inBand)];
  const first = refreshPremium(c, "player_legend", { rng: lcg(1), pool: one });
  assert.ok(first.ok && first.offer.items.length === 1);
  const second = refreshPremium(c, "player_legend", { rng: lcg(2), pool: one });
  assert.ok(second.ok && second.offer.items[0].id === first.offer.items[0].id);
});

test("skills still re-roll the whole shelf on every refresh (the featured slot is players only)", () => {
  const c = career(5000);
  const first = refreshPremium(c, "skill_premium", { rng: lcg(5) });
  assert.ok(first.ok);
  // a skill refresh is a fresh preview: same stream, same offer as previewPremium on an identical career
  const preview = previewPremium("skill_premium", career(5000), { rng: lcg(5) });
  assert.deepEqual(first.offer.items.map((x) => x.id), preview.items.map((x) => x.id));
  const second = refreshPremium(c, "skill_premium", { rng: lcg(6) });
  const preview2 = previewPremium("skill_premium", career(5000 - PREMIUM_KINDS.skill_premium.fee), { rng: lcg(6) });
  assert.deepEqual(second.offer.items.map((x) => x.id), preview2.items.map((x) => x.id), "no card is kept back: the whole shelf is re-rolled");
});

test("GUARANTEE: with money, a player refresh always shows `count` cards of the band, one per person, all affordable", () => {
  for (const kind of ["player_allstar", "player_legend"]) {
    const k = PREMIUM_KINDS[kind];
    for (let seed = 1; seed <= 150; seed++) {
      const o = previewPremium(kind, career(2000), { rng: lcg(seed) });
      assert.equal(o.items.length, k.count, `${kind} seed ${seed}`);
      assert.ok(o.guarantee.met && o.guarantee.reason === "ok");
      assert.equal(new Set(o.items.map((x) => x.item.bref)).size, o.items.length, "two seasons of one man");
      for (const x of o.items) {
        assert.ok(k.inBand(x.item), `${kind}: ${overall(x.item)} is outside the band`);
        assert.ok(x.affordable && x.price <= 2000 - k.fee);
      }
    }
  }
});

test("the bands are what they say: all-star 85-92, legend 93+, and they do not overlap (owner 2026-12-06)", () => {
  const a = PLAYERS.filter(PREMIUM_KINDS.player_allstar.inBand), l = PLAYERS.filter(PREMIUM_KINDS.player_legend.inBand);
  assert.ok(a.length > 100 && l.length > 40);
  assert.ok(a.every((p) => overall(p) >= 85 && overall(p) < 93));
  assert.ok(l.every((p) => overall(p) >= 93));
});

test("BUYING POWER: a refresh that could show nothing you can afford is refused BEFORE it charges", () => {
  const c = career(PREMIUM_KINDS.player_legend.fee + 10);
  assert.equal(premiumBlocker("player_legend", c), "short");
  const r = refreshPremium(c, "player_legend");
  assert.deepEqual([r.ok, r.error, c.gold], [false, "short", PREMIUM_KINDS.player_legend.fee + 10]);
  assert.equal(premiumBlocker("player_legend", career(PREMIUM_KINDS.player_legend.fee - 1)), "fee");
  assert.equal(premiumBlocker("player_allstar", { kind: "quick", gold: 9999 }), "not-career");
});

test("when only some cards are affordable the featured one is the cheapest affordable; a dear-only band shows the cheapest dear, flagged", () => {
  const band = PLAYERS.filter(PREMIUM_KINDS.player_allstar.inBand);
  const byPrice = new Map();
  for (const p of band) if (!byPrice.has(p.bref)) byPrice.set(p.bref, p);
  const three = [...byPrice.values()].sort((a, b) => playerPrice(a) - playerPrice(b)).filter((p, i, a) => i === 0 || playerPrice(p) > playerPrice(a[0])).slice(0, 3);
  assert.equal(three.length, 3);
  const left = playerPrice(three[0]); // exactly enough for the cheapest, not for the others
  const c = career(PREMIUM_KINDS.player_allstar.fee + left);
  const o = previewPremium("player_allstar", c, { pool: three, rng: lcg(1) });
  assert.equal(o.items.length, 1, "one featured card");
  assert.deepEqual(o.items.map((x) => x.affordable), [true]);
  assert.equal(o.items[0].id, three[0].id, "the cheapest affordable one");
  assert.deepEqual([o.guarantee.met, o.guarantee.affordableCount], [true, 1]);
  // nothing affordable: the preview still shows the cheapest of the band, flagged — the blocker refuses this in a real refresh
  const poor = previewPremium("player_allstar", career(PREMIUM_KINDS.player_allstar.fee + left - 1), { pool: three, rng: lcg(1) });
  assert.equal(poor.items.length, 1);
  assert.deepEqual(poor.items.map((x) => x.affordable), [false]);
  assert.equal(poor.items[0].id, three[0].id, "the cheapest of the rest, so the player sees what to save for");
  assert.equal(poor.guarantee.affordableCount, 0);
});

test("the band can run out: the guarantee then says so instead of faking cards", () => {
  const one = [PLAYERS.find(PREMIUM_KINDS.player_legend.inBand)];
  const o = previewPremium("player_legend", career(5000), { pool: one });
  assert.equal(o.items.length, 1);
  assert.deepEqual([o.guarantee.met, o.guarantee.reason], [true, "ok"], "one person left still fills the one featured slot");
  const none = previewPremium("player_legend", career(5000), { pool: [] });
  assert.equal(none.items.length, 0);
  assert.deepEqual([none.guarantee.met, none.guarantee.reason], [false, "band-exhausted"]);
  assert.equal(premiumBlocker("player_legend", career(5000), { pool: [] }), "band-exhausted");
});

test("never offers a man already on the roster (any season) or already bought this run", () => {
  const star = PLAYERS.find(PREMIUM_KINDS.player_legend.inBand);
  const sameMan = PLAYERS.filter((p) => p.bref === star.bref && p.id !== star.id);
  assert.ok(sameMan.length >= 1 && sameMan.some(PREMIUM_KINDS.player_legend.inBand), "he has another legend-band season that must NOT be offered");
  // on the roster only (not in `used`): the other seasons are kept off the shelf by the person check alone
  const onRoster = career(5000, { team: { players: [star] } });
  const pool = [...sameMan.filter(PREMIUM_KINDS.player_legend.inBand), PLAYERS.find((p) => p.bref !== star.bref && PREMIUM_KINDS.player_legend.inBand(p))];
  for (let seed = 1; seed <= 60; seed++) {
    const o = previewPremium("player_legend", onRoster, { rng: lcg(seed), pool });
    assert.ok(o.items.every((x) => x.item.bref !== star.bref));
  }
  // and bought this run (in `used`, not on the roster): that exact card is off the shelf
  const bought = career(5000, { used: new Set([star.id]) });
  for (let seed = 1; seed <= 60; seed++) assert.ok(previewPremium("player_legend", bought, { rng: lcg(seed) }).items.every((x) => x.id !== star.id));
});

test("refresh charges the fee exactly once and the offer survives a reload (no free re-roll)", () => {
  const c = career(1000);
  const r = refreshPremium(c, "player_allstar", { rng: lcg(7) });
  assert.ok(r.ok);
  assert.equal(c.gold, 1000 - PREMIUM_KINDS.player_allstar.fee);
  const ids = r.offer.items.map((x) => x.id);
  const reloaded = structuredClone(c);
  assert.deepEqual(storedPremium(reloaded, "player_allstar").items.map((x) => x.id), ids);
  assert.equal(reloaded.gold, c.gold, "reading the stored offer is free");
  // second refresh is a second charge and a new count
  refreshPremium(c, "player_allstar", { rng: lcg(8) });
  assert.equal(c.gold, 1000 - 2 * PREMIUM_KINDS.player_allstar.fee);
  assert.equal(c.premium.player_allstar.refreshes, 2);
});

test("a bought card leaves the stored offer (and the offer drops it even if the caller forgets)", () => {
  const c = career(1500);
  const { offer } = refreshPremium(c, "player_legend", { rng: lcg(3) });
  assert.equal(offer.items.length, 1, "one featured card");
  const [first] = offer.items;
  assert.ok(takePremium(c, "player_legend", first.id));
  assert.equal(takePremium(c, "player_legend", first.id), false, "idempotent");
  assert.deepEqual(storedPremium(c, "player_legend").items, []);
  const second = refreshPremium(c, "player_legend", { rng: lcg(4) });
  assert.ok(second.ok && second.offer.items.length === 1);
  c.used.add(second.offer.items[0].id); // bought through the ordinary route
  assert.equal(storedPremium(c, "player_legend").items.length, 0);
});

test("deterministic: the same random stream gives the same offer", () => {
  const a = previewPremium("player_allstar", career(2000), { rng: lcg(42) }).items.map((x) => x.id);
  const b = previewPremium("player_allstar", career(2000), { rng: lcg(42) }).items.map((x) => x.id);
  assert.deepEqual(a, b);
});

test("coaches: legend = hall of fame and up (3 today), famous = the other named coaches; the two bands do not overlap", () => {
  const legendBand = COACHES.filter(PREMIUM_KINDS.coach_legend.inBand), famousBand = COACHES.filter(PREMIUM_KINDS.coach_famous.inBand);
  assert.ok(legendBand.length >= 1 && famousBand.length >= 1);
  assert.ok(legendBand.every((x) => isLegendCoach(x) && ["hof", "nba50"].includes(x.hiddenTier)));
  assert.ok(famousBand.every((x) => isLegendCoach(x) && !["hof", "nba50"].includes(x.hiddenTier)));
  assert.ok(!legendBand.some((x) => famousBand.includes(x)));
  assert.ok(!COACHES.filter((x) => !isLegendCoach(x)).some((x) => legendBand.includes(x) || famousBand.includes(x)), "generic coaches are in neither premium band");
  const famous = previewPremium("coach_famous", career(2000), { rng: lcg(1) });
  assert.equal(famous.items.length, 1);
  const mine = famous.items[0].item;
  const c = career(2000, { team: { players: [], coach: { id: mine.id } } });
  for (let s = 1; s <= 40; s++) assert.notEqual(previewPremium("coach_famous", c, { rng: lcg(s) }).items[0]?.id, mine.id, "current coach is not offered back");
  const hired = career(2000, { hiredCoachIds: legendBand.map((x) => x.id) });
  assert.equal(premiumBlocker("coach_legend", hired), "band-exhausted", "once every legend coach has been hired the refresh is refused, not charged");
});

test("skills: premium = epic, legend = legendary; a skill the roster already has is not offered", () => {
  const premium = previewPremium("skill_premium", career(2000), { rng: lcg(5) });
  assert.equal(premium.items.length, PREMIUM_KINDS.skill_premium.count);
  assert.ok(premium.items.every((x) => skillRarity(x.item) === "epic"));
  const legend = previewPremium("skill_legend", career(2000), { rng: lcg(5) });
  assert.ok(legend.items.every((x) => ["legendary", "mythic"].includes(skillRarity(x.item))));
  // the top rarity must be reachable: with the whole pool, mythic packs show up over seeds (they used to be in NO band)
  const seen = new Set();
  for (let s = 1; s <= 80; s++) for (const x of previewPremium("skill_legend", career(5000), { rng: lcg(s) }).items) seen.add(skillRarity(x.item));
  assert.deepEqual([...seen].sort(), ["legendary", "mythic"]);
  assert.ok(!listBuyableSkillPacks().some((p) => skillRarity(p) === "mythic" && !PREMIUM_KINDS.skill_legend.inBand(p)), "no mythic pack is left out of every band");
  const have = listBuyableSkillPacks().find((p) => skillRarity(p) === "epic").id;
  const c = career(2000, { team: { players: [{ id: "x", skills: [have] }] } });
  for (let s = 1; s <= 40; s++) assert.ok(previewPremium("skill_premium", c, { rng: lcg(s) }).items.every((x) => x.id !== have));
});

test("an unknown kind is an error, not an empty shelf", () => {
  assert.throws(() => previewPremium("player_mythic", career(1000)), /unknown premium kind/);
  assert.equal(premiumBlocker("player_mythic", career(1000)), "unknown");
});

test("a skill already bought into the skill library is not offered again", () => {
  const have = listBuyableSkillPacks().find((p) => skillRarity(p) === "epic").id;
  const c = career(2000, { skillInventory: [{ id: have }] });
  for (let s = 1; s <= 60; s++) assert.ok(previewPremium("skill_premium", c, { rng: lcg(s) }).items.every((x) => x.id !== have));
});

test("bandCheapest is the number a 'cannot afford' message needs", () => {
  const pool = PLAYERS.filter(PREMIUM_KINDS.player_legend.inBand);
  const cheapest = Math.min(...pool.map(playerPrice));
  assert.equal(bandCheapest("player_legend", career(1)), cheapest);
  assert.equal(bandCheapest("player_legend", career(1), { pool: [] }), null);
  assert.equal(bandCheapest("nope", career(1)), null);
});

test("a premium skill is bought through the SAME rules as a shelf one: price, library, no shelf side effect", () => {
  const pack = listBuyableSkillPacks().find((p) => skillRarity(p) === "epic");
  const offer = offerFromPack(pack, "zh");
  const c = career(1000, { skillShop: [{ id: "keep-me", cost: 1 }], skillInventory: [] });
  const r = buySkillOffer(c, pack.id, { offer });
  assert.ok(r.ok);
  assert.deepEqual([c.gold, c.skillInventory.map((x) => x.id), c.skillShop.map((x) => x.id)], [1000 - offer.cost, [pack.id], ["keep-me"]]);
  const poor = career(offer.cost - 1);
  const no = buySkillOffer(poor, pack.id, { offer });
  assert.deepEqual([no.ok, no.reason, poor.gold], [false, "short", offer.cost - 1]);
  assert.equal(buySkillOffer(career(1000), pack.id).reason, "not-on-shelf", "without an explicit offer the old behaviour is unchanged");
});

test("B227: a coach the ordinary shelf already offers is never offered again by a premium shelf (one man, one price)", () => {
  const famousBand = COACHES.filter(PREMIUM_KINDS.coach_famous.inBand), legendBand = COACHES.filter(PREMIUM_KINDS.coach_legend.inBand);
  const onShelf = famousBand[0];
  const c = career(2000, { coachShop: [{ id: onShelf.id, hireCost: 90 }] });
  for (let seed = 1; seed <= 40; seed++) assert.notEqual(previewPremium("coach_famous", c, { rng: lcg(seed) }).items[0]?.id, onShelf.id, `seed ${seed}`);
  const wholeBand = career(2000, { coachShop: legendBand.map((x) => ({ id: x.id })) });
  assert.equal(premiumBlocker("coach_legend", wholeBand), "band-exhausted", "when the ordinary shelf holds the whole band the refresh is refused, not charged");
});

test("B227: featuredCoachIds is the stored coach offers of the premium shelves, and only those", () => {
  const c = career(2000, { premium: { coach_famous: { items: [{ id: "a", price: 1 }] }, coach_legend: { items: [{ id: "b", price: 1 }] }, player_allstar: { items: [{ id: "p", price: 1 }] }, skill_legend: { items: [{ id: "s", price: 1 }] } } });
  assert.deepEqual([...featuredCoachIds(c)].sort(), ["a", "b"]);
  assert.equal(featuredCoachIds(null).size, 0);
  assert.equal(featuredCoachIds(career(0)).size, 0);
});

