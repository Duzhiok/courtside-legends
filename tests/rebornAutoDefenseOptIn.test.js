/**
 * B216 (owner ruling 2026-12-06): in Automatic mode the player may OPT IN to his hero also making the defensive calls. Off by default, a device preference,
 * shown only where it can act (Automatic mode, on the Reborn screen), with its price said out loud. The engine side (what the switch does in a game) is
 * covered by rebornAutoStyle.test.js; the measured differences by scripts/measure/autodef-compare.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { AUTO_DEFENSE_STORAGE_KEY, readAutoDefense, writeAutoDefense } from "../js/reborn/participation.js";
import { participationBarHtml } from "../js/ui/reborn/agencyView.js";
import { AUTO_STYLE } from "../js/reborn/season.js";
import { classifyKey } from "../js/data/backupManifest.js";

const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/;
const fakeStorage = (initial = {}) => { const m = { ...initial }; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m }; };

test("1. the opt-in is OFF by default, and so is the engine's own default (the owner's ruling: not on unless he asks)", () => {
  assert.equal(readAutoDefense(fakeStorage()), false);
  assert.equal(AUTO_STYLE.defense, false);
  assert.equal(readAutoDefense(undefined), false, "no storage at all");
});

test("2. it is remembered, and only the exact on-value turns it on (a junk value is off)", () => {
  const s = fakeStorage();
  assert.equal(writeAutoDefense(true, s), true);
  assert.equal(s.m[AUTO_DEFENSE_STORAGE_KEY], "1");
  assert.equal(readAutoDefense(s), true);
  writeAutoDefense(false, s);
  assert.equal(readAutoDefense(s), false);
  assert.equal(readAutoDefense(fakeStorage({ [AUTO_DEFENSE_STORAGE_KEY]: "yes" })), false);
  assert.equal(readAutoDefense(fakeStorage({ [AUTO_DEFENSE_STORAGE_KEY]: "true" })), false);
});

test("3. a storage that throws (private mode) never breaks the page: off, and the write does not throw", () => {
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
  assert.equal(readAutoDefense(broken), false);
  assert.doesNotThrow(() => writeAutoDefense(true, broken));
});

test("4. the key is a device PREFERENCE in the backup manifest (not progress, not a secret): it must not travel into a restored backup", () => {
  assert.equal(classifyKey(AUTO_DEFENSE_STORAGE_KEY)?.kind, "preference");
});

test("5. the switch shows ONLY in Automatic mode and only when the caller owns its click (the Reborn screen)", () => {
  assert.match(participationBarHtml("auto", "en", { autoDefense: false }), /data-testid="auto-defense"/);
  assert.match(participationBarHtml("auto", "en", { autoDefense: true }), /data-testid="auto-defense"/);
  for (const mode of ["key", "high", "full"]) assert.ok(!participationBarHtml(mode, "en", { autoDefense: true }).includes("auto-defense"), `${mode}: no switch, those modes already ask`);
  assert.ok(!participationBarHtml("auto", "en").includes("auto-defense"), "the dialogs that swap the mode do not own its click: no dead button");
});

test("6. the switch says what it will do next and what it costs, and reads as a toggle", () => {
  const off = participationBarHtml("auto", "en", { autoDefense: false });
  assert.match(off, /data-auto-defense="on" aria-pressed="false"[^>]*>Also defend on his own: off</);
  const on = participationBarHtml("auto", "en", { autoDefense: true });
  assert.match(on, /data-auto-defense="off" aria-pressed="true"[^>]*>Also defend on his own: on</);
  assert.match(on, /about 2 fewer minutes a game/, "the measured price is in the words");
  assert.match(on, /can foul/);
  assert.match(on, /graded like any other/);
  assert.ok(!/promise|guarantee|faster/i.test(on), "nothing is promised about trust");
});

test("7. language: English is English, Chinese is Chinese", () => {
  assert.ok(!CJK.test(participationBarHtml("auto", "en", { autoDefense: true })));
  const zh = participationBarHtml("auto", "zh", { autoDefense: false });
  assert.match(zh, /也自己防守：关/);
  assert.match(zh, /每场约少打 2 分钟/);
});
