// B401 (GM6 interview) in a real browser: interview a prospect on the scouted board of a real 1995 managed career.
// A REAL click spends 1 point and shows his character line ("Interview: Character (game inference): ..."); the button is gone, the others remain;
// a reload shows the SAME line (stored as a fact, read off his card, not re-rolled). Phone: each character label stays on ONE line box
// (`.nowrap` is region-scoped, so this is the check that would have caught a missing selector), buttons are finger-sized, nothing overflows.
// Usage: node scripts/qa/gm6-interview.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";
import { createCareerInPage, resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/gm6-interview";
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
const interviewOf = (page, id) => page.evaluate(({ id, sel }) => {
  const card = [...document.querySelectorAll(`${sel} .draft-scout-card`)].find((c) => c.querySelector(`[data-prospect-id="${CSS.escape(id)}"]`));
  return card?.querySelector("[data-interview-read]")?.textContent.replace(/\s+/g, " ").trim() || null;
}, { id, sel: board });

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 360, height: 780 }]]) {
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

  const id = await page.$eval(`${board} [data-action="interview"]:not([disabled])`, (el) => el.dataset.prospectId);
  const before = await points(page);
  check("every card offers an interview (1 point) and none has a result yet", (await page.$$eval(`${board} [data-action="interview"]`, (els) => els.length)) > 20 && !(await page.$(`${board} [data-interview-read]`)));
  await page.click(`${board} [data-action="interview"][data-prospect-id="${id}"]`);
  await page.waitForSelector(`${board} [data-interview-read]`, { timeout: 15000 });
  const text = await interviewOf(page, id);
  check("a real click spends 1 point", (await points(page)) === before - 1, `${before} -> ${await points(page)}`);
  check("his character appears, flagged as the game's inference", !!text && (LANG === "zh" ? /私人访谈: 性格倾向（游戏推断）: .+ · .+/ : /Interview: Character \(game inference\): .+ · .+/).test(text), text);
  check("no NaN / undefined anywhere in it", !/NaN|undefined|\[object/.test(text || ""));
  check("his own interview button is gone, the others remain", !(await page.$(`${board} [data-action="interview"][data-prospect-id="${id}"]`)) && !!(await page.$(`${board} [data-action="interview"]`)));
  check("no button inside a button", await page.evaluate((sel) => !document.querySelector(`${sel} button button`), board));

  const layout = await page.evaluate((sel) => {
    const labels = [...document.querySelectorAll(`${sel} .draft-interview .nowrap`)];
    const buttons = [...document.querySelectorAll(`${sel} .draft-scout-card .btn`)].filter((b) => b.getClientRects().length);
    return {
      labelCount: labels.length,
      brokenLabels: labels.filter((el) => el.getClientRects().length !== 1).map((el) => el.textContent),
      noWrapStyle: labels.every((el) => getComputedStyle(el).whiteSpace === "nowrap"),
      shortest: Math.min(...buttons.map((b) => b.getBoundingClientRect().height)),
      cardOverflow: [...document.querySelectorAll(`${sel} .draft-scout-card`)].filter((c) => c.scrollWidth > c.clientWidth + 1).length,
    };
  }, board);
  check("character labels are whole (computed nowrap, one line box each)", layout.labelCount >= 2 && layout.noWrapStyle && layout.brokenLabels.length === 0, JSON.stringify(layout.brokenLabels));
  check("buttons are at least 24px tall (WCAG 2.2 target size)", layout.shortest >= 24, `${layout.shortest}px`);
  check("no scouted card scrolls sideways inside itself", layout.cardOverflow === 0, `${layout.cardOverflow} cards`);
  await shoot(page, `${OUT}/${name}-${LANG}-interview.png`);

  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openBoard(page);
  check("a reload shows the very same line", (await interviewOf(page, id)) === text);
  check("and the point stays spent", (await points(page)) === before - 1);
  check("no horizontal overflow", await noOverflow(page));
  check("no page errors / alerts", errors.length === 0, errors.slice(0, 3).join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
