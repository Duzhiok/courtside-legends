// B240 AC-QA: Adaptive Coaching in a real browser, with a real account, through the real screens. It ships in My Team seasons (no ?exp flag).
// For each language x viewport (zh/en x desktop/phone): seed a collection -> tap My Team the instant the home screen is clickable (the card pool is
// still being built; the clubhouse must heal itself) -> start a season -> per game: read the scouting panel under the next game, quick-sim it, read the
// "Coach review" on the result screen.
//  - Pregame must read the CPU coach from the five GameSim will really start. A CPU club has no saved starterIds, so its five is its best healthy
//    players; without that fallback the opening system / coverage / adaptive-style read-outs silently never appeared.
//  - Postgame lists only what was recorded, in correct wording ("1 time", no empty brackets, no Chinese in English).
//  - Layout: nothing past the viewport, readable text (WCAG AA 4.5:1), tap target >= 24px (WCAG 2.2 SC 2.5.8).
//  - Hands-on: one game per scenario through "Coach It Live" with every autopilot off. Manual play stops at each quarter break until you press
//    Resume Game, so it runs on a fake clock (real time would take minutes). The review must say your side was coached manually and never claim
//    coach-managed channels: the "manual control is never rewritten" boundary, seen on the real result screen.
// Browser automation is not a human playtest: it proves wiring and wording, not that the coach FEELS different.
// Usage: node scripts/qa/adaptive-coaching.mjs [outDir] [baseUrl] [gamesPerRun=4]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE } from "./lib/reborn.mjs";
import { homeActive, settled, SEASON_HUB_BASE, textContrast } from "./lib/page.mjs";
import { START, seedCollection, openFreshHome, startSeason, lines, escapes } from "./lib/myTeam.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/adaptive-coaching";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const GAMES = Number(process.argv[4] || 4);
const VIEWPORTS = [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]];
mkdirSync(OUT, { recursive: true });

let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};

// The scouting sections Adaptive Coaching adds, as the page prints their bold titles.
const TITLES = {
  zh: { opening: "对方开场体系", rotation: "对方定向换人", coverage: "对方挡拆覆盖", style: "对方教练适应风格", usage: "自适应球权", cross: "错位主防" },
  en: { opening: "Their opening system", rotation: "Their targeted rotation", coverage: "Their pick-and-roll coverage", style: "Their coach's adaptive style", usage: "Adaptive usage", cross: "Cross-match" },
};
const SECTIONS = Object.keys(TITLES.zh);

/** What the review may say about YOUR side after a hands-on game, and what it must never say. */
const MANUAL = {
  zh: { says: /手动指挥/, never: /教练托管的通道/ },
  en: { says: /coached manually/, never: /Coach-managed channels/ },
};
const RESUME = /继续比赛|Resume Game/;

/** Wording faults real runs once produced: "1 times", "()" after "0 possessions", a missing ")", Chinese in English. */
const faults = (line, lang) => [
  /\(\s*\)|（\s*）/.test(line) && "empty brackets",
  (line.match(/[(（]/g) || []).length !== (line.match(/[)）]/g) || []).length && "unbalanced brackets",
  lang === "en" && /\b1 (?:[a-z-]+ ){0,2}(?:times|players|substitutions|possessions|switches)\b/.test(line) && "\"1\" with a plural noun",
  lang === "en" && /[\u4e00-\u9fff\uff0c\uff1a\uff1b\uff08\uff09\u3001\u3002]/.test(line) && "Chinese or full-width punctuation in English",
  /undefined|NaN|\[object|\bnull\b/.test(line) && "a raw value leaked",
].filter(Boolean);

/** Cold start: tap My Team the moment the home screen is clickable. The card pool lands 3-5 s later; the clubhouse must redraw by itself. */
async function tapMyTeamInsidePoolWindow(page, label) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  const inWindow = !(await page.evaluate(async () => (await import("/js/data/players.js")).isPlayersReady()));
  const t0 = Date.now();
  await page.click('.home-tab[data-category="players"]');
  let healed = true;
  try { await page.getByText(START).first().waitFor({ state: "visible", timeout: 20000 }); } catch { healed = false; }
  check(`[${label}] clubhouse tapped ${inWindow ? "INSIDE" : "after (window not hit this run)"} the card-pool window shows "Start season"`, healed, healed ? `${Date.now() - t0} ms after the tap` : "never appeared in 20 s");
}

/** One game: the scouting panel before it, the review after it. Returns what was on screen. */
async function playOne(page, { label, lang, shots }) {
  await page.waitForSelector("#season-next-scout:not([hidden]) details", { timeout: 8000 });
  if (!(await page.$eval("#season-next-scout details", (d) => d.open))) await page.click("#season-next-scout summary");
  const titles = await lines(page, "#season-next-scout details b");
  const scout = await lines(page, "#season-next-scout details p");
  if (shots) {
    await settled(page);
    await page.locator("#season-next-scout").screenshot({ path: `${OUT}/${label}-${lang}-scout.png` });
    const stuckInScout = await escapes(page);
    check(`[${label}/${lang}] scouting panel: nothing past the viewport`, stuckInScout.length === 0, stuckInScout.join(" | "));
    const low = await textContrast(page, "#season-next-scout", { under: SEASON_HUB_BASE });
    check(`[${label}/${lang}] scouting panel: every text >= 4.5:1 (WCAG AA)`, low.length === 0, low.join(" | "));
    const tap = await page.$eval("#season-next-scout summary", (s) => Math.round(s.getBoundingClientRect().height));
    check(`[${label}/${lang}] scouting toggle is a usable tap target (>= 24px tall)`, tap >= 24, `${tap}px`);
  }
  await page.click("#btn-season-sim-one");
  await page.waitForSelector("#screen-result.active", { timeout: 15000 });
  const review = await lines(page, "[data-testid='result-adaptive-review'] li");
  if (shots) {
    await settled(page);
    await page.locator("[data-testid='result-adaptive-review']").screenshot({ path: `${OUT}/${label}-${lang}-review.png` });
    const stuckInReview = await escapes(page);
    check(`[${label}/${lang}] result screen: nothing past the viewport (the box score may scroll inside its card)`, stuckInReview.length === 0, stuckInReview.join(" | "));
  }
  await page.click("#btn-result-continue");
  await page.waitForSelector("#screen-season.active #season-hub-panel:not([hidden])", { timeout: 15000 });
  return { titles, scout, review };
}

/**
 * One game you coach yourself: Coach It Live -> Tip off, autopilots left off, fastest speed. A hands-on game pauses at every quarter break (and on an
 * injury, which needs a real substitution), so the loop drives a fake clock and presses Resume Game. An unchanged game clock for 12 loops in a row
 * means it is stuck, not slow: report it instead of looping. Call it LAST in a scenario: timers made after the install do not run in real time.
 */
async function playManual(page, { label, lang }) {
  await page.click("#btn-season-play");
  await page.waitForSelector("#screen-setup.active", { timeout: 15000 });
  await page.clock.install({ time: Date.now() });
  await page.click("#btn-setup-confirm");
  await page.waitForSelector("#screen-game.active", { timeout: 15000 });
  await page.click("#btn-speed");
  await page.click("#btn-speed"); // x1 -> x2 -> x3, "Fastest"
  let resumed = 0;
  let unchanged = 0;
  let lastClock = "";
  for (let loop = 0; loop < 400 && unchanged < 12; loop++) {
    await page.clock.runFor(4000);
    if (await page.evaluate(() => document.querySelector(".screen.active")?.id === "screen-result")) break;
    const resume = page.getByRole("button", { name: RESUME }).first();
    if (await resume.isVisible().catch(() => false)) { resumed += 1; await resume.click(); }
    const clock = await page.evaluate(() => document.body.innerText.match(/Q\d\s+\d+:\d+/)?.[0] ?? "");
    unchanged = clock && clock === lastClock ? unchanged + 1 : 0;
    lastClock = clock;
  }
  const reached = await page.evaluate(() => document.querySelector(".screen.active")?.id === "screen-result");
  const review = reached ? await lines(page, "[data-testid='result-adaptive-review'] li") : [];
  if (reached) {
    await page.waitForTimeout(300);
    await page.locator("[data-testid='result-adaptive-review']").screenshot({ path: `${OUT}/${label}-${lang}-review-manual.png` });
  }
  return { reached, resumed, review, stuckAt: reached ? "" : lastClock };
}

// Every language x viewport with a mid-pack five, plus two star-five runs (one per language and per viewport) to see the Cross-match section.
const SCENARIOS = [
  ...["zh", "en"].flatMap((lang) => VIEWPORTS.map(([vp, viewport]) => ({ lang, label: vp, viewport, roster: "midpack" }))),
  { lang: "zh", label: "desktop-stars", viewport: VIEWPORTS[0][1], roster: "stars" },
  { lang: "en", label: "phone-stars", viewport: VIEWPORTS[1][1], roster: "stars" },
];
const seen = Object.fromEntries(SECTIONS.map((s) => [s, 0]));
let totalGames = 0;
let starGames = 0;
let starCross = 0;
const browser = await chromium.launch({ executablePath: EXE });
for (const { lang, label, viewport, roster } of SCENARIOS) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openFreshHome(page, BASE, lang);
  await seedCollection(page, roster, "QA Adaptive");
  await tapMyTeamInsidePoolWindow(page, `${label}/${lang}`);
  await startSeason(page);
  const reviewFaults = [];
  const scoutFaults = [];
  let reviewed = 0;
  for (let g = 0; g < GAMES; g++) {
    const game = await playOne(page, { label, lang, shots: g === 0 });
    totalGames += 1;
    for (const s of SECTIONS) if (game.titles.includes(TITLES[lang][s])) seen[s] += 1;
    if (roster === "stars") { starGames += 1; if (game.titles.includes(TITLES[lang].cross)) starCross += 1; }
    scoutFaults.push(...game.scout.flatMap((l) => faults(l, lang).map((f) => `${f}: ${l.slice(0, 90)}`)));
    reviewFaults.push(...game.review.flatMap((l) => faults(l, lang).map((f) => `${f}: ${l.slice(0, 90)}`)));
    const wellFormed = game.review.length >= 4 && new Set(game.review).size === game.review.length && /next[ -]game|下一场/i.test(game.review.join(" "));
    if (wellFormed) reviewed += 1;
  }
  check(`[${label}/${lang}] every game ends with a well-formed coach review (>= 4 distinct lines, a next-game line)`, reviewed === GAMES, `${reviewed}/${GAMES}`);
  check(`[${label}/${lang}] wording: scouting panel`, scoutFaults.length === 0, scoutFaults.slice(0, 3).join(" | "));
  check(`[${label}/${lang}] wording: coach review`, reviewFaults.length === 0, reviewFaults.slice(0, 3).join(" | "));
  const manual = await playManual(page, { label, lang });
  check(`[${label}/${lang}] hands-on game (Coach It Live, autopilots off) plays through to the result screen`, manual.reached && manual.resumed >= 3, manual.reached ? `${manual.resumed} quarter breaks resumed` : `stuck at "${manual.stuckAt}" after ${manual.resumed} resumes`);
  check(`[${label}/${lang}] hands-on review says your side was coached manually and never claims coach-managed channels`, MANUAL[lang].says.test(manual.review[0] ?? "") && !manual.review.some((l) => MANUAL[lang].never.test(l)), (manual.review[0] ?? "no review on screen").slice(0, 100));
  const manualFaults = manual.review.flatMap((l) => faults(l, lang).map((f) => `${f}: ${l.slice(0, 90)}`));
  check(`[${label}/${lang}] wording: hands-on review`, manualFaults.length === 0, manualFaults.slice(0, 3).join(" | "));
  check(`[${label}/${lang}] no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await page.close();
}
await browser.close();

const need = Math.ceil(totalGames * 0.75);
for (const s of ["opening", "coverage", "style"]) check(`pregame "${TITLES.en[s]}" is read for the CPU opponent in >= 75% of games`, seen[s] >= need, `${seen[s]}/${totalGames}`);
check(`pregame "${TITLES.en.usage}" shows up at least once (it needs a >= 3% shift)`, seen.usage >= 1, `${seen.usage}/${totalGames}`);
check(`pregame "${TITLES.en.cross}" shows up for a star five in >= 1 game (a mid-pack five rarely earns one)`, starCross >= 1, `${starCross}/${starGames}`);
console.log(`INFO sections seen over ${totalGames} games: ${SECTIONS.map((s) => `${s} ${seen[s]}`).join(", ")}`);
console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
process.exit(failed ? 1 : 0);
