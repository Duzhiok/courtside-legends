// B271 (GM5-S1) in a real browser: the scouted draft board of a real 1995 managed career.
// In season: the coming class with bands, the points line, real Scout clicks narrowing a band and spending points,
// a reload keeping the levels, simulated weeks earning points. With --draft: the season is played out, the draft opened,
// and the on-the-clock board offers Draft + Scout on cards (no button inside a button). zh + en, desktop + mobile.
// Usage: node scripts/qa/gm5-draft-scouting.mjs [outDir] [baseUrl] [zh|en] [--draft]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";
import { createCareerInPage, resumeToHub } from "./lib/career.mjs";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const OUT = args[0] || "/tmp/cls-qa/gm5-draft-scouting";
const BASE = args[1] || "http://127.0.0.1:5191/";
const LANG = args[2] === "en" ? "en" : "zh";
const DRAFT = process.argv.includes("--draft");
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const confirmDialog = (page) => page.evaluate(() => document.querySelector("dialog[open] [data-confirm-ok], dialog[open] .btn.primary")?.click());

async function openCareer(page) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((lang) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("courtside.lang", lang); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.evaluate(createCareerInPage, {});
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
}

async function openBoard(page) {
  await page.click('[data-season-tab="draftBoard"]');
  await page.waitForSelector("#season-draft-board .draft-scout-board", { timeout: 15000 });
}

/** Points left, read off the board's points line. */
const pointsLeft = (page) => page.$eval("#season-draft-board .draft-scout-budget strong", (el) => Number(el.textContent));
const pointsEarned = (page) => page.$eval("#season-draft-board .draft-scout-budget", (el) => Number((el.textContent.match(/(?:共|\()\s*(\d+)/) || [])[1]));

/** One card's read: its id, its bands, its level label. */
const card = (page, id) => page.evaluate((prospectId) => {
  const button = document.querySelector(`#season-draft-board [data-action="scout"][data-prospect-id="${CSS.escape(prospectId)}"]`);
  const el = button?.closest(".draft-scout-card") || [...document.querySelectorAll("#season-draft-board .draft-scout-card")].find((c) => c.querySelector(`[data-prospect-id="${CSS.escape(prospectId)}"]`));
  if (!el) return null;
  const bands = [...el.querySelectorAll("b")].map((b) => b.textContent.split("–").map(Number));
  return { bands, width: bands.map(([lo, hi]) => (hi ?? lo) - lo), level: el.querySelector(".draft-scout-level").textContent.trim() };
}, id);

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => d.accept());
  await openCareer(page);
  await openBoard(page);

  const cards = await page.$$eval("#season-draft-board .draft-scout-card", (els) => els.length);
  check("in season: the coming class is on the board", cards >= 20, `${cards} cards`);
  check("in season: nothing can be drafted yet", !(await page.$('#season-draft-board [data-action="pick"]')));
  // 1995 has a real debut class: a preview drawn before the card pool was whole came out all-generated (caught here once).
  const tagged = await page.$$eval("#season-draft-board .draft-scout-card", (els) => els.filter((el) => /· (架空|Fictional)$/.test(el.querySelector("span").textContent.trim())).length);
  check("the 1995 preview holds the real debut class (most cards are untagged historical ones)", tagged < cards / 2, `${tagged} of ${cards} tagged fictional`);
  check("the board copy is in the UI language", LANG === "zh"
    ? /球探点数/.test(await page.textContent("#season-draft-board")) && !/Scouting points/.test(await page.textContent("#season-draft-board"))
    : /Scouting points/.test(await page.textContent("#season-draft-board")) && !/球探点数/.test(await page.textContent("#season-draft-board")));
  const before = await pointsLeft(page);
  const target = await page.$eval('#season-draft-board [data-action="scout"]:not([disabled])', (el) => el.dataset.prospectId);
  const read0 = await card(page, target);
  await shoot(page, `${OUT}/${name}-${LANG}-in-season.png`);

  await page.click(`#season-draft-board [data-action="scout"][data-prospect-id="${target}"]`);
  await page.waitForTimeout(300);
  const read1 = await card(page, target);
  check("a real Scout click spends 1 point", (await pointsLeft(page)) === before - 1, `${before} -> ${await pointsLeft(page)}`);
  check("and narrows (never widens) both bands", read1 && read1.width.every((w, i) => w <= read0.width[i]) && read1.width.some((w, i) => w < read0.width[i]),
    `${JSON.stringify(read0.bands)} -> ${JSON.stringify(read1?.bands)}`);
  check("and moves the level label", read1 && read1.level !== read0.level, `${read0.level} -> ${read1?.level}`);
  check("the new bands sit inside the old ones", read1.bands.every(([lo, hi], i) => lo >= read0.bands[i][0] && (hi ?? lo) <= (read0.bands[i][1] ?? read0.bands[i][0])));

  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openBoard(page);
  const reread = await card(page, target);
  check("a reload keeps the scouting", reread && reread.level === read1.level && JSON.stringify(reread.bands) === JSON.stringify(read1.bands));

  const earned0 = await pointsEarned(page);
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => document.querySelector("#btn-season-sim-week")?.click());
    await page.waitForTimeout(400);
    await confirmDialog(page);
    await page.evaluate(() => { if (document.querySelector("#screen-result")?.classList.contains("active")) document.querySelector("#btn-result-continue")?.click(); });
  }
  await openBoard(page);
  const earned1 = await pointsEarned(page);
  check("simulated weeks earn points (one per two weeks)", earned1 >= earned0 + 1, `${earned0} -> ${earned1}`);
  check("no horizontal overflow", await noOverflow(page));

  if (DRAFT && name === "desktop") {
    for (let i = 0; i < 40; i++) {
      await page.evaluate(() => { if (document.querySelector("#screen-result")?.classList.contains("active")) document.querySelector("#btn-result-continue")?.click(); });
      const over = await page.evaluate(() => /常规赛结束。|regular season is over/i.test(document.querySelector("#season-hub-panel")?.textContent || ""));
      if (over) break;
      await page.evaluate(() => document.querySelector("#btn-season-sim-week")?.click());
      await page.waitForTimeout(250);
      await confirmDialog(page);
    }
    await page.click('[data-season-tab="awards"]');
    await page.click("#btn-season-to-playoffs");
    await page.click('[data-season-tab="playoffs"]');
    await page.waitForTimeout(400);
    await page.click("#btn-season-sim-all-po");
    await page.waitForTimeout(500);
    await confirmDialog(page);
    await page.waitForFunction(() => { const b = document.querySelector("#btn-season-sim-all-po"); return !b || b.disabled || !b.offsetParent; }, null, { timeout: 120000 }).catch(() => {});
    await page.waitForTimeout(800);
    await page.evaluate(() => { if (document.querySelector("#screen-result")?.classList.contains("active")) document.querySelector("#btn-result-continue")?.click(); });
    await page.click('[data-season-tab="draftBoard"]');
    await page.waitForSelector('#season-draft-board [data-action="prepare-draft"]', { timeout: 15000 });
    check("season over: the scouted board is still there before the draft opens", !!(await page.$("#season-draft-board .draft-scout-board")));
    const previewNames = await page.$$eval("#season-draft-board .draft-scout-card strong", (els) => els.map((el) => el.textContent.trim()));
    await page.click('#season-draft-board [data-action="prepare-draft"]');
    await page.waitForTimeout(500);
    await confirmDialog(page);
    await page.waitForTimeout(800);
    const live = await page.$$eval("#season-draft-board .draft-scout-card", (els) => els.map((el) => ({
      pick: !!el.querySelector('[data-action="pick"]'), scout: !!el.querySelector('[data-action="scout"]') || /已调查完毕|Fully scouted/.test(el.textContent),
    })));
    // Every prospect the preview showed is on the live board or already picked: the draft drew the scouted class.
    const boardText = await page.textContent("#season-draft-board");
    const missing = previewNames.filter((name) => !boardText.includes(name));
    check("the draft draws exactly the class the preview showed", previewNames.length > 0 && missing.length === 0,
      missing.length ? `missing: ${missing.slice(0, 5).join(", ")}` : `${previewNames.length} preview prospects all present`);
    check("on the clock: every card offers Draft and Scout", live.length > 0 && live.every((c) => c.pick && c.scout), `${live.length} cards`);
    check("no button inside a button", await page.evaluate(() => !document.querySelector("#season-draft-board button button")));
    const scoutedStill = await card(page, target);
    check("the season's scouting carried into the draft (if he is still on the board)", !scoutedStill || scoutedStill.level === read1.level, scoutedStill ? scoutedStill.level : "taken before our pick");
    await shoot(page, `${OUT}/${name}-${LANG}-on-the-clock.png`);
    const pickId = await page.$eval('#season-draft-board [data-action="pick"]', (el) => el.dataset.prospectId);
    await page.click(`#season-draft-board [data-action="pick"][data-prospect-id="${pickId}"]`);
    await page.waitForTimeout(800);
    check("a real Draft click takes him", await page.evaluate((id) => !document.querySelector(`#season-draft-board [data-action="pick"][data-prospect-id="${CSS.escape(id)}"]`), pickId));
  }
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
