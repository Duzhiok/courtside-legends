// B197 — importing an older backup over a device that holds a real Career (leagueCareer) open in memory.
//   1. a device with an account and NO career -> export a backup (the "old" state)
//   2. build a real 1995 Career, resume it (it lives in memory and in storage), go back to the home page
//   3. import the OLD backup (no career) and let the page reload
//   4. the career must be GONE from storage and the account must be the backup's.
// NOTE (checked by removing the gate in app.js): this does NOT exercise the beforeunload gate. flowGuard.unloadAction only writes for a
// Gold Challenge in memory (state.career.kind === "career") or a PAUSED live game; a leagueCareer is saved when it changes, not on unload.
// The gate is therefore unproven in a browser - see docs/implementation/save-backup-design.md "Known gap".
// Usage: node scripts/qa/backup-restore-career.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync } from "node:fs";
import { EXE } from "./lib/reborn.mjs";
import { createCareerInPage, resumeToHub } from "./lib/career.mjs";
import { homeActive } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/backup-career";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
mkdirSync(OUT, { recursive: true });
const out = [];
const check = (label, ok, detail = "") => { out.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); };

const browser = await chromium.launch({ executablePath: EXE });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
const hasCareer = () => page.evaluate(() => { const r = JSON.parse(localStorage.getItem("cls_root_v3") || "null"); return !!r?.leagueCareer; });
const openWorld = async () => { await page.click('.home-tab[data-category="world"]'); await page.waitForSelector("[data-backup-panel]"); };

// 1. an account, no career
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem("courtside.lang", "en");
  localStorage.setItem("cls_guide_first_run_v1", "seen");
  const account = { id: "qa-career", name: "QA", createdAt: Date.now(), playerIds: [], coachIds: [], cardMods: {}, coachId: null, tacticId: "balanced", lastDailyDraw: null, drawHistory: [], gold: 321, onboardingDone: true };
  localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
  localStorage.setItem("cls_active_account", "qa-career");
});
await page.reload({ waitUntil: "domcontentloaded" });
await homeActive(page);
check("setup: the device has no career yet", !(await hasCareer()));
await openWorld();
const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-backup-action="export"]')]);
await dl.saveAs(`${OUT}/old.json`);
const old = JSON.parse(readFileSync(`${OUT}/old.json`, "utf8"));
check("the old backup has the account and no career", "cls_accounts_v1" in old.entries && !("cls_root_v3" in old.entries), Object.keys(old.entries).join(","));

// 2. a real career, resumed so that it lives in memory
await page.evaluate(createCareerInPage, {});
await page.reload({ waitUntil: "domcontentloaded" });
await resumeToHub(page);
check("setup: the career is in storage and open in memory", (await hasCareer()) && (await page.$eval("#season-hub-panel", (el) => !el.hidden)));
await page.click("#btn-season-back");
await homeActive(page);

// 3. import the old backup while the career is still in memory
await openWorld();
await page.setInputFiles("[data-backup-file]", `${OUT}/old.json`);
await page.waitForSelector('[data-backup-stage="review"]');
const review = await page.$eval("[data-backup-panel]", (el) => el.textContent.replace(/\s+/g, " "));
check("review warns that the current Career would be replaced", /Career/.test(review) && /gone/.test(review), review.slice(150, 330));
const [save] = await Promise.all([page.waitForEvent("download"), page.click('[data-backup-action="save-first"]')]);
await save.saveAs(`${OUT}/before.json`);
check("the safety copy holds the career", !!JSON.parse(JSON.parse(readFileSync(`${OUT}/before.json`, "utf8")).entries.cls_root_v3).leagueCareer);
await page.waitForSelector('[data-backup-stage="saved"]');
await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 20000 }), page.click('[data-backup-action="confirm"]')]);
await homeActive(page);
await page.waitForTimeout(2500);

// 4. the career must stay gone
check("AFTER RELOAD the old (career-less) backup stands: the in-memory career was NOT written back over it", !(await hasCareer()));
check("the account came back from the backup", (await page.evaluate(() => JSON.parse(localStorage.getItem("cls_accounts_v1")).accounts[0]?.gold)) === 321);
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();

console.log(out.join("\n"));
const failed = out.filter((l) => l.startsWith("FAIL")).length;
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
