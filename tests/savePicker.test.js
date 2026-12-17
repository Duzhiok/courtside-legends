// B230 A4: pick which parked save to continue (swap, never lose one) + the same-mode replace confirm gate.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";
import { ACCOUNTS_KEY, ACTIVE_ACCOUNT_KEY } from "../js/data/accountKeys.js";
import { OWNERS_KEY, _resetOwnershipForTests, stampLegacySaves } from "../js/data/saveOwnership.js";
import { chooseParkedSave, listParkedSaves, peekSave, sameModeReplaceRisks, writeSave } from "../js/data/savegame.js";
import { slotKey, swapParked } from "../js/data/saveSlots.js";

const KEY = "cls_savegame_v1";
const GOLD = (flowId, extra = {}) => ({ screen: "market", label: "gold run", flowId, app: { career: { kind: "career", ...extra }, tournament: null } });
const CUP = (flowId) => ({ screen: "cup", label: "legends cup", flowId, app: { career: null, tournament: { kind: "legends" } } });
const _KNOCK = (flowId) => ({ screen: "cup", label: "knockout", flowId, app: { career: null, tournament: { kind: "multi" } } });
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

/** gold + cup parked behind a quick primary. */
function threeSaves() {
  const d = device();
  writeSave(GOLD("f1", { run: 1 }));
  writeSave(CUP("f2"));
  writeSave(QUICK("f3"));
  return d;
}

test("choosing a parked save swaps it with the primary: both survive, byte for byte", () => {
  const { storage } = threeSaves();
  const goldBytes = storage.getItem(slotKey("gold"));
  const quickBytes = storage.getItem(KEY);
  assert.deepEqual(chooseParkedSave("gold"), { ok: true });
  assert.equal(storage.getItem(KEY), goldBytes, "the chosen save is Continue now");
  assert.equal(storage.getItem(slotKey("other")), quickBytes, "the old primary is parked, untouched");
  assert.equal(storage.getItem(slotKey("gold")), null);
  assert.deepEqual(listParkedSaves().map((s) => s.mode).sort(), ["cup", "other"]);
  // and choosing back restores the exact starting arrangement
  assert.deepEqual(chooseParkedSave("other"), { ok: true });
  assert.equal(storage.getItem(KEY), quickBytes);
  assert.equal(storage.getItem(slotKey("gold")), goldBytes);
});

test("choosing with an empty primary just promotes; choosing nothing parked refuses", () => {
  const { storage } = device();
  writeSave(GOLD("f1"));
  writeSave(CUP("f2"));
  storage.removeItem(KEY);
  assert.deepEqual(chooseParkedSave("gold"), { ok: true });
  assert.equal(peekSave().label, "gold run");
  assert.equal(chooseParkedSave("cup").ok, false);
  assert.equal(peekSave().label, "gold run", "a refused choice changes nothing");
});

test("no room to park the primary (its mode slot is taken): refused, nothing moves", () => {
  const { storage } = device();
  // hand-build the corrupt state A3 prevents: primary gold AND parked gold, plus a parked cup to choose
  writeSave(CUP("f1"));
  writeSave(GOLD("f2")); // cup parked, gold primary
  storage.setItem(slotKey("gold"), storage.getItem(KEY));
  const before = [KEY, slotKey("gold"), slotKey("cup")].map((k) => storage.getItem(k));
  const r = chooseParkedSave("cup");
  assert.equal(r.ok, false);
  assert.match(r.reason, /no room|same mode/);
  assert.deepEqual([KEY, slotKey("gold"), slotKey("cup")].map((k) => storage.getItem(k)), before);
});

test("choosing the mode already in primary refuses instead of overwriting either copy", () => {
  const { storage } = device();
  writeSave(GOLD("f1", { run: 1 }));
  writeSave(CUP("f2"));
  // primary cup, parked gold: choosing gold is the normal swap; now make primary gold with parked gold
  assert.equal(chooseParkedSave("gold").ok, true);
  storage.setItem(slotKey("gold"), JSON.stringify({ v: 1, savedAt: 1, label: "old gold", app: { career: { kind: "career" }, tournament: null } }));
  const primaryBefore = storage.getItem(KEY);
  const parkedBefore = storage.getItem(slotKey("gold"));
  const r = chooseParkedSave("gold");
  assert.equal(r.ok, false);
  assert.match(r.reason, /same mode/);
  assert.equal(storage.getItem(KEY), primaryBefore);
  assert.equal(storage.getItem(slotKey("gold")), parkedBefore);
});

test("quota failure while parking the primary: refused, primary and chosen untouched", () => {
  const { storage } = threeSaves();
  const before = [KEY, slotKey("gold"), slotKey("cup")].map((k) => storage.getItem(k));
  const realSet = storage.setItem.bind(storage);
  storage.setItem = (k, v) => { if (k === slotKey("other")) throw new DOMException("quota", "QuotaExceededError"); realSet(k, v); };
  assert.equal(chooseParkedSave("gold").ok, false);
  assert.deepEqual([KEY, slotKey("gold"), slotKey("cup")].map((k) => storage.getItem(k)), before);
  assert.equal(storage.getItem(slotKey("other")), null, "no stray parked copy");
});

test("primary write failing after the park rolls the park back", () => {
  const { storage } = threeSaves();
  const before = [KEY, slotKey("gold"), slotKey("cup")].map((k) => storage.getItem(k));
  const realSet = storage.setItem.bind(storage);
  let armed = true;
  storage.setItem = (k, v) => {
    if (k === KEY && armed) { armed = false; throw new DOMException("quota", "QuotaExceededError"); }
    realSet(k, v);
  };
  assert.equal(chooseParkedSave("gold").ok, false);
  assert.deepEqual([KEY, slotKey("gold"), slotKey("cup")].map((k) => storage.getItem(k)), before);
  assert.equal(storage.getItem(slotKey("other")), null, "the parked copy of the primary was undone");
});

test("ownership travels both ways in a swap", () => {
  const { storage, as } = device("acc-a");
  as("acc-a");
  writeSave(GOLD("f1"));
  writeSave(CUP("f2"));
  assert.equal(chooseParkedSave("gold").ok, true);
  assert.equal(owners(storage).session.owner, "acc-a");
  assert.equal(owners(storage)["session:cup"].owner, "acc-a");
  assert.equal(owners(storage)["session:gold"], undefined);
});

test("another account's parked save is neither listed nor choosable; their primary blocks choosing", () => {
  const { storage, as } = device("acc-a", "acc-b");
  as("acc-a");
  writeSave(GOLD("f1"));
  writeSave(CUP("f2")); // A's gold parked behind A's cup
  as("acc-b");
  assert.deepEqual(listParkedSaves(), [], "A's parked save is hidden from B");
  assert.equal(chooseParkedSave("gold").ok, false);
  assert.ok(storage.getItem(slotKey("gold")), "A's parked save survived");
  assert.equal(peekSave().label, "legends cup", "A's primary survived");
});

test("swapParked refuses an unreadable parked or primary save without touching either", () => {
  const storage = createMemoryStorage({ [KEY]: "not json", [slotKey("gold")]: JSON.stringify({ v: 1, app: { career: {}, tournament: null } }) });
  assert.equal(swapParked(storage, "gold").ok, false);
  assert.equal(storage.getItem(KEY), "not json");
  const s2 = createMemoryStorage({ [slotKey("gold")]: "{broken" });
  assert.equal(swapParked(s2, "gold").ok, false);
  assert.equal(s2.getItem(slotKey("gold")), "{broken");
  assert.equal(s2.getItem(KEY), null);
});

/* ---- same-mode replace gate (pure decision) ---- */

test("gate: a new run of a mode with a parked save must ask; other modes must not", () => {
  threeSaves(); // primary other, parked gold + cup
  assert.deepEqual(sameModeReplaceRisks(["gold"]).map((r) => [r.mode, r.where, r.label]), [["gold", "parked", "gold run"]]);
  assert.deepEqual(sameModeReplaceRisks(["knockout"]), [], "no knockout save: A3 parks the rest, no confirm");
  assert.deepEqual(sameModeReplaceRisks(["other"]).map((r) => r.where), ["primary"]);
  assert.deepEqual(sameModeReplaceRisks(["other", "gold"]).map((r) => r.mode), ["other", "gold"], "a flow evolving other->gold asks once about both");
});

test("gate: the current flow's own save is evolution, not a replace; a different flow must ask", () => {
  device();
  writeSave(GOLD("f1"));
  assert.deepEqual(sameModeReplaceRisks(["gold"], "f1"), []);
  assert.equal(sameModeReplaceRisks(["gold"], "f2").length, 1);
  assert.equal(sameModeReplaceRisks(["gold"]).length, 1, "no flow exemption by default");
  assert.deepEqual(sameModeReplaceRisks(["cup"]), [], "different mode parks safely: no confirm");
});

test("gate: nothing saved, nothing to ask; another player's save is never a replace risk", () => {
  const { as } = device("acc-a", "acc-b");
  assert.deepEqual(sameModeReplaceRisks(["gold", "cup", "knockout", "other"]), []);
  as("acc-a");
  writeSave(GOLD("f1"));
  writeSave(CUP("f2"));
  as("acc-b");
  assert.deepEqual(sameModeReplaceRisks(["gold", "cup"]), [], "B starting fresh is refused by the writers, not confirmed over A's saves");
});

test("wiring: home picker + every same-mode entry asks before replacing (app.js is not importable)", async () => {
  const { readFileSync } = await import("node:fs");
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const cup = readFileSync(new URL("../js/ui/legendsCupController.js", import.meta.url), "utf8");
  assert.match(html, /id="save-home-parked"/);
  assert.match(app, /chooseParkedSave\(p\.mode\)/);
  assert.match(app, /meta\.textContent =/, "stored labels go through textContent, never innerHTML");
  for (const gate of [
    'confirmSameModeReplace(...slotModes)', // startMode: career/quick/sandbox/draft/duel
    'confirmSameModeReplace("other")', // play now / hometown / family / legend
    'confirmSameModeReplace("other", "gold")', // custom budget + custom duel drafts become gold runs
    'confirmSameModeReplace("gold")', // ranked
    'confirmSameModeReplace("knockout")', // multiplayer cup setup
    'confirmSameModeReplace("cup")', // legends cup, via the controller dep
  ]) assert.ok(app.includes(gate), gate);
  assert.match(cup, /await confirmStart\(\)/);
});
