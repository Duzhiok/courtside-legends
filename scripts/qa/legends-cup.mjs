// Legends Cup in a REAL browser: a whole 4-team cup, played to its end on the real engine, plus save/reload and English.
//  - the knockout card opens the picker (22 historical teams, 3 sizes); the multi-player panel is out of the way
//  - start -> "your next game" card (you VS opponent), every other result folded
//  - each game: setup -> live game (quick sim: one human, so no speed lock) -> result -> back to the cup page
//  - RELOAD mid-cup -> Continue lands on the cup page with the same state
//  - the cup ends (champion or out + champion named), "finish" returns to the picker and drops the save
//  - English picker has no Chinese in it
// Usage: node scripts/qa/legends-cup.mjs [outDir] [baseUrl] [desktop|mobile]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";

const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const OUT = process.argv[2] || "/tmp/cls-qa/legends";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
const MOBILE = process.argv[4] === "mobile";
const TAG = MOBILE ? "mobile" : "desktop";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: EXE });
let failed = 0;
const check = (l, ok, d = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} ${l}${d ? ` — ${d}` : ""}`); };
const ctx = await browser.newContext({ viewport: MOBILE ? { width: 390, height: 844 } : { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("dialog", (d) => d.accept());
await page.addInitScript(() => localStorage.setItem("cls_guide_first_run_v1", "seen"));

const boot = async () => { await page.goto(BASE); await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 60000 }); await page.waitForSelector("#screen-home.active"); await page.waitForTimeout(500); }; // the app itself shows home 200ms after boot
const body = () => page.$eval("#legends-body", (e) => e.innerText.replace(/\s+/g, " ").trim());
const openCup = async () => {
  await page.evaluate(() => document.querySelector('.mode-card[data-mode="tournament"]').click());
  await page.waitForSelector("#screen-tournament.active");
  await page.waitForSelector("#legends-body .lc-card", { timeout: 30000 });
};

await boot();
await openCup();
check("the picker lists the 22 historical teams and 3 sizes", (await page.$$("[data-lc-team]")).length === 22 && (await page.$$("[data-lc-size]")).length === 3);
check("with no cup running the multi-player panel is still reachable below the picker", await page.$eval("#tour-multi", (e) => !e.hidden && e.offsetParent !== null));
check("picker shows no horizontal overflow", await noOverflow(page));
await shoot(page, `${OUT}/${TAG}-picker.png`);
await page.click('[data-lc-team="2001-LAL"]');
await page.click('[data-lc-size="4"]');
check("your choice is marked", /2000–01/.test(await page.$eval('[data-lc-team="2001-LAL"]', (e) => e.innerText)) && await page.$eval('[data-lc-team="2001-LAL"]', (e) => e.getAttribute("aria-checked")) === "true" && await page.$eval('[data-lc-size="4"]', (e) => e.getAttribute("aria-checked")) === "true");
await page.click("[data-lc-start]");
await page.waitForSelector("[data-lc-play]");
let b = await body();
check("the page leads with YOUR next game: you VS an opponent, semi-final", /你的下一场比赛/.test(b) && /VS/.test(b) && /半决赛|Semi/.test(b) && /2000–01 湖人/.test(b), b.slice(0, 160));
check("while a Legends Cup runs the multi-player panel is out of the way", await page.$eval("#tour-multi", (e) => e.hidden));
check("the other results are folded away (a closed <details>)", await page.$eval(".lc-others", (e) => !e.open));
check("cup page shows no horizontal overflow", await noOverflow(page));
await shoot(page, `${OUT}/${TAG}-hub.png`);

let reloaded = false;
let gamesPlayed = 0;
for (let guard = 0; guard < 4; guard++) {
  if (!(await page.$("[data-lc-play]"))) break;
  await page.click("[data-lc-play]");
  await page.waitForSelector("#screen-setup.active", { timeout: 20000 });
  check(`game ${gamesPlayed + 1}: the lineup page is playable`, await page.$eval("#btn-setup-confirm", (x) => !x.disabled));
  await page.click("#btn-setup-confirm");
  await page.waitForSelector("#screen-game.active", { timeout: 20000 });
  if (gamesPlayed === 0) check("one human in the cup: the speed button is NOT locked", await page.$eval("#btn-speed", (x) => !x.hidden));
  await page.click("#btn-coach-drawer");
  await page.click("#btn-quick-sim");
  await page.click("#app-confirm-accept");
  await page.waitForSelector("#screen-result.active", { timeout: 60000 });
  gamesPlayed += 1;
  check(`game ${gamesPlayed}: the result page offers to go on with the cup`, await page.$eval("#btn-result-continue", (x) => !x.hidden && /传奇杯|杯赛结果/.test(x.textContent)));
  await page.click("#btn-result-continue");
  await page.waitForSelector("#screen-tournament.active");
  b = await body();
  check(`game ${gamesPlayed}: your result is in the folded list`, /全部比赛结果（\d+）/.test(b) && (await page.$eval(".lc-others summary", (e) => Number(e.innerText.match(/\d+/)[0]))) >= gamesPlayed + 1, b.slice(0, 200));
  if (!reloaded) {
    reloaded = true;
    const before = await body();
    await boot();
    await page.click("#btn-continue-save");
    const landed = await page.waitForSelector("#screen-tournament.active", { timeout: 20000 }).then(() => true).catch(() => false);
    check("reload + Continue lands on the cup page", landed, await page.$eval(".screen.active", (e) => e.id));
    if (!landed) break;
    await page.waitForSelector("#legends-body .lc-card", { timeout: 30000 });
    check("the cup page is exactly the same after the reload", (await body()) === before, (await body()).slice(0, 200));
  }
}
b = await body();
check("the cup ends: champion banner, or knocked out with the champion named", /夺得传奇杯冠军|止步于.*冠军：/.test(b), b.slice(0, 200));
check("a finished cup offers to finish, no more games", !!(await page.$("[data-lc-quit]")) && !(await page.$("[data-lc-play]")));
await shoot(page, `${OUT}/${TAG}-done.png`);
await page.click("[data-lc-quit]");
check("finishing the cup drops its save", await page.evaluate(() => localStorage.getItem("cls_savegame_v1") === null));
await page.waitForSelector("[data-lc-start]");
check("finishing returns to the picker", (await page.$$("[data-lc-team]")).length === 22);
await boot();

// English
await page.evaluate(() => localStorage.setItem("courtside.lang", "en"));
await boot();
await openCup();
const en = await body();
check("English picker has no Chinese in it", !/[一-鿿]/.test(en) && /Legends Cup/.test(en) && /Choose your team/.test(en), en.slice(0, 160));
await page.click("[data-lc-start]");
await page.waitForSelector("[data-lc-play]");
const enHub = await page.$eval("#legends-body", (e) => { const c = e.cloneNode(true); c.querySelectorAll(".lc-side .tiny").forEach((x) => x.remove()); return c.innerText.replace(/\s+/g, " ").trim(); });
check("English cup page: next game, VS, folded results", /Your next game/.test(enHub) && /VS/.test(enHub) && !/[一-鿿]/.test(enHub), enHub.slice(0, 200));
check("no page errors", errors.length === 0, errors.join(" | ").slice(0, 300));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
