// B197 — importing an older backup over a device whose session slot holds a paused, saved-and-left live game.
//   1. a device with an account and no game in progress -> export a backup (the "old" state: no session save)
//   2. Play Now -> pause -> "save and go home" (the session save is written)
//   3. My World -> import the old backup (it has no session save: restore removes the slot) -> confirm -> reload
//   4. cls_savegame_v1 must be GONE, no "Leave site?" prompt may appear, the account is the backup's.
// NOTE (checked by removing the gate from js/app.js): this does NOT exercise the beforeunload gate either. Leaving a game with
// "save and go home" retires its flow (B162), so flowGuard.unloadAction() is silent afterwards. See the design doc, section 6.
// Usage: node scripts/qa/backup-restore-live.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE } from "./lib/reborn.mjs";
import { homeActive } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/backup-live";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const SLOT = "cls_savegame_v1";
mkdirSync(OUT, { recursive: true });
const out = [];
const check = (label, ok, detail = "") => { out.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); };

const browser = await chromium.launch({ executablePath: EXE });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
let leavePrompts = 0;
page.on("pageerror", (e) => errors.push(e.message));
// A real player would see the browser's "Leave site?" box if the page asked for one: count it instead of silently accepting it.
page.on("dialog", (d) => { if (d.type() === "beforeunload") leavePrompts += 1; d.accept(); });
await page.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
const slot = () => page.evaluate((k) => localStorage.getItem(k), SLOT);
const openWorld = async () => { await page.click('.home-tab[data-category="world"]'); await page.waitForSelector("[data-backup-panel]"); };

// 1. an account, no game in progress
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem("courtside.lang", "en");
  localStorage.setItem("cls_guide_first_run_v1", "seen");
  const account = { id: "qa-live", name: "QA", createdAt: Date.now(), playerIds: [], coachIds: [], cardMods: {}, coachId: null, tacticId: "balanced", lastDailyDraw: null, drawHistory: [], gold: 55, onboardingDone: true };
  localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
  localStorage.setItem("cls_active_account", "qa-live");
});
await page.reload({ waitUntil: "domcontentloaded" });
await homeActive(page);
check("setup: no game in progress yet", (await slot()) === null);
await openWorld();
const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-backup-action="export"]')]);
await dl.saveAs(`${OUT}/old.json`);

// 2. a paused game, saved and left; the game object is still in memory
await page.click("#btn-play-now");
await page.waitForSelector("#screen-game.active", { timeout: 20000 });
await page.click("#btn-pause-sim");
await page.waitForSelector("#btn-resume:not([hidden])", { timeout: 10000 });
await page.waitForFunction(() => !document.querySelector("#btn-pause-leave").hidden, null, { timeout: 10000 });
await page.click("#btn-pause-leave");
await page.waitForSelector("#screen-home.active", { timeout: 15000 });
check("setup: the paused game is saved in the session slot", !!(await slot()), `${(await slot())?.length ?? 0} bytes`);

// 3. import the old backup over it
await openWorld();
await page.setInputFiles("[data-backup-file]", `${OUT}/old.json`);
await page.waitForSelector('[data-backup-stage="review"]');
const review = await page.$eval("[data-backup-panel]", (el) => el.textContent.replace(/\s+/g, " "));
check("review warns that the unfinished game would be lost", /unfinished game/.test(review), review.slice(120, 330));
await page.click('[data-backup-action="save-first"]').catch(() => {}); // downloads the current data (the player's safety copy)
await page.waitForSelector('[data-backup-stage="saved"]');
await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 20000 }), page.click('[data-backup-action="confirm"]')]);
await homeActive(page);
await page.waitForTimeout(2500);

// 4. the paused game must stay gone
check("AFTER RELOAD the session save is gone: the paused in-memory game was NOT written back over the import", (await slot()) === null, `${(await slot())?.length ?? 0} bytes`);
check("the player was not shown a 'Leave site?' prompt by the import", leavePrompts === 0, `${leavePrompts} prompt(s)`);
check("the account came back from the backup", (await page.evaluate(() => JSON.parse(localStorage.getItem("cls_accounts_v1")).accounts[0]?.gold)) === 55);
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();

console.log(out.join("\n"));
const failed = out.filter((l) => l.startsWith("FAIL")).length;
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
