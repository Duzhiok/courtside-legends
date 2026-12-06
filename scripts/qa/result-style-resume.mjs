// B212: a game resumed from a save still says how you played, over the WHOLE game. Play to the 3rd quarter, leave (pause-and-leave saves),
// reload, continue, quick-sim to the end: the line's pace must include the first half (a second-half-only count would be ~25 possessions).
// Usage: node scripts/qa/result-style-resume.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const OUT = process.argv[2] || "/tmp/cls-qa/result-style-resume";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const report = [];
const check = (label, ok, detail = "") => { report.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); console.log(report.at(-1)); };
const browser = await chromium.launch({ executablePath: EXE });
const homeActive = (page) => page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 90000 });
const savedHomePoss = (page) => page.evaluate(() => {
  const find = (o) => { if (!o || typeof o !== "object") return null; if (o.tally?.home) return o.tally; for (const v of Object.values(o)) { const r = find(v); if (r) return r; } return null; };
  try { return find(JSON.parse(localStorage.getItem("cls_savegame_v1") || "null"))?.home?.poss ?? null; } catch { return null; }
});

async function run(tag, viewport, lang) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", "seen"); if (l === "en") localStorage.setItem("courtside.lang", "en"); }, lang);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click("#btn-play-now");
  await page.waitForSelector("#screen-game.active", { timeout: 30000 });
  for (let i = 0; i < 2; i++) await page.click("#btn-speed"); // x1 -> x2 -> x3
  // A live game pauses on its own for in-match decision cards (and takeovers); answer "ignore" / resume until the 3rd quarter.
  const until = Date.now() + 420000;
  while (Date.now() < until && !/Q3|Q4/.test((await page.textContent("#quarter")) || "")) {
    const ignore = await page.$('#match-event-card [data-choice="ignore"]');
    if (ignore && (await ignore.isVisible())) await ignore.click().catch(() => {});
    else if (await page.isVisible("#btn-resume").catch(() => false)) await page.click("#btn-resume").catch(() => {});
    await page.waitForTimeout(700);
  }
  await page.click("#btn-pause-leave");
  await homeActive(page);
  const p0 = await savedHomePoss(page);
  check(`[${tag}] the save carries a half-played tally`, Number.isFinite(p0) && p0 >= 40, `home poss in the save: ${p0}`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click("#btn-continue-save");
  await page.waitForSelector("#screen-game.active", { timeout: 30000 });
  // A restored game opens paused with the coach drawer already open; only open it when quick sim is not on screen.
  if (!(await page.isVisible("#btn-quick-sim"))) {
    if ((await page.getAttribute("#btn-coach-drawer", "aria-expanded")) !== "true") await page.click("#btn-coach-drawer");
    await page.waitForSelector("#btn-quick-sim", { state: "visible", timeout: 10000 });
  }
  await page.click("#btn-quick-sim");
  await page.click("#app-confirm-accept", { timeout: 4000 }).catch(() => {}); // a restored (paused) game may not ask first
  await page.waitForSelector("#screen-result.active", { timeout: 120000 });
  const line = await page.$eval('[data-testid="result-style"]', (el) => el.textContent.replace(/\s+/g, " ").trim()).catch(() => null);
  check(`[${tag}] the resumed game's result has the line`, !!line, String(line).slice(0, 120));
  const pace = Number((String(line).match(/(\d+)\s*(?:回合|possessions)/) || [])[1]);
  check(`[${tag}] the pace is the WHOLE game (>= 60 and >= the saved half)`, pace >= 60 && pace >= p0, `pace ${pace}, saved ${p0}`);
  check(`[${tag}] no page errors`, errors.length === 0, errors[0] || "");
  await page.screenshot({ path: `${OUT}/${tag}.png` });
  await page.close();
}
await run("desktop-zh", { width: 1280, height: 860 }, "zh");
await run("mobile-en", { width: 390, height: 844 }, "en");
await browser.close();
const fails = report.filter((l) => l.startsWith("FAIL"));
console.log(fails.length ? `\n${fails.length} FAILED` : `\nALL PASS (${report.length})`);
process.exit(fails.length ? 1 : 0);
