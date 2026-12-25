// B307: js/myteam/ review. seasonRewards trusted corrupt numbers end to
// end: standings w=Infinity (a crafted 1e999 in the save slot) made
// goldEntitlement Infinity and grantSeasonGold paid Infinity into
// account.gold; w/l=NaN poisoned the entitlement and the returned total;
// a corrupt ledger entry (paid.games=Infinity) made gained NaN and total
// Infinity; string gold concatenated ("100" + 20 = "10020"). Corrupt
// counts now fall back to 0 / non-negative integers, corrupt gold to 0,
// and valid records pay exactly what they paid before.
import test from "node:test";
import assert from "node:assert/strict";
import { goldEntitlement, grantSeasonGold } from "../js/myteam/seasonRewards.js";

const season = (w, l, extra = {}) => ({
  myTeam: { seasonId: "mts_1", ownerAccountId: "acc_a", rules: { variant: "quick", seasonLength: 20 } },
  userTeamId: "LAS", phase: "regular", playoffs: null,
  standings: { LAS: { w, l } },
  ...extra,
});
const bank = (account) => ({ getAcc: () => account, saveAcc: () => {} });

test("anchor: a valid record earns and pays exactly as before", () => {
  assert.deepEqual(goldEntitlement(season(5, 2)), { games: 34, completion: 0, playoffs: 0, champion: 0 });
  const account = { id: "acc_a", gold: 100 };
  const r = grantSeasonGold(season(5, 2), bank(account));
  assert.equal(r.gained, 34);
  assert.equal(r.total, 34);
  assert.equal(account.gold, 134);
  assert.equal(grantSeasonGold(season(5, 2), bank(account)).gained, 0, "still idempotent");
});

test("Infinity/NaN/string wins and losses cannot mint or poison gold", () => {
  for (const [w, l] of [[Infinity, 0], [NaN, NaN], ["12", "8"], [undefined, null], [-3, -1]]) {
    assert.deepEqual(goldEntitlement(season(w, l)), { games: 0, completion: 0, playoffs: 0, champion: 0 },
      `w=${String(w)} l=${String(l)} earns no game gold`);
  }
  const account = { id: "acc_a", gold: 100 };
  const r = grantSeasonGold(season(Infinity, NaN), bank(account));
  assert.equal(r.gained, 0);
  assert.equal(r.total, 0);
  assert.equal(account.gold, 100, "gold is never Infinity/NaN");
});

test("fractional corrupt counts floor instead of paying fractional gold", () => {
  assert.equal(goldEntitlement(season(2.9, 1.9)).games, 2 * 6 + 1 * 2);
});

test("a corrupt ledger entry cannot make gained NaN or total Infinity", () => {
  const account = { id: "acc_a", gold: 100, myTeamGold: { mts_1: { games: Infinity, completion: NaN } } };
  const r = grantSeasonGold(season(3, 1), bank(account));
  assert.equal(r.gained, 20, "corrupt paid amounts count as 0, the real entitlement is paid once");
  assert.equal(r.total, 20);
  assert.equal(account.gold, 120);
  assert.equal(grantSeasonGold(season(3, 1), bank(account)).gained, 0, "and not twice");
});

test("corrupt account gold is replaced, never concatenated or poisoned", () => {
  for (const gold of ["100", NaN, Infinity, null, undefined]) {
    const account = { id: "acc_a", gold };
    const r = grantSeasonGold(season(1, 0), bank(account));
    assert.equal(r.gained, 6);
    assert.equal(account.gold, 6, `gold=${String(gold)} falls back to 0 before paying`);
  }
});

test("null opts do not throw (default params only guard undefined)", () => {
  assert.doesNotThrow(() => grantSeasonGold(null, null));
  assert.deepEqual(grantSeasonGold(null, null), { gained: 0, total: 0, parts: null });
});

// B334: a corrupt seasonId of "__proto__" was written onto the gold
// ledger with plain assignment, which sets the ledger's prototype
// instead of an own entry: JSON.stringify dropped it, so after a reload
// the same season paid its gold again (and again). Prototype-key
// seasonIds must ledger as own data and stay idempotent across reloads.
test("prototype-key seasonId ledgers as own data and never re-pays after reload", () => {
  for (const seasonId of ["__proto__", "constructor", "toString"]) {
    const st = season(5, 2);
    st.myTeam.seasonId = seasonId;
    let account = { id: "acc_a", gold: 100 };
    const r = grantSeasonGold(st, bank(account));
    assert.equal(r.gained, 34, `${seasonId} pays its real entitlement once`);
    assert.equal(account.gold, 134);
    assert.ok(Object.hasOwn(account.myTeamGold, seasonId), `${seasonId} is an own ledger entry`);
    assert.equal(Object.getPrototypeOf(account.myTeamGold), Object.prototype, "ledger prototype untouched");
    account = JSON.parse(JSON.stringify(account)); // reload: only own entries survive
    assert.equal(grantSeasonGold(st, bank(account)).gained, 0, `${seasonId} does not re-pay after reload`);
    assert.equal(account.gold, 134);
  }
});
