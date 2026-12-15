// B197 — the Saves & data panel: what the player reads at each step, and that an imported file can't inject markup.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checksum, collectBackup, inspectBackup, lossesOf, restoreBackup, summarize } from "../js/data/backup.js";
import { classifyKey } from "../js/data/backupManifest.js";
import { ERRORS, LAST_BACKUP_KEY, WARNINGS, backupPanelHtml, mountBackupPanel, parseLastBackupAt, readLastBackupAt, recordLastBackup, summaryLines } from "../js/ui/backupPanel.js";
import { createRootState } from "../js/data/saveRoot.js";

const FULLWIDTH = /[\uff00-\uffef\u3000-\u303f]/;
const CJK = /[\u4e00-\u9fff]/;
const store = (entries) => ({ length: Object.keys(entries).length, key: (i) => Object.keys(entries)[i], getItem: (k) => entries[k] ?? null });
const acct = (id, name, extra = {}) => ({ id, name, gold: 120, playerIds: ["a", "b"], coachIds: [], ...extra });
const entries = (accounts, root = createRootState({ savedAt: 1 })) => ({ cls_accounts_v1: JSON.stringify({ version: 1, accounts }), cls_root_v3: JSON.stringify(root) });
const verdictOf = (e) => inspectBackup(collectBackup(store(e)).text);
const reviewHtml = (incoming, current, lang = "en", stage = "review") => {
  const verdict = verdictOf(incoming);
  const cur = summarize(current);
  const losses = { ...lossesOf(cur, verdict.summary), hasCurrent: cur.keys > 0 };
  return backupPanelHtml({ lang, current: cur, stage, verdict, losses, fileName: "b.json" }).toString();
};

test("idle: the device's own contents are listed, export is on; an empty device says so and disables export", () => {
  const full = backupPanelHtml({ lang: "en", current: summarize(entries([acct("a", "Zoro")])) }).toString();
  assert.match(full, /Zoro · 2 cards · ¤120/);
  assert.match(full, /data-backup-action="export"(?![^>]*disabled)/);
  assert.match(full, /type="file"/);
  const empty = backupPanelHtml({ lang: "en", current: summarize({}) }).toString();
  assert.match(empty, /No progress to back up yet/);
  assert.match(empty, /data-backup-action="export"[^>]*disabled/);
});

test("a name that arrives inside a backup file can never become markup", () => {
  const evil = [acct("e", "<img src=x onerror=alert(1)>"), acct("f", "\"><script>alert(2)</script>")];
  for (const lang of ["en", "zh"]) {
    const out = reviewHtml(entries(evil), {}, lang);
    assert.doesNotMatch(out, /<img|<script/i);
    assert.match(out, /&lt;img/);
  }
  // and the "will be gone" list, which prints names from the CURRENT device
  const out = reviewHtml(entries([acct("x", "ok")]), entries(evil), "en");
  assert.doesNotMatch(out, /<img|<script/i);
});

test("review: step 1 saves the current data first; only then can the player confirm the replacement", () => {
  const incoming = entries([acct("a", "Zoro")]);
  const current = entries([acct("b", "Other")]);
  const review = reviewHtml(incoming, current, "en", "review");
  assert.match(review, /data-backup-action="save-first"/);
  assert.doesNotMatch(review, /data-backup-action="confirm"/, "no way to overwrite before the current data was saved");
  const saved = reviewHtml(incoming, current, "en", "saved");
  assert.match(saved, /data-backup-action="confirm"/);
  assert.doesNotMatch(saved, /data-backup-action="save-first"/);
  assert.match(review, /data-backup-action="cancel"/);
  // an empty device has nothing to lose: one step
  assert.match(reviewHtml(incoming, {}, "en", "review"), /Import \(this device is empty\)/);
});

test("review names what would disappear, and says so plainly when nothing would", () => {
  const out = reviewHtml(entries([acct("a", "Zoro")]), entries([acct("a", "Zoro"), acct("b", "Second Account", { gold: 900 })]), "en");
  assert.match(out, /These will be gone/);
  assert.match(out, /Account &quot;Second Account&quot; \(2 cards, ¤900\)/, "the quotes are escaped markup, the browser shows them as quotes");
  const same = reviewHtml(entries([acct("a", "Zoro")]), entries([acct("a", "Zoro")]), "en");
  assert.match(same, /will not remove any progress/);
  assert.doesNotMatch(same, /These will be gone/);
});

test("the English panel carries no Chinese and no full-width punctuation, at every step", () => {
  const incoming = entries([acct("a", "Zoro")], createRootState({ savedAt: 1, profile: { accountId: "ghost", settings: {}, accessibility: {} } }));
  const current = entries([acct("b", "Other")]);
  for (const stage of ["review", "saved"]) {
    const out = reviewHtml(incoming, current, "en", stage);
    assert.doesNotMatch(out, FULLWIDTH, stage);
    assert.doesNotMatch(out, CJK, stage);
  }
  const idle = backupPanelHtml({ lang: "en", current: summarize(current), message: "ok", messageKind: "ok" }).toString();
  assert.doesNotMatch(idle, FULLWIDTH);
  assert.doesNotMatch(idle, CJK);
  for (const [, en] of [...Object.values(ERRORS), ...Object.values(WARNINGS)]) { assert.doesNotMatch(en, FULLWIDTH); assert.doesNotMatch(en, CJK); }
  assert.match(reviewHtml(incoming, current, "zh"), /存档与数据管理/);
});

test("every code the validator can emit has a player-facing message in both languages", () => {
  const src = readFileSync(new URL("../js/data/backup.js", import.meta.url), "utf8");
  const emitted = [...src.matchAll(/err\("([a-z-]+)"/g)].map((m) => m[1]);
  assert.ok(emitted.length >= 12);
  const known = new Set([...Object.keys(ERRORS), ...Object.keys(WARNINGS)]);
  assert.deepEqual([...new Set(emitted)].filter((c) => !known.has(c)), [], "add the message in backupPanel.js ERRORS / WARNINGS");
  for (const [zh, en] of [...Object.values(ERRORS), ...Object.values(WARNINGS)]) assert.ok(zh && en);
});

test("summary lines name accounts, careers, the game in progress, and cap a long account list", () => {
  const many = Array.from({ length: 6 }, (_, i) => acct(`a${i}`, `P${i}`));
  const s = summarize(entries(many));
  const accounts = summaryLines(s, "en")[0].text;
  assert.match(accounts, /6 accounts/);
  assert.match(accounts, /\+2$/);
  s.reborn = { name: "Anthony", games: 12, year: 1998, retired: true };
  s.liveGame = true;
  const text = summaryLines(s, "en").map((l) => l.text).join(" | ");
  assert.match(text, /Reborn: Anthony · 12 games · 1998 · retired/);
  assert.match(text, /an unfinished game/);
});

// B197 leftover: "last backup time" reminder. The timestamp is device-local (preference): never in the file, never imported over.
const AT = Date.UTC(2026, 11, 10, 12, 30); // a fixed export moment
const idleHtml = (lang, extra = {}) => backupPanelHtml({ lang, current: summarize(entries([acct("a", "Zoro")])), ...extra }).toString();

test("last backup: never exported prompts in both languages; an empty device is not nagged to export nothing", () => {
  assert.match(idleHtml("zh"), /从未导出过备份——建议现在导出一份。/);
  assert.match(idleHtml("en"), /You have never exported a backup — consider exporting one now\./);
  assert.match(idleHtml("en"), /data-backup-last="never"/);
  const empty = backupPanelHtml({ lang: "en", current: summarize({}) }).toString();
  assert.doesNotMatch(empty, /never exported a backup/, "export is disabled with no progress; the prompt would point at a dead button");
});

test("last backup: a previous export shows its date/time (and whole days since), in both languages", () => {
  const whenEn = new Date(AT).toLocaleString("en-US");
  const whenZh = new Date(AT).toLocaleString("zh-CN");
  assert.match(idleHtml("en", { lastBackupAt: AT, now: AT + 3600000 }), new RegExp(`Last backup exported: ${whenEn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.doesNotMatch(idleHtml("en", { lastBackupAt: AT, now: AT + 3600000 }), /days? ago/, "same day: no age suffix");
  assert.match(idleHtml("en", { lastBackupAt: AT, now: AT + 3 * 86400000 }), /\(3 days ago\)/);
  assert.match(idleHtml("en", { lastBackupAt: AT, now: AT + 86400000 }), /\(1 day ago\)/);
  assert.match(idleHtml("zh", { lastBackupAt: String(AT), now: AT + 3 * 86400000 }), new RegExp(`上次导出备份：${whenZh.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}（3 天前）`));
  assert.doesNotMatch(idleHtml("en", { lastBackupAt: AT, now: AT }), /never exported/);
});

test("last backup: absent or corrupt stored values degrade to 'never', never throw", () => {
  for (const bad of [null, undefined, "", "garbage", "12x", "-5", "0", 0, -5, NaN, Infinity, {}, []]) {
    assert.equal(parseLastBackupAt(bad), null, JSON.stringify(bad));
    assert.match(idleHtml("en", { lastBackupAt: bad }), /never exported a backup/, JSON.stringify(bad));
  }
  assert.equal(parseLastBackupAt(String(AT)), AT);
  assert.equal(parseLastBackupAt(AT), AT);
});

test("last backup: record/read round-trip; storage refusing the write or the read is swallowed", () => {
  const m = new Map();
  const ok = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
  assert.equal(readLastBackupAt(ok), null);
  assert.equal(recordLastBackup(ok, AT), true);
  assert.equal(m.get(LAST_BACKUP_KEY), String(AT));
  assert.equal(readLastBackupAt(ok), AT);
  const refusing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); } };
  assert.equal(recordLastBackup(refusing, AT), false, "the file already downloaded; a refused timestamp must not break export");
  assert.equal(readLastBackupAt(refusing), null);
  assert.equal(recordLastBackup(ok, NaN), false);
});

test("last backup: the key is a device-local preference - not exported, refused on import, untouched by restore", () => {
  assert.equal(classifyKey(LAST_BACKUP_KEY).kind, "preference");
  const m = new Map(Object.entries({ ...entries([acct("a", "Zoro")]), [LAST_BACKUP_KEY]: String(AT) }));
  const storage = { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  const { envelope, text } = collectBackup(storage, AT);
  assert.ok(!(LAST_BACKUP_KEY in envelope.entries), "not in the backup file");
  assert.ok(!text.includes(String(AT)), "the timestamp itself does not travel");
  // a forged file carrying the key is refused like any other preference
  const forgedEntries = { ...envelope.entries, [LAST_BACKUP_KEY]: "999" };
  const forged = { ...envelope, entries: forgedEntries, checksum: checksum(JSON.stringify(Object.keys(forgedEntries).sort().map((k) => [k, forgedEntries[k]]))) };
  assert.deepEqual(inspectBackup(JSON.stringify(forged)).errors.map((e) => e.code), ["forbidden-keys"]);
  // restoring someone else's backup leaves this device's last-export time alone
  const other = collectBackup(store(entries([acct("b", "Other")])), AT).envelope;
  assert.equal(restoreBackup(storage, other).ok, true);
  assert.equal(m.get(LAST_BACKUP_KEY), String(AT));
});

// Mount-level: a minimal fake DOM, so the real click wiring (export / save-first) is what records the timestamp.
class FakeEl {
  constructor() { this.dataset = {}; this.children = []; this.handlers = {}; this.innerHTML = ""; this.className = ""; this.textContent = ""; this.type = ""; this.firstChild = null; }
  appendChild(c) { this.children.push(c); this.firstChild ??= c; return c; }
  insertBefore(c) { this.children.unshift(c); this.firstChild = c; return c; }
  addEventListener(name, fn) { this.handlers[name] = fn; }
  scrollIntoView() {}
}
function mountFake({ init, now = AT, lang = "en", refuseTimestamp = false }) {
  const m = new Map(Object.entries(init));
  const storage = {
    get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { if (refuseTimestamp && k === LAST_BACKUP_KEY) throw new Error("quota"); m.set(k, String(v)); },
    removeItem: (k) => m.delete(k),
  };
  const downloads = [];
  const host = new FakeEl();
  const prevDocument = globalThis.document;
  globalThis.document = { createElement: () => new FakeEl() };
  try {
    const el = mountBackupPanel(host, lang, { storage, download: (text, name) => downloads.push({ text, name }), reload: () => {}, now: () => now });
    const click = (action) => el.handlers.click({ target: { closest: () => ({ dataset: { backupAction: action } }) } });
    const pickFile = async (text, name = "b.json") => {
      const input = { files: [{ name, text: async () => text }], value: "x" };
      await el.handlers.change({ target: { closest: () => input } });
    };
    return { el, m, downloads, click, pickFile };
  } finally { globalThis.document = prevDocument; }
}

test("mount: exporting records the timestamp and the repainted panel shows it instead of the prompt", () => {
  const { el, m, downloads, click } = mountFake({ init: entries([acct("a", "Zoro")]) });
  assert.match(el.innerHTML, /never exported a backup/);
  click("export");
  assert.equal(downloads.length, 1);
  assert.equal(m.get(LAST_BACKUP_KEY), String(AT));
  assert.match(el.innerHTML, /Last backup exported:/);
  assert.doesNotMatch(el.innerHTML, /never exported a backup/);
  assert.ok(!downloads[0].text.includes(LAST_BACKUP_KEY), "the recorded key is not inside the file it timestamps");
});

test("mount: the import flow's save-my-current-data download also records the timestamp", async () => {
  const incoming = collectBackup(store(entries([acct("b", "Other")])), AT).text;
  const { el, m, downloads, click, pickFile } = mountFake({ init: entries([acct("a", "Zoro")]) });
  await pickFile(incoming);
  assert.match(el.innerHTML, /data-backup-action="save-first"/);
  assert.equal(m.has(LAST_BACKUP_KEY), false, "choosing a file alone records nothing");
  click("save-first");
  assert.equal(downloads.length, 1);
  assert.match(downloads[0].name, /before-import/);
  assert.equal(m.get(LAST_BACKUP_KEY), String(AT));
});

test("mount: a storage that refuses the timestamp write still exports and reports success", () => {
  const { el, downloads, click } = mountFake({ init: entries([acct("a", "Zoro")]), refuseTimestamp: true });
  assert.doesNotThrow(() => click("export"));
  assert.equal(downloads.length, 1);
  assert.match(el.innerHTML, /Full backup exported/);
});
