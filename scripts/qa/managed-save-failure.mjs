// B237: an UNATTENDED game (all three managed switches on, speed x3, the player never touches quick-sim) that ends on its own while the
// progress save fails. This is the natural-final-buzzer path (sim.onEnd), not the quick-sim path (runFast) the other two scripts use.
// The result screen must still say the game is not saved, with no native dialog, and the last good save must be untouched.
//   node scripts/qa/managed-save-failure.mjs [baseUrl]
import { chromium } from "playwright-core";
import { installSaveFailure } from "./lib/saveFailure.mjs";
import { freshHome, startFourTeamCup, playCupGameToTheCourt } from "./lib/legendsCup.mjs";

const BASE = process.argv[2] || "http://127.0.0.1:5192/";
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const browser = await chromium.launch({ executablePath: EXE });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.setDefaultTimeout(120000);
const errors = [];
let dialogs = 0;
page.on("pageerror", (e) => errors.push(String(e)));
page.on("dialog", (d) => { dialogs++; d.accept(); });
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) fails++; };

await freshHome(page, BASE);
const sf = await installSaveFailure(page);
await startFourTeamCup(page);
const raw = () => page.evaluate((k) => localStorage.getItem(k) || "", sf.keys.primary);
const healthy = await raw();
await playCupGameToTheCourt(page);

// hand the whole game to the assistants: the real buttons, whatever the coach drawer shows
await page.evaluate(() => { for (const id of ["#btn-auto-offense", "#btn-auto-defense", "#btn-auto-rotation"]) document.querySelector(id)?.click(); });
const labels = await page.evaluate(() => ["#btn-auto-offense", "#btn-auto-defense", "#btn-auto-rotation"].map((id) => document.querySelector(id)?.textContent.trim()));
check(labels.every((t) => /开/.test(t) && !/关/.test(t)), `all three managed switches are on (${labels.join(" / ")})`);
for (let i = 0; i < 2; i++) await page.click("#btn-speed"); // x1 -> x2 -> x3
check(/x3/.test(await page.$eval("#btn-speed", (b) => b.textContent)), "speed is x3");

await sf.fail(true);
await page.waitForSelector("#screen-result.active", { timeout: 180000 }); // nobody touches the game: it plays to the final buzzer
const feed = await page.$eval("#play-feed", (e) => e.textContent);
check(!/快速模拟整场|快速模拟已临时全开托管/.test(feed), "the game ended on its own (quick-sim was never used)");
const w = await page.evaluate(() => { const el = document.querySelector("#result-save-warning"); return { hidden: el.hidden, text: el.textContent.trim() }; });
check(!w.hidden && /手动保存|Save by hand|not saved|未保存/i.test(w.text), `unattended game, save failing: the result screen says it is NOT saved ("${w.text.slice(0, 40)}...")`);
check(dialogs === 0, `no native alert/confirm (${dialogs})`);
check((await raw()) === healthy, "the last good save is untouched by the failed write");
check(errors.length === 0, `no page errors (${errors.length})${errors.length ? ` ${errors[0]}` : ""}`);

await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);
