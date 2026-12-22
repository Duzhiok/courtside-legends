import test from "node:test";
import assert from "node:assert/strict";
import { lockerRoomHtml } from "../js/ui/lockerRoomHtml.js";

const board = (over = {}) => ({
  games: 20, remaining: 62, record: { kept: 0, broken: 0 }, open: [], settled: [],
  asked: [{ kind: "minutes", bref: "a", name: "Ann <b>", wanted: 24, actual: 6.04, promisedMpg: 20, block: null, focus: ["roleAmbition", "autonomy"] }],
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
  const nobody = lockerRoomHtml(board(), { lang: "en", can: { minutes: false } });
  assert.match(nobody, /data-action="locker-promise"[^>]* disabled/);
  assert.match(nobody, /data-action="locker-decline"[^>]* disabled/);
  assert.match(nobody, /Only whoever sets the rotation/);
});

test("quiet board explains why; open and settled promises are listed; zero games reads a dash, not 0.0", () => {
  assert.match(lockerRoomHtml(board({ asked: [], games: 3 }), { lang: "en" }), /The season is young/);
  assert.match(lockerRoomHtml(board({ asked: [] }), { lang: "en" }), /Nobody is asking to talk: playing time is normal and the record is holding up/);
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

test("a reinforcement talk shows the record, the bar and how it is judged; it needs trade + sign powers, not the rotation", () => {
  const ask = { kind: "reinforce", bref: "s", name: "Star", w: 6, l: 16, minOvr: 71, windowGames: 12, block: null, focus: ["championship"] };
  const en = lockerRoomHtml(board({ asked: [ask] }), { lang: "en", can: { minutes: false, reinforce: true } });
  assert.match(en, /the team is <b class="nowrap">6-16<\/b>/);
  assert.match(en, /Promise a reinforcement within 12 games \(an OVR 71\+ player\)/);
  assert.match(en, /as good as your 4th-best man now/, "the bar says what it is measured against");
  assert.match(en, /a deal done before the promise does not count/);
  assert.doesNotMatch(en, /data-action="locker-promise"[^>]* disabled/, "he holds the powers for this kind");
  const zh = lockerRoomHtml(board({ asked: [ask] }), { lang: "zh", can: { minutes: true, reinforce: false } });
  assert.match(zh, /6 胜 16 负/);
  assert.match(zh, /data-action="locker-promise"[^>]* disabled/);
  assert.match(zh, /只有能执行交易和签约的人/);
  const open = lockerRoomHtml(board({ asked: [], open: [{ kind: "reinforce", bref: "s", name: "Star", check: { minOvr: 71 }, progress: { elapsed: 3 } }] }), { lang: "en" });
  assert.match(open, /promised a reinforcement \(OVR 71\+ player\) · In progress 3\/12 games · no qualifying arrival yet/);
});

test("the over-the-cap hint shows on a reinforcement card only, and only when the club really is over the cap", () => {
  const plan = { kind: "reinforce", bref: "s", name: "Star", w: 6, l: 16, minOvr: 71, windowGames: 12, block: null, focus: ["championship"] };
  const minutes = { kind: "minutes", bref: "m", name: "Man", wanted: 24, actual: 6, promisedMpg: 20, block: null, focus: [] };
  const can = { minutes: true, reinforce: true };
  const hint = /over the soft cap/;
  const shown = lockerRoomHtml(board({ asked: [plan], overCap: true }), { lang: "en", can });
  assert.match(shown, hint);
  assert.ok(shown.search(hint) < shown.indexOf('data-action="locker-promise"'), "the warning comes before the button that makes the promise");
  assert.match(lockerRoomHtml(board({ asked: [plan], overCap: true }), { lang: "zh", can }), /已超软工资帽/);
  assert.doesNotMatch(lockerRoomHtml(board({ asked: [plan], overCap: false }), { lang: "en", can }), hint);
  assert.doesNotMatch(lockerRoomHtml(board({ asked: [minutes], overCap: true }), { lang: "en", can }), hint, "a minutes promise has nothing to do with the cap");
});
