// B437: corrupt-input review of js/ui/portraitPhoto.js + js/career/calendar.js +
// js/ui/reborn/skillStageView.js. Valid input stays byte-identical; corrupt input falls
// back to each module's existing empty/default shape and never fabricates text, labels,
// numbers, dates, or state.
import test from "node:test";
import assert from "node:assert/strict";
import { photoReasonText, photoToPortrait, squareCrop } from "../js/ui/portraitPhoto.js";
import {
  NULL_SCHEDULE_PRESET, advanceOffseason, advanceWeek, isWeekBoundary, onGameCompleted, weeksElapsed,
} from "../js/career/calendar.js";
import { WEEKLY_ENERGY } from "../js/career/balance.js";
import { emptySkillNotes, hasSkillNotes, skillMasteryBannerHtml, stageText } from "../js/ui/reborn/skillStageView.js";

const evil = { toString: () => "<img src=x onerror=alert(1)>" };
const thrower = (key) => Object.defineProperty({}, key, { enumerable: true, get() { throw new Error("boom"); } });
const JPEG = "data:image/jpeg;base64,AAAA";
const goodDeps = (over = {}) => ({
  decode: async () => ({ width: 400, height: 300, close() {} }),
  encode: () => JPEG,
  ...over,
});

test("anchor: valid photo, calendar, and skill-stage input behave exactly as before", async () => {
  assert.deepEqual(squareCrop(4000, 3000), { sx: 500, sy: 0, side: 3000 });
  assert.deepEqual(await photoToPortrait({ type: "image/png", size: 2000 }, goodDeps()), { ok: true, image: JPEG });
  assert.equal(photoReasonText("huge", "en"), "Image is too large (over 15 MB)");
  assert.equal(isWeekBoundary(8), true);
  assert.equal(isWeekBoundary(5, 5), true);
  assert.equal(weeksElapsed(82), 20);
  assert.equal(advanceWeek({ energy: 0 }).energy, WEEKLY_ENERGY);
  assert.equal(onGameCompleted({ energy: 0 }, 4).energy, WEEKLY_ENERGY);
  assert.equal(stageText({ stage: "preparing", paid: 1, cost: 2 }, "en"), "Preparing 1 / 2");
  assert.equal(stageText({ stage: "ready", left: 1 }, "en"), "All set: 1 more fragment to take it");
  const notes = { ...emptySkillNotes(), mastered: [{ skillId: "glove", source: "tree", paid: 2 }] };
  assert.equal(hasSkillNotes(notes), true);
  assert.match(skillMasteryBannerHtml({ notes, lang: "en" }), /Preparation credit: 2 prepared fragments/);
});

test("portraitPhoto: squareCrop and reason text never throw or borrow prototype labels", () => {
  for (const bad of [Symbol("w"), 100n, "100", true, [100], evil, null, undefined]) {
    assert.equal(squareCrop(bad, 100), null, String(typeof bad));
    assert.equal(squareCrop(100, bad), null, String(typeof bad));
  }
  for (const reason of ["constructor", "__proto__", "toString", ["huge"], evil, Symbol("r"), 42, null]) {
    assert.equal(photoReasonText(reason, "en"), "Could not read this image", String(typeof reason));
  }
});

test("portraitPhoto: corrupt file/deps/img fall back to refusal shapes, close never replaces the result", async () => {
  const file = { type: "image/jpeg", size: 2000 };
  for (const badFile of [thrower("type"), Object.defineProperty({ type: "image/jpeg" }, "size", { get() { throw new Error("boom"); } }),
    { type: "image/jpeg", size: "2000" }, { type: "image/jpeg", size: true },
    { type: "image/jpeg", size: Symbol("s") }, ["image/jpeg"], "image/jpeg"]) {
    const r = await photoToPortrait(badFile, goodDeps());
    assert.equal(r.ok, false, String(typeof badFile));
    assert.ok(["type", "empty"].includes(r.reason), r.reason);
  }
  assert.deepEqual(await photoToPortrait(file, null), { ok: false, reason: "unreadable" });
  assert.deepEqual(await photoToPortrait(file, {}), { ok: false, reason: "unreadable" });
  assert.deepEqual(await photoToPortrait(file, goodDeps({ decode: async () => null })), { ok: false, reason: "unreadable" });
  // A throwing close() must not turn a good portrait (or a refusal) into a throw.
  const badClose = goodDeps({ decode: async () => ({ width: 400, height: 300, close() { throw new Error("boom"); } }) });
  assert.deepEqual(await photoToPortrait(file, badClose), { ok: true, image: JPEG });
  const badCloseGetter = goodDeps({
    decode: async () => Object.defineProperty({ width: 0, height: 0 }, "close", { get() { throw new Error("boom"); } }),
  });
  assert.deepEqual(await photoToPortrait(file, badCloseGetter), { ok: false, reason: "unreadable" });
  // Encoded output must be a raster data URL, matching the storage whitelist (SVG can carry script).
  for (const uri of ["data:image/svg+xml;base64,AAAA", "data:image/jpegx;base64,AAAA", "data:image/;base64,AAAA"]) {
    assert.deepEqual(await photoToPortrait(file, goodDeps({ encode: () => uri })), { ok: false, reason: "toobig" }, uri);
  }
});

test("calendar: corrupt gamesPerWeek falls back to the default cadence, never fabricates boundaries", () => {
  for (const bad of [true, "1", 1.5, -4, 0, Infinity, NaN, null, Symbol("g"), 4n, evil]) {
    assert.equal(isWeekBoundary(5, bad), false, String(typeof bad));
    assert.equal(isWeekBoundary(8, bad), true, `default cadence for ${String(typeof bad)}`);
    assert.equal(weeksElapsed(82, bad), 20, String(typeof bad));
  }
  for (const bad of ["82", true, [82], Symbol("g"), Infinity, NaN, evil]) {
    assert.equal(weeksElapsed(bad), 0, String(typeof bad));
    assert.equal(isWeekBoundary(bad), false, String(typeof bad));
  }
});

test("calendar: corrupt preset/coach/options never throw or fabricate a coach", () => {
  const coach = { energy: 0 };
  for (const badPreset of [null, {}, { apply: "x" }, "preset", thrower("apply")]) {
    assert.equal(advanceWeek(coach, badPreset).energy, WEEKLY_ENERGY, String(typeof badPreset));
    assert.ok(advanceOffseason(coach, badPreset).energy > WEEKLY_ENERGY);
  }
  for (const badCoach of [null, "coach", [1], 42, undefined]) {
    assert.equal(advanceWeek(badCoach), badCoach, String(typeof badCoach));
  }
  assert.equal(onGameCompleted(coach, 4, null).energy, WEEKLY_ENERGY);
  assert.equal(onGameCompleted(coach, 4, "opts").energy, WEEKLY_ENERGY);
  assert.equal(onGameCompleted(coach, 5, { gamesPerWeek: true }), coach);
  assert.equal(onGameCompleted(coach, 4, { preset: null }).energy, WEEKLY_ENERGY);
  assert.equal(Object.isFrozen(NULL_SCHEDULE_PRESET), true);
});

test("skillStageView: stageText only prints real numbers, corrupt shapes say nothing", () => {
  for (const s of [null, "preparing", ["preparing"], thrower("stage"),
    { stage: "preparing", paid: "<img src=x onerror=alert(1)>", cost: 2 },
    { stage: "preparing", paid: "1", cost: 2 },
    { stage: "preparing", paid: Infinity, cost: 2 },
    { stage: "preparing", paid: -1, cost: 2 },
    { stage: "ready", left: "2" },
    { stage: "ready", left: evil },
    { stage: "ready", left: Symbol("l") },
    { stage: "constructor" }]) {
    assert.equal(stageText(s, "en"), "");
  }
  assert.equal(stageText({ stage: "owned" }, "en", null), "Mastered · Source: innate or awakened earlier");
  assert.doesNotMatch(stageText({ stage: "preparing", paid: 1, cost: 2 }, "en", thrower("source")), /undefined|NaN/);
});

test("skillStageView: notes must be real lists of real entries; amounts and ready are never coerced", () => {
  for (const n of [null, "notes", [], { mastered: "glove" }, { mastered: { length: 3 } },
    { mastered: [null] }, { mastered: [{ skillId: 42 }] }, { mastered: [{ skillId: evil }] },
    thrower("mastered")]) {
    assert.equal(hasSkillNotes(n), false);
    assert.equal(skillMasteryBannerHtml({ notes: n, lang: "en" }), "");
  }
  assert.equal(skillMasteryBannerHtml(null), "");
  assert.equal(skillMasteryBannerHtml({ notes: { ...emptySkillNotes(), mastered: [null, { skillId: "glove", paid: "2" }] }, lang: "en" })
    .includes("Preparation credit"), false, "string paid fabricates no credit line");
  const refund = skillMasteryBannerHtml({
    notes: { ...emptySkillNotes(), refunded: [{ skillId: "glove", paid: "<img src=x onerror=alert(1)>" }] }, lang: "en",
  });
  assert.equal(refund, "", "corrupt refund amount drops the line, no injection");
  const completed = skillMasteryBannerHtml({
    notes: { ...emptySkillNotes(), completed: [{ skillId: "glove", ready: "false" }] }, lang: "en",
  });
  assert.match(completed, /fully paid; it is yours once/);
  assert.doesNotMatch(completed, /all set, take it now/);
  const ready = skillMasteryBannerHtml({
    notes: { ...emptySkillNotes(), ready: [{ skillId: "glove", left: evil }] }, lang: "en",
  });
  assert.equal(ready, "");
});

test("skillStageView: prototype skill ids and oversized ledgers fabricate nothing", () => {
  for (const skillId of ["constructor", "__proto__", "toString"]) {
    const html = skillMasteryBannerHtml({
      notes: { ...emptySkillNotes(), mastered: [{ skillId, source: "tree", paid: 0 }] }, lang: "en",
    });
    assert.doesNotMatch(html, /<strong>Object<\/strong>|undefined|NaN|\[object/, skillId);
  }
  const huge = { ...emptySkillNotes(), mastered: Array.from({ length: 5000 }, () => ({ skillId: "glove", paid: 0 })) };
  const html = skillMasteryBannerHtml({ notes: huge, lang: "en" });
  assert.ok((html.match(/skill-mastered/g) || []).length <= 100, "banner lines are capped");
});
