// Browser smoke for B160 C4a (+ the C3b rotation note): the recovery card on the real Reborn home, a real tryout click, what it did and
// did not change, and a reload. A new historical run is played until the coach has stopped playing him (three games in a row under
// 3 minutes); if that does not happen within a dozen games, the state of a cold bench is written into the save, as a stand-in for it.
// Usage: node scripts/qa/reborn-recovery.mjs [outDir] [baseUrl] [zh|en] [seedName]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, playOne, startReborn } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-recovery";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const SEED = process.argv[5] || "recovery-qa-1";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
const root = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3")).reborn);
const card = (page) => page.evaluate(() => {
  const c = document.querySelector("[data-testid=recovery]");
  if (!c) return null;
  const play = document.querySelector("[data-play]");
  const top = (el) => Math.round(el.getBoundingClientRect().top + window.scrollY);
  const btn = c.querySelector("[data-tryout]");
  return {
    text: c.textContent.replace(/\s+/g, " ").trim(), goals: [...c.querySelectorAll("[data-testid=recovery-goals] li")].map((li) => li.textContent.trim()),
    coach: c.querySelector("[data-testid=recovery-coach]")?.textContent || "", result: c.querySelector("[data-testid=recovery-result]")?.textContent || "",
    boost: c.querySelector("[data-testid=recovery-boost]")?.textContent || "", button: btn ? Math.round(btn.getBoundingClientRect().height) : 0,
    top: top(c), play: play ? top(play) : null, viewport: window.innerHeight,
    headerTrust: Number(document.querySelector(".reborn-trust-bar")?.getAttribute("aria-valuenow")),
  };
});

for (const [width, height, tag] of [[1440, 900, "desktop"], [390, 844, "mobile"]]) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: SEED, accountId: "qa-recovery" });
  let c = await card(page);
  check(`${tag}: no recovery card while the coach is still playing him`, c === null || (await root(page)).player.seasonLog.length >= 3);
  let played = 0;
  while (!c && played < 12) { await playOne(page); played += 1; c = await card(page); }
  if (!c) {
    await page.evaluate(() => {
      const r = JSON.parse(localStorage.getItem("cls_root_v3"));
      const year = r.reborn.season?.year || 1997;
      r.reborn.player.seasonLog.push(...[1, 2, 3].map((n) => ({ year, game: 100 + n, min: 0 })));
      localStorage.setItem("cls_root_v3", JSON.stringify(r));
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector('.home-tab[data-category="career"]', { timeout: 20000 });
    await page.click('.home-tab[data-category="career"]');
    await page.click('[data-career-identity="player"]');
    await page.waitForSelector("[data-play]", { timeout: 20000 });
    c = await card(page);
    console.log(`(no cold bench in ${played} games: wrote one into the save)`);
  } else console.log(`(the card appeared by itself after ${played} games)`);
  check(`${tag}: the recovery card is on the home`, !!c);
  if (!c) { await page.close(); continue; }
  check(`${tag}: it sits above the play button, within a screen and a half`, c.play != null && c.top < c.play && c.top < c.viewport * 1.5, `card ${c.top}, play ${c.play}, viewport ${c.viewport}`);
  check(`${tag}: the coach's words quote the streak and his real trust, the same number as the header`, new RegExp(String(c.headerTrust)).test(c.coach) && (LANG === "en" ? /in a row under 3 minutes/.test(c.coach) : /连续 \d+ 场上场不足 3 分钟/.test(c.coach)), c.coach);
  check(`${tag}: three goals fit to him, two of three to pass`, c.goals.length === 3 && (LANG === "en" ? /meet 2 of them/.test(c.text) : /达成其中 2 项/.test(c.text)), c.goals.join(" | "));
  check(`${tag}: what passing and failing do is said, and no minutes are promised`, LANG === "en" ? /promises no minutes/.test(c.text) && /Fail: nothing is taken/.test(c.text) : /不保证任何上场时间/.test(c.text) && /没通过：什么都不会扣/.test(c.text));
  check(`${tag}: the tryout button is a real tap target (44px)`, c.button >= 44, `${c.button}px`);
  if (LANG === "en") check(`${tag}: English is English`, !CJK.test(c.text), c.text.match(CJK)?.[0] || "");
  check(`${tag}: it fits the screen`, await noOverflow(page));
  await shoot(page, `${OUT}/${tag}-card.png`);

  const before = await root(page);
  await page.click("[data-tryout]");
  await page.waitForSelector("[data-testid=recovery-result]", { timeout: 60000 });
  const after = await root(page);
  const done = await card(page);
  const passed = after.player.tryout.passed;
  check(`${tag}: the result shows pass or fail and his real line`, /(通过|没通过|passed|not passed)/i.test(done.result) && /\d+(\.\d)? ?(分钟|min)/.test(done.result), done.result);
  check(`${tag}: the button is gone once this week's is taken`, done.button === 0);
  check(`${tag}: it counts for nothing: no line added to his career log`, after.player.seasonLog.length === before.player.seasonLog.length, `${before.player.seasonLog.length} -> ${after.player.seasonLog.length}`);
  check(`${tag}: trust moved by exactly +5 when passed and by nothing when failed`, after.player.coachTrust - before.player.coachTrust === (passed ? 5 : 0), `${before.player.coachTrust} -> ${after.player.coachTrust}, passed=${passed}`);
  check(`${tag}: the game itself was not counted (season index unchanged)`, (after.season?.index ?? 0) === (before.season?.index ?? 0));
  check(`${tag}: ${passed ? "the two boosted games are announced" : "a failure says nothing was taken"}`, passed ? done.boost.length > 0 || /(一档|one tier up)/.test(done.result) || /(一档|one tier up)/.test(done.text) : /(没有任何惩罚|Nothing is taken)/.test(done.text), done.text.slice(-160));
  await shoot(page, `${OUT}/${tag}-result.png`);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('.home-tab[data-category="career"]', { timeout: 20000 });
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
  const reloaded = await card(page);
  check(`${tag}: after a reload this week's tryout is still taken (no second one by refreshing)`, !reloaded || reloaded.button === 0, reloaded?.text.slice(-120) || "card gone");

  await page.click("[data-testid=competition] summary");
  const notes = await page.$$eval("[data-testid=competition] p", (ps) => ps.map((p) => p.textContent));
  // Two states, two truths. FAILED: the cold-bench hero asks for less than the roster gives him, nobody pays for his minutes, and the panel must not claim anyone does.
  // PASSED: the tryout lifts him one tier for two games, his target is now ABOVE the roster's baseline, and the panel must say whose minutes pay for it
  // (the earlier version asserted the first for both and failed every run in which the tryout passed: a wrong test, not a wrong panel).
  const claimsTeammatePays = notes.some((n) => /(Your target is \d+ above|你的目标比名册给你的)/.test(n));
  check(`${tag}: the rotation panel ${passed ? "says whose minutes pay for the one-tier lift" : "claims no minutes taken from teammates when his role asks for less than the roster gives him"}`, claimsTeammatePays === passed, `passed=${passed} · ${notes.join(" | ").slice(0, 160)}`);
  if (LANG === "en") check(`${tag}: the rotation panel is English`, !CJK.test(notes.join("")), notes.join("").match(CJK)?.[0] || "");
  check(`${tag}: no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\nFAILED ${failed}` : "\nALL PASS");
process.exit(failed ? 1 : 0);
