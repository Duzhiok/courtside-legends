// B272 (GM6-S1) in a real browser: invite a prospect to a private workout on the scouted board of a real 1995 managed career.
// A REAL click spends 2 points and shows his real 3v3 line + four area reads; the button is gone; a reload shows the SAME line
// (stored, not re-rolled); other cards still offer it. zh + en, desktop + mobile.
// Usage: node scripts/qa/gm6-workout.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";
import { createCareerInPage, resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/gm6-workout";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const board = "#season-draft-board";
const points = (page) => page.$eval(`${board} .draft-scout-budget strong`, (el) => Number(el.textContent));
const openBoard = async (page) => {
  await page.click('[data-season-tab="draftBoard"]');
  await page.waitForSelector(`${board} .draft-scout-board`, { timeout: 15000 });
};
const workoutOf = (page, id) => page.evaluate(({ id, sel }) => {
  const el = [...document.querySelectorAll(`${sel} .draft-scout-card`)].find((c) => c.querySelector(`[data-prospect-id="${CSS.escape(id)}"]`));
  return el?.querySelector(".draft-workout")?.textContent.replace(/\s+/g, " ").trim() || null;
}, { id, sel: board });

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => { errors.push(`alert: ${d.message()}`); d.accept(); });
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((lang) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("courtside.lang", lang); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.evaluate(createCareerInPage, {});
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openBoard(page);

  const id = await page.$eval(`${board} [data-action="workout"]:not([disabled])`, (el) => el.dataset.prospectId);
  const before = await points(page);
  check("every card offers a workout (2 points) and none has a result yet", (await page.$$eval(`${board} [data-action="workout"]`, (els) => els.length)) > 20 && !(await page.$(`${board} .draft-workout`)));
  await page.click(`${board} [data-action="workout"][data-prospect-id="${id}"]`);
  await page.waitForSelector(`${board} .draft-workout`, { timeout: 15000 });
  const text = await workoutOf(page, id);
  check("a real click spends 2 points", (await points(page)) === before - 2, `${before} -> ${await points(page)}`);
  check("his real line and four area reads appear", !!text && (LANG === "zh" ? /试训 3v3.*分.*投篮.*组织.*防守.*身体/ : /Workout 3v3.*pts.*Shooting.*Playmaking.*Defense.*Athleticism/).test(text), text);
  check("no NaN / undefined anywhere in it", !/NaN|undefined|\[object/.test(text || ""));
  check("his own workout button is gone, the others remain", !(await page.$(`${board} [data-action="workout"][data-prospect-id="${id}"]`)) && !!(await page.$(`${board} [data-action="workout"]`)));
  check("no button inside a button", await page.evaluate((sel) => !document.querySelector(`${sel} button button`), board));
  await shoot(page, `${OUT}/${name}-${LANG}-workout.png`);

  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openBoard(page);
  check("a reload shows the very same result", (await workoutOf(page, id)) === text);
  check("and the points stay spent", (await points(page)) === before - 2);
  check("no horizontal overflow", await noOverflow(page));
  check("no page errors / alerts", errors.length === 0, errors.slice(0, 3).join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
