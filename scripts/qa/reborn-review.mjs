// Browser smoke for B160 C5b: "Compete for a start" on the real Reborn home. A new run (low tier) gets the coach's explanation and nothing
// changes; then a run with a rotation hero's recent games written into the save (a stand-in for playing them) opens a review that is
// played for real, five games, with a reload in the middle, until the coach's result and (on a pass) the starter trial.
// Usage: node scripts/qa/reborn-review.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, playOne, startReborn } from "./lib/reborn.mjs";
import { roleForTrust } from "../../js/reborn/trust.js";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-review";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const TRUST = 50;
if (roleForTrust(TRUST) !== "rotation") throw new Error(`trust ${TRUST} is not a rotation tier: ${roleForTrust(TRUST)}`);
const browser = await chromium.launch({ executablePath: EXE });
const root = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3")).reborn);
const reopen = async (page) => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('.home-tab[data-category="career"]', { timeout: 20000 });
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
};
const card = (page) => page.evaluate(() => {
  const s = document.querySelector("[data-testid=ask]");
  const rows = [...document.querySelectorAll("[data-testid=review] li, [data-testid=review-result] li")].map((li) => ({ id: li.dataset.goal, met: li.dataset.met === "1", text: li.textContent.replace(/\s+/g, " ").trim() }));
  const start = s?.querySelector("[data-ask=start]");
  return {
    text: s?.textContent.replace(/\s+/g, " ").trim() || "", answer: s?.querySelector("[data-testid=ask-answer]")?.textContent || "",
    head: document.querySelector("[data-testid=review] h4")?.textContent || "", resultHead: document.querySelector("[data-testid=review-result] h4")?.textContent || "",
    chance: s?.querySelector("[data-testid=ask-chance]")?.textContent || "", rows, startDisabled: start?.disabled, startH: Math.round(start?.getBoundingClientRect().height || 0),
    minutesDisabled: s?.querySelector("[data-ask=minutes]")?.disabled, outcome: document.querySelector("[data-testid=review-outcome]")?.textContent || "",
  };
});
const patch = (page, src, arg) => page.evaluate(([code, a]) => {
  const r = JSON.parse(localStorage.getItem("cls_root_v3"));
  new Function("reborn", "arg", code)(r.reborn, a);
  localStorage.setItem("cls_root_v3", JSON.stringify(r));
}, [src, arg]);

for (const [width, height, tag] of [[1440, 900, "desktop"], [390, 844, "mobile"]]) {
  // ---- a new run: below the rotation, the coach explains and nothing changes
  const low = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "review-qa-1", accountId: "qa-rev1" });
  let page = low.page;
  let c = await card(page);
  check(`${tag}: the third button is a real tap target`, c.startH >= 44 && c.startDisabled === false, `${c.startH}px`);
  await page.click("[data-ask=start]");
  c = await card(page);
  check(`${tag}: below the rotation the coach says to win a rotation place first, in his words`, (LANG === "en" ? /jumping two tiers is not a review/ : /一步跳两档不是考核/).test(c.answer), c.answer.slice(0, 120));
  const saved = await root(page);
  check(`${tag}: a refusal changes nothing (no review, no cooldown)`, saved.player.review === undefined && saved.player.ask === undefined);
  check(`${tag}: no page errors`, low.errors.length === 0, low.errors.join(" | "));
  await page.close();

  // ---- a rotation hero: the review is opened and played for real
  const run = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "review-qa-2", accountId: "qa-rev2" });
  page = run.page;
  await patch(page, `const y = reborn.season?.year || 1997; reborn.player.coachTrust = arg; reborn.player.seasonLog = [1,2,3,4].map((n) => ({ year: y, game: n, min: 18, gs: 9, pts: 9, reb: 3, ast: 2, won: true }));`, TRUST);
  await reopen(page);
  await page.click("[data-ask=start]");
  c = await card(page);
  check(`${tag}: the coach opens the review and says what it is (no trust, no rating)`, (LANG === "en" ? /no trust and no rating handed out/ : /不送信任、不加属性/).test(c.answer), c.answer.slice(0, 140));
  check(`${tag}: the card shows the review: game 0 of 5, nothing judged yet`, /0\s*[/ of]+\s*5|0\/5|0 of 5/.test(c.head), c.head);
  check(`${tag}: nothing more can be asked for while it runs`, c.startDisabled === true && c.minutesDisabled === true);
  const opened = await root(page);
  check(`${tag}: the review is stored with where it began and his trust then`, opened.player.review?.status === "active" && opened.player.review.startLog === 4 && opened.player.review.trust0 === TRUST, JSON.stringify({ s: opened.player.review?.status, l: opened.player.review?.startLog, t: opened.player.review?.trust0 }));
  await shoot(page, `${OUT}/${tag}-opened.png`);
  for (let g = 1; g <= 5; g++) {
    await playOne(page);
    if (g === 2) {
      await reopen(page); // mid-way: the review is in the save, not in the page
      c = await card(page);
      check(`${tag}: after a reload the review is still at game 2 of 5, with its four goals`, /2/.test(c.head) && c.rows.length === 4, `${c.head} | ${c.rows.map((r) => r.id).join(",")}`);
      check(`${tag}: each row quotes the number the rule compares`, c.rows.every((r) => /\d/.test(r.text)), c.rows.map((r) => r.text.slice(0, 50)).join(" | "));
      if (LANG === "en") check(`${tag}: English is English`, !CJK.test(c.text), c.text.match(CJK)?.[0] || "");
      await shoot(page, `${OUT}/${tag}-running.png`);
    }
  }
  const closed = await root(page);
  const status = closed.player.review.status;
  check(`${tag}: after the fifth game the review is closed with a result`, ["passed", "failed", "inconclusive"].includes(status) && closed.player.review.endedAtLog === 9, `${status}, ended at ${closed.player.review.endedAtLog}`);
  c = await card(page);
  check(`${tag}: the result is in the report card and on the coach card`, c.outcome.length > 10 && c.resultHead.length > 0 && c.rows.length === 4, c.outcome.slice(0, 120));
  if (status === "passed") {
    const line = await page.evaluate(() => ({
      summary: document.querySelector(".reborn-competition summary")?.textContent.replace(/\s+/g, " ").trim() || "",
      border: getComputedStyle(document.querySelector("[data-ask=start]")).borderStyle,
    }));
    check(`${tag}: the rotation line says he plays as a starter for these games and how many are left`, (LANG === "en" ? /Rotation → Starter \(a chance, 3 games left\).*target about 30 min/ : /轮换 → 首发（机会，还剩 3 场）.*目标约 30 分钟/).test(line.summary), line.summary);
    check(`${tag}: a button that cannot be pressed is a dashed empty one, not a dimmed gold one`, line.border === "dashed", line.border);
    check(`${tag}: a pass is exactly ${3} starter games, and no trust of its own`, closed.player.ask?.boostLeft === 3 && closed.player.ask.trial === true && /3/.test(c.chance), c.chance.slice(0, 100));
    await playOne(page);
    const after = await root(page);
    check(`${tag}: the next game is played as the trial and counts it down`, after.player.ask.boostLeft === 2, `boostLeft ${after.player.ask.boostLeft}`);
  } else {
    check(`${tag}: no pass, no trial`, !closed.player.ask?.boostLeft, JSON.stringify(closed.player.ask));
  }
  check(`${tag}: it fits the screen`, await noOverflow(page));
  await shoot(page, `${OUT}/${tag}-closed.png`);
  check(`${tag}: no page errors`, run.errors.length === 0, run.errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\nFAILED ${failed}` : "\nALL PASS");
process.exit(failed ? 1 : 0);
