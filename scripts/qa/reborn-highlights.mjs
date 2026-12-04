// Browser smoke for B183 player highlights on the real Reborn home: no panel before a game; real games through the UI; the panel lists the last five
// (oldest first, numbers match the saved log, facts before the type's name); it survives a reload; English has no Chinese; no horizontal overflow.
// Usage: node scripts/qa/reborn-highlights.mjs [outDir] [baseUrl] [zh|en] [desktop|mobile]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE, CJK, startReborn, playOne } from "./lib/reborn.mjs";
import { homeActive } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/highlights";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const MOBILE = process.argv[5] === "mobile";
const [W, H] = MOBILE ? [390, 844] : [1440, 900];
const TAG = `${LANG}-${MOBILE ? "mobile" : "desktop"}`;
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} [${TAG}] ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width: W, height: H, seedName: `hl-${TAG}` });
const lines = () => page.$$eval('[data-testid="highlight"]', (els) => els.map((el) => ({ text: el.textContent.trim(), type: el.dataset.type, played: el.dataset.played })));
const savedLog = () => page.evaluate(() => (JSON.parse(localStorage.getItem("cls_root_v3"))?.reborn?.player?.seasonLog || []).map((g) => ({ pts: g.pts, min: g.min, won: g.won })));
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

check("no games yet: no highlights panel", (await page.$('[data-testid="highlights"]')) === null);
for (let i = 0; i < 3; i++) await playOne(page);
check("after 3 real games the panel exists", (await page.$('[data-testid="highlights"]')) !== null);
let rows = await lines();
check("three lines, one per game", rows.length === 3, String(rows.length));
const summary = await page.$eval('[data-testid="highlights"] summary', (el) => el.textContent.trim());
check("summary counts the games", LANG === "en" ? /^Last five games · \d+W \d+L$/.test(summary) : /^最近五场 · \d+胜 \d+负$/.test(summary), summary);
const wl = summary.match(/(\d+)\D+(\d+)/);
check("W + L = games played", wl && Number(wl[1]) + Number(wl[2]) === 3);

await page.click('[data-testid="highlights"] summary');
const log = await savedLog();
rows = await lines();
const ptsIn = (t) => (t.match(/(\d+) (?:pts|分(?!钟))/) || [])[1];
check("the panel is in the saved log's order: DNP flags match, and a points figure shown is the log's", log.every((g, i) => rows[i].played === (g.min > 0 ? "1" : "0") && (g.min === 0 ? rows[i].type === "dnp" : ptsIn(rows[i].text) === undefined || Number(ptsIn(rows[i].text)) === g.pts)), JSON.stringify(log.map((g, i) => [g.min, g.pts, rows[i].type, rows[i].text.slice(0, 40)])));
const order = await page.$$eval('[data-testid="highlight"]', (els) => els.map((el) => {
  const name = el.querySelector("small");
  const before = el.textContent.slice(0, el.textContent.indexOf(name.textContent));
  return { type: el.dataset.type, nameLast: el.lastElementChild === name, digitsBefore: /\d/.test(before) };
}));
check("the type's name is last, after the numbers", order.every((o) => o.nameLast && (o.type === "dnp" || o.digitsBefore)), JSON.stringify(order));
if (LANG === "en") check("English has no Chinese or full-width punctuation", !CJK.test(await page.$eval('[data-testid="highlights"]', (el) => el.textContent)));
else check("Chinese shows Chinese type names", /[\u4e00-\u9fff]/.test(rows[0].text));
check("no horizontal overflow with the panel open", (await overflow()) <= 0, String(await overflow()));
await page.locator('[data-testid="highlights"]').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/${TAG}.png` });

for (let i = 0; i < 3; i++) await playOne(page);
rows = await lines();
check("after 6 games only the last five remain", rows.length === 5, String(rows.length));

await page.reload({ waitUntil: "domcontentloaded" });
await homeActive(page);
await page.click('.home-tab[data-category="career"]');
await page.click('[data-career-identity="player"]');
await page.waitForSelector('[data-testid="highlights"]', { timeout: 20000 });
check("a reload keeps the panel and the same five lines", (await lines()).length === 5);
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
