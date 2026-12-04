// Browser smoke for #8 tactical status on the real Reborn screen behind ?exp=status (the design doc's open item: "browser QA still open"). REAL games through the UI:
// the career line and the panel agree with what is saved, the window opens after 3 judged games, a rung change (if the run earns one) is announced once and
// is the saved rung, the switch OFF shows none of it (control), a reload keeps it, English has no Chinese, no overflow.
// Usage: node scripts/qa/reborn-status.mjs [outDir] [baseUrl] [zh|en] [desktop|mobile] [on|off] [games=14]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE, CJK, startReborn, playOne } from "./lib/reborn.mjs";
import { homeActive } from "./lib/page.mjs";
import { RUNG_LABEL, STATUS_RUNGS } from "../../js/reborn/tacticalStatus.js";

const OUT = process.argv[2] || "/tmp/cls-qa/status";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const MOBILE = process.argv[5] === "mobile";
const ON = process.argv[6] !== "off";
const GAMES = Number(process.argv[7] || 14);
const [W, H] = MOBILE ? [390, 844] : [1440, 900];
const TAG = `${LANG}-${MOBILE ? "mobile" : "desktop"}-${ON ? "on" : "off"}`;
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} [${TAG}] ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
const base = `${BASE}${BASE.includes("?") ? "&" : "?"}${ON ? "exp=status" : "exp=off"}`;
const { page, errors } = await startReborn(browser, { base, lang: LANG, width: W, height: H, seedName: `st-${TAG}` });
const saved = () => page.evaluate(() => { const p = JSON.parse(localStorage.getItem("cls_root_v3"))?.reborn?.player || {}; return { st: p.tacticalStatus || null, n: (p.seasonLog || []).length, trust: p.coachTrust }; });
const line = () => page.$eval('[data-testid="tactical-status"]', (el) => el.textContent.trim()).catch(() => null);
const panel = () => page.$eval('[data-testid="tactical-status-panel"]', (el) => el.textContent.trim()).catch(() => null);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const RUNG_EN = STATUS_RUNGS.map((r) => RUNG_LABEL[r].en);

if (!ON) {
  await playOne(page);
  check("switch off: no status line on the career card", (await line()) === null);
  check("switch off: no status panel after a game", (await panel()) === null);
  check("switch off: nothing saved", (await saved()).st === null, JSON.stringify((await saved()).st));
  check("no page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
  process.exit(failed ? 1 : 0);
}

const first = await line();
check("switch on: the career card carries a status line", !!first, first);
check("a rung-0/1 hero is told no standing tilt yet (it promises nothing)", LANG === "en" ? /no standing tilt yet/.test(first || "") : /还没有固定的战术倾斜/.test(first || ""));
await page.evaluate(() => { const r = JSON.parse(localStorage.getItem("cls_root_v3")); r.reborn.player.coachTrust = 95; localStorage.setItem("cls_root_v3", JSON.stringify(r)); });
await page.reload({ waitUntil: "domcontentloaded" });
await homeActive(page);
await page.click('.home-tab[data-category="career"]');
await page.click('[data-career-identity="player"]');
await page.waitForSelector("[data-play]", { timeout: 20000 });

const rungs = [];
let announced = 0;
for (let i = 0; i < GAMES; i++) {
  await playOne(page);
  const s = await saved();
  const p = await panel();
  rungs.push(s.st?.rung ?? 0);
  if (i === 0) check("the panel appears after a game and says when the window opens", /3/.test(p || "") && !!p, p);
  const report = p || ""; // the rise / fall line lives in the status panel
  const rose = LANG === "en" ? /Tactical status rose to/.test(report) : /战术地位升至/.test(report);
  const fell = LANG === "en" ? /Tactical status fell to/.test(report) : /战术地位降至/.test(report);
  if (rose || fell) announced += 1;
  const prev = rungs[rungs.length - 2] ?? 0;
  if (rose && !(rungs[i] > prev)) check(`game ${i + 1}: an announced rise is a saved rise`, false, `${prev} -> ${rungs[i]}`);
  if (!rose && !fell && rungs[i] !== prev) check(`game ${i + 1}: a rung moved with no announcement`, false, `${prev} -> ${rungs[i]}`);
  if (Math.abs(rungs[i] - prev) > 1) check(`game ${i + 1}: at most one rung a game`, false, `${prev} -> ${rungs[i]}`);
}
const moves = rungs.reduce((n, r, i) => n + (r !== (rungs[i - 1] ?? 0) ? 1 : 0), 0);
check("every rung move was announced exactly once, and moved by one", announced === moves, `announced ${announced}, moves ${moves}, rungs ${rungs.join(",")}`);
const s = await saved();
const l = await line();
const rungName = RUNG_EN[s.st?.rung ?? 0];
if (LANG === "en") check("the career line names the saved rung", new RegExp(`Tactical status: ${rungName}`).test(l || ""), `${l} | saved ${JSON.stringify(s.st)}`);
else check("the career line shows a status", /战术地位：/.test(l || ""), l || "");
const p = await panel();
// (2026-12-04) the panel says where he stands: the next rung, his form against its bar as "x / y", every condition met or not, and the line to hold
const bar = /(\d+\.\d\d) \/ (\d+\.\d\d)/.exec(p || "");
check("the panel names the next rung, or says it is the top", /(Next: |下一阶段：|Already the top rung|已是最高档)/.test(p || ""), p);
check("the panel shows his form against the bar as x / y (or says there are no judged games yet)", !!bar || /(No judged games yet|还没有评分的比赛)/.test(p || ""), p);
check("the panel lists the conditions a climb needs, each marked", (await page.$$eval('[data-testid="tactical-status-panel"] [data-met]', (els) => els.length)) >= 3, p);
check("the panel keeps the technical name out of its headline lines", !/Game Score|效率值/.test(await page.$$eval('[data-testid="tactical-status-panel"] p:not(.tiny)', (els) => els.map((e) => e.textContent).join(" "))), p);
if (LANG === "en") check("English has no Chinese or full-width punctuation", !CJK.test(`${l} ${p}`));
if (LANG === "en") {
  // the whole Reborn screen, not just this panel: a neighbour's hard-coded Chinese parenthesis was found by a screenshot, not by a check
  const leaks = await page.$eval("#reborn-body", (el) => [...el.textContent.matchAll(/[\u3000-\u303f\uff00-\uffef]/g)].map((m) => el.textContent.slice(Math.max(0, m.index - 30), m.index + 12).replace(/\s+/g, " ")));
  check("English: no full-width punctuation anywhere on the Reborn screen", leaks.length === 0, leaks.join(" | "));
}
check("no horizontal overflow", (await overflow()) <= 0, String(await overflow()));
await page.locator('[data-testid="tactical-status-panel"]').scrollIntoViewIfNeeded().catch(() => {});
await page.screenshot({ path: `${OUT}/${TAG}.png` });

await page.reload({ waitUntil: "domcontentloaded" });
await homeActive(page);
await page.click('.home-tab[data-category="career"]');
await page.click('[data-career-identity="player"]');
await page.waitForSelector('[data-testid="tactical-status"]', { timeout: 20000 });
check("a reload keeps the same status line", (await line()) === l);
check("no page errors", errors.length === 0, errors.join(" | "));
console.log(`rungs over ${GAMES} games: ${rungs.join(",")}`);
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
