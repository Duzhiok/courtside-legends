// B237: the local multi-player KNOCKOUT cup (the legacy "多人淘汰赛" screen) with a FAILING save, in a real browser.
//  - game 1 (human vs AI) is quick-simmed while the progress save throws: the result screen must say the game is not saved
//  - the cup itself keeps going in memory (the bracket shows the result), and the last good save is not damaged
//  - once storage works again the cup must really be saved again (the stored text CHANGES), and reload + Continue must land on the
//    bracket WITH game 1's result -- "the warning went away" is not the same as "it is saved"
//   node scripts/qa/knockout-save-failure.mjs [baseUrl]
import { chromium } from "playwright-core";
import { installSaveFailure } from "./lib/saveFailure.mjs";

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
const boot = async () => { await page.goto(BASE); await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 120000 }); };

await page.addInitScript(() => localStorage.setItem("cls_guide_first_run_v1", "seen"));
await boot();
await page.evaluate(() => { const g = localStorage.getItem("cls_guide_first_run_v1"); localStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", g); });
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector("#screen-home.active");
const sf = await installSaveFailure(page);
const raw = () => page.evaluate((k) => localStorage.getItem(k) || "", sf.keys.primary);
const bracket = () => page.$eval("#bracket", (e) => e.innerText.replace(/\s+/g, " ").trim());
const warning = () => page.evaluate(() => { const el = document.querySelector("#result-save-warning"); return { hidden: el.hidden, text: el.textContent.trim() }; });

await page.evaluate(() => document.querySelector('.mode-card[data-mode="tournament"]').click());
await page.waitForSelector("#screen-tournament.active");
// draw until the first game asked of a human is human vs AI (a human-vs-human game has its speed locked by design)
let drawn = false;
for (let i = 0; i < 12 && !drawn; i++) {
  await page.fill("#player-count", "3");
  await page.click("#btn-tour-setup");
  await page.click("#btn-tour-next");
  await page.waitForSelector("#screen-setup.active", { timeout: 20000 });
  drawn = /(玩家 \d vs 轮空 AI \d|轮空 AI \d vs 玩家 \d) ← 当前/.test(await bracket());
  if (!drawn) { await page.evaluate(() => document.querySelector("#btn-tour-back")?.click()); await page.waitForSelector("#screen-tournament.active").catch(() => {}); }
}
check(drawn, "the first game asked of a human is human vs AI");
await page.click("#btn-setup-confirm");
await page.waitForSelector("#screen-game.active", { timeout: 20000 });
const healthy = await raw(); // the cup is only saved at draft time and when a game's result is applied, so this may be empty at game start
console.log(`      stored cup before game 1 ends: ${healthy.length.toLocaleString()} chars`);

await sf.fail(true);
await page.click("#btn-coach-drawer");
await page.click("#btn-quick-sim");
await page.click("#app-confirm-accept");
await page.waitForSelector("#screen-result.active", { timeout: 90000 });
const w = await warning();
check(!w.hidden && /手动保存|Save by hand|not saved|未保存/i.test(w.text), `save failing: the result screen says the game is NOT saved ("${w.text.slice(0, 40)}...")`);
check(dialogs === 0, `no native alert/confirm from an automatic save (${dialogs})`);
check((await raw()) === healthy, "the last good save is untouched by the failed write");

// the cup carries on in memory
await page.click("#btn-result-continue");
await page.waitForSelector("#screen-tournament.active");
const inMemory = await bracket();
check(/→ \d+-\d+（.+ 晋级）/.test(inMemory), "the cup moved on in memory: the bracket shows the score and who advanced");

// recovery: storage works again. The cup is NOT re-saved by itself until the next result (documented behaviour), so the player's way
// out is the manual save the notice asks for. It must exist, it must really store the cup WITH game 1's result, and Continue must bring it back.
await sf.fail(false);
await page.click("#btn-tour-next");
await page.waitForSelector("#screen-setup.active", { timeout: 20000 });
check((await raw()) === healthy, "storage back, nothing saved yet: the stored text is still the old one (no silent re-save)");
const saveBtn = await page.$("#btn-save-setup");
check(!!saveBtn && await saveBtn.isVisible(), "the player has a manual save button on this screen");
await saveBtn.click();
const recovered = await raw();
const decided = (text) => (JSON.stringify(JSON.parse(text).app?.tournament?.cup || {}).match(/"winner":"/g) || []).length; // games with a winner in the saved bracket (4 teams: no byes)
check(decided(recovered) >= 1, `the stored cup holds game 1's result (${decided(recovered)} decided game(s) in the saved bracket)`);
check(recovered !== healthy && recovered.length > 1000, `manual save with storage back: the cup is really written (${healthy.length.toLocaleString()} -> ${recovered.length.toLocaleString()} chars)`);

await boot();
await page.click("#btn-continue-save");
const landed = await page.waitForSelector("#screen-tournament.active, #screen-setup.active", { timeout: 20000 }).then(() => true).catch(() => false);
check(landed, "reload + Continue lands back in the cup flow (the next game's setup, where it was saved)");
const afterReload = await raw();
check(decided(afterReload) >= 1, `after the reload the saved cup still holds game 1's result (${decided(afterReload)} decided)`);
check(errors.length === 0, `no page errors (${errors.length})${errors.length ? ` ${errors[0]}` : ""}`);
await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);
