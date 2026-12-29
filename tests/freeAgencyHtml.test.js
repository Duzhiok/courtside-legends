/** B400-FA1: the free-agent window's panel -- what it says in both languages, and that a name cannot break out of it. */
import test from "node:test";
import assert from "node:assert/strict";
import { freeAgencyBoard, resolveFreeAgency, setOffer } from "../js/modes/careerFreeAgency.js";
import { freeAgencyHtml } from "../js/ui/freeAgencyHtml.js";
import { moneyMan, titleChaser, windowOpen } from "./helpers/freeAgencyFixture.js";

const clean = (html) => assert.ok(!/undefined|NaN|\[object/.test(html), "no leaked placeholder in the HTML");

test("no window, no panel", () => {
  assert.equal(freeAgencyHtml(null), "");
});

test("the open panel shows the man, his price, the clubs that bid and where he leans, in both languages", () => {
  const board = freeAgencyBoard(windowOpen([titleChaser("star")], { from: { star: "T1" } }));
  const zh = freeAgencyHtml(board, { lang: "zh" });
  const en = freeAgencyHtml(board, { lang: "en" });
  for (const html of [zh, en]) {
    clean(html);
    assert.match(html, /data-free-agency="open"/);
    assert.match(html, /data-fa-card="star"/);
    assert.match(html, /data-fa-rival="T0"/);
    assert.ok(!html.includes('data-fa-rival="T1"'), "the club he walked out of does not bid");
    assert.match(html, /data-action="fa-offer"/);
  }
  assert.match(en, /If it closed now he would go to Club T0, mostly for a chance at a title/);
  assert.match(zh, /现在结算，他会去 Club T0，主要看重想要冠军机会/);
  assert.match(en, /just left Club T1/);
  assert.ok(!en.includes("data-action=\"fa-withdraw\""), "nothing to withdraw before an offer");
  assert.ok(!/[\u4e00-\u9fff]/.test(en.replace(/<[^>]*>/g, "")), "no Chinese on the English panel");
});

test("with an offer there is a withdraw button, and without the right to sign there are no offer controls at all", () => {
  const open = windowOpen([moneyMan("m")]);
  const { salaries, ask } = freeAgencyBoard(open).men[0].range;
  const offered = setOffer(open, "m", { salary: salaries.at(-1), years: ask.years });
  const html = freeAgencyHtml(freeAgencyBoard(offered), { lang: "en" });
  assert.match(html, /data-action="fa-withdraw"/);
  assert.match(html, /Update offer/);
  assert.ok(!freeAgencyHtml(freeAgencyBoard(offered), { lang: "en", can: false }).includes("fa-offer"));
});

test("a club the user cannot fit is said so in words, not just disabled", () => {
  const open = windowOpen([moneyMan("m")], { sizes: { T3: 15 } });
  const html = freeAgencyHtml(freeAgencyBoard(open), { lang: "en" });
  assert.match(html, /Your roster is full \(15\): release someone on the Free Market tab/);
  assert.match(html, /data-lean="blocked"/);
});

test("a name cannot inject markup", () => {
  const evil = { ...titleChaser("evil"), name: '<img src=x onerror="boom()">' };
  const html = freeAgencyHtml(freeAgencyBoard(windowOpen([evil])), { lang: "en" });
  assert.ok(!html.includes("<img"), "escaped");
  assert.match(html, /&lt;img/);
});

test("after the window closes the panel is the list of what happened, and nothing else", () => {
  const after = resolveFreeAgency(windowOpen([titleChaser("star"), moneyMan("m", 70)], { sizes: { T0: 15, T1: 15, T2: 15 }, records: { T0: 0.5, T1: 0.5, T2: 0.5, T3: 0.05 } }));
  const html = freeAgencyHtml(freeAgencyBoard(after), { lang: "en" });
  clean(html);
  assert.match(html, /data-free-agency="resolved"/);
  assert.match(html, /data-fa-result="star" data-outcome="unsigned"/);
  assert.ok(!html.includes("fa-offer"), "no offer controls once it is closed");
});

test("a payroll over the limit says how much to clear, with the real figures", () => {
  const open = windowOpen([moneyMan("m")], { salaries: { T3: 340 } }); // 3400: over the era hard limit (2031: 3220) already
  const board = freeAgencyBoard(open);
  const [man] = board.men;
  assert.equal(man.refusal, "apron");
  const en = freeAgencyHtml(board, { lang: "en" });
  assert.match(en, /payroll is ¤3400/);
  assert.match(en, new RegExp(`release about ¤${-man.roomToLimit} on the Free Market tab`));
  assert.ok(-man.roomToLimit >= 100, "3400 + his lowest price is well past 3220");
  assert.match(freeAgencyHtml(board, { lang: "zh" }), new RegExp(`球队工资 ¤3400.*裁掉约 ¤${-man.roomToLimit} 的工资`));
});

test("an English panel shows the English club name, a Chinese one the Chinese name", () => {
  const open = structuredClone(windowOpen([titleChaser("star")], { from: { star: "T1" } }));
  open.season.teams.T0.name = "尼克斯";
  const board = freeAgencyBoard(open);
  assert.match(freeAgencyHtml(board, { lang: "en" }), /go to Knicks/);
  assert.match(freeAgencyHtml(board, { lang: "zh" }), /他会去 尼克斯/);
});
