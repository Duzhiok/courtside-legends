// B237: Legends Cup with a FAILING save, in a real browser. The cup's progress lives in the primary slot (LEGACY_SLOT_KEY of saveSlots.js) and is saved by
// autosaveSafe() when a game ends. If that write fails the result screen must say so (#result-save-warning), and the notice must not
// stay on the next game's result once storage works again.
//   node scripts/qa/legends-save-failure.mjs [baseUrl]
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
page.on("dialog", (d) => { dialogs++; d.accept(); }); // native alert()/confirm(): an automatic save must not raise one
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) fails++; };

await freshHome(page, BASE);
const warning = () => page.evaluate(() => {
  const el = document.querySelector("#result-save-warning");
  return { hidden: el.hidden, text: el.textContent.trim() };
});
const sf = await installSaveFailure(page); // keys come from the production saveSlots.js and the injection is self-checked
const failWrites = sf.fail;
const slotRaw = () => page.evaluate((k) => localStorage.getItem(k) || "", sf.keys.primary);
const quickSim = async () => {
  await page.waitForSelector("#screen-game.active", { timeout: 30000 });
  await page.click("#btn-coach-drawer");
  await page.click("#btn-quick-sim");
  await page.click("#app-confirm-accept");
  await page.waitForSelector("#screen-result.active", { timeout: 90000 });
};

await startFourTeamCup(page);
const healthyRaw = await slotRaw();
check(healthyRaw.length > 1000, `the running cup is saved while storage works (${healthyRaw.length.toLocaleString()} chars)`);

// game 1: storage dies once the game is on
await playCupGameToTheCourt(page);
await failWrites(true);
await quickSim();
let w = await warning();
check(!w.hidden && /手动保存|Save by hand|not saved|未保存/i.test(w.text), `game 1, save failing: the result screen says the cup is NOT saved ("${w.text.slice(0, 60)}")`);
check(dialogs === 0, `an automatic save raised no native alert/confirm (${dialogs})`);
check((await slotRaw()) === healthyRaw, "the last good save is untouched by the failed write (still the pre-game one)");

// recover and play on: the notice must be gone on the next result
await failWrites(false);
await page.click("#btn-result-continue");
await page.waitForSelector("#legends-body .lc-card");
await page.click("[data-lc-play]");
await page.waitForSelector("#screen-setup.active");
await page.click("#btn-setup-confirm");
await quickSim();
w = await warning();
check(w.hidden, "game 2, storage back: no stale 'not saved' notice on the result screen");
check((await slotRaw()) !== healthyRaw, "the cup is really saved again once storage works (the stored text changed from the pre-game one)");
check(errors.length === 0, `no page errors (${errors.length})${errors.length ? ` ${errors[0]}` : ""}`);

await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);
