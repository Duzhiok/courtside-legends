// B212 slice 2 smoke: a real Gold Challenge game, quick-simmed, ends on the result screen with the "how you played" line.
// Checks: the line is there and made of real numbers, English has no Chinese, no JS accident text, AA contrast, no horizontal overflow,
// desktop 1280 and mobile 390, zh and en, no page errors. Full E2E is Muse's.
// Usage: node scripts/qa/result-style.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { textContrast, noOverflow } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/result-style";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const report = [];
const check = (label, ok, detail = "") => { report.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); console.log(report.at(-1)); };
const browser = await chromium.launch({ executablePath: EXE });
const CJK = /[\u3400-\u9fff]/;

async function oneGame(tag, viewport, lang) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", "seen"); if (l === "en") localStorage.setItem("courtside.lang", "en"); }, lang);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 90000 });
  await page.click('.home-tab[data-category="custom"]');
  await page.click('.mode-card[data-mode="career"]');
  await page.waitForSelector("#screen-market.active .market-row", { timeout: 30000 });
  await page.click("#btn-market-done");
  await page.waitForSelector("#screen-setup.active", { timeout: 30000 });
  await page.click("#btn-setup-confirm");
  await page.waitForSelector("#screen-game.active", { timeout: 30000 });
  // Live play keeps the coach drawer shut; quick sim lives inside it, so open it the way a player does.
  await page.click("#btn-coach-drawer");
  await page.waitForFunction(() => document.querySelector("#btn-coach-drawer")?.getAttribute("aria-expanded") === "true", null, { timeout: 5000 });
  await page.click("#btn-quick-sim");
  await page.click("#app-confirm-accept"); // quick sim asks first, in the app's own dialog (not a native confirm)
  await page.waitForSelector("#screen-result.active", { timeout: 90000 });
  await page.waitForSelector('[data-testid="result-style"]', { timeout: 10000 }).catch(() => {});
  const line = await page.$eval('[data-testid="result-style"]', (el) => el.textContent.replace(/\s+/g, " ").trim()).catch(() => null);
  check(`[${tag}] the result screen has the "how you played" line`, !!line, String(line).slice(0, 140));
  if (line) {
    const pace = Number((line.match(/(\d+)\s*(?:回合|possessions)/) || [])[1]);
    check(`[${tag}] pace is a real possession count (60..140)`, pace >= 60 && pace <= 140, `pace ${pace}`);
    check(`[${tag}] no JS accident text`, !/\[object|undefined|NaN|null/.test(line));
    if (lang === "en") check(`[${tag}] English line has no Chinese`, !CJK.test(line), line);
    else check(`[${tag}] Chinese line starts with the label, then the coach`, /^教练战报 · \S+: 节奏 \d+ 回合/.test(line), line.slice(0, 30));
    check(`[${tag}] and says the top man's minutes and the rotation`, (lang === "en" ? /^Coach report · .+: .*top man \d+\.\d min · \d+-man rotation$/ : /核心出场 \d+\.\d 分钟 · 轮换 \d+ 人$/).test(line), line.slice(-34));
    const low = await textContrast(page, '[data-testid="result-style"]', { min: 4.5 }).catch((e) => `contrast probe failed: ${e.message}`);
    check(`[${tag}] AA contrast`, Array.isArray(low) ? low.length === 0 : !low, JSON.stringify(low).slice(0, 200));
  }
  check(`[${tag}] no horizontal overflow`, await noOverflow(page));
  check(`[${tag}] no page errors`, errors.length === 0, errors[0] || "");
  await page.screenshot({ path: `${OUT}/${tag}.png`, fullPage: false });
  await page.close();
}

await oneGame("desktop-zh", { width: 1280, height: 860 }, "zh");
await oneGame("desktop-en", { width: 1280, height: 860 }, "en");
await oneGame("mobile-zh", { width: 390, height: 844 }, "zh");
await oneGame("mobile-en", { width: 390, height: 844 }, "en");
await browser.close();
const fails = report.filter((l) => l.startsWith("FAIL"));
console.log(fails.length ? `\n${fails.length} FAILED` : `\nALL PASS (${report.length})`);
process.exit(fails.length ? 1 : 0);
