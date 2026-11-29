// Knockout cup in a REAL browser (tournamentCore / Sim / Flow wired into the legacy "多人淘汰赛" screen).
//  - 3 human seats + 1 AI seat: draft, the engine plays the AI-side games, the human is only asked for human games
//  - a finished game moves the bracket (score, "晋级", exactly one team out) and the cup is autosaved between games
//  - RELOAD -> Continue returns to the bracket with the same result (the old bracket eliminated everybody after a reload)
//  - two humans on one game: the speed button is locked
// Usage: node scripts/qa/tournament-cup.mjs [outDir] [baseUrl] [desktop|mobile]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";

const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const OUT = process.argv[2] || "/tmp/cls-qa/tournament";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
const MOBILE = process.argv[4] === "mobile";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: EXE });
let failed = 0;
const check = (l, ok, d = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} ${l}${d ? ` — ${d}` : ""}`); };
const ctx = await browser.newContext({ viewport: MOBILE ? { width: 390, height: 844 } : { width: 1280, height: 800 } });
const page = await ctx.newPage();
const errors = [];
const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200)); });
page.on("pageerror", (e) => errors.push(String(e)));
const dialogs = [];
page.on("dialog", (d) => { dialogs.push(d.message().slice(0, 80)); d.accept(); });
await page.addInitScript(() => localStorage.setItem("cls_guide_first_run_v1", "seen"));

const boot = async () => { await page.goto(BASE); await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 60000 }); };
const bracket = () => page.$eval("#bracket", (e) => e.innerText.replace(/\s+/g, " ").trim());
const slots = () => page.$eval("#tour-slots", (e) => e.innerText.replace(/\s+/g, " ").trim());
const out = async () => ((await slots()).match(/已淘汰/g) || []).length;

await boot();
await page.evaluate(() => document.querySelector('.mode-card[data-mode="tournament"]').click());
await page.waitForSelector("#screen-tournament.active");

// Draw until the first human game is human-vs-AI (the one a quick sim may finish); a human-vs-human game is locked by design.
let drawn = false;
for (let i = 0; i < 12 && !drawn; i++) {
  await page.fill("#player-count", "3");
  await page.click("#btn-tour-setup");
  if (i === 0) check("seats: 3 humans + 1 AI, before any draft nobody has picked", /已选 0/.test(await slots()) && /轮空 AI/.test(await slots()));
  await page.click("#btn-tour-next");
  await page.waitForSelector("#screen-setup.active", { timeout: 20000 });
  const b = await bracket();
  drawn = /(玩家 \d vs 轮空 AI \d|轮空 AI \d vs 玩家 \d) ← 当前/.test(b);
  if (!drawn) { await page.evaluate(() => document.querySelector("#btn-tour-back")?.click()); await page.waitForSelector("#screen-tournament.active").catch(() => {}); }
}
check("the first game asked of a human is human vs AI", drawn, await bracket());
check("the confirm button is playable (a team has five starters)", await page.$eval("#btn-setup-confirm", (b) => !b.disabled));
await page.click("#btn-setup-confirm");
await page.waitForSelector("#screen-game.active", { timeout: 20000 });
check("two humans NOT on this game: speed is not locked", await page.$eval("#btn-speed", (b) => !b.hidden));
await page.click("#btn-coach-drawer"); // quick sim lives inside the coach drawer
await page.click("#btn-quick-sim");
await page.click("#app-confirm-accept"); // the app's own confirm dialog, not a native one
await page.waitForSelector("#screen-result.active", { timeout: 60000 });
check("result screen offers to continue the cup", await page.$eval("#btn-result-continue", (b) => !b.hidden && /淘汰赛/.test(b.textContent)));
await page.click("#btn-result-continue");
await page.waitForSelector("#screen-tournament.active");
const after = await bracket();
check("the bracket shows the score and who advanced", /→ \d+-\d+（.+ 晋级）/.test(after), after);
check("exactly one team is out after one game", (await out()) === 1, await slots());
await shoot(page, `${OUT}/${MOBILE ? "mobile" : "desktop"}-after-game-1.png`);
const before = { bracket: after, out: await out() };

// RELOAD: the cup comes back as it was
await boot();
await page.click("#btn-continue-save");
const landed = await page.waitForSelector("#screen-tournament.active", { timeout: 20000 }).then(() => true).catch(() => false);
check("reload + Continue lands on the cup", landed, `screen=${await page.$eval(".screen.active", (e) => e.id)} dialogs=${JSON.stringify(dialogs)} console=${JSON.stringify(consoleErrors)}`);
if (!landed) { await browser.close(); process.exit(1); }
check("the bracket is exactly the same after the reload", (await bracket()) === before.bracket, await bracket());
check("still exactly one team out (the old code eliminated everybody here)", (await out()) === before.out && before.out === 1, await slots());

// next: the human-vs-human semi-final, speed locked
await page.click("#btn-tour-next");
const onSetup = await page.waitForSelector("#screen-setup.active", { timeout: 20000 }).then(() => true).catch(() => false);
check("the next game is the humans' semi-final (the draft already happened, so no re-draft)", onSetup, await bracket());
if (onSetup) {
  await page.click("#btn-setup-confirm");
  await page.waitForSelector("#screen-game.active", { timeout: 20000 });
  check("two humans on one game: the speed button is locked", await page.$eval("#btn-speed", (b) => b.hidden));
  check("no horizontal overflow in a cup game", await noOverflow(page));
}
check("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
