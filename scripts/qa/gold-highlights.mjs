// Browser QA for B183 slice 8, the Gold Ladder roster reader ("Roster's last five games" in the market's roster box): the one reader nobody had looked at in a real browser.
// A real gold run is played through the UI (one real game on autopilot at max speed on a fake clock); the reader's lines are compared with the rows the run SAVED.
// Usage: node scripts/qa/gold-highlights.mjs [outDir] [baseUrl] [zh|en] [desktop|mobile|narrow]   (mobile = 390px, narrow = 320px)
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE } from "./lib/reborn.mjs";
import { homeActive } from "./lib/page.mjs";
import { fastForwardToResult } from "./lib/career.mjs";
import { readerChecks } from "./lib/highlightReaders.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/gold-highlights";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const SIZES = { desktop: [1440, 900], mobile: [390, 844], narrow: [320, 640] };
const SIZE = SIZES[process.argv[5]] ? process.argv[5] : "desktop";
const [W, H] = SIZES[SIZE];
const TAG = `${LANG}-${SIZE}`;
const ROOT = '[data-testid="gold-roster-highlights"]';
mkdirSync(OUT, { recursive: true });

let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} [${TAG}] ${label}${detail ? ` — ${detail}` : ""}`);
};
const { shoot, rowsIn, disagreement, chevronsLying, nestIndent, hygiene, rowGrammar } = readerChecks(check);

const browser = await chromium.launch({ executablePath: EXE });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.setDefaultTimeout(60000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
page.on("dialog", (d) => d.accept());
await page.addInitScript(([l]) => { localStorage.setItem("cls_guide_first_run_v1", "seen"); localStorage.setItem("courtside.lang", l); }, [LANG]);
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 60000 });
await page.evaluate(async (who) => { // an account, like a real player (the gold challenge needs one)
  const acc = await import("/js/data/account.js");
  const players = await import("/js/data/players.js");
  await players.playersReady();
  const a = acc.createAccount(who);
  a.playerIds = players.PLAYERS.slice(0, 2).map((p) => p.id);
  a.onboardingDone = true;
  acc.saveAccount(a);
  acc.setActiveAccountId(a.id);
}, `QA gold ${TAG}`);
await page.reload({ waitUntil: "domcontentloaded" });
await homeActive(page);

const toMarket = async () => { await page.waitForSelector("#screen-market.active #free-agent-list .market-row"); };
const openRoster = async () => { // the roster box is always open on desktop (no toggle there); on a phone it starts folded
  const toggle = page.locator("#btn-market-roster-toggle");
  if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await page.locator(ROOT).scrollIntoViewIfNeeded();
};
/** The run as saved: the user's team players with the rows stored on each card (the save keeps teams once, by id). */
const savedRoster = () => page.evaluate(() => {
  window.dispatchEvent(new Event("beforeunload", { cancelable: true })); // the game's own unload autosave
  const j = JSON.parse(localStorage.getItem("cls_savegame_v1") || "null");
  return j?.app?.career?.__teamsById?.you?.players?.map((p) => ({ id: p.id, rows: p.highlights || [] })) || null;
});
const entries = () => page.$$eval(`${ROOT} > details`, (els) => els.map((d) => ({ id: d.dataset.card, empty: !!d.querySelector(".gold-highlights-empty") })));
const readAll = async () => {
  const out = [];
  for (const e of await entries()) out.push({ ...e, rows: await rowsIn(page, `${ROOT} details[data-card="${e.id}"]`) });
  return out;
};
/** A colour to measure text against: the first opaque background up the tree from the panel. */
const underOf = (sel) => page.$eval(sel, (el) => {
  for (let n = el; n; n = n.parentElement) {
    const m = getComputedStyle(n).backgroundColor.match(/[\d.]+/g);
    if (m && (m.length < 4 || Number(m[3]) > 0.95)) return m.slice(0, 3).map(Number);
  }
  return [255, 255, 255];
});

// ---- before any game: the panel is there, every man says honestly that nothing is recorded yet
await page.click('.home-tab[data-category="custom"]');
await page.click('.mode-card[data-mode="career"]');
await toMarket();
await openRoster();
const fresh = await readAll();
check("before the first game: the panel lists the roster, one entry per man", fresh.length >= 5, String(fresh.length));
check("before the first game: every man shows the empty state and no row at all", fresh.every((e) => e.empty && e.rows.length === 0), JSON.stringify(fresh.filter((e) => !e.empty || e.rows.length).slice(0, 2)));

// ---- one real game on the gold ladder, then back to the market
await page.clock.install(); // before the game starts: fastForwardToResult runs this clock
await page.click("#btn-market-done");
await page.waitForSelector("#screen-setup.active");
await page.click("#btn-setup-confirm");
await page.waitForSelector("#screen-game.active");
check("one real gold game reaches its result screen", await fastForwardToResult(page));
check("the result screen offers the way back to the market", (await page.$("#btn-result-continue")) !== null);
await page.click("#btn-result-continue");
await toMarket();
await openRoster();

// ---- what is on screen against what the run saved
const stored = await savedRoster();
check("the run saved the roster's rows on its cards", Array.isArray(stored) && stored.length >= 5, stored ? String(stored.length) : "no roster found in the save");
const shown = await readAll();
const sameMen = JSON.stringify(shown.map((e) => e.id)) === JSON.stringify((stored || []).map((p) => p.id));
check("the reader shows exactly the saved roster, in its order, none missing, none extra", sameMen, `${shown.length} shown / ${(stored || []).length} saved`);
const byId = new Map((stored || []).map((p) => [p.id, p.rows]));
const bad = shown.map((e) => [e.id, disagreement(byId.get(e.id) || [], e.rows)]).filter(([, d]) => d);
check("every man's lines are exactly his saved rows (count, type, played, result, values)", bad.length === 0, bad.slice(0, 2).map(([id, d]) => `${id}: ${d}`).join(" | "));
const withRows = shown.filter((e) => e.rows.length > 0);
check("the check is not vacuous: after one game at least five men have a line", withRows.length >= 5, String(withRows.length));
check("every man shows at most five lines", shown.every((e) => e.rows.length <= 5));
// Not a pass/fail: a 9-man rotation usually plays everyone in one game, so a DNP line may never appear here. DNP display is pinned by tests/goldRosterHighlights.test.js; say so honestly instead of implying browser coverage.
console.log(`INFO [${TAG}] DNP lines seen in this browser run: ${shown.flatMap((e) => e.rows).filter((r) => r.type === "dnp").length} (0 means the browser run did not exercise the DNP path)`);
rowGrammar(`[${TAG}] gold reader`.replace(`[${TAG}] `, ""), LANG, shown.flatMap((e) => e.rows));

// ---- how it looks and behaves: a real tap opens the panel, then one man; chevrons and indent; then the shared hygiene
await page.evaluate((sel) => document.querySelectorAll(`${sel}, ${sel} details`).forEach((d) => { d.open = false; }), ROOT);
await page.click(`${ROOT} > summary`);
await page.click(`${ROOT} > details > summary`);
check("a real tap opens the panel and then one man", await page.$eval(ROOT, (d) => d.open && d.querySelector(":scope > details").open));
const lying = await chevronsLying(page, ROOT);
check("each chevron follows its own drawer (panel open, one man open, the rest closed)", lying.length === 0, lying.slice(0, 3).join(" | "));
const indent = await nestIndent(page, ROOT);
check("each man is indented under the panel heading", indent !== null && indent >= 8, `${indent}px`);
await hygiene(page, { label: "gold reader", root: ROOT, lang: LANG, under: await underOf(ROOT) });
await shoot(page, `${OUT}/${TAG}-gold-reader.png`, { of: ROOT });

// ---- it survives a reload + Continue (the real save round trip)
const lineSet = async () => JSON.stringify((await readAll()).map((e) => [e.id, e.rows.map((r) => r.line)]));
const before = await lineSet();
await page.reload({ waitUntil: "domcontentloaded" });
await homeActive(page);
await page.click("#btn-continue-save");
await toMarket();
await openRoster();
await page.evaluate((sel) => document.querySelectorAll(`${sel}, ${sel} details`).forEach((d) => { d.open = true; }), ROOT);
check("a reload + Continue brings back the same lines for every man", (await lineSet()) === before);
check("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));

await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
