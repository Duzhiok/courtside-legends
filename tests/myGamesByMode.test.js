// B230 A5: "My Games" by mode -- the primary session row names its actual mode, each parked save of
// another mode is its own row with a Continue that reuses the A4 swap (chooseParkedSave), and another
// account's / the guest's parked save is never listed. History and the archive cap are untouched.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";
import { ACCOUNTS_KEY, ACTIVE_ACCOUNT_KEY } from "../js/data/accountKeys.js";
import { _resetOwnershipForTests, stampLegacySaves } from "../js/data/saveOwnership.js";
import { chooseParkedSave, formatSaveLabel, listParkedSaves, peekSave, writeSave } from "../js/data/savegame.js";
import { modeOfPayload, slotKey, slotModeName } from "../js/data/saveSlots.js";
import { gamesHtml } from "../js/ui/myWorldView.js";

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

/** Shape the rows the way myWorldScreen.visibleGames does, from the real save layer. */
const parkedRows = (lang, canResume = true) =>
  listParkedSaves().map((p) => ({ mode: p.mode, label: formatSaveLabel(p, lang), state: p.state, canResume }));

test("session row names its actual mode (zh + en); no mode keeps the old generic title", () => {
  for (const [mode, zh, en] of [["gold", "金币晋级赛", "Gold ladder"], ["cup", "传奇杯", "Legends Cup"], ["knockout", "多人淘汰赛", "Knockout cup"], ["other", "其他模式", "Other mode"]]) {
    const games = { session: { label: "x", state: "mine", mode }, canClaim: true };
    assert.match(gamesHtml(games, "zh"), new RegExp(`${zh} · 中途进度`), mode);
    assert.match(gamesHtml(games, "en"), new RegExp(`${en} · Game in progress`), mode);
    assert.equal(slotModeName(mode, "zh"), zh);
    assert.equal(slotModeName(mode, "en"), en);
  }
  assert.equal(slotModeName("bogus", "en"), "Other mode", "unknown mode falls back, never blank");
  const legacy = gamesHtml({ session: { label: "x", state: "mine" }, canClaim: true }, "zh");
  assert.match(legacy, /<strong>中途进度<\/strong>/, "a caller without a mode reads as before");
  // the mode really comes from the payload, the same derivation parking uses
  assert.equal(modeOfPayload({ app: { career: {} } }), "gold");
  assert.equal(modeOfPayload({ app: { tournament: { kind: "legends" } } }), "cup");
  assert.equal(modeOfPayload({ app: { tournament: { kind: "multi" } } }), "knockout");
  assert.equal(modeOfPayload({ app: {} }), "other");
});

test("parked saves are listed per mode with label + Continue, next to the primary row", () => {
  device();
  writeSave(GOLD("f1"));
  writeSave(CUP("f2"));
  writeSave(QUICK("f3")); // primary other, parked gold + cup
  const session = peekSave();
  const html = gamesHtml({
    session: { label: formatSaveLabel(session, "zh"), state: "mine", mode: modeOfPayload(session) },
    parked: parkedRows("zh"),
    canClaim: false,
  }, "zh");
  assert.match(html, /其他模式 · 中途进度/, "primary row names its mode");
  assert.match(html, /<strong>金币晋级赛<\/strong>/, "parked gold row");
  assert.match(html, /<strong>传奇杯<\/strong>/, "parked cup row");
  assert.match(html, /gold run/, "parked label shown");
  assert.match(html, /legends cup/);
  assert.match(html, /data-mw-action="resume-parked" data-mode="gold"/);
  assert.match(html, /data-mw-action="resume-parked" data-mode="cup"/);
  assert.match(html, /已停靠 · 点「继续」会与当前进度互换，两份都保留/, "the swap is explained, not hidden");
  const en = gamesHtml({ parked: parkedRows("en"), canClaim: false }, "en");
  assert.match(en, /<strong>Gold ladder<\/strong>/);
  assert.match(en, /Parked · Continue swaps it with your current progress; both are kept/);
});

test("another account's and the guest's parked saves are never listed; unassociated ones are, badged", () => {
  const { storage, as } = device("acc-a", "acc-b");
  as("acc-a");
  writeSave(GOLD("f1"));
  writeSave(CUP("f2")); // A's gold parked
  as("acc-b");
  assert.deepEqual(parkedRows("zh"), [], "A's parked save is hidden from B");
  const htmlB = gamesHtml({ parked: parkedRows("zh"), canClaim: true }, "zh");
  assert.doesNotMatch(htmlB, /金币晋级赛|gold run/, "nothing of A's leaks into B's My Games");

  // the guest's parked save, seen signed-in: hidden too (the A4 home rule), not claim-listed
  const g = device("acc-a");
  writeSave(GOLD("f1"));
  writeSave(CUP("f2")); // guest's gold parked
  g.as("acc-a");
  assert.deepEqual(listParkedSaves(), [], "guest parked save hidden from a signed-in account");

  // an unassociated (pre-ownership) parked save: listed like the home picker, with the local badge
  const u = device("acc-a");
  u.storage.setItem(slotKey("knockout"), JSON.stringify({ v: 1, savedAt: 5, label: "old knockout", app: { career: null, tournament: { kind: "multi" } } }));
  const rows = parkedRows("zh");
  assert.deepEqual(rows.map((r) => [r.mode, r.state]), [["knockout", "unassociated"]]);
  const html = gamesHtml({ parked: rows, canClaim: true }, "zh");
  assert.match(html, /<strong>多人淘汰赛<\/strong>/);
  assert.match(html, /本机存档 · 未关联账号/);
  assert.match(html, /data-mode="knockout"/, "continuing it explicitly is allowed, as on Home");
  assert.ok(storage.getItem(slotKey("gold")), "A's parked save was never touched");
});

test("continue from My Games uses the swap path: both saves survive byte for byte, refusal changes nothing", () => {
  const { storage } = device();
  writeSave(GOLD("f1", { run: 1 }));
  writeSave(CUP("f2"));
  writeSave(QUICK("f3"));
  const goldBytes = storage.getItem(slotKey("gold"));
  const quickBytes = storage.getItem(KEY);
  // the exact call the My Games Continue makes (app onResumeParked -> chooseParkedSave)
  assert.deepEqual(chooseParkedSave("gold"), { ok: true });
  assert.equal(storage.getItem(KEY), goldBytes, "chosen parked save is the primary now");
  assert.equal(storage.getItem(slotKey("other")), quickBytes, "old primary parked untouched");
  assert.deepEqual(parkedRows("zh").map((r) => r.mode).sort(), ["cup", "other"], "rows re-derive after the swap");

  // refusal (nothing parked in that mode) leaves every byte where it was
  const before = [KEY, slotKey("cup"), slotKey("other")].map((k) => storage.getItem(k));
  assert.equal(chooseParkedSave("knockout").ok, false);
  assert.deepEqual([KEY, slotKey("cup"), slotKey("other")].map((k) => storage.getItem(k)), before);
});

test("read-only parked rows when Continue cannot be wired; stored labels are escaped; empty state unchanged", () => {
  const html = gamesHtml({
    parked: [{ mode: "gold", label: '<img src=x onerror="pwn">', state: "mine", canResume: false }],
    canClaim: true,
  }, "zh");
  assert.doesNotMatch(html, /resume-parked/, "no dead button");
  assert.match(html, /已停靠 · 在首页可继续这份进度/, "honest read-only wording");
  assert.doesNotMatch(html, /<img src=x/, "stored label escaped");
  assert.match(html, /&lt;img/);

  const empty = gamesHtml({ career: null, session: null, parked: [], archive: [], canClaim: false }, "zh");
  assert.match(empty, /还没有进行中的生涯。/);
  assert.match(empty, /data-mw-action="start-career"/);
  const parkedOnly = gamesHtml({ parked: [{ mode: "cup", label: "cup", state: "mine", canResume: true }], canClaim: false }, "zh");
  assert.doesNotMatch(parkedOnly, /还没有进行中的生涯/, "parked-only is not the empty state");
  assert.match(parkedOnly, /<strong>传奇杯<\/strong>/);
});

test("wiring: My World feeds parked saves + session mode, Continue swaps then resumes (app/screen not importable)", () => {
  const app = readFileSync(new URL("../js/app.js", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../js/ui/myWorldScreen.js", import.meta.url), "utf8");
  assert.match(app, /readParked: listParkedSaves/, "the A4 visibility filter is the only source");
  assert.match(app, /onResumeParked: \(mode\) => \{\s*const r = chooseParkedSave\(mode\);/, "Continue goes through the swap, never a direct write");
  assert.match(app, /if \(r\.ok\) \{\s*refreshSaveHomeBar\(\);\s*continueFromSave\(\);/, "resumes the same way Home does, only after a verified swap");
  assert.doesNotMatch(app, /const SLOT_MODE_NAME/, "one shared mode-name mapping, not a second copy");
  assert.match(screen, /mode: session \? modeOfPayload\(session\) : null/, "session row mode derives from the payload");
  assert.match(screen, /p\.state !== "other" && p\.state !== "guest"/, "foreign parked rows dropped again at the screen");
  assert.match(screen, /"resume-parked": \(btn\) => \{/, "the button has a real handler");
  assert.match(screen, /const r = onResumeParked\(mode\);/);
  assert.match(screen, /if \(r && r\.ok === false\)/, "a refused swap is reported, not navigated past");
});
