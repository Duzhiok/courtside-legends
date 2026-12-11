// B230 A3: an unfinished save of one mode survives a flow of another mode; it comes back when the primary is finished or discarded.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";
import { ACCOUNTS_KEY, ACTIVE_ACCOUNT_KEY } from "../js/data/accountKeys.js";
import { OWNERS_KEY, _resetOwnershipForTests, stampLegacySaves } from "../js/data/saveOwnership.js";
import { clearSave, listParkedSaves, peekSave, writeSave } from "../js/data/savegame.js";
import { slotKey } from "../js/data/saveSlots.js";
import { classifyKey } from "../js/data/backupManifest.js";

const KEY = "cls_savegame_v1";
const GOLD = (flowId, extra = {}) => ({ screen: "market", label: "gold run", flowId, app: { career: { kind: "career", ...extra }, tournament: null } });
const CUP = (flowId) => ({ screen: "cup", label: "legends cup", flowId, app: { career: null, tournament: { kind: "legends" } } });
const QUICK = (flowId) => ({ screen: "game", label: "quick game", flowId, app: { career: null, tournament: null } });

function device(...accounts) {
  _resetOwnershipForTests();
  const storage = createMemoryStorage({ [ACCOUNTS_KEY]: JSON.stringify({ accounts: accounts.map((id) => ({ id })) }) });
  globalThis.localStorage = storage;
  const as = (id) => (id ? storage.setItem(ACTIVE_ACCOUNT_KEY, id) : storage.removeItem(ACTIVE_ACCOUNT_KEY));
  stampLegacySaves({}, storage);
  return { storage, as };
}
const owners = (storage) => JSON.parse(storage.getItem(OWNERS_KEY) || "{}");
const modeKeys = (storage) => ["gold", "cup", "knockout", "other"].filter((m) => storage.getItem(slotKey(m)) != null);

test("a cup flow no longer overwrites an unfinished gold run: the gold run is parked, byte for byte", () => {
  const { storage } = device();
  writeSave(GOLD("f1", { pad: "x" }));
  const goldBytes = storage.getItem(KEY);
  const r = writeSave(CUP("f2"));
  assert.ok(!r.saveFailed);
  assert.equal(peekSave().label, "legends cup", "the new flow is what Continue shows");
  assert.equal(storage.getItem(slotKey("gold")), goldBytes, "the gold save is untouched");
  assert.deepEqual(listParkedSaves().map((s) => s.mode), ["gold"]);
});

test("finishing / discarding the primary brings the parked save back as Continue (and only then)", () => {
  const { storage } = device();
  writeSave(GOLD("f1"));
  writeSave(CUP("f2"));
  clearSave();
  assert.equal(peekSave().label, "gold run", "the gold run is Continue again");
  assert.deepEqual(modeKeys(storage), [], "nothing left parked");
  clearSave();
  assert.equal(peekSave(), null, "with nothing parked, clearing leaves nothing");
});

test("several parked saves: the newest comes back first, one per press", () => {
  const { storage } = device();
  const t = Date.now;
  let now = 1000; Date.now = () => now;
  try {
    writeSave(GOLD("f1")); now = 2000;
    writeSave(CUP("f2")); now = 3000;
    writeSave(QUICK("f3"));
    assert.deepEqual(listParkedSaves().map((s) => s.mode), ["cup", "gold"]);
    clearSave();
    assert.equal(peekSave().label, "legends cup");
    clearSave();
    assert.equal(peekSave().label, "gold run");
    assert.deepEqual(modeKeys(storage), []);
  } finally { Date.now = t; }
});

test("the same flow moving on (draft to career) replaces its own save; it does not park itself", () => {
  const { storage } = device();
  writeSave(QUICK("f1"));
  writeSave(GOLD("f1"));
  assert.deepEqual(modeKeys(storage), []);
  assert.equal(peekSave().label, "gold run");
});

test("ordinary autosaves of the same mode never park anything", () => {
  const { storage } = device();
  for (let i = 0; i < 5; i++) writeSave(GOLD("f1", { n: i }));
  assert.deepEqual(modeKeys(storage), []);
  assert.equal(peekSave().app.career.n, 4);
});

test("a new run of the SAME mode replaces the parked one (A4 will ask first); never more than one save per mode", () => {
  const { storage } = device();
  writeSave(GOLD("f1", { run: 1 }));
  writeSave(CUP("f2"));
  writeSave(GOLD("f3", { run: 2 }));
  assert.equal(storage.getItem(slotKey("gold")), null, "the older gold run is gone: it was replaced by the new gold run");
  assert.equal(peekSave().app.career.run, 2);
  assert.deepEqual(modeKeys(storage), ["cup"]);
});

test("no room to park: the new save is refused, the old one is not touched", () => {
  const { storage } = device();
  writeSave(GOLD("f1"));
  const before = storage.getItem(KEY);
  const realSet = storage.setItem.bind(storage);
  storage.setItem = (k, v) => { if (k === slotKey("gold")) throw new DOMException("quota", "QuotaExceededError"); realSet(k, v); };
  const r = writeSave(CUP("f2"));
  assert.equal(r.saveFailed, true);
  assert.equal(r.blocked, "park");
  assert.equal(storage.getItem(KEY), before);
  assert.deepEqual(modeKeys(storage), []);
});

test("the primary write failing after the copy undoes the copy: no stray parked save", () => {
  const { storage } = device();
  writeSave(GOLD("f1"));
  const before = storage.getItem(KEY);
  const realSet = storage.setItem.bind(storage);
  storage.setItem = (k, v) => { if (k === KEY) throw new DOMException("quota", "QuotaExceededError"); realSet(k, v); };
  assert.equal(writeSave(CUP("f2")).saveFailed, true);
  assert.equal(storage.getItem(KEY), before);
  assert.deepEqual(modeKeys(storage), []);
});

test("ownership travels with the save: parked, then promoted back", () => {
  const { storage, as } = device("acc-a");
  as("acc-a");
  writeSave(GOLD("f1"));
  assert.equal(owners(storage).session.owner, "acc-a");
  writeSave(CUP("f2"));
  assert.equal(owners(storage)["session:gold"].owner, "acc-a", "the parked save keeps its owner");
  assert.equal(owners(storage).session.owner, "acc-a", "and the cup flow is stamped as the current player's");
  clearSave();
  assert.equal(owners(storage).session.owner, "acc-a");
  assert.equal(owners(storage)["session:gold"], undefined);
});

test("another account's parked save of this mode is never replaced silently", () => {
  const { storage, as } = device("acc-a", "acc-b");
  as("acc-a");
  writeSave(GOLD("f1"));
  writeSave(CUP("f2")); // A's gold run is parked
  // the primary goes away without a promote (another tab discarded it): B can now save, with A's gold run still parked
  storage.removeItem(KEY);
  const o = owners(storage); delete o.session; storage.setItem(OWNERS_KEY, JSON.stringify(o));
  as("acc-b");
  assert.ok(!writeSave(QUICK("f5")).saveFailed, "B may use the free primary");
  const parkedBefore = storage.getItem(slotKey("gold"));
  const r = writeSave(GOLD("f6"));
  assert.equal(r.saveFailed, true);
  assert.equal(r.blocked, "foreign");
  assert.equal(storage.getItem(slotKey("gold")), parkedBefore, "A's parked gold run survived B");
  assert.equal(peekSave().label, "quick game", "and B's own quick game was not disturbed either");
});

test("parked saves are part of a full backup (progress), the recovery copy key is internal", () => {
  for (const m of ["gold", "cup", "knockout", "other"]) assert.equal(classifyKey(slotKey(m)).kind, "progress", m);
  assert.equal(classifyKey("cls_savegame_v1_premigrate").kind, "internal");
});
