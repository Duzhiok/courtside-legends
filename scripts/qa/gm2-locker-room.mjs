// B274 (GM2-S1) in a real browser: a real 1995 managed career is played for real weeks, then ONE injected fact (his season minutes are cut: a
// neglected star) makes the best player ask for a talk. A REAL click promises him minutes; the promise survives a reload; real simulated weeks
// follow; the promise is then judged on the real minutes (kept or broken, whichever the engine's rotation delivers) and shows up settled.
// Usage: node scripts/qa/gm2-locker-room.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";
import { createCareerInPage, resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/gm2-locker";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const panel = "#season-development [data-locker-room]";
const confirmDialog = (page) => page.evaluate(() => document.querySelector("dialog[open] [data-confirm-ok], dialog[open] .btn.primary")?.click());
const simWeek = async (page) => {
  await page.evaluate(() => document.querySelector("#btn-season-sim-week")?.click());
  await page.waitForTimeout(500);
  await confirmDialog(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => { if (document.querySelector("#screen-result")?.classList.contains("active")) document.querySelector("#btn-result-continue")?.click(); });
};
const open = async (page) => {
  await page.click('[data-season-tab="development"]');
  await page.waitForSelector(panel, { timeout: 20000 });
};
const textOf = (page, sel) => page.$eval(sel, (el) => el.textContent.replace(/\s+/g, " ").trim());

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

  for (let i = 0; i < 3; i += 1) await simWeek(page); // 12 real games
  await open(page);
  check("with normal real minutes nobody is asking (and the panel says so)", !(await page.$(`${panel} [data-locker-asked]`)), await textOf(page, `${panel} .locker-asked`));

  // The one injected fact: the best player's season minutes are cut to 6 a game. Everything else is the real season.
  const star = await page.evaluate(async () => {
    const sr = await import("/js/data/saveRoot.js");
    const pl = await import("/js/data/players.js");
    const root = sr.readRootSave(localStorage);
    const season = root.leagueCareer.season;
    const roster = [...season.teams[season.userTeamId].players].sort((a, b) => pl.overall(b) - pl.overall(a));
    const best = roster[0];
    const row = season.playerSeason[`${season.userTeamId}:${best.id}`];
    row.stats.min = Math.round(row.stats.gp * 6);
    sr.writeRootSave(root, localStorage);
    return { bref: best.bref, name: best.name, gp: row.stats.gp };
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page);
  const asked = await page.$(`${panel} [data-locker-asked="${star.bref}"]`);
  check("the neglected star asks for a talk", !!asked, `${star.name}, ${star.gp} games`);
  const card = asked ? await textOf(page, `${panel} [data-locker-asked="${star.bref}"]`) : "";
  check("the card states his real minutes, what he expects, his character (as an inference)", LANG === "zh" ? /场均只打 6\.0 分钟.*24 分钟.*性格倾向（游戏推断）/.test(card) : /averages only 6\.0 min.*24 min.*Character \(game inference\)/.test(card), card.slice(0, 160));
  check("no NaN / undefined / raw ids", !/NaN|undefined|\[object|roleAmbition/.test(card));
  check("both answers are real buttons, at least 44px tall", await page.$$eval(`${panel} [data-locker-asked] .btn`, (els) => els.length === 2 && els.every((el) => el.getBoundingClientRect().height >= 43.5)));
  await shoot(page, `${OUT}/${name}-${LANG}-asked.png`);

  await page.click(`${panel} [data-action="locker-promise"][data-bref="${star.bref}"]`);
  await page.waitForSelector(`${panel} [data-locker-open="${star.bref}"]`, { timeout: 15000 });
  const openText = await textOf(page, `${panel} [data-locker-open="${star.bref}"]`);
  check("a real click records an open promise, 0 of 8 games in", LANG === "zh" ? /承诺每场至少 20 分钟.*进行中 0\/8 场 · 目前每场 —/.test(openText) : /promised 20\+ min a game.*In progress 0\/8 games/.test(openText), openText);
  check("he is off the board while the promise is open", !(await page.$(`${panel} [data-locker-asked="${star.bref}"]`)));
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page);
  check("a reload keeps the promise", !!(await page.$(`${panel} [data-locker-open="${star.bref}"]`)));
  await shoot(page, `${OUT}/${name}-${LANG}-open.png`);

  for (let i = 0; i < 3; i += 1) await simWeek(page); // 12 real games: the 8-game window is over
  await open(page);
  const gone = !(await page.$(`${panel} [data-locker-open="${star.bref}"]`));
  const record = await textOf(page, panel);
  check("after the window the promise is judged on real minutes and is no longer open", gone, record.slice(0, 220));
  check("the outcome is one of kept / broken, counted once in the record", LANG === "zh" ? /(已兑现 · 士气 \+4|已违约 · 士气 −8)/.test(record) && /守约 [01] · 违约 [01]/.test(record) : /(Kept · morale \+4|Broken · morale −8)/.test(record) && /kept [01] · broken [01]/.test(record), record.match(/(已兑现|已违约|Kept|Broken)[^·]*· [^ ]+ [^ ]+/)?.[0]);
  check("no horizontal overflow", await noOverflow(page));
  check("no page errors or alerts", errors.length === 0, errors.slice(0, 3).join(" | "));
  await shoot(page, `${OUT}/${name}-${LANG}-settled.png`);
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
