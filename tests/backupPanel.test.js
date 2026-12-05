// B197 — the Saves & data panel: what the player reads at each step, and that an imported file can't inject markup.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { collectBackup, inspectBackup, lossesOf, summarize } from "../js/data/backup.js";
import { ERRORS, WARNINGS, backupPanelHtml, summaryLines } from "../js/ui/backupPanel.js";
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
