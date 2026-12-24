// B278 (GM4-S1) in a real browser. A real 1995 managed career is created WITH the contract rule (the same call the wizard makes when ?exp=contracts is on) and played for real weeks.
//  - control: a career created without the rule shows no contracts panel at all;
//  - the panel is "too early" before 20 games, then lists exactly the men whose deal ends this season (cross-checked against the saved cards), each with a state in words;
//  - text is real (no NaN/undefined/raw ids), AA contrast, no overflow on a phone, labelled numbers never break across lines;
//  - a reload keeps every deal;
//  - desktop only, on the REAL league: the season is played out and the whole offseason (draft, development, deals) is run; the invariants are checked on all 29 clubs.
// One INJECTED fact (stated, never hidden): the best man is made a 33-year-old title chaser whose deal ends this season, and the club's record is cut to 8 wins, so the
// walk-out path is exercised for real (a seeded 1995 club has only ~1 man up and he usually stays).
// Usage: node scripts/qa/gm4-contracts.mjs [outDir] [baseUrl] [zh|en]
// baseUrl: a port that serves THIS worktree (python3 scripts/serve_nocache.py <port>).
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, overflowers, SEASON_HUB_BASE, shoot, textContrast } from "./lib/page.mjs";
import { resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/gm4-contracts";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const panel = "#season-development [data-contracts]";
const confirmDialog = (page) => page.evaluate(() => document.querySelector("dialog[open] [data-confirm-ok], dialog[open] .btn.primary")?.click());
const simWeek = async (page) => {
  await page.evaluate(() => document.querySelector("#btn-season-sim-week")?.click());
  await page.waitForTimeout(500);
  await confirmDialog(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => { if (document.querySelector("#screen-result")?.classList.contains("active")) document.querySelector("#btn-result-continue")?.click(); });
};
const open = async (page, selector = "[data-locker-room]") => {
  await page.click('[data-season-tab="development"]');
  await page.waitForSelector(`#season-development ${selector}`, { timeout: 20000 });
};
const textOf = (page, sel) => page.$eval(sel, (el) => el.textContent.replace(/\s+/g, " ").trim());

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

/** Runs IN the page: play the season out on the real engine, run the whole offseason, report invariants. */
async function playOffseason(manBref) {
  const sr = await import("/js/data/saveRoot.js");
  const eng = await import("/js/engine/season.js");
  const lc = await import("/js/modes/leagueCareer.js");
  const ct = await import("/js/engine/contractTerms.js");
  const root = sr.readRootSave(localStorage);
  let career = root.leagueCareer;
  const season = career.season;
  for (let i = 0; i < 400 && season.phase === "regular"; i += 1) { if (!eng.simUserNextGame(season)) break; }
  eng.simAllPlayoffs(season);
  career.phase = "season_complete";
  const year = season.year;
  const userId = season.userTeamId;
  const finalRecord = season.standings[userId];
  const mine = (c) => c.season.teams[userId].players;
  const upBefore = mine(career).filter((p) => ct.isExpiring(p, year)).map((p) => ({ bref: p.bref, name: p.name }));
  const cpuUpBefore = Object.entries(season.teams).filter(([id]) => id !== userId).flatMap(([, t]) => t.players).filter((p) => ct.isExpiring(p, year)).length;
  career = lc.prepareCareerOffseason(career);
  for (let i = 0; i < 80 && career.management.draft.status === "in_progress"; i += 1) {
    const roster = mine(career);
    career = lc.makeCareerDraftPick(career, career.management.draft.prospects[0].prospectId, roster.length >= 15 ? { waivePlayerId: roster[0].id } : {});
  }
  const after = lc.completeCareerOffseason(career).career;
  const notes = after.management.contracts?.notes || [];
  const ns = after.season;
  const allMen = Object.values(ns.teams).flatMap((t) => t.players);
  const rosterSizes = Object.values(ns.teams).map((t) => t.players.length);
  return {
    year, nextYear: ns.year, upBefore, cpuUpBefore, notes,
    userRoster: mine(after).length,
    minRoster: Math.min(...rosterSizes),
    leaversInPool: notes.filter((n) => n.outcome === "left").every((n) => ns.freeAgents.some((f) => f.bref === n.bref && !f.contract)),
    leaversOffRoster: notes.filter((n) => n.outcome === "left").every((n) => !mine(after).some((p) => p.bref === n.bref)),
    resignedHaveDeal: notes.filter((n) => n.outcome === "resigned").every((n) => { const p = mine(after).find((x) => x.bref === n.bref); return p && p.contract?.yearsRemaining === n.years && p.contract.signedYear === year && p.salary === n.salary; }),
    everyoneHasADeal: allMen.every((p) => p.contract && p.contract.yearsRemaining >= 0),
    nobodyAtZero: allMen.filter((p) => p.contract.yearsRemaining < 1).length,
    noteNames: notes.length,
    everyUpManNoted: upBefore.every((u) => notes.some((n) => n.bref === u.bref)),
    ruleKept: ns.contractRule,
    finalRecord: { w: finalRecord.w, l: finalRecord.l },
    freeAgents: ns.freeAgents.filter((f) => !f.contract).map((f) => f.bref),
    mineAfter: mine(after).map((p) => p.bref),
  };
}


/** Runs IN the page: the one injected fact. Returns who, and whether his own character already read title-minded. */
async function injectWalkout() {
  const sr = await import("/js/data/saveRoot.js");
  const pl = await import("/js/data/players.js");
  const needs = await import("/js/engine/playerNeeds.js");
  const root = sr.readRootSave(localStorage);
  const s = root.leagueCareer.season;
  const best = [...s.teams[s.userTeamId].players].sort((a, b) => pl.overall(b) - pl.overall(a) || String(a.bref).localeCompare(String(b.bref)))[0];
  best.age = 33;
  best.intangibles = { ...(best.intangibles || {}), winningImpact: 100, leadership: 20, composure: 20, shotCreation: 20 };
  best.personality = { ...(best.personality || {}), team: 10, ego: 30, fiery: 30, calm: 50 };
  best.contract = { kind: "standard", signedYear: s.year - 2, salary: best.salary, years: 2, yearsRemaining: 1 };
  const row = s.standings[s.userTeamId];
  const games = row.w + row.l;
  row.w = 8;
  row.l = games - 8;
  sr.writeRootSave(root, localStorage);
  return { bref: best.bref, name: best.name, games, titleMinded: needs.playerNeeds(best, { overall: pl.overall(best) }).focus.includes("championship") };
}

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => { errors.push(`alert: ${d.message()}`); d.accept(); });
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  const fresh = async () => {
    await page.evaluate((lang) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("courtside.lang", lang); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, LANG);
    await page.reload({ waitUntil: "domcontentloaded" });
    await homeActive(page);
  };

  // --- control: no rule, no panel ---------------------------------------------------------------------------------------------------------------
  await fresh();
  await page.evaluate(createCareer, { contracts: false });
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page);
  check("control: a career created without the rule has no contracts panel at all", !(await page.$(panel)));
  check("control: its players carry no contract stamp", await page.evaluate(async () => {
    const sr = await import("/js/data/saveRoot.js");
    const s = sr.readRootSave(localStorage).leagueCareer.season;
    return s.contractRule === undefined && Object.values(s.teams).every((t) => t.players.every((p) => !p.contract));
  }));

  // --- the rule on ------------------------------------------------------------------------------------------------------------------------------
  await fresh();
  await page.evaluate(createCareer, { contracts: true });
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page, "[data-contracts]");
  const young = await textOf(page, panel);
  check("before 20 games the panel says it is too early", LANG === "zh" ? /赛季刚开始（至少打满 20 场/.test(young) : /The season is young \(attitudes only read after 20 games\)/.test(young), young.slice(0, 120));

  for (let i = 0; i < 6; i += 1) await simWeek(page); // 24 real games
  await open(page, "[data-contracts]");
  const saved = await page.evaluate(async () => {
    const sr = await import("/js/data/saveRoot.js");
    const ct = await import("/js/engine/contractTerms.js");
    const s = sr.readRootSave(localStorage).leagueCareer.season;
    return { games: Object.values(s.standings[s.userTeamId]).length && s.standings[s.userTeamId].w + s.standings[s.userTeamId].l, up: s.teams[s.userTeamId].players.filter((p) => ct.isExpiring(p, s.year)).map((p) => p.bref).sort(), size: s.teams[s.userTeamId].players.length };
  });
  const cards = await page.$$eval(`${panel} [data-contract-card]`, (els) => els.map((el) => [el.dataset.contractCard, el.dataset.contractState]));
  check("after 24 real games the panel no longer says too early", !/赛季刚开始|The season is young/.test(await textOf(page, panel)), `games ${saved.games}`);
  check("the cards are exactly the men whose deal ends this season (cross-checked against the saved cards)", JSON.stringify(cards.map(([b]) => b).sort()) === JSON.stringify(saved.up), `${cards.length} cards, saved ${saved.up.length}`);
  check("every card has one of the known states", cards.every(([, s]) => ["stays", "costly", "cheap", "reluctant", "leaves"].includes(s)), JSON.stringify(cards.map(([, s]) => s)));
  const body = await textOf(page, panel);
  check("no NaN / undefined / raw ids / object dumps", !/NaN|undefined|\[object|roleAmbition|championship"/.test(body), body.slice(0, 120));
  if (LANG === "en") check("the English panel has no Chinese", !/[\u3400-\u9fff]/.test(body));
  check("each card states a price for men who stay, none for men who leave", await page.$$eval(`${panel} [data-contract-card]`, (els) => els.every((el) => {
    const stays = el.dataset.contractState !== "leaves";
    return stays === /¤\d+ (×|for) \d+/.test(el.textContent);
  })));
  check("the explanation is folded by default and its summary is a 44px touch target", await page.$eval(`${panel} details.contracts-how`, (el) => !el.open && el.querySelector("summary").getBoundingClientRect().height >= 43.5));
  await page.click(`${panel} details.contracts-how summary`);
  check("opening it shows the full explanation", await page.$eval(`${panel} details.contracts-how`, (el) => el.open && el.querySelector("p").getClientRects().length > 0 && el.querySelector("p").getBoundingClientRect().height > 20));
  const low = await textContrast(page, panel, { under: SEASON_HUB_BASE });
  check("every piece of text in the panel (explanation open) is at least 4.5:1 against what is really behind it", low.length === 0, low.join(" | "));
  check("labelled figures (record, minutes, price) never break across lines", await page.$$eval(`${panel} .nowrap`, (els) => els.every((el) => new Set([...el.getClientRects()].map((r) => Math.round(r.top))).size === 1)));
  check("the page does not overflow sideways", await noOverflow(page), (await overflowers(page)).join(" | "));
  await shoot(page, `${OUT}/${name}-${LANG}-panel.png`);

  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page, "[data-contracts]");
  const again = await page.$$eval(`${panel} [data-contract-card]`, (els) => els.map((el) => el.dataset.contractCard).sort());
  check("a reload keeps every deal: the same men are up", JSON.stringify(again) === JSON.stringify(saved.up));

  // --- one injected fact: a title chaser on a club that is 8-22 ------------------------------------------------------------------------------
  const man = await page.evaluate(injectWalkout);
  check("the injected man reads title-minded from his own (injected) card", man.titleMinded, `${man.name}, ${man.games} games`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page, "[data-contracts]");
  const walk = `${panel} [data-contract-card="${man.bref}"]`;
  check("his card says he will not re-sign", (await page.$(walk)) && (await page.$eval(walk, (el) => el.dataset.contractState)) === "leaves");
  const walkText = (await page.$(walk)) ? await textOf(page, walk) : "";
  check("it gives the real record as the reason and no price", (LANG === "zh" ? /8 胜 22 负.*胜率低于 45%/ : /8-22.*under \.450/).test(walkText) && !/¤\d+ (×|for)/.test(walkText), walkText.slice(0, 200));
  check("it says what you can still do about it", LANG === "zh" ? /你能做的：/.test(walkText) : /What you can do:/.test(walkText));
  const lowWalk = await textContrast(page, panel, { under: SEASON_HUB_BASE });
  check("the warning lines are AA too (orange on white)", lowWalk.length === 0, lowWalk.join(" | "));
  check("no overflow with the long reason text", await noOverflow(page), (await overflowers(page)).join(" | "));
  await shoot(page, `${OUT}/${name}-${LANG}-walkout.png`);

  // --- the whole offseason on the real league (desktop only: no UI in it) ---------------------------------------------------------------------
  if (name === "desktop") {
    const r = await page.evaluate(playOffseason, man.bref);
    console.log(`   ${r.year} -> ${r.nextYear}: ${r.upBefore.length} of mine were up, ${r.cpuUpBefore} on CPU clubs; notes ${JSON.stringify(r.notes.map((n) => [n.name, n.outcome, n.salary, n.years]))}`);
    check("the year advanced and the rule is still on", r.nextYear === r.year + 1 && r.ruleKept === "gm4-s1");
    check("every one of my men who was up has a note (stayed or walked)", r.everyUpManNoted && r.noteNames === r.upBefore.length, `${r.noteNames} notes for ${r.upBefore.length}`);
    check("who walked is a free agent without a deal and is off my roster", r.leaversInPool && r.leaversOffRoster);
    check("who stayed holds exactly the deal the note says (years, price, signed this year)", r.resignedHaveDeal);
    check("nobody in the league sits at 0 years left; everyone has a deal", r.nobodyAtZero === 0 && r.everyoneHasADeal, `at zero: ${r.nobodyAtZero}`);
    const note = r.notes.find((n) => n.bref === man.bref);
    const shouldWalk = r.finalRecord.w / (r.finalRecord.w + r.finalRecord.l) < 0.45;
    check("the injected title chaser is settled by the real record: walks if the club finished under .450, stays if not", !!note && (note.outcome === "left") === shouldWalk, `final ${r.finalRecord.w}-${r.finalRecord.l}, ${note?.outcome}`);
    check("if he walked he is in the free-agent pool and not on my roster; if he stayed the reverse", note.outcome === "left" ? r.freeAgents.includes(man.bref) && !r.mineAfter.includes(man.bref) : r.mineAfter.includes(man.bref) && !r.freeAgents.includes(man.bref));
    check("my roster is not under the minimum", r.userRoster >= 8, `${r.userRoster}`);
  }
  check("no page errors or alerts", errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
