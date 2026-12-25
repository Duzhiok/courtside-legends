import test from "node:test";
import assert from "node:assert/strict";
import {
  SANDBOX_MAX,
  SANDBOX_MIN,
  addToSide,
  buildSandboxTeam,
  fillWithCopies,
} from "../js/modes/sandboxDuel.js";
import {
  autoFillFamilySide,
  brotherPools,
  buyIntoFamilySide,
  familyDuelPool,
  familyDuelShop,
  fatherSonPools,
  freshFamilySide,
} from "../js/modes/familyDuel.js";

const card = (id, extra = {}) => ({ id, bref: id, name: id, season: 2020, pos: "SF", ovr: 80, skills: [], ...extra });
const priced = (id, salaryMult = 1) =>
  card(id, { market: { salaryMult }, scoring: 60, defense: 60, pass: 60, rebound: 60 });
const five = () => Array.from({ length: 5 }, (_, i) => card(`c${i}`));

test("anchor: valid sandbox/family paths unchanged", () => {
  const team = buildSandboxTeam("A", five(), { slotOffset: 100 });
  assert.equal(team.players.length, 5);
  assert.equal(team.players[0].id, "c0~sbx100");
  assert.equal(addToSide([], card("x")).length, 1);
  assert.equal(fillWithCopies(card("x"), 3).length, 3);
  assert.equal(fillWithCopies(card("x")).length, SANDBOX_MIN);
  const pool = [priced("curryde01"), priced("curryst01")];
  assert.ok(familyDuelPool("fatherSon", "A", pool).some((p) => p.bref === "curryde01"));
  assert.ok(familyDuelPool("fatherSon", "B", pool).some((p) => p.bref === "curryst01"));
  const side = freshFamilySide("T");
  const shopPool = Array.from({ length: 15 }, (_, i) => priced(`s${i}`));
  assert.ok(familyDuelShop(shopPool, new Set(), 600).length > 0);
  assert.equal(buyIntoFamilySide(side, shopPool[0], shopPool).ok, true);
  assert.ok(side.gold < 600);
});

test("buildSandboxTeam: null opts/cards/entries and NaN bounds fall back, never a 1-player team", () => {
  assert.equal(buildSandboxTeam("A", five(), null).players.length, 5);
  assert.throws(() => buildSandboxTeam("A", null), /至少/);
  assert.throws(() => buildSandboxTeam("A", "abcde"), /至少/);
  assert.equal(buildSandboxTeam("A", [...five(), null]).players.length, 5);
  assert.throws(() => buildSandboxTeam("A", [card("only")], { min: NaN, max: NaN }), /至少/);
  assert.throws(
    () => buildSandboxTeam("A", Array.from({ length: SANDBOX_MAX + 1 }, (_, i) => card(`m${i}`)), { max: NaN }),
    /最多/,
  );
  const ids = buildSandboxTeam("A", five(), { slotOffset: NaN }).players.map((p) => p.id);
  assert.equal(new Set(ids).size, 5);
  assert.ok(!ids.some((id) => id.includes("NaN")));
  assert.equal(buildSandboxTeam("A", five(), { eraParity: true, pool: null }).players.length, 5);
});

test("addToSide: null side/card/opts and NaN max", () => {
  assert.equal(addToSide(null, card("x")).length, 1);
  assert.equal(addToSide([], card("x"), null).length, 1);
  assert.throws(() => addToSide([], null), /缺少球员/);
  let side = [];
  for (let i = 0; i < SANDBOX_MAX; i++) side = addToSide(side, card(`c${i}`), { max: NaN });
  assert.throws(() => addToSide(side, card("extra"), { max: NaN }), /最多/);
  assert.equal(addToSide([null], card("x"), { unique: true }).length, 2);
});

test("fillWithCopies: NaN/negative/Infinity count falls back to the default, null card rejected", () => {
  assert.equal(fillWithCopies(card("x"), NaN).length, SANDBOX_MIN);
  assert.equal(fillWithCopies(card("x"), -3).length, SANDBOX_MIN);
  assert.equal(fillWithCopies(card("x"), Infinity).length, SANDBOX_MIN);
  assert.throws(() => fillWithCopies(null), /缺少球员/);
});

test("parity model: same-length different pool does not reuse the stale model", () => {
  const old = card("old", { season: 1965, pos: "C", defense: 42, rebound: 90, iq: 80, heightCm: 216 });
  const ref = (id, defense) => card(id, { season: 1990, pos: "C", defense });
  const poolA = [old, ref("a1", 90), ref("a2", 95)];
  const poolB = [old, ref("b1", 45), ref("b2", 50)];
  const teamA = buildSandboxTeam("A", fillWithCopies(old), { eraParity: true, pool: poolA });
  const teamB = buildSandboxTeam("B", fillWithCopies(old), { eraParity: true, pool: poolB });
  assert.ok(teamA.players[0].defense > 80, `pool A lifts defense, got ${teamA.players[0].defense}`);
  assert.ok(teamB.players[0].defense <= 55, `pool B must not reuse pool A model, got ${teamB.players[0].defense}`);
});

test("familyDuelShop: null pool, array excludeIds, NaN size/gold, null entries", () => {
  assert.deepEqual(familyDuelShop(null, new Set(), 600), []);
  const pool = Array.from({ length: 15 }, (_, i) => priced(`s${i}`));
  const shop = familyDuelShop(pool, [pool[0].id, pool[1].id], 600, 8);
  assert.ok(shop.length > 0);
  assert.ok(!shop.some((p) => p.id === pool[0].id || p.id === pool[1].id));
  assert.ok(familyDuelShop(pool, new Set(), 600, NaN).length > 0);
  assert.ok(familyDuelShop(pool, new Set(), NaN).every((p) => p && typeof p.id === "string"));
  assert.ok(familyDuelShop([null, ...pool], new Set(), 600).every((p) => p && typeof p.id === "string"));
});

test("buyIntoFamilySide: null pool / missing players / NaN price never mints or poisons gold", () => {
  const pool = [priced("a"), priced("nan", "x"), priced("neg", -100)];
  assert.equal(buyIntoFamilySide(freshFamilySide("T"), pool[0], null).ok, false);
  assert.equal(buyIntoFamilySide({ name: "T", gold: 600 }, pool[0], pool).ok, false);
  assert.equal(buyIntoFamilySide({ name: "T", gold: 600, players: "nope" }, pool[0], pool).ok, false);
  const side = freshFamilySide("T");
  assert.equal(buyIntoFamilySide(side, pool[1], pool).ok, false);
  assert.equal(side.gold, 600);
  assert.equal(side.players.length, 0);
  const before = side.gold;
  assert.equal(buyIntoFamilySide(side, pool[2], pool).ok, true);
  assert.ok(side.gold <= before && Number.isFinite(side.gold), "buying must never add gold");
});

test("autoFillFamilySide: null side/pool, NaN price skipped, gold never increases or NaNs", () => {
  assert.equal(autoFillFamilySide(null, []), null);
  const side = freshFamilySide("T");
  assert.equal(autoFillFamilySide(side, null), side);
  assert.equal(side.players.length, 0);
  const pool = [priced("nan", "x"), priced("neg", -100), priced("ok")];
  autoFillFamilySide(side, pool);
  assert.ok(!side.players.some((p) => p.id === "nan"));
  assert.ok(Number.isFinite(side.gold) && side.gold <= 600);
  const broken = { name: "T", gold: 600 };
  assert.equal(autoFillFamilySide(broken, pool), broken);
});

test("familyDuelPool unknown side is empty (not silently B); pool sources tolerate null", () => {
  const pool = [priced("curryde01"), priced("curryst01")];
  assert.deepEqual(familyDuelPool("fatherSon", "C", pool), []);
  assert.deepEqual(familyDuelPool("brothers", undefined, pool), []);
  assert.deepEqual(fatherSonPools(null), { fathers: [], sons: [] });
  assert.deepEqual(brotherPools(null), { sideA: [], sideB: [] });
  const { fathers } = fatherSonPools([null, priced("curryde01")]);
  assert.ok(fathers.some((p) => p.bref === "curryde01"));
});
