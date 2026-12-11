import test from "node:test";
import assert from "node:assert/strict";
import {
  LEGACY_BACKUP_KEY, LEGACY_SLOT_KEY, SLOT_MODES, migrateLegacySlot, modeOfPayload, releaseLegacyBackup, restoreLegacySlot, slotKey, storageUsed,
} from "../js/data/saveSlots.js";

// a localStorage with a real quota (key + value, UTF-16 units) and switchable faults
function fake({ limit = Infinity, dropWritesTo = null, throwOn = null, corruptWritesTo = null } = {}) {
  const m = new Map();
  const used = () => [...m].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    m,
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      if (throwOn === k) throw new DOMException("boom", "QuotaExceededError");
      const next = used() - (m.has(k) ? k.length + m.get(k).length : 0) + k.length + String(v).length;
      if (next > limit) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      if (dropWritesTo === k) return; // silently lost
      m.set(k, k === corruptWritesTo ? String(v).slice(0, -3) : String(v)); // a write that lands truncated
    },
    removeItem: (k) => { m.delete(k); },
  };
}
const save = (app, extra = {}) => JSON.stringify({ v: 1, savedAt: 1, screen: "market", label: "x", app, sim: null, feed: [], ...extra });
const GOLD = save({ mode: "career", career: { kind: "career", pad: "p".repeat(5000) }, tournament: null });
const CUP = save({ mode: "quick", career: null, tournament: { kind: "legends", pad: "c".repeat(300) } });
const KO = save({ mode: "quick", career: null, tournament: { kind: "cup", pad: "k" } });
const QUICK = save({ mode: "quick", career: null, tournament: null });

test("modeOfPayload: gold / cup / knockout / other, and the mode list is closed", () => {
  assert.equal(modeOfPayload(JSON.parse(GOLD)), "gold");
  assert.equal(modeOfPayload(JSON.parse(CUP)), "cup");
  assert.equal(modeOfPayload(JSON.parse(KO)), "knockout");
  assert.equal(modeOfPayload(JSON.parse(QUICK)), "other");
  assert.equal(modeOfPayload(null), "other");
  assert.deepEqual([...SLOT_MODES], ["gold", "cup", "knockout", "other"]);
});

test("a normal move: recovery copy + mode slot are written and read back, THEN the old key goes", () => {
  const s = fake();
  s.setItem(LEGACY_SLOT_KEY, GOLD);
  s.setItem("cls_accounts_v1", "{}");
  const r = migrateLegacySlot(s);
  assert.deepEqual(r, { status: "migrated", mode: "gold" });
  assert.equal(s.getItem(slotKey("gold")), GOLD, "byte-identical");
  assert.equal(s.getItem(LEGACY_BACKUP_KEY), GOLD, "a recovery copy is kept");
  assert.equal(s.getItem(LEGACY_SLOT_KEY), null);
  assert.equal(s.getItem("cls_accounts_v1"), "{}", "nothing else is touched");
});

test("each mode lands in its own slot", () => {
  for (const [raw, mode] of [[CUP, "cup"], [KO, "knockout"], [QUICK, "other"]]) {
    const s = fake();
    s.setItem(LEGACY_SLOT_KEY, raw);
    assert.equal(migrateLegacySlot(s).mode, mode);
    assert.equal(s.getItem(slotKey(mode)), raw);
  }
});

test("nothing to move, or nothing valid to move: the old key is left exactly as it is", () => {
  const empty = fake();
  assert.deepEqual(migrateLegacySlot(empty), { status: "none" });
  for (const junk of ["{broken", JSON.stringify({ v: 2, app: {} }), "null"]) {
    const s = fake();
    s.setItem(LEGACY_SLOT_KEY, junk);
    assert.equal(migrateLegacySlot(s).status, "unreadable");
    assert.equal(s.getItem(LEGACY_SLOT_KEY), junk, "an unreadable save is never deleted");
    assert.equal(s.getItem(LEGACY_BACKUP_KEY), null);
  }
});

test("a mode slot that already holds a save is never overwritten", () => {
  const s = fake();
  s.setItem(LEGACY_SLOT_KEY, GOLD);
  s.setItem(slotKey("gold"), "NEWER");
  assert.equal(migrateLegacySlot(s).status, "conflict");
  assert.equal(s.getItem(slotKey("gold")), "NEWER");
  assert.equal(s.getItem(LEGACY_SLOT_KEY), GOLD);
});

test("not enough room for the two extra copies: refused up front, nothing written", () => {
  const probe = fake();
  probe.setItem(LEGACY_SLOT_KEY, GOLD);
  const budget = storageUsed(probe) + 2 * GOLD.length; // room for one extra copy, not two
  const s = fake();
  s.setItem(LEGACY_SLOT_KEY, GOLD);
  assert.equal(migrateLegacySlot(s, { budget }).status, "refused");
  assert.equal(s.length, 1, "no recovery copy, no slot");
  assert.equal(s.getItem(LEGACY_SLOT_KEY), GOLD);
  assert.equal(migrateLegacySlot(s, { budget: budget + 4 * GOLD.length }).status, "migrated", "with room it goes through");
});

test("a real quota that is smaller than the budget claims: the write throws, and the move is rolled back", () => {
  const probe = fake();
  probe.setItem(LEGACY_SLOT_KEY, GOLD);
  const s = fake({ limit: storageUsed(probe) + GOLD.length + 40 }); // the recovery copy fits, the slot does not
  s.setItem(LEGACY_SLOT_KEY, GOLD);
  assert.equal(migrateLegacySlot(s).status, "failed");
  assert.equal(s.length, 1);
  assert.equal(s.getItem(LEGACY_SLOT_KEY), GOLD);
});

test("a write that throws midway (the slot, after the recovery copy) rolls everything back", () => {
  const s = fake({ throwOn: slotKey("gold") });
  s.setItem(LEGACY_SLOT_KEY, GOLD);
  const r = migrateLegacySlot(s);
  assert.equal(r.status, "failed");
  assert.equal(s.getItem(LEGACY_SLOT_KEY), GOLD, "the old save is intact");
  assert.equal(s.getItem(LEGACY_BACKUP_KEY), null, "this call's recovery copy is removed again");
  assert.equal(s.getItem(slotKey("gold")), null);
});

test("a write the browser silently drops is caught by the read-back, and the old key stays", () => {
  const s = fake({ dropWritesTo: slotKey("gold") });
  s.setItem(LEGACY_SLOT_KEY, GOLD);
  assert.equal(migrateLegacySlot(s).status, "failed");
  assert.equal(s.getItem(LEGACY_SLOT_KEY), GOLD);
  const s2 = fake({ dropWritesTo: LEGACY_BACKUP_KEY });
  s2.setItem(LEGACY_SLOT_KEY, GOLD);
  assert.equal(migrateLegacySlot(s2).status, "failed");
  assert.equal(s2.getItem(LEGACY_SLOT_KEY), GOLD);
  assert.equal(s2.getItem(slotKey("gold")), null, "the slot is not even tried without a verified recovery copy");
});

test("a slot that lands truncated is removed again, the old key and the recovery copy stay consistent", () => {
  const s = fake({ corruptWritesTo: slotKey("gold") });
  s.setItem(LEGACY_SLOT_KEY, GOLD);
  assert.equal(migrateLegacySlot(s).status, "failed");
  assert.equal(s.getItem(slotKey("gold")), null, "the bad slot is cleaned up, not left to be resumed");
  assert.equal(s.getItem(LEGACY_SLOT_KEY), GOLD);
  assert.equal(s.getItem(LEGACY_BACKUP_KEY), null);
});

test("running it twice does not duplicate or lose anything (the second run finds nothing)", () => {
  const s = fake();
  s.setItem(LEGACY_SLOT_KEY, GOLD);
  migrateLegacySlot(s);
  assert.deepEqual(migrateLegacySlot(s), { status: "none" });
  assert.equal(s.getItem(slotKey("gold")), GOLD);
});

test("the recovery copy: released after the first verified save, or used to put the old slot back", () => {
  const s = fake();
  s.setItem(LEGACY_SLOT_KEY, GOLD);
  migrateLegacySlot(s);
  assert.equal(restoreLegacySlot(s), true, "roll back to the old single slot");
  assert.equal(s.getItem(LEGACY_SLOT_KEY), GOLD);
  assert.equal(restoreLegacySlot(s), false, "never over a live old slot");
  releaseLegacyBackup(s);
  assert.equal(s.getItem(LEGACY_BACKUP_KEY), null);
  assert.equal(restoreLegacySlot(s), false, "nothing left to restore from");
});

test("an older, different recovery copy is never replaced (it may be someone's only way back); the same bytes are reused", () => {
  const s = fake();
  s.setItem(LEGACY_BACKUP_KEY, "OLDER-RECOVERY");
  s.setItem(LEGACY_SLOT_KEY, GOLD);
  assert.equal(migrateLegacySlot(s).status, "conflict");
  assert.equal(s.getItem(LEGACY_BACKUP_KEY), "OLDER-RECOVERY");
  assert.equal(s.getItem(LEGACY_SLOT_KEY), GOLD);
  assert.equal(s.getItem(slotKey("gold")), null);
  const same = fake();
  same.setItem(LEGACY_BACKUP_KEY, GOLD); // e.g. a run that died after the recovery copy, before removing the old key
  same.setItem(LEGACY_SLOT_KEY, GOLD);
  assert.equal(migrateLegacySlot(same).status, "migrated");
  assert.equal(same.getItem(LEGACY_SLOT_KEY), null);
});
