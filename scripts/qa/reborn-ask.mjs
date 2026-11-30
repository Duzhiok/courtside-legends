// Browser smoke for B160 C5a: "Talk to the coach" on the real Reborn home, three paths. A new historical run is used as is (the default
// answer: nothing to judge), then the state of a run with a few real-looking games is written into the save (a stand-in for playing them)
// to reach a granted chance and an arranged tryout. Clicks, the answer, the cooldown, a reload, the next game and the tryout are real.
// Usage: node scripts/qa/reborn-ask.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, playOne, startReborn } from "./lib/reborn.mjs";
import { expectedGameScore } from "../../js/reborn/trust.js";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-ask";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
const EXPECT = expectedGameScore("bench");
const root = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3")).reborn);
const reopen = async (page) => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('.home-tab[data-category="career"]', { timeout: 20000 });
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
};
const ask = (page) => page.evaluate(() => {
  const s = document.querySelector("[data-testid=ask]");
  if (!s) return null;
  const play = document.querySelector("[data-play]");
  const top = (el) => Math.round(el.getBoundingClientRect().top + window.scrollY);
  const btn = (k) => s.querySelector(`[data-ask=${k}]`);
  return {
    text: s.textContent.replace(/\s+/g, " ").trim(), answer: s.querySelector("[data-testid=ask-answer]")?.textContent || "", chance: s.querySelector("[data-testid=ask-chance]")?.textContent || "",
    askDisabled: btn("minutes")?.disabled, askH: Math.round(btn("minutes")?.getBoundingClientRect().height || 0), talkH: Math.round(btn("talk")?.getBoundingClientRect().height || 0),
    top: top(s), play: play ? top(play) : null, awakening: document.querySelector(".reborn-awakening") ? top(document.querySelector(".reborn-awakening")) : null, vh: innerHeight,
  };
});
const patch = (page, fn, arg) => page.evaluate(([src, a]) => {
  const r = JSON.parse(localStorage.getItem("cls_root_v3"));
  new Function("reborn", "arg", src)(r.reborn, a);
  localStorage.setItem("cls_root_v3", JSON.stringify(r));
}, [fn, arg]);

for (const [width, height, tag] of [[1440, 900, "desktop"], [390, 844, "mobile"]]) {
  // ---- path 1: the default run: talk, ask, the cooldown, a reload
  const first = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "ask-qa-1", accountId: "qa-ask" });
  let page = first.page;
  let c = await ask(page);
  check(`${tag}: the coach block is on the home with two real tap targets`, !!c && c.askH >= 44 && c.talkH >= 44, c && `${c.talkH}/${c.askH}px`);
  check(`${tag}: it sits below the game buttons and above the awakening panel`, c.play != null && c.top > c.play && (c.awakening == null || c.top < c.awakening), `block ${c.top}, play ${c.play}, awakening ${c.awakening}`);
  await page.click("[data-ask=talk]");
  c = await ask(page);
  check(`${tag}: talking says what the answer would be, and costs nothing`, (LANG === "en" ? /If you asked now: /.test(c.answer) : /如果你现在去问：/.test(c.answer)) && (await root(page)).player.ask === undefined, c.answer.slice(0, 120));
  await page.click("[data-ask=minutes]");
  c = await ask(page);
  check(`${tag}: asking gets the coach's real answer (a new run has nothing to judge: refused, with why)`, (LANG === "en" ? /The coach's answer: .*(nothing to look at|trust is only)/ : /教练的答复：.*(没有东西可看|信任只有)/).test(c.answer), c.answer.slice(0, 160));
  check(`${tag}: the answer is still on screen after the re-render, and the ask is now on cooldown`, c.askDisabled === true && /\b6\b/.test(c.text));
  const saved = await root(page);
  check(`${tag}: a refusal is stored with its cooldown and hands out no trust`, saved.player.ask?.verdict === "refuse" && saved.player.ask.boostLeft === 0, JSON.stringify({ v: saved.player.ask?.verdict, r: saved.player.ask?.reason }));
  check(`${tag}: it fits the screen`, await noOverflow(page));
  await shoot(page, `${OUT}/${tag}-refused.png`);
  await reopen(page);
  c = await ask(page);
  check(`${tag}: after a reload the cooldown and the last answer are still there (no second ask by refreshing)`, c.askDisabled === true && c.answer.length > 0, c.answer.slice(0, 100));
  if (LANG === "en") check(`${tag}: English is English`, !CJK.test(c.text), c.text.match(CJK)?.[0] || "");
  check(`${tag}: no page errors`, first.errors.length === 0, first.errors.join(" | "));
  await page.close();

  // ---- path 2: a clearly good run: a granted chance, then the next game uses it
  const second = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "ask-qa-2", accountId: "qa-ask2" });
  page = second.page;
  await patch(page, `const y = reborn.season?.year || 1997; reborn.player.coachTrust = 31; reborn.player.seasonLog = [1,2,3,4].map((n) => ({ year: y, game: n, min: 20, gs: arg, pts: 12, reb: 3, ast: 2 }));`, EXPECT + 5);
  await reopen(page);
  await page.click("[data-ask=minutes]");
  c = await ask(page);
  check(`${tag}: a clearly good run is granted a chance, said plainly as a chance and not a promotion`, (LANG === "en" ? /one tier up\. It is a chance, not a promotion/ : /提升一档的机会。这是机会，不是升职/).test(c.answer) && c.chance.length > 0, c.answer.slice(0, 140));
  const afterAsk = await root(page);
  check(`${tag}: the grant is stored (2 games), no trust handed out`, afterAsk.player.ask?.verdict === "grant" && afterAsk.player.ask.boostLeft === 2 && afterAsk.player.coachTrust === 31, JSON.stringify({ v: afterAsk.player.ask?.verdict, b: afterAsk.player.ask?.boostLeft, t: afterAsk.player.coachTrust }));
  await shoot(page, `${OUT}/${tag}-granted.png`);
  await playOne(page);
  const afterGame = await root(page);
  check(`${tag}: playing the next game uses one of the two and judges the rest as before`, afterGame.player.ask.boostLeft === 1, `boostLeft ${afterGame.player.ask.boostLeft}`);
  c = await ask(page);
  check(`${tag}: the card counts the chance down`, /\b1\b/.test(c.chance), c.chance);
  check(`${tag}: no page errors`, second.errors.length === 0, second.errors.join(" | "));
  await page.close();

  // ---- path 3: a mixed run: the coach arranges the tryout, and it can be taken without the DNP streak
  const third = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "ask-qa-3", accountId: "qa-ask3" });
  page = third.page;
  await patch(page, `const y = reborn.season?.year || 1997; reborn.player.coachTrust = 31; reborn.player.seasonLog = [1,2,3,4].map((n) => ({ year: y, game: n, min: 20, gs: arg, pts: 6, reb: 3, ast: 2 }));`, EXPECT + 0.5);
  await reopen(page);
  check(`${tag}: no tryout card before asking (he is playing, there is no streak)`, (await page.$("[data-testid=recovery]")) === null);
  await page.click("[data-ask=minutes]");
  c = await ask(page);
  check(`${tag}: a mixed run is sent to a tryout, in the coach's words`, (LANG === "en" ? /A tryout is arranged this week/ : /本周安排一场试训/).test(c.answer), c.answer.slice(0, 140));
  check(`${tag}: the tryout is now offered even without the DNP streak`, (await page.$("[data-tryout]")) !== null);
  await shoot(page, `${OUT}/${tag}-tryout-offered.png`);
  const trustBefore = (await root(page)).player.coachTrust;
  await page.click("[data-tryout]");
  await page.waitForSelector("[data-testid=recovery-result]", { timeout: 60000 });
  const done = await root(page);
  check(`${tag}: the tryout is a real game; he is playing, so it moves no trust (a pass is the two-game lift)`, done.player.seasonLog.length === 4 && done.player.coachTrust === trustBefore && done.player.tryout.boostLeft === (done.player.tryout.passed ? 2 : 0), `passed=${done.player.tryout.passed}, boostLeft ${done.player.tryout.boostLeft}`);
  check(`${tag}: no page errors`, third.errors.length === 0, third.errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\nFAILED ${failed}` : "\nALL PASS");
process.exit(failed ? 1 : 0);
