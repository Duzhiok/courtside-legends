// B197 — full backup / restore. Pure logic over an injected storage; no browser.
import assert from "node:assert/strict";
import test from "node:test";
import { BACKUP_FORMAT } from "../js/data/backupManifest.js";
import { checksum, collectBackup, inspectBackup, isRestoring, lossesOf, progressEntries, resetRestoringForTests, restoreBackup, summarize } from "../js/data/backup.js";
import { createRootState } from "../js/data/saveRoot.js";

/** localStorage stand-in. `quota` = max total chars (throws like the browser); `dropKey` = setItem silently does nothing. */
class FakeStorage {
  constructor(init = {}, { quota = Infinity, dropKey = null, removeDropKey = null } = {}) {
    this.m = new Map(Object.entries(init));
    this.quota = quota;
    this.dropKey = dropKey;
    this.removeDropKey = removeDropKey;
    this.writes = 0;
  }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) {
    this.writes += 1;
    if (k === this.dropKey) return;
    const used = [...this.m].reduce((n, [a, b]) => n + (a === k ? 0 : a.length + b.length), 0);
    if (used + k.length + String(v).length > this.quota) throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
    this.m.set(k, String(v));
  }
  removeItem(k) { if (k !== this.removeDropKey) this.m.delete(k); }
  dump() { return Object.fromEntries([...this.m].sort()); }
}

const rootJson = (over = {}) => JSON.stringify(createRootState({ savedAt: 5, ...over }));
const accountsJson = (accounts) => JSON.stringify({ version: 1, accounts });
const acct = (id, extra = {}) => ({ id, name: `P-${id}`, gold: 100, playerIds: ["a", "b", "c"], coachIds: ["k"], rebornLegends: [], ...extra });

const device = () => new FakeStorage({
  cls_accounts_v1: accountsJson([acct("a1", { gold: 777, rebornLegends: [{ id: "l1" }] }), acct("a2")]),
  cls_active_account: "a1",
  cls_root_v3: rootJson({ profile: { accountId: "a1", settings: {}, accessibility: {} } }),
  cls_save_owners_v1: JSON.stringify({ career: { owner: "a1", sig: "x" } }),
  cls_myteam_season_v1: "{\"week\":3}",
  cls_challenge_archive_v1: "[]",
  "cl-network-v1:scout:a1": "{\"n\":1}",
  // not progress:
  "courtside.lang": "en",
  cls_exp_v1: "surge",
  cls_cloud_session_v1: "{\"access_token\":\"SECRET\"}",
  "cls_audio_v1:a1": "{}",
  cls_root_v3_tmp: "OLD-TMP",
  cls_root_v3_backup: "OLD-MIGRATION-BACKUP",
});

/** summarize()/lossesOf() read the file as data and do not validate, so a hand-written Reborn is fine here. */
const withReborn = () => {
  const entries = progressEntries(device());
  const root = JSON.parse(entries.cls_root_v3);
  root.reborn = { seed: "s", identity: { name: "安东尼", nameEn: "Anthony" }, player: { seasonLog: [{ year: 1997 }, { year: 1997 }] } };
  return { ...entries, cls_root_v3: JSON.stringify(root) };
};

const reseal = (env) => ({ ...env, checksum: checksum(JSON.stringify(Object.keys(env.entries).sort().map((k) => [k, env.entries[k]]))) });
const codes = (r) => r.errors.map((e) => e.code);

test("a backup holds every progress key and nothing a player must not share", () => {
  const { envelope, empty } = collectBackup(device());
  assert.equal(empty, false);
  assert.equal(envelope.format, BACKUP_FORMAT);
  assert.deepEqual(Object.keys(envelope.entries).sort(), [
    "cl-network-v1:scout:a1", "cls_accounts_v1", "cls_active_account", "cls_challenge_archive_v1", "cls_myteam_season_v1", "cls_root_v3", "cls_save_owners_v1",
  ]);
  const text = JSON.stringify(envelope);
  for (const secret of ["SECRET", "access_token", "OLD-TMP", "OLD-MIGRATION-BACKUP", "surge"]) assert.ok(!text.includes(secret), `${secret} must not be in the file`);
  assert.equal(collectBackup(new FakeStorage({ "courtside.lang": "en" })).empty, true, "preferences alone are not a backup");
});

test("round trip: the restored device holds exactly the backed-up bytes, and its own preferences and secrets are left alone", () => {
  const { text } = collectBackup(device());
  const target = new FakeStorage({
    cls_accounts_v1: accountsJson([acct("zz", { gold: 1 })]),
    cls_root_v3: rootJson({ savedAt: 99 }),
    cls_savegame_v1: "{\"stale\":true}",
    cls_challenge_archive_v1: "[\"old\"]",
    "courtside.lang": "zh",
    cls_cloud_session_v1: "{\"access_token\":\"MINE\"}",
    cls_root_v3_tmp: "STALE-TMP",
    cls_root_v3_backup: "STALE-BACKUP",
  });
  const verdict = inspectBackup(text);
  assert.equal(verdict.ok, true);
  const res = restoreBackup(target, verdict.envelope);
  assert.equal(res.ok, true);
  assert.deepEqual(progressEntries(target), progressEntries(device()), "progress is byte-for-byte the backup");
  assert.equal(target.getItem("cls_savegame_v1"), null, "a key the backup lacks is removed, not left to mix in");
  assert.equal(target.getItem("courtside.lang"), "zh");
  assert.equal(target.getItem("cls_cloud_session_v1"), "{\"access_token\":\"MINE\"}");
  assert.equal(target.getItem("cls_root_v3_tmp"), null, "a stale write-ahead copy would resurrect the old career");
  assert.equal(target.getItem("cls_root_v3_backup"), null);
  assert.equal(res.removed >= 1, true);
});

test("inspect refuses everything that is not a whole, current, well-formed backup - without touching storage", () => {
  const live = new FakeStorage();
  const spy = live.writes;
  const good = collectBackup(device()).envelope;
  const bad = (env) => codes(inspectBackup(JSON.stringify(env)));

  assert.deepEqual(codes(inspectBackup("not json{")), ["not-json"]);
  assert.deepEqual(codes(inspectBackup(JSON.stringify({ hello: 1 }))), ["wrong-format"]);
  assert.deepEqual(codes(inspectBackup(JSON.stringify({ ...good, formatVersion: 99 }))), ["newer-version"]);
  assert.deepEqual(bad({ ...good, entries: {} }), ["empty"]);
  assert.deepEqual(bad({ ...good, entries: { ...good.entries, cls_active_account: "a2" } }), ["bad-checksum"], "an edited entry no longer matches");
  assert.deepEqual(codes(inspectBackup(JSON.stringify(good).slice(0, 400))), ["not-json"], "a truncated download");
  // allow-list, even when the checksum is recomputed by whoever forged it
  const forged = reseal({ ...good, entries: { ...good.entries, cls_cloud_session_v1: "x", "evil-key": "y", cls_exp_v1: "z" } });
  const forgedVerdict = inspectBackup(JSON.stringify(forged));
  assert.deepEqual(codes(forgedVerdict), ["forbidden-keys"]);
  assert.deepEqual(forgedVerdict.errors[0].detail.sort(), ["cls_cloud_session_v1", "cls_exp_v1", "evil-key"]);
  assert.deepEqual(bad(reseal({ ...good, entries: { ...good.entries, cls_active_account: 5 } })), ["bad-entry"]);
  // the root save and the account store are validated like the game validates them
  assert.deepEqual(bad(reseal({ ...good, entries: { ...good.entries, cls_root_v3: "{\"schemaVersion\":4}" } })), ["root-invalid"]);
  assert.deepEqual(bad(reseal({ ...good, entries: { ...good.entries, cls_root_v3: rootJson({ schemaVersion: 99 }) } })), ["newer-version"]);
  assert.deepEqual(bad(reseal({ ...good, entries: { ...good.entries, cls_accounts_v1: "{\"accounts\":5}" } })), ["accounts-invalid"]);
  assert.deepEqual(bad(reseal({ ...good, entries: { ...good.entries, cls_accounts_v1: accountsJson([acct("d"), acct("d")]) } })), ["accounts-invalid"]);
  assert.deepEqual(bad(reseal({ ...good, entries: { ...good.entries, cls_accounts_v1: JSON.stringify({ version: 9, accounts: [] }) } })), ["newer-version"]);
  assert.equal(live.writes, spy, "inspect never writes");
});

test("ownership problems are warned about, not silently accepted and not wrongly blocking", () => {
  const dev = device();
  dev.setItem("cls_accounts_v1", accountsJson([acct("a2")])); // a1 (owner of the career, the active account) is gone
  const verdict = inspectBackup(collectBackup(dev).text);
  assert.equal(verdict.ok, true, "a deleted account legitimately leaves an unassociated save");
  assert.deepEqual(verdict.warnings.map((w) => w.code).sort(), ["active-account-missing", "orphaned-saves", "root-owner-missing"]);
  assert.equal(inspectBackup(collectBackup(device()).text).warnings.length, 0);
});

test("a write that fails halfway rolls EVERYTHING back and does not arm the reload guard", () => {
  resetRestoringForTests();
  const { envelope } = collectBackup(device());
  const target = new FakeStorage({ cls_accounts_v1: accountsJson([acct("keep", { gold: 5 })]), cls_root_v3: rootJson({ savedAt: 7 }), cls_savegame_v1: "{\"live\":1}", "courtside.lang": "zh" });
  const before = target.dump();
  target.quota = JSON.stringify(before).length + 40; // room for the old data, not for the backup
  const res = restoreBackup(target, envelope);
  assert.equal(res.ok, false);
  assert.equal(res.stage, "write");
  assert.equal(res.rolledBack, true);
  assert.deepEqual(target.dump(), before, "the device is exactly as it was");
  assert.equal(isRestoring(), false);
});

test("a storage that silently drops a write is caught by the read-back and rolled back", () => {
  resetRestoringForTests();
  const { envelope } = collectBackup(device());
  const target = new FakeStorage({ cls_accounts_v1: accountsJson([acct("keep")]) }, { dropKey: "cls_root_v3" });
  const before = target.dump();
  const res = restoreBackup(target, envelope);
  assert.deepEqual([res.ok, res.stage, res.rolledBack], [false, "verify", true]);
  assert.deepEqual(target.dump(), before);
  assert.equal(isRestoring(), false);
});

test("B256: a restore whose before and after both fit the quota is not failed by write ordering", () => {
  // Grow-before-shrink ordering peaks above BOTH totals: season grows 10->4000 while myteam
  // still holds its old 4000, so a backup that fits is refused with QuotaExceededError.
  resetRestoringForTests();
  const before = { cls_season_v1: "x".repeat(10), cls_myteam_season_v1: "y".repeat(4000) };
  const incoming = { cls_season_v1: "x".repeat(4000), cls_myteam_season_v1: "y".repeat(10) };
  const size = (o) => Object.entries(o).reduce((n, [k, v]) => n + k.length + v.length, 0);
  const target = new FakeStorage(before, { quota: Math.max(size(before), size(incoming)) + 50 });
  const res = restoreBackup(target, { entries: incoming });
  assert.equal(res.ok, true, "shrink-first ordering never peaks above either total");
  assert.deepEqual(target.dump(), incoming);
  resetRestoringForTests();
});

test("B256: rollback re-adds cleared keys only after shrinking grown ones, so it cannot quota-fail into a half-restore", () => {
  // Clear removes the 4000-char archive, season grows to 4500, myteam growth then fails quota.
  // Old rollback re-added the archive while season still held 4500 -> rollback itself failed
  // and left a mixed state (archive gone, season from the backup, myteam from before).
  resetRestoringForTests();
  const before = { cls_challenge_archive_v1: "g".repeat(4000), cls_season_v1: "a".repeat(10), cls_myteam_season_v1: "b".repeat(10) };
  const incoming = { cls_season_v1: "a".repeat(4500), cls_myteam_season_v1: "b".repeat(9000) };
  const target = new FakeStorage(before, { quota: 4600 });
  const res = restoreBackup(target, { entries: incoming });
  assert.deepEqual([res.ok, res.stage, res.rolledBack], [false, "write", true]);
  assert.deepEqual(target.dump(), before, "the device is exactly as it was, not half-restored");
  assert.equal(isRestoring(), false);
});

test("B256: a removal that silently does not happen is caught by the read-back and rolled back", () => {
  resetRestoringForTests();
  const { envelope } = collectBackup(device());
  const target = new FakeStorage(
    { cls_accounts_v1: accountsJson([acct("keep")]), cls_savegame_v1: "{\"stale\":1}" },
    { removeDropKey: "cls_savegame_v1" },
  );
  const before = target.dump();
  const res = restoreBackup(target, envelope);
  assert.deepEqual([res.ok, res.stage, res.rolledBack], [false, "verify", true], "a stale key the backup lacks must not mix into the restored state");
  assert.deepEqual(target.dump(), before);
  assert.equal(isRestoring(), false);
});

test("the reload guard arms only after a restore fully succeeded", () => {
  resetRestoringForTests();
  assert.equal(isRestoring(), false);
  assert.equal(restoreBackup(new FakeStorage(), collectBackup(device()).envelope).ok, true);
  assert.equal(isRestoring(), true);
  resetRestoringForTests();
});

test("restore writes the saved bytes untouched - an older-format root is migrated by the game later, never rewritten here", () => {
  const v3 = rootJson({ schemaVersion: 3 });
  const dev = new FakeStorage({ cls_root_v3: v3 });
  const verdict = inspectBackup(collectBackup(dev).text);
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.warnings.map((w) => w.code), []);
  const target = new FakeStorage();
  restoreBackup(target, verdict.envelope);
  assert.equal(target.getItem("cls_root_v3"), v3);
  resetRestoringForTests();
});

test("the summary names what a player recognises, and survives odd data", () => {
  const s = summarize(withReborn());
  assert.deepEqual(s.accounts.map((a) => [a.name, a.gold, a.cards]), [["P-a1", 777, 3], ["P-a2", 100, 3]]);
  assert.deepEqual(s.reborn, { name: "Anthony", games: 2, year: 1997, retired: false });
  assert.equal(s.mySeason, true);
  assert.equal(s.challengeArchive, true);
  assert.equal(s.network, 1);
  assert.ok(s.groups.accounts.keys >= 3 && s.groups.career.keys === 1);
  assert.doesNotThrow(() => summarize({ cls_accounts_v1: "{{{", cls_root_v3: "42", cls_save_owners_v1: "null" }));
  assert.deepEqual(summarize({}).accounts, []);
});

test("lossesOf lists what an import would take away", () => {
  const now = summarize(withReborn());
  assert.equal(lossesOf(now, now).any, false, "restoring the same thing loses nothing");
  const other = summarize({ cls_accounts_v1: accountsJson([acct("a2")]) });
  const l = lossesOf(now, other);
  assert.deepEqual(l.accounts.map((a) => a.id), ["a1"]);
  assert.equal(l.reborn, true);
  assert.equal(l.any, true);
  assert.equal(lossesOf(summarize({}), other).any, false, "importing onto an empty device loses nothing");
});

test("a parked per-mode save slot counts as a live game in the summary and the loss warning", () => {
  // B243: B230 parked slots live under cls_savegame_v1:<mode>; the exact legacy key alone missed them.
  const parked = summarize({ "cls_savegame_v1:season": "{\"live\":1}" });
  assert.equal(parked.liveGame, true);
  assert.equal(summarize({ cls_savegame_v1: "{\"live\":1}" }).liveGame, true, "the legacy exact key still counts");
  assert.equal(summarize({}).liveGame, false);
  const incoming = summarize({ cls_accounts_v1: accountsJson([acct("a2")]) });
  assert.equal(lossesOf(parked, incoming).liveGame, true, "importing over a parked slot warns about the live game");
  assert.equal(lossesOf(parked, parked).liveGame, false);
});

test("the checksum notices one changed character", () => {
  assert.equal(checksum("abc"), checksum("abc"));
  assert.notEqual(checksum("abc"), checksum("abd"));
  assert.notEqual(checksum(""), checksum(" "));
});
