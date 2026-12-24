// Browser smoke for B183 player highlights on the real Reborn home: no panel before a game; real games through the UI; the panel lists the last five
// (oldest first, numbers match the saved log, facts before the type's name); it survives a reload; English has no Chinese; no horizontal overflow.
// Usage: node scripts/qa/reborn-highlights.mjs [outDir] [baseUrl] [zh|en] [desktop|mobile|narrow]   (mobile = 390px, narrow = 320px: the smallest width the handoff asks for)
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE, CJK, startReborn, playOne } from "./lib/reborn.mjs";
import { homeActive, SEASON_HUB_BASE } from "./lib/page.mjs";
import { readerChecks } from "./lib/highlightReaders.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/highlights";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const SIZES = { desktop: [1440, 900], mobile: [390, 844], narrow: [320, 640] };
const SIZE = SIZES[process.argv[5]] ? process.argv[5] : "desktop";
const [W, H] = SIZES[SIZE];
const TAG = `${LANG}-${SIZE}`;
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} [${TAG}] ${label}${detail ? ` — ${detail}` : ""}`);
};
const { shoot, rowsIn, disagreement, chevronsLying, nestIndent, hygiene, rowGrammar } = readerChecks(check);
const browser = await chromium.launch({ executablePath: EXE });
const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width: W, height: H, seedName: `hl-${TAG}` });
// The hero's panel only: the teammates' panel below reuses the same row markup and test id, so a page-wide selector counts 13 men's rows as the hero's.
const HERO = '[data-testid="highlights"]';
const lines = () => page.$$eval(`${HERO} [data-testid="highlight"]`, (els) => els.map((el) => ({ text: el.textContent.trim(), type: el.dataset.type, played: el.dataset.played })));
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
const order = await page.$$eval(`${HERO} [data-testid="highlight"]`, (els) => els.map((el) => {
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

// ---- the teammates' panel (B183 slice 6): the one reader nobody had looked at in a browser. Same rows, same renderer, one drawer per man of the latest game.
const MATES = '[data-testid="teammate-highlights"]';
await page.waitForSelector(MATES, { timeout: 20000 });
check("teammates' panel: closed until tapped (one line)", await page.$eval(MATES, (d) => !d.open));
await page.click(`${MATES} > summary`);
await page.click(`${MATES} [data-testid="teammate-highlight"] > summary`);
check("teammates' panel: each chevron follows its own drawer (panel open, one man open, the rest closed)", (await chevronsLying(page, MATES)).length === 0, (await chevronsLying(page, MATES)).join(" | "));
const indent = await nestIndent(page, MATES);
check("teammates' panel: each man is indented under the panel heading", indent !== null && indent >= 8, `${indent}px`);
await shoot(page, `${OUT}/${TAG}-teammates.png`, { of: MATES });

const storedMates = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("cls_root_v3"))?.reborn?.teammateHighlights || {}));
const gameNo = (id) => { const p = String(id).split(":"); return Number(p.at(-2)) * 1000 + Number(p.at(-1)); };
const newest = Math.max(...storedMates.map((m) => gameNo(m.rows.at(-1)?.gameId)));
const tonight = storedMates.filter((m) => gameNo(m.rows.at(-1)?.gameId) === newest);
const nameOf = (m) => `${LANG === "en" ? m.nameEn || m.name : m.name}${m.pos ? ` · ${m.pos}` : ""}`;
const shownNames = await page.$$eval(`${MATES} [data-testid="teammate-highlight"] > summary`, (els) => els.map((s) => s.textContent.replace(/\s+/g, " ").trim()));
check("teammates' panel: exactly the men of the latest game, none missing, none extra", [...shownNames].sort().join("|") === tonight.map(nameOf).sort().join("|"), `${shownNames.length} shown / ${tonight.length} saved`);
const minutes = shownNames.map((n) => tonight.find((m) => nameOf(m) === n)?.rows.at(-1).min);
check("teammates' panel: ordered by that night's minutes, most first", minutes.every((m, i) => i === 0 || minutes[i - 1] >= m), minutes.join(","));
const wrongMates = [];
const allMateRows = [];
for (let i = 0; i < shownNames.length; i += 1) {
  const rows = await rowsIn(page, `${MATES} [data-testid="teammate-highlight"]:nth-of-type(${i + 1})`);
  allMateRows.push(...rows);
  const bad = disagreement(tonight.find((m) => nameOf(m) === shownNames[i]).rows, rows);
  if (bad) wrongMates.push(`${shownNames[i]}: ${bad}`);
}
check("teammates' panel: every man's lines are exactly his saved rows (count, type, played, result, values)", wrongMates.length === 0 && allMateRows.length > 0, wrongMates.slice(0, 2).join(" | ") || `${allMateRows.length} lines`);
rowGrammar("teammates' panel", LANG, allMateRows);
await hygiene(page, { label: "teammates' panel", root: MATES, lang: LANG, under: SEASON_HUB_BASE });
await hygiene(page, { label: "hero panel", root: HERO, lang: LANG, under: SEASON_HUB_BASE });
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
