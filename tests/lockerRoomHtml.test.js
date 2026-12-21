import test from "node:test";
import assert from "node:assert/strict";
import { lockerRoomHtml } from "../js/ui/lockerRoomHtml.js";

const board = (over = {}) => ({
  games: 20, remaining: 62, record: { kept: 0, broken: 0 }, open: [], settled: [],
  asked: [{ bref: "a", name: "Ann <b>", wanted: 24, actual: 6.04, promisedMpg: 20, block: null, focus: ["roleAmbition", "autonomy"] }],
  ...over,
});

test("an ask shows his real minutes, the promise on offer, his character as an inference, and escapes names", () => {
  const zh = lockerRoomHtml(board(), { lang: "zh" });
  assert.match(zh, /场均只打 <b class="nowrap">6\.0 分钟<\/b>/);
  assert.match(zh, /承诺未来 8 场每场至少 20 分钟/);
  assert.match(zh, /性格倾向（游戏推断）: 渴望球权 · 重视自主/);
  assert.doesNotMatch(zh, /Ann <b>/, "the name is escaped");
  const en = lockerRoomHtml(board(), { lang: "en" });
  assert.match(en, /averages only <b class="nowrap">6\.0 min<\/b>/);
  assert.match(en, /Promise 20\+ min a game for the next 8/);
  assert.doesNotMatch(en, /[\u4e00-\u9fff]/, "no Chinese leaks into the English panel");
});

test("a blocked promise is disabled with its reason; a man who cannot set the rotation can promise nothing", () => {
  const blocked = lockerRoomHtml(board({ asked: [{ ...board().asked[0], block: "too-many" }] }), { lang: "en" });
  assert.match(blocked, /data-action="locker-promise"[^>]* disabled/);
  assert.match(blocked, /Two promises are still open/);
  const nobody = lockerRoomHtml(board(), { lang: "en", canPromise: false });
  assert.match(nobody, /data-action="locker-promise"[^>]* disabled/);
  assert.match(nobody, /data-action="locker-decline"[^>]* disabled/);
  assert.match(nobody, /Only whoever sets the rotation/);
});

test("quiet board explains why; open and settled promises are listed; zero games reads a dash, not 0.0", () => {
  assert.match(lockerRoomHtml(board({ asked: [], games: 3 }), { lang: "en" }), /The season is young/);
  assert.match(lockerRoomHtml(board({ asked: [] }), { lang: "en" }), /Nobody is asking to talk/);
  const open = { bref: "a", name: "Ann", check: { minMpg: 20 }, progress: { elapsed: 0, mpg: 0 } };
  const html = lockerRoomHtml(board({
    asked: [], open: [open],
    settled: [{ name: "Bo", status: "broken", madeYear: 1995, pending: true }, { name: "Cy", status: "fulfilled", madeYear: 1995, pending: false }],
    record: { kept: 1, broken: 1 },
  }), { lang: "en" });
  assert.match(html, /In progress 0\/8 games · now — a game/);
  assert.match(html, /Broken · morale −8/);
  assert.match(html, /Kept · morale \+4/);
  assert.match(html, /kept 1 · broken 1/);
});
