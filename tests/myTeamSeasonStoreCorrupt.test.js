// B312 (B307 finding 10): the season/lineup stores and season rewards
// trusted corrupt inputs. An unknown variant built a 20-game season but
// wrote the bogus variant into rules, so the seasonStore shape gate then
// treated it as no save (built but unsavable) and goldEntitlement was
// null; clearMyTeamSeason(null) threw destructuring; saveMyTeamLineup
// threw on a non-function `now` and claimed ok:true even when the account
// write was refused/failed; grantSeasonGold threw on non-function
// getAcc/saveAcc and an array myTeamGold produced a ledger whose entries
// JSON.stringify silently drops (re-payable). Corrupt inputs now fall
// back to the existing defaults / no-op; valid inputs are unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";
import { ACCOUNTS_KEY, ACTIVE_ACCOUNT_KEY } from "../js/data/accountKeys.js";

globalThis.localStorage = createMemoryStorage();

const { installRealCards, realCards } = await import("./helpers/realGame.js");
const { overall } = await import("../js/data/players.js");
const { createAccount, getAccount, saveAccount, setActiveAccountId } = await import("../js/data/account.js");
const { autoLineup } = await import("../js/myteam/lineup.js");
const { buildMyTeamSeason } = await import("../js/myteam/mySeason.js");
const seasonStore = await import("../js/myteam/seasonStore.js");
const lineupStore = await import("../js/myteam/lineupStore.js");
const { goldEntitlement, grantSeasonGold } = await import("../js/myteam/seasonRewards.js");
const own = await import("../js/data/saveOwnership.js");

const STARS = ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01", "olajuha01", "garneke01"];
installRealCards(...STARS);
const peak = (b) => realCards(b).sort((a, b) => overall(b) - overall(a))[0];
const acct = (id = "acc-a", extra = {}) => ({ id, name: "Zed", playerIds: STARS.map((b) => peak(b).id), cardMods: {}, gold: 5, tacticId: "balanced", ...extra });

function device(...ids) {
  own._resetOwnershipForTests();
  const storage = createMemoryStorage({ [ACCOUNTS_KEY]: JSON.stringify({ accounts: ids.map((id) => ({ id })) }) });
  globalThis.localStorage = storage;
  storage.setItem(ACTIVE_ACCOUNT_KEY, ids[0]);
  own.stampLegacySaves({}, storage);
  return storage;
}

const rewardSeason = (variant = "quick") => ({
  myTeam: { seasonId: "mts_1", ownerAccountId: "acc_a", rules: { variant, seasonLength: 20 } },
  userTeamId: "LAS", phase: "regular", playoffs: null,
  standings: { LAS: { w: 1, l: 0 } },
});

test("anchor: valid variants, lineup save and gold grant behave exactly as before", () => {
  const storage = device("acc-a");
  const quick = buildMyTeamSeason(acct(), { variant: "quick", seed: 7 });
  assert.equal(quick.ok, true);
  assert.equal(quick.season.myTeam.rules.variant, "quick");
  assert.equal(quick.season.myTeam.rules.seasonLength, 20);
  assert.deepEqual(seasonStore.saveMyTeamSeason(quick.season, storage), { ok: true });
  assert.equal(seasonStore.loadMyTeamSeason(storage).myTeam.seasonId, quick.season.myTeam.seasonId);
  const full = buildMyTeamSeason(acct(), { variant: "full", seed: 7 });
  assert.equal(full.season.myTeam.rules.variant, "full");
  assert.equal(full.season.myTeam.rules.seasonLength, 82);
  assert.deepEqual(goldEntitlement(rewardSeason()), { games: 6, completion: 0, playoffs: 0, champion: 0 });
});

test("unknown variant falls back to the default quick season: savable, loadable, rewardable", () => {
  for (const variant of ["bogus", "__proto__", "constructor", 42, null]) {
    const storage = device("acc-a");
    const r = buildMyTeamSeason(acct(), { variant, seed: 7 });
    assert.equal(r.ok, true, `variant=${String(variant)} still builds`);
    assert.equal(r.season.myTeam.rules.variant, "quick", `variant=${String(variant)} records the default, not the bogus value`);
    assert.equal(r.season.myTeam.rules.seasonLength, 20);
    assert.equal(r.season.rsGames, 20);
    assert.deepEqual(seasonStore.saveMyTeamSeason(r.season, storage), { ok: true }, "built season can actually be saved");
    assert.equal(seasonStore.loadMyTeamSeason(storage).myTeam.seasonId, r.season.myTeam.seasonId);
    assert.deepEqual(goldEntitlement(r.season), { games: 0, completion: 0, playoffs: 0, champion: 0 });
  }
});

test("clearMyTeamSeason(null) clears the player's own slot instead of throwing", () => {
  const storage = device("acc-a");
  const { season } = buildMyTeamSeason(acct(), { variant: "quick", seed: 7 });
  assert.deepEqual(seasonStore.saveMyTeamSeason(season, storage), { ok: true });
  assert.doesNotThrow(() => seasonStore.clearMyTeamSeason(null, storage));
  assert.equal(seasonStore.hasMyTeamSeason(storage), false);
});

test("saveMyTeamLineup with a non-function now falls back to the real clock", () => {
  device("acc-a");
  const acc = createAccount("B312");
  setActiveAccountId(acc.id);
  saveAccount({ ...getAccount(acc.id), playerIds: acct().playerIds });
  const draft = autoLineup(getAccount(acc.id));
  for (const now of ["soon", 42, null, () => NaN, () => { throw new Error("clock broke"); }]) {
    const res = lineupStore.saveMyTeamLineup(acc.id, draft, now);
    assert.equal(res.ok, true, `now=${String(now)} does not throw`);
    assert.ok(Number.isFinite(res.lineup.savedAt), "savedAt is a real timestamp");
  }
});

test("saveMyTeamLineup reports failure instead of ok:true when the account write fails", () => {
  const storage = device("acc-a");
  const acc = createAccount("B312q");
  setActiveAccountId(acc.id);
  saveAccount({ ...getAccount(acc.id), playerIds: acct().playerIds });
  const draft = autoLineup(getAccount(acc.id));
  const realSet = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (key === ACCOUNTS_KEY) throw new Error("QuotaExceededError");
    return realSet(key, value);
  };
  let res;
  assert.doesNotThrow(() => { res = lineupStore.saveMyTeamLineup(acc.id, draft, () => 42); });
  assert.deepEqual(res, { ok: false, reason: "storage" });
  storage.setItem = realSet;
  assert.equal(getAccount(acc.id).myTeamLineup, undefined, "nothing was persisted, and the result says so");
});

test("grantSeasonGold with non-function getAcc/saveAcc is a no-op, never a throw or a phantom credit", () => {
  const account = { id: "acc_a", gold: 100 };
  for (const opts of [
    { getAcc: "nope", saveAcc: () => {} },
    { getAcc: () => account, saveAcc: 42 },
    { getAcc: null, saveAcc: null },
  ]) {
    assert.deepEqual(grantSeasonGold(rewardSeason(), opts), { gained: 0, total: 0, parts: null });
  }
  assert.equal(account.gold, 100, "no gold fabricated through a broken dependency");
  assert.equal(account.myTeamGold, undefined);
});

test("an array myTeamGold becomes a plain-object ledger that survives JSON", () => {
  const account = { id: "acc_a", gold: 100, myTeamGold: [] };
  const bank = { getAcc: () => account, saveAcc: () => {} };
  const r = grantSeasonGold(rewardSeason(), bank);
  assert.equal(r.gained, 6);
  assert.equal(account.gold, 106);
  assert.equal(Array.isArray(account.myTeamGold), false, "ledger is a plain object, not an array with named props");
  const roundTripped = JSON.parse(JSON.stringify(account));
  assert.deepEqual(roundTripped.myTeamGold.mts_1, { games: 6, completion: 0, playoffs: 0, champion: 0 },
    "the paid entry survives serialization instead of being dropped and re-paid");
  assert.equal(grantSeasonGold(rewardSeason(), bank).gained, 0, "still idempotent");
});

test("goldEntitlement of a prototype-key variant is null, not NaN parts", () => {
  for (const variant of ["__proto__", "constructor", "bogus"]) {
    assert.equal(goldEntitlement(rewardSeason(variant)), null, `variant=${variant}`);
  }
});
