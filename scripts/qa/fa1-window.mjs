// B400 (GM free-agent window, FA1) in a real browser. A real 1995 managed career WITH the contract rule is played out on the real engine, the whole offseason
// (draft, development, contracts) is run, and then everything the user sees is driven through the real buttons:
//  - the window opens (a panel, a card per man who walked, the clubs that bid and where each man leans, in words), and NOTHING has been played yet;
//  - an offer is made with the real selects, kept across a reload, withdrawn, made again;
//  - the first sim button closes the window: the real results (cross-checked against the saved rosters, pool and payrolls) are shown and kept across a reload;
//  - text is real (no NaN/undefined/raw ids), AA contrast, no overflow on a phone, labelled figures never break across lines;
//  - control: a career without the contract rule has no window at all.
// INJECTED facts (stated, never hidden): the user's payroll is cut to about 1700 after the offseason (a real one is 2500+, over the hard limit of 2300, so no offer of
// his could ever be signed, and the path where the USER wins a man could not be exercised); the best man of each of the two worst CPU clubs is made a 33-year-old title chaser whose deal is up, and those clubs' records are
// cut, so they walk (a real seeded 1995 league has almost no such men); the user's own club is given a winning record so the contender case is exercised.
// Usage: node scripts/qa/fa1-window.mjs [outDir] [baseUrl] [zh|en]   (baseUrl: a port that serves THIS worktree: python3 scripts/serve_nocache.py <port>)
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, overflowers, SEASON_HUB_BASE, shoot, textContrast } from "./lib/page.mjs";
import { resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/fa1-window";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const panel = "#season-development [data-free-agency]";
const textOf = (page, sel) => page.$eval(sel, (el) => el.textContent.replace(/\s+/g, " ").trim());
const open = async (page, selector) => {
  await page.click('[data-season-tab="development"]');
  await page.waitForSelector(`#season-development ${selector}`, { timeout: 20000 });
};
const confirmDialog = (page) => page.evaluate(() => document.querySelector("dialog[open] [data-confirm-ok], dialog[open] .btn.primary")?.click());

/** Runs IN the page: a real 1995 managed career, with or without the contract rule, saved. */
async function createCareer({ contracts }) {
  const ttc = await import("/js/modes/timeTravelCareer.js");
  const sr = await import("/js/data/saveRoot.js");
  const players = await import("/js/data/players.js");
  await players.playersReady();
  const prologue = ttc.createTimeTravelPrologue({ year: 1995, philosophy: "analytics", seed: 7 });
  const root = ttc.resolveFutureKnowledgeChoice(ttc.acceptInterviewOffer(prologue, prologue.offers[1].id, { contracts }), "introduce-load-management");
  sr.writeRootSave(root, localStorage);
}

/** Runs IN the page: the season and the whole offseason on the real engine, the injected facts first, the result saved so the hub opens on the window. */
async function summer() {
  const sr = await import("/js/data/saveRoot.js");
  const eng = await import("/js/engine/season.js");
  const lc = await import("/js/modes/leagueCareer.js");
  const pl = await import("/js/data/players.js");
  const root = sr.readRootSave(localStorage);
  let career = root.leagueCareer;
  const season = career.season;
  for (let i = 0; i < 400 && season.phase === "regular"; i += 1) { if (!eng.simUserNextGame(season)) break; }
  eng.simAllPlayoffs(season);
  career.phase = "season_complete";
  const userId = season.userTeamId;
  const games = (id) => season.standings[id].w + season.standings[id].l;
  // injected: the user's club won 55 of 82 (so a contender), the two worst CPU clubs each lose a title chaser
  const mine = season.standings[userId];
  const total = games(userId);
  mine.w = Math.round(total * 0.67);
  mine.l = total - mine.w;
  const worst = Object.keys(season.teams).filter((id) => id !== userId).sort((a, b) => season.standings[a].w - season.standings[b].w);
  const needs = await import("/js/engine/playerNeeds.js");
  const titleChaser = (p) => {
    p.age = 33;
    p.intangibles = { ...(p.intangibles || {}), winningImpact: 100, leadership: 20, composure: 20, shotCreation: 20 };
    p.personality = { ...(p.personality || {}), team: 10, ego: 30, fiery: 30, calm: 50 };
    return needs.standsOutFor(p, "championship"); // the game's own test of "his first need is a title": only such a man walks from a losing club
  };
  const injected = [];
  for (const id of worst) {
    if (injected.length === 2) break;
    const men = [...season.teams[id].players].sort((a, b) => pl.overall(b) - pl.overall(a) || String(a.bref).localeCompare(String(b.bref))).slice(0, 4);
    const best = men.find(titleChaser);
    if (!best) continue;
    best.contract = { kind: "standard", signedYear: season.year - 2, salary: best.salary, years: 2, yearsRemaining: 1 };
    const row = season.standings[id];
    row.w = Math.round(games(id) * 0.2);
    row.l = games(id) - row.w;
    injected.push({ id: best.id, bref: best.bref, name: best.name, from: id });
  }
  if (injected.length < 2) throw new Error(`could only make ${injected.length} title chaser(s) among the ${worst.length} worst clubs`);
  career = lc.prepareCareerOffseason(career);
  for (let i = 0; i < 80 && career.management.draft.status === "in_progress"; i += 1) {
    const roster = career.season.teams[userId].players;
    career = lc.makeCareerDraftPick(career, career.management.draft.prospects[0].prospectId, roster.length >= 15 ? { waivePlayerId: roster[0].id } : {});
  }
  const after = lc.completeCareerOffseason(career).career;
  const ms = await import("/js/engine/seasonMarket.js");
  const mine1 = after.season.teams[userId];
  const scale = 1700 / Math.max(1700, ms.teamPayroll(mine1));
  for (const p of mine1.players) { p.salary = Math.round(p.salary * scale); if (p.contract) p.contract.salary = p.salary; }
  root.leagueCareer = after;
  sr.writeRootSave(root, localStorage);
  const fa = after.management.freeAgency;
  return { year: after.season.year, injected, window: fa ? { status: fa.status, candidates: fa.candidates } : null, userRoster: after.season.teams[userId].players.length };
}

/** Runs IN the page: everything the settled window should have done, read off the saved career. */
async function audit() {
  const sr = await import("/js/data/saveRoot.js");
  const ms = await import("/js/engine/seasonMarket.js");
  const c = sr.readRootSave(localStorage).leagueCareer;
  const s = c.season;
  const fa = c.management.freeAgency;
  const where = (id) => Object.entries(s.teams).find(([, t]) => t.players.some((p) => p.id === id))?.[0] ?? null;
  const gamesPlayed = Object.values(s.standings).reduce((n, r) => n + r.w + r.l, 0);
  return {
    status: fa?.status,
    gamesPlayed,
    userId: s.userTeamId,
    results: (fa?.results || []).map((r) => ({ id: r.id, outcome: r.outcome, teamId: r.teamId, salary: r.salary, years: r.years, at: where(r.id), inPool: s.freeAgents.some((p) => p.id === r.id), paid: (() => { const p = s.teams[r.teamId]?.players.find((x) => x.id === r.id); return p ? [p.salary, p.contract?.salary, p.contract?.yearsRemaining] : null; })() })),
    rosters: Object.fromEntries(Object.entries(s.teams).map(([id, t]) => [id, t.players.length])),
    userPayroll: ms.teamPayroll(s.teams[s.userTeamId]),
    apron: ms.SEASON_APRON,
    maxRoster: ms.SEASON_MAX_ROSTER,
    offers: fa?.offers || {},
  };
}

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const page = await browser.newPage({ viewport });
  page.setDefaultNavigationTimeout(90000); // a loaded Mac (load average 60+) takes more than 30 s to reload a page; only the wait changes, never an assertion
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => { errors.push(`alert: ${d.message()}`); d.accept(); });
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  const fresh = async () => {
    await page.evaluate((lang) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("courtside.lang", lang); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, LANG);
    await page.reload({ waitUntil: "domcontentloaded" });
    await homeActive(page);
  };

  // --- control: no rule, no window ----------------------------------------------------------------------------------------------------------------
  await fresh();
  await page.evaluate(createCareer, { contracts: false });
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await page.click('[data-season-tab="development"]');
  await page.waitForSelector("#season-development .development-plan-panel", { timeout: 20000 });
  check("control: a career without the contract rule has no free-agent window", !(await page.$(panel)));

  // --- the rule on: a real summer, then the window -------------------------------------------------------------------------------------------------
  await fresh();
  await page.evaluate(createCareer, { contracts: true });
  const info = await page.evaluate(summer);
  console.log(`   summer ${info.year - 1}->${info.year}; injected ${info.injected.map((m) => `${m.name} (from ${m.from})`).join(", ")}; window: ${JSON.stringify(info.window?.candidates)}`);
  check("the real offseason opened a window with the men who walked", info.window?.status === "open" && info.window.candidates.length >= 1, `${info.window?.candidates.length} men`);
  // A card's id carries its season ("hillgr01-1995-det" becomes "hillgr01-1996-det" at the new season), so the men are matched by bref.
  const walker = (m) => info.window?.candidates.find((c) => c.id.startsWith(`${m.bref}-`));
  check("both injected CPU stars are in it, each remembering the club he walked out of", info.injected.every((m) => walker(m)?.from === m.from));
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page, "[data-free-agency=\"open\"]");

  const full = await page.evaluate(audit);
  if (full.rosters[full.userId] >= full.maxRoster) {
    check("a full roster is said so in words, with the way out (release someone on the Free Market tab)", /(Free Market tab|自由市场」页)/.test(await textOf(page, panel)));
    await page.click('[data-season-tab="market"]');
    await page.waitForSelector("#season-market .sm-cut", { timeout: 20000 });
    await page.evaluate(() => document.querySelector("#season-market .sm-cut:last-of-type, #season-market .sm-cut")?.click());
    await page.waitForTimeout(500);
    await confirmDialog(page);
    await page.waitForTimeout(500);
    await open(page, "[data-free-agency=\"open\"]");
    check("after releasing one man the roster has room and the 'full' warning is gone", (await page.evaluate(audit)).rosters[full.userId] < full.maxRoster && !/(roster is full|名单已满)/.test(await textOf(page, panel)));
  }
  const before = await page.evaluate(audit);
  check("nothing has been played while the window is open (opening the hub did not advance the league)", before.gamesPlayed === 0, `${before.gamesPlayed} games`);
  const cards = await page.$$eval(`${panel} [data-fa-card]`, (els) => els.map((el) => [el.dataset.faCard, el.dataset.lean]));
  check("one card per man who walked", cards.length === info.window.candidates.length && info.window.candidates.every((c) => cards.some(([id]) => id === c.id)), `${cards.length} cards`);
  check("every card has a leaning in words and a known state", cards.every(([, s]) => ["you", "rival", "close", "none", "blocked"].includes(s)), JSON.stringify(cards.map(([, s]) => s)));
  const body = await textOf(page, panel);
  check("no NaN / undefined / raw ids / object dumps", !/NaN|undefined|\[object|roleAmbition|championship"/.test(body), body.slice(0, 120));
  if (LANG === "en") check("the English panel has no Chinese", !/[\u3400-\u9fff]/.test(body), (body.match(/.{0,30}[\u3400-\u9fff]+.{0,20}/g) || []).slice(0, 3).join(" | "));
  const star = walker(info.injected[0]);
  const injectedCard = `${panel} [data-fa-card="${star.id}"]`;
  check("an injected CPU star's card names the club he left and that club does not bid", await page.$eval(injectedCard, (el, from) => /(just left|刚离开)/.test(el.textContent) && !el.querySelector(`[data-fa-rival="${from}"]`), star.from));
  check("each card lists the rival clubs' offers with a price (¤ × years)", await page.$$eval(`${panel} [data-fa-card]`, (els) => els.every((el) => el.querySelector("[data-fa-rival]") ? /¤\d+/.test(el.querySelector("[data-fa-rival]").textContent) : /(only you|只有你)/.test(el.textContent))));
  check("the 'how they choose' note is folded and its summary is a 44px touch target", await page.$eval(`${panel} details.folded-note`, (el) => !el.open && el.querySelector("summary").getBoundingClientRect().height >= 43));
  await page.click(`${panel} details.folded-note summary`);
  const low = await textContrast(page, panel, { under: SEASON_HUB_BASE });
  check("every piece of text in the panel is at least 4.5:1 against what is really behind it", low.length === 0, low.join(" | "));
  check("labelled figures never break across lines", await page.$$eval(`${panel} .nowrap`, (els) => els.every((el) => new Set([...el.getClientRects()].map((r) => Math.round(r.top))).size === 1)));
  check("the page does not overflow sideways", await noOverflow(page), (await overflowers(page)).join(" | "));
  await shoot(page, `${OUT}/${name}-${LANG}-window.png`);

  // --- make an offer with the real controls ---------------------------------------------------------------------------------------------------------
  const row = `${injectedCard} [data-fa-offer-row]`;
  const maxSalary = await page.$eval(`${row} .fa-salary`, (el) => el.options[el.options.length - 1].value);
  await page.selectOption(`${row} .fa-salary`, maxSalary);
  await page.click(`${row} [data-action="fa-offer"]`);
  await page.waitForSelector(`${injectedCard} [data-action="fa-withdraw"]`, { timeout: 10000 });
  const offerText = await textOf(page, injectedCard);
  check("after Make offer the card says what you offered and a Withdraw button appears", new RegExp(LANG === "zh" ? `你的报价：¤${maxSalary}` : `Your offer: ¤${maxSalary}`).test(offerText), offerText.slice(0, 160));
  check("the offer is saved (selected value is the offered one after the re-render)", await page.$eval(`${row} .fa-salary`, (el, v) => el.value === v, maxSalary));
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page, "[data-free-agency=\"open\"]");
  check("a reload keeps the offer", (await page.evaluate(audit)).offers[star.id]?.salary === Number(maxSalary));
  await page.click(`${injectedCard} [data-action="fa-withdraw"]`);
  await page.waitForFunction((sel) => !document.querySelector(`${sel} [data-action="fa-withdraw"]`), injectedCard, { timeout: 10000 });
  check("withdrawing removes it", Object.keys((await page.evaluate(audit)).offers).length === 0);
  await page.selectOption(`${row} .fa-salary`, maxSalary);
  await page.click(`${row} [data-action="fa-offer"]`);
  await page.waitForSelector(`${injectedCard} [data-action="fa-withdraw"]`, { timeout: 10000 });
  await shoot(page, `${OUT}/${name}-${LANG}-offered.png`);

  // --- the first sim closes the window ---------------------------------------------------------------------------------------------------------------
  await page.evaluate(() => document.querySelector("#btn-season-sim-one")?.click());
  await page.waitForTimeout(600);
  await confirmDialog(page);
  await page.waitForTimeout(600);
  await page.evaluate(() => { if (document.querySelector("#screen-result")?.classList.contains("active")) document.querySelector("#btn-result-continue")?.click(); });
  await page.waitForFunction(() => document.querySelector("#season-hub-panel:not([hidden])"), null, { timeout: 20000 });
  const after = await page.evaluate(audit);
  check("the window closed and its results were written down", after.status === "resolved" && after.results.length === info.window.candidates.length, `${after.results.length} results`);
  check("every man is where his result says: a club has him with the agreed deal, or he is still in the pool", after.results.every((r) => (r.outcome === "unsigned" ? r.at === null && r.inPool : r.at === r.teamId && !r.inPool && r.paid?.[0] === r.salary && r.paid?.[1] === r.salary && r.paid?.[2] === r.years)), JSON.stringify(after.results.map((r) => [r.outcome, r.teamId, r.at])));
  check("a club that won a man by the user's offer is the user's", after.results.every((r) => (r.outcome === "you") === (r.teamId === after.userId && r.outcome !== "unsigned")));
  check("no roster over 15, and the USER's payroll stays under the hard limit (the CPU clubs have no payroll limit in this game)", Math.max(...Object.values(after.rosters)) <= after.maxRoster && after.userPayroll <= after.apron, `${Math.max(...Object.values(after.rosters))} men / user payroll ${after.userPayroll} of ${after.apron}`);
  console.log(`   outcomes: ${after.results.map((r) => `${r.id}:${r.outcome}${r.teamId ? `@${r.teamId}` : ""}`).join(", ")}`);
  await open(page, "[data-free-agency=\"resolved\"]");
  const done = await textOf(page, panel);
  check("the panel now lists what happened to each man", after.results.every((r) => done.length > 0) && (await page.$$eval(`${panel} [data-fa-result]`, (els) => els.length)) === after.results.length, done.slice(0, 160));
  check("the closed panel has no offer controls", !(await page.$(`${panel} [data-action="fa-offer"]`)));
  check("the closed panel text is real", !/NaN|undefined|\[object/.test(done));
  const lowDone = await textContrast(page, panel, { under: SEASON_HUB_BASE });
  check("the closed panel text is at least 4.5:1", lowDone.length === 0, lowDone.join(" | "));
  check("the page does not overflow sideways (closed panel)", await noOverflow(page), (await overflowers(page)).join(" | "));
  await shoot(page, `${OUT}/${name}-${LANG}-results.png`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page, "[data-free-agency=\"resolved\"]");
  check("a reload keeps the results and the signings", JSON.stringify((await page.evaluate(audit)).results) === JSON.stringify(after.results));
  check("no page errors or alerts", errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
