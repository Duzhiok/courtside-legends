// B230 A1: the gold-challenge honours ledger. The history list keeps only the latest record per kind (final step; legacy lists held 20) and a record can be deleted; the honours must outlive both.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();
const { createAccount, getAccount, saveAccount } = await import("../js/data/account.js");
const { MAX_ARCHIVE, deleteChallengeArchive, readChallengeArchive, readHonours, recordChallengeArchive } = await import("../js/data/challengeArchive.js");
const { emptyHonours, foldRun, goldTitles, honoursFromArchive, normalizeHonours, MAX_COUNTED } = await import("../js/data/honours.js");
const { rpReadout } = await import("../js/reborn/reputationPoints.js");

let n = 0;
const run = (extra = {}) => {
  n += 1;
  return { id: `gc_${n}`, runId: `run-${n}`, kind: "career", tier: "gold", outcome: "eliminated", finals: false, round: 2, wins: 3, losses: 1, gold: 100, finishedAt: 1000 + n, ...extra };
};
const champion = (extra = {}) => run({ outcome: "champion", finals: true, round: 4, wins: 7, losses: 1, ...extra });

test("a champion run counts a title, a run, a finals and the best round / record; an eliminated run only the run", () => {
  const a = foldRun(emptyHonours(), champion());
  assert.equal(a.changed, true);
  assert.deepEqual([a.honours.runs, a.honours.titles, a.honours.finals, a.honours.bestRound], [1, 1, 1, 4]);
  assert.deepEqual(a.honours.bestRecord, { wins: 7, losses: 1 });
  assert.deepEqual(a.honours.byTier.gold, { runs: 1, titles: 1, bestRound: 4 });
  const b = foldRun(a.honours, run({ round: 6, wins: 9, losses: 2 }));
  assert.deepEqual([b.honours.runs, b.honours.titles, b.honours.bestRound], [2, 1, 6], "an elimination adds a run and can raise the best round, never a title");
  assert.deepEqual(b.honours.bestRecord, { wins: 9, losses: 2 });
});

test("the best record is more wins, then fewer losses", () => {
  let h = foldRun(emptyHonours(), run({ wins: 5, losses: 3 })).honours;
  h = foldRun(h, run({ wins: 5, losses: 1 })).honours;
  h = foldRun(h, run({ wins: 4, losses: 0 })).honours;
  assert.deepEqual(h.bestRecord, { wins: 5, losses: 1 });
});

test("the same run twice, or a double tap, counts once (by runId, or by the record id of an old record)", () => {
  const e = champion();
  const once = foldRun(emptyHonours(), e).honours;
  assert.equal(foldRun(once, e).changed, false);
  assert.equal(foldRun(once, { ...e, id: "other", finishedAt: 5 }).changed, false, "same runId, different record id");
  const old = { ...champion(), runId: null, id: "old-record" };
  const o = foldRun(emptyHonours(), old).honours;
  assert.equal(foldRun(o, old).changed, false, "a record with no runId dedups on its own id");
});

test("duels, unfinished or malformed entries are not honours; the input is never mutated", () => {
  const h = emptyHonours();
  const snapshot = JSON.stringify(h);
  for (const bad of [null, {}, run({ kind: "duel" }), run({ outcome: "duel" }), run({ outcome: "playing" }), { kind: "career", outcome: "champion" }]) {
    assert.equal(foldRun(h, bad).changed, false);
  }
  foldRun(h, champion());
  assert.equal(JSON.stringify(h), snapshot);
});

test("a hand-edited ledger is cleaned, an untrustworthy one is 'no ledger', and a blank never reads as a zero", () => {
  assert.equal(normalizeHonours(null), null);
  assert.equal(normalizeHonours([]), null);
  assert.equal(normalizeHonours({ v: 2, titles: 9, runs: 9 }), null, "another version is not trusted");
  for (const bad of [{ titles: -5, runs: 3 }, { titles: "lots", runs: 3 }, { titles: 1, runs: NaN }, { titles: 1 }, { runs: 1 }]) {
    assert.equal(normalizeHonours({ v: 1, ...bad }), null, `junk counts: ${JSON.stringify(bad)}`);
  }
  const h = normalizeHonours({ v: 1, titles: 2, runs: 3, bestRound: 3.6, finals: -1, counted: ["a", 7, "", "b"], bestRecord: { wins: 0, losses: 0 },
    byTier: { gold: { runs: 2, titles: 1, bestRound: 3 }, "BAD KEY!": { runs: 9 }, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`t${i}`, { runs: 1 }])) } });
  assert.deepEqual([h.titles, h.runs, h.bestRound, h.finals, h.bestRecord], [2, 3, 4, 0, null], "the side fields are cleaned, the counts kept");
  assert.deepEqual(h.counted, ["a", "b"]);
  assert.ok(!("BAD KEY!" in h.byTier));
  assert.ok(Object.keys(h.byTier).length <= 8);
  assert.equal(goldTitles(emptyHonours()), null, "no run seen: unknown, not 0");
  assert.equal(goldTitles(foldRun(emptyHonours(), run()).honours), 0, "a run seen with no title: a real 0");
});

test("the remembered ids stay bounded", () => {
  let h = emptyHonours();
  for (let i = 0; i < MAX_COUNTED + 50; i += 1) h = foldRun(h, run()).honours;
  assert.equal(h.counted.length, MAX_COUNTED);
  assert.equal(h.runs, MAX_COUNTED + 50);
});

test("a ledger rebuilt from the stored list (newest first) equals folding the runs in play order", () => {
  const played = [champion(), run(), champion({ tier: "playoff15" }), run({ tier: "champ7", round: 5 })];
  let live = emptyHonours();
  for (const e of played) live = foldRun(live, e).honours;
  const seeded = honoursFromArchive([...played].reverse());
  assert.deepEqual({ ...seeded, counted: [...seeded.counted].sort() }, { ...live, counted: [...live.counted].sort() });
});

test("an account: recording writes the list and the ledger together", () => {
  const acc = createAccount("Honours-1");
  recordChallengeArchive(acc.id, champion());
  recordChallengeArchive(acc.id, run());
  const stored = getAccount(acc.id);
  assert.equal(stored.honours.titles, 1);
  assert.equal(stored.honours.runs, 2);
  assert.equal(readChallengeArchive(acc.id).length, 1, "two career finishes, one kept record (B230 per-kind cap)");
});

test("deleting a record, or replacing it with newer finishes, does not lower the honours", () => {
  const acc = createAccount("Honours-2");
  const first = champion();
  recordChallengeArchive(acc.id, first);
  assert.equal(readHonours(acc.id).titles, 1);
  assert.equal(deleteChallengeArchive(acc.id, first.runId).changed, true);
  assert.equal(readChallengeArchive(acc.id).length, 0);
  assert.equal(readHonours(acc.id).titles, 1, "the title outlives its record");
  for (let i = 0; i < MAX_ARCHIVE + 5; i += 1) recordChallengeArchive(acc.id, champion());
  assert.equal(readChallengeArchive(acc.id).length, 1, "only the latest career record is kept");
  assert.equal(readHonours(acc.id).titles, 1 + MAX_ARCHIVE + 5, "every title is counted even though the list keeps just the latest");
});

test("an account from before the ledger: it is seeded from the list the moment a record is deleted, so the delete costs nothing", () => {
  const acc = createAccount("Honours-3");
  const stored = getAccount(acc.id);
  const a = champion();
  const b = champion();
  stored.challengeArchive = [b, a]; // exactly what an old build wrote: a list, no ledger
  delete stored.honours;
  saveAccount(stored);
  assert.equal(readHonours(acc.id).titles, 2, "derived on read, nothing stored yet");
  assert.equal(getAccount(acc.id).honours, undefined, "reading never writes");
  deleteChallengeArchive(acc.id, a.runId);
  assert.equal(getAccount(acc.id).honours.titles, 2, "stored BEFORE the record went");
  assert.equal(readChallengeArchive(acc.id).length, 1);
  recordChallengeArchive(acc.id, champion());
  assert.equal(readHonours(acc.id).titles, 3, "and it keeps counting from there");
});

test("a corrupt stored ledger falls back to the list instead of crashing or reading zero", () => {
  const acc = createAccount("Honours-4");
  recordChallengeArchive(acc.id, champion());
  const stored = getAccount(acc.id);
  stored.honours = { v: 1, titles: "lots", counted: 5 };
  saveAccount(stored);
  assert.equal(readHonours(acc.id).titles, 1, "a versioned ledger with junk counts is rebuilt from the list, not read as zero titles");
  stored.honours = "garbage";
  saveAccount(stored);
  assert.equal(readHonours(acc.id).titles, 1, "an unreadable ledger is rebuilt from the list");
});

test("a guest (no account) keeps its ledger on the device, separate from the list", () => {
  globalThis.localStorage = createMemoryStorage();
  recordChallengeArchive(null, champion());
  const first = champion();
  recordChallengeArchive(null, first);
  assert.equal(readChallengeArchive(null).length, 1, "the second champion replaced the first in the list");
  deleteChallengeArchive(null, first.runId);
  assert.equal(readChallengeArchive(null).length, 0, "deleting the sole kept record empties the list");
  assert.equal(readHonours(null).titles, 2, "both titles live in the ledger");
  assert.ok(localStorage.getItem("cls_challenge_honours_v1"), "its own key");
  recordChallengeArchive(null, champion());
  localStorage.setItem("cls_challenge_honours_v1", "{not json");
  assert.equal(readHonours(null).titles, 1, "an unreadable device ledger is rebuilt from the list (honest limit: only what the capped list still holds)");
});

test("failed account archive writes leave existing results and honours intact and can be retried", (t) => {
  const previous = globalThis.localStorage;
  t.after(() => { globalThis.localStorage = previous; });
  const storage = createMemoryStorage();
  globalThis.localStorage = storage;
  const account = createAccount("Honours quota");
  const first = champion();
  const second = champion();
  assert.equal(recordChallengeArchive(account.id, first).ok, true);
  const before = storage.dump();
  const write = storage.setItem;
  const fault = t.mock.method(storage, "setItem", (key, value) => {
    if (key === "cls_accounts_v1") throw new DOMException("Full", "QuotaExceededError");
    write(key, value);
  });
  t.mock.method(console, "error", () => {});
  assert.equal(recordChallengeArchive(account.id, second).ok, false);
  assert.equal(deleteChallengeArchive(account.id, first.runId).ok, false);
  assert.deepEqual(storage.dump(), before);
  fault.mock.restore();
  assert.equal(recordChallengeArchive(account.id, second).ok, true);
  assert.equal(recordChallengeArchive(account.id, second).changed, false);
  assert.equal(readHonours(account.id).titles, 2);
});

test("a failed guest history write can be retried without counting the title twice", (t) => {
  const previous = globalThis.localStorage;
  t.after(() => { globalThis.localStorage = previous; });
  const storage = createMemoryStorage();
  globalThis.localStorage = storage;
  const title = champion();
  const write = storage.setItem;
  const fault = t.mock.method(storage, "setItem", (key, value) => {
    if (key === "cls_challenge_archive_v1") throw new DOMException("Full", "QuotaExceededError");
    write(key, value);
  });
  assert.equal(recordChallengeArchive(null, title).ok, false);
  assert.deepEqual(readChallengeArchive(null), []);
  assert.equal(readHonours(null).titles, 1);
  fault.mock.restore();
  assert.equal(recordChallengeArchive(null, title).ok, true);
  assert.equal(readChallengeArchive(null).length, 1);
  assert.equal(readHonours(null).titles, 1);
});

test("an unavailable guest store does not acknowledge a result", (t) => {
  const previous = globalThis.localStorage;
  t.after(() => { globalThis.localStorage = previous; });
  globalThis.localStorage = undefined;
  assert.equal(recordChallengeArchive(null, champion()).ok, false);
});

test("reputation points read the ledger: it survives a deleted record and an empty list, and the list is only the fallback", () => {
  const level = { level: 1, title: "x", titleEn: "x" };
  const ledger = [champion(), champion(), champion()].reduce((h, e) => foldRun(h, e).honours, emptyHonours());
  assert.equal(rpReadout({ level, account: {}, archive: [], honours: ledger }).goldTitles, 3, "list emptied, titles kept");
  assert.equal(rpReadout({ level, account: {}, archive: [champion()], honours: ledger }).goldTitles, 3, "the ledger wins over the list");
  assert.equal(rpReadout({ level, account: {}, archive: [champion()] }).goldTitles, 1, "no ledger given: the old reading");
  assert.equal(rpReadout({ level, account: {}, archive: [], honours: emptyHonours() }).goldTitles, null, "nothing recorded anywhere: no record, not 0");
});
