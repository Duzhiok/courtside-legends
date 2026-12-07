// B216 browser check: the opt-in to the autopilot's defense (Automatic mode only, off by default, remembered, with its price said out loud).
//   Automatic mode      the switch is there: 44px, off, and its words say stamina / minutes / fouls / graded; the other modes have NO switch
//   switch OFF          real games: not one defensive call of his own appears in the game report
//   REAL click -> ON    pressed, reads "on", survives a reload (a device preference), the mode stays Automatic
//   switch ON           real games: his own defensive calls DO appear in the report, and nothing was asked of the player
//   REAL click -> OFF   back to off
// Usage: node scripts/qa/reborn-auto-defense.mjs [out=/tmp/cls-qa/autodef] [base=http://127.0.0.1:5191/] [lang=en|zh] [viewport=desktop|mobile]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, playOne, startReborn, visible } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/autodef";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "zh" ? "zh" : "en";
const VIEW = process.argv[5] === "mobile" ? "mobile" : "desktop";
const [width, height] = VIEW === "mobile" ? [390, 844] : [1440, 900];
const tag = `${LANG}-${VIEW}`;
mkdirSync(OUT, { recursive: true });
let fails = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${tag}: ${name}${ok ? "" : ` — ${detail}`}`); if (!ok) fails += 1; };
const resume = async (page) => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('.home-tab[data-category="career"]', { timeout: 30000 });
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 30000 });
};
const toggle = (page) => page.evaluate(() => {
  const el = document.querySelector("[data-testid=auto-defense]");
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { pressed: el.getAttribute("aria-pressed"), text: el.textContent.trim(), h: r.height, next: el.dataset.autoDefense, desc: el.nextElementSibling?.textContent || "" };
});
const defenseLines = (page) => page.$$eval("[data-testid=defense-feedback]", (els) => els.length);
const playCounting = async (page, games, stopWhenSeen = false) => {
  let dialogs = 0;
  let seen = 0;
  for (let g = 0; g < games && !(stopWhenSeen && seen); g++) {
    const watcher = setInterval(async () => { if (await visible(page, ".reborn-agency, .reborn-takeover-dialog")) dialogs += 1; }, 150);
    await playOne(page);
    clearInterval(watcher);
    seen += await defenseLines(page);
  }
  return { dialogs, seen };
};

const browser = await chromium.launch({ executablePath: EXE });
const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "autodef-qa", accountId: "qa-autodef" });
await page.evaluate(() => { const root = JSON.parse(localStorage.getItem("cls_root_v3")); root.reborn.player.coachTrust = 60; localStorage.setItem("cls_root_v3", JSON.stringify(root)); localStorage.removeItem("cls_reborn_autodefense_v1"); });
await resume(page);

for (const mode of ["key", "high", "full"]) {
  await page.click(`[data-mode="${mode}"]`);
  check(`${mode} mode: no switch (those modes already ask)`, (await toggle(page)) === null);
}
await page.click('[data-mode="auto"]');
let t = await toggle(page);
check("Automatic mode: the switch is there, off by default", t && t.pressed === "false" && /off|关/.test(t.text), JSON.stringify(t));
check("the switch is a 44px target", t && t.h >= 44, `h ${t?.h}`);
const price = LANG === "en" ? /stamina.*2 fewer minutes.*foul.*graded/s : /体力.*少打 2 分钟.*犯规.*评分/s;
check("its words give the price: stamina, minutes, fouls, graded", t && price.test(t.desc), t?.desc);
if (LANG === "en") check("English is English", t && !CJK.test(t.text + t.desc), t?.text + t?.desc);

const off = await playCounting(page, 2);
check("switch OFF, two real games: no defensive call of his own in the report", off.seen === 0, `${off.seen} lines`);
check("switch OFF: nobody was asked anything", off.dialogs === 0, `${off.dialogs} dialogs`);

await page.click("[data-testid=auto-defense]");
t = await toggle(page);
check("REAL click: now on, pressed, the next click would turn it off", t && t.pressed === "true" && t.next === "off" && /on|开/.test(t.text) && !/off/.test(t.text), JSON.stringify(t));
await shoot(page, `${OUT}/${tag}-on.png`);
await resume(page);
t = await toggle(page);
check("after a reload: still on, and still Automatic", t && t.pressed === "true" && (await page.$eval('[data-mode="auto"]', (el) => el.getAttribute("aria-pressed"))) === "true", JSON.stringify(t));

const on = await playCounting(page, 4, true);
check("switch ON, real games: his own defensive calls appear in the report", on.seen > 0, `${on.seen} lines in up to 4 games`);
check("switch ON: still nobody was asked anything", on.dialogs === 0, `${on.dialogs} dialogs`);
await page.click("[data-testid=auto-defense]");
t = await toggle(page);
check("REAL click again: off", t && t.pressed === "false" && t.next === "on", JSON.stringify(t));
check("the page fits the screen", await noOverflow(page));
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);
