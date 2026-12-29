import test from "node:test";
import assert from "node:assert/strict";
import { lockerRoomHtml } from "../js/ui/lockerRoomHtml.js";
import { LOCKER_RULE, TRUST_RULE } from "../js/career/lockerRoom.js";

const board = (over = {}) => ({
  games: 20, remaining: 62, record: { kept: 0, broken: 0 }, open: [], settled: [],
  asked: [{ kind: "minutes", bref: "a", name: "Ann <b>", wanted: 24, actual: 6.04, promisedMpg: 20, block: null, focus: ["roleAmbition", "autonomy"] }],
  ...over,
});

test("an ask shows his real minutes, the promise on offer, his character as an inference, and escapes names", () => {
  const zh = lockerRoomHtml(board(), { lang: "zh" });
  assert.match(zh, /场均只打 <b class="nowrap">6\.0 分钟<\/b>/);
  assert.match(zh, /承诺未来 8 场每场至少 20 分钟/);
  assert.match(zh, /性格倾向（游戏推断）: <span class="nowrap">渴望球权<\/span> · <span class="nowrap">重视自主<\/span>/);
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

test("a young man's ask says he is young and wants to grow, in both languages; an ordinary ask keeps its own wording", () => {
  const kid = { ...board().asked[0], kid: true, wanted: 12, actual: 5, promisedMpg: 8, focus: ["development"] };
  const zh = lockerRoomHtml(board({ asked: [kid] }), { lang: "zh" });
  assert.match(zh, /他还年轻、想成长，却场均只打 <b class="nowrap">5\.0 分钟<\/b>；联盟里和他同排名的球员平均 <b class="nowrap">12\.0 分钟<\/b>/);
  assert.match(zh, /承诺未来 8 场每场至少 8 分钟/);
  assert.match(zh, /性格倾向（游戏推断）: <span class="nowrap">渴望成长<\/span>/);
  const en = lockerRoomHtml(board({ asked: [kid] }), { lang: "en" });
  assert.match(en, /he is young and wants to grow, yet averages only <b class="nowrap">5\.0 min<\/b>; the league's men at his rank average <b class="nowrap">12\.0 min<\/b>/);
  assert.match(en, /Promise 8\+ min a game for the next 8/);
  assert.match(en, /Character \(game inference\): <span class="nowrap">Wants to grow<\/span>/);
  assert.doesNotMatch(en, /[\u4e00-\u9fff]/, "no Chinese leaks into the English panel");
  assert.doesNotMatch(lockerRoomHtml(board(), { lang: "en" }), /wants to grow, yet/, "an ordinary ask keeps its own wording");
  assert.match(lockerRoomHtml(board({ asked: [] }), { lang: "en" }), /a young man who wants to grow and never gets a chance counts too/, "the panel says up front that this is a reason he comes");
});

test("on a phone a number never parts from its unit: the cooldown in the rule is kept whole, for both kinds of talk and both languages", () => {
  const star = { kind: "reinforce", bref: "s", name: "Star", w: 6, l: 16, minOvr: 71, windowGames: 12, block: null, focus: ["championship"] };
  const whole = (n, unit) => `<span class="nowrap">${n} ${unit}</span>`;
  const panel = (item, lang) => lockerRoomHtml(board({ asked: [item] }), { lang });
  const minutes = board().asked[0];
  assert.ok(panel(minutes, "zh").includes(`婉拒后 ${whole(LOCKER_RULE.cooldownGames, "场")}内他不会再提`));
  assert.ok(panel(minutes, "en").includes(`raise it again for ${whole(LOCKER_RULE.cooldownGames, "games")}.`));
  assert.ok(panel(star, "zh").includes(`婉拒后 ${whole(LOCKER_RULE.reinforce.cooldownGames, "场")}内他不会再提`));
  assert.ok(panel(star, "en").includes(`raise it again for ${whole(LOCKER_RULE.reinforce.cooldownGames, "games")}.`));
});

test("the long rules paragraph is folded by default (same shared note as the contracts panel) and still says no talk edits an attribute", () => {
  const en = lockerRoomHtml(board(), { lang: "en" });
  assert.match(en, /<details class="folded-note"><summary class="tiny">How this is decided<\/summary>/);
  assert.doesNotMatch(en, /<details[^>]* open/);
  assert.match(en, /ever changes an attribute directly/);
  assert.match(lockerRoomHtml(board(), { lang: "zh" }), /<summary class="tiny">这是怎么判断的<\/summary>/);
});

test("B401 answers: explaining is offered only for a playing-time talk; the record, the slipping list and your answers are shown, in both languages", () => {
  const plan = { kind: "reinforce", bref: "s", name: "Star", w: 6, l: 16, minOvr: 71, windowGames: 12, block: null, focus: ["championship"] };
  assert.doesNotMatch(lockerRoomHtml(board({ asked: [plan] }), { lang: "en" }), /locker-explain/, "a plan talk has no role to explain");
  const withRecord = { ...board().asked[0], record: { kept: 1, broken: 2 } };
  const extra = {
    asked: [withRecord],
    watching: [{ bref: "w", name: "Wes", wanted: 20, actual: 15.04, ratio: 0.75, kid: false }],
    answers: [{ bref: "a", name: "Ann", kind: "explain", accepted: false, year: 2030 }, { bref: "b", name: "Bo", kind: "explain", accepted: true, year: 2030 }, { bref: "c", name: "Cy", kind: "promise", mpg: 26, year: 2030 }, { bref: "d", name: "Di", kind: "decline", year: 2030 }],
  };
  const nobody = lockerRoomHtml(board(extra), { lang: "en", can: { minutes: false } });
  assert.match(nobody, /data-action="locker-explain"[^>]* disabled/, "whoever cannot touch the rotation cannot answer at all");
  for (const lang of ["zh", "en"]) {
    const html = lockerRoomHtml(board(extra), { lang });
    assert.match(html, /data-action="locker-explain" data-bref="a"/);
    assert.match(html, /data-locker-record/);
    assert.match(html, /data-locker-watching="w"/);
    assert.equal((html.match(/data-locker-answer=/g) || []).length, 4);
    assert.match(html, lang === "zh" ? /你对他的承诺记录：守约 1 · 违约 2/ : /Your word to him so far: kept 1 · broken 2/);
    assert.match(html, lang === "zh" ? /场均 15\.0 分钟，同排名联盟平均 20\.0 分钟/ : /15\.0 min a game vs 20\.0 for the league's men at his rank/);
    if (lang === "en") assert.doesNotMatch(html, /[\u4e00-\u9fff]/, "no Chinese leaks into the English panel");
  }
  const quiet = lockerRoomHtml(board(), { lang: "en" });
  assert.doesNotMatch(quiet, /data-locker-record|data-locker-watching|data-locker-answer/, "nothing to show, nothing printed");
});

test("B401 note: a man who will refuse an explanation says why, by name of the button (linked for screen readers); a man who will take it has no note", () => {
  const base = board().asked[0];
  const cases = [
    ["character", { zh: /「坦诚解释他的角色」他不会接受：他要的是实际的机会，不是解释/, en: /“Explain his role honestly” will not land: he wants a real chance, not an explanation/ }],
    ["record", { zh: /他不会接受：你对他违约多于守约/, en: /will not land: you have broken your word to him more than you kept it/ }],
  ];
  for (const lang of ["zh", "en"]) {
    for (const [why, texts] of cases) {
      const html = lockerRoomHtml(board({ asked: [{ ...base, bref: "k", explainRefusal: why }] }), { lang });
      assert.match(html, new RegExp(`data-locker-explain-hint="${why}"`));
      assert.match(html, /data-action="locker-explain" data-bref="k" aria-describedby="locker-explain-hint-k"/);
      assert.match(html, /id="locker-explain-hint-k"/);
      assert.match(html, texts[lang]);
    }
    assert.doesNotMatch(lockerRoomHtml(board({ asked: [{ ...base, bref: "t", explainRefusal: null }] }), { lang }), /data-locker-explain-hint|aria-describedby/);
  }
});

test("B401 P2: a refusal over his record also says how to win him back, with the rule's own numbers; a refusal over his character does not", () => {
  const base = board().asked[0];
  const hint = (why, lang) => lockerRoomHtml(board({ asked: [{ ...base, bref: "k", explainRefusal: why }] }), { lang }).match(/data-locker-explain-hint[^>]*>([^<]*)</)[1];
  assert.match(hint("record", "zh"), new RegExp(`每 ${TRUST_RULE.windowGames} 场.*${Math.round(TRUST_RULE.ratio * 100)}%.*弥补一次违约`));
  assert.match(hint("record", "en"), new RegExp(`every ${TRUST_RULE.windowGames} team games.*${Math.round(TRUST_RULE.ratio * 100)}%.*make up for one broken promise`));
  assert.doesNotMatch(hint("character", "zh"), /弥补/);
  assert.doesNotMatch(hint("character", "en"), /make up for/);
});
