/**
 * B221: the recovery card folds its long reading for a LATER cold-bench stretch (the first one opens in full), and a one-line training state sits above the
 * play button. What must never fold: the state line, the tryout button, the result.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { unplayedEpisodes } from "../js/reborn/tryoutRules.js";
import { recoveryHtml } from "../js/ui/reborn/recoveryView.js";
import { trainingBriefHtml } from "../js/ui/reborn/trainingBrief.js";

const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/;
const DNP = { min: 0 };
const PLAYED = { min: 24 };
const log = (...parts) => parts.flatMap((p) => (typeof p === "number" ? Array.from({ length: p }, () => ({ ...DNP })) : [{ ...PLAYED }]));
// "3" = three games under the judging line, "P" = one game with real minutes.
const hero = (seasonLog, extra = {}) => ({ player: { coachTrust: 12, seasonLog, ...extra } });
const CARD = { pos: "SG", three: 70, mid: 66, paint: 60, pass: 50, handle: 55, defense: 40 };
const html = (reborn, extra = {}) => recoveryHtml({ reborn, year: 1997, week: 4, card: CARD, lang: "en", ...extra });
const plain = (h) => h.replace(/&#39;/g, "'"); // the page escapes the apostrophe; the words are what the tests read
const isOpen = (h) => /<details data-testid="recovery-more" open>/.test(h);
const afterDetails = (h, marker) => h.indexOf(marker) > h.indexOf("</details>");

test("1. episodes are counted from the log: runs that reached three, once each, a short run does not count", () => {
  assert.equal(unplayedEpisodes([]), 0);
  assert.equal(unplayedEpisodes(undefined), 0);
  assert.equal(unplayedEpisodes(log(2, "P", 2)), 0, "two and two is never three");
  assert.equal(unplayedEpisodes(log(3)), 1);
  assert.equal(unplayedEpisodes(log(11)), 1, "a long run is still one stretch");
  assert.equal(unplayedEpisodes(log(3, "P", 3)), 2);
  assert.equal(unplayedEpisodes(log(3, "P", 2, "P", 4)), 2);
  assert.equal(unplayedEpisodes([{}, {}, {}]), 1, "an old log line with no minutes reads as unplayed, like the streak does");
});

test("2. the FIRST cold-bench stretch opens the long reading; the state line and the tryout button are outside the fold", () => {
  const h = html(hero(log(3)));
  assert.ok(isOpen(h), "first time: open");
  assert.match(h, /data-testid="recovery-summary">3 games in a row under 3 minutes · trust 12 \(/);
  assert.match(plain(h), /this week's tryout is open/);
  assert.ok(h.includes('data-testid="tryout-btn"') && afterDetails(h, 'data-testid="tryout-btn"'), "the button is after the fold, never inside it");
  assert.ok(h.indexOf('data-testid="recovery-summary"') < h.indexOf("<details"), "the summary comes first");
});

test("3. a LATER stretch shows the summary and keeps everything one tap away: folded, but the tryout is still right there", () => {
  const h = html(hero(log(3, "P", "P", 3)));
  assert.ok(!isOpen(h), "second stretch: folded");
  assert.match(h, /<details data-testid="recovery-more">/);
  assert.match(h, /data-testid="recovery-summary">3 games in a row/);
  assert.ok(h.includes('data-testid="tryout-btn"') && afterDetails(h, 'data-testid="tryout-btn"'), "the tryout is not hidden by folding");
  assert.match(h, /data-testid="recovery-coach"/, "the long reading is still there, inside the fold");
  assert.match(h, /promises no minutes/, "and so is the promise-free pass/fail text");
});

test("4. a tryout result opens it again, and the result is never inside the fold", () => {
  const report = { type: "scorer", passed: true, line: { min: 28, pts: 12, reb: 3, ast: 2, stl: 1, blk: 0, tov: 1, pf: 2 }, goals: [{ zh: "得分", en: "Score", met: true }], trustBefore: 12, trustAfter: 17 };
  const h = html(hero(log(3, "P", "P", 3), { tryout: { year: 1997, week: 4, passed: true, boostLeft: 2 } }), { report });
  assert.ok(isOpen(h), "a result: open");
  assert.ok(h.includes('data-testid="recovery-result"') && afterDetails(h, 'data-testid="recovery-result"'));
});

test("5. the coach's own arrangement (an ask, no streak) is a new opportunity: open; a taken tryout says so in the line, not only inside the fold", () => {
  const asked = html(hero(log("P", "P"), { ask: { tryoutWeek: { year: 1997, week: 4 } } }));
  assert.ok(isOpen(asked));
  assert.match(plain(asked), /wants to see you in this week's tryout first/);
  const taken = html(hero(log(3, "P", "P", 3), { tryout: { year: 1997, week: 4, passed: false } }));
  assert.match(plain(taken), /this week's tryout is taken, back next week/);
  assert.ok(!taken.includes('data-testid="tryout-btn"'), "no second tryout in the same week");
});

test("6. language: English is English and Chinese is Chinese, in the line and on the fold", () => {
  const en = html(hero(log(3)));
  assert.ok(!CJK.test(en), "no Chinese in English");
  const zh = html(hero(log(3)), { lang: "zh" });
  assert.match(zh, /连续 3 场上场不足 3 分钟/);
  assert.match(zh, /为什么，以及考核什么/);
});

test("7. nothing to say, nothing shown (a played-in hero with no offer)", () => {
  assert.equal(html(hero(log("P", "P", "P"))), "");
});

test("8. the training line: four honest states (picked / open / open while not playing), never a blocker", () => {
  const open = trainingBriefHtml({ canTrain: true, pay: 2, catchUp: false, lang: "en" });
  assert.match(open, /data-state="open"/);
  assert.match(open, /Training not done/);
  assert.match(open, /\+2 trust · optional/, "it says it is optional");
  assert.match(open, /data-train-jump="1"/);
  const catchUp = trainingBriefHtml({ canTrain: true, pay: 4, catchUp: true, lang: "en" });
  assert.match(catchUp, /\+4 trust, doubled/);
  const picked = trainingBriefHtml({ canTrain: false, focusLabel: "Shooting", lang: "en" });
  assert.match(picked, /data-state="picked"/);
  assert.match(plain(picked), /This week's training: <strong>Shooting<\/strong>/);
  assert.ok(!picked.includes("data-train-jump"), "nothing to jump to once it is picked");
  assert.equal(trainingBriefHtml({ canTrain: false, focusLabel: null, lang: "en" }), "", "no focus and no chance to pick one: say nothing");
  assert.ok(!CJK.test(open + catchUp + picked), "English is English");
  assert.ok(CJK.test(trainingBriefHtml({ canTrain: true, pay: 2, lang: "zh" })));
});

test("9. a focus name that is markup is escaped", () => {
  const h = trainingBriefHtml({ canTrain: false, focusLabel: "<img src=x onerror=alert(1)>", lang: "en" });
  assert.ok(!h.includes("<img") && h.includes("&lt;img"));
});
