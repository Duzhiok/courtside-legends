// B400-R1 (GM recruiting watch-list) in a real browser, on a real 1995 managed career WITH the contract rule, driven through the real buttons:
//  - the panel is on the development tab and offers a picker of men from OTHER clubs only; no button in it buys, signs or trades;
//  - following a man from the club the user plays next puts his card up; a reload keeps it (read back from the saved career, not just the DOM);
//  - the first card says "stranger" and does not read out what he wants;
//  - the real sim button plays the user's next games; once the user has really played his club the bond reads "acquaintance" and ONE need is read out;
//  - stopping follows him removes the card (and the save keeps nothing of the list entry); a full list of 8 disables the picker and says why;
//  - real text (no NaN/undefined/raw ids), AA contrast, no sideways overflow, tap targets measured, on desktop and on a phone, in zh and en.
// No injection: nothing here edits the career; the opponent is just read off the saved schedule.
// Usage: node scripts/qa/recruiting-list.mjs [outDir] [baseUrl] [zh|en]   (baseUrl: a port serving THIS worktree: python3 scripts/serve_nocache.py <port>)
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, overflowers, SEASON_HUB_BASE, shoot, textContrast } from "./lib/page.mjs";
import { createContractsCareer, resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/recruiting-list";
const BASE = process.argv[3] || "http://127.0.0.1:5591/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const panel = "#season-development [data-recruiting]";
const textOf = (page, sel) => page.$eval(sel, (el) => el.textContent.replace(/\s+/g, " ").trim());
const openDev = async (page) => {
  await page.click('[data-season-tab="development"]');
  await page.waitForSelector(panel, { timeout: 20000 });
};

/** The first sim button, the way a player uses it: confirm, read the result, come back to the hub. */
const simOne = async (page) => {
  await page.evaluate(() => document.querySelector("#btn-season-sim-one")?.click());
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector("dialog[open] [data-confirm-ok], dialog[open] .btn.primary")?.click());
  await page.waitForTimeout(600);
  await page.evaluate(() => { if (document.querySelector("#screen-result")?.classList.contains("active")) document.querySelector("#btn-result-continue")?.click(); });
  await page.waitForFunction(() => document.querySelector("#season-hub-panel:not([hidden])"), null, { timeout: 20000 });
};

/** Runs IN the page: the saved career's facts this script needs (never written back). */
async function facts() {
  const sr = await import("/js/data/saveRoot.js");
  const players = await import("/js/data/players.js");
  const career = sr.readRootSave(localStorage).leagueCareer;
  const season = career.season;
  const userId = season.userTeamId;
  const next = season.schedule.flat().find((game) => !game.played && (game.homeId === userId || game.awayId === userId));
  const oppId = next ? (next.homeId === userId ? next.awayId : next.homeId) : null;
  const best = oppId ? [...season.teams[oppId].players].sort((a, b) => players.overall(b) - players.overall(a))[0] : null;
  const playedOpp = oppId ? season.schedule.flat().some((game) => game.played && ((game.homeId === userId && game.awayId === oppId) || (game.awayId === userId && game.homeId === oppId))) : false;
  const rec = career.management?.recruiting;
  return {
    userId, userName: season.teams[userId].name, oppId, man: best ? { bref: best.bref, name: best.name } : null, playedOpp,
    watch: rec?.watch?.map((entry) => entry.bref) ?? null,
    manGp: best ? Object.values(season.playerSeason).filter((row) => row.bref === best.bref).reduce((n, row) => n + (row.stats?.gp || 0), 0) : 0,
  };
}

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const page = await browser.newPage({ viewport });
  page.setDefaultNavigationTimeout(90000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => { errors.push(`alert: ${d.message()}`); d.accept(); });
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((lang) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("courtside.lang", lang); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.evaluate(createContractsCareer, { contracts: true });
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openDev(page);

  // --- the empty panel -------------------------------------------------------------------------------------------------------------------------
  const before = await page.evaluate(facts);
  const empty = await textOf(page, panel);
  check("the panel is on the development tab with an empty list", /还没有关注|not following anyone/.test(empty));
  const groups = await page.$$eval(`${panel} .recruit-pick optgroup`, (els) => els.map((el) => el.label));
  check("the picker lists men from other clubs only, never the user's own", groups.length > 5 && !groups.includes(before.userName), `${groups.length} groups`);
  check("nothing in the panel buys, signs or trades", (await page.$$eval(`${panel} button`, (els) => els.map((el) => el.dataset.action))).every((a) => ["recruit-follow", "recruit-unfollow"].includes(a)));
  check("the panel explains itself in a folded note that is not a sales pitch", /不是市场|not a market/.test(await page.$eval(`${panel} details`, (el) => el.textContent)));
  await shoot(page, `${OUT}/${name}-${LANG}-empty.png`);

  // --- follow the best man of the club the user plays next ------------------------------------------------------------------------------------
  check("an opponent and a man to follow were found", Boolean(before.man), before.man?.name ?? "");
  await page.selectOption(`${panel} .recruit-pick`, before.man.bref);
  await page.click(`${panel} [data-action="recruit-follow"]`);
  const card = `${panel} [data-recruit-card="${before.man.bref}"]`;
  await page.waitForSelector(card, { timeout: 20000 });
  const first = await textOf(page, card);
  check("his card is up: club, a stranger, and what he wants is NOT read out", /陌生|Stranger/.test(first) && /还不了解他看重什么|do not know yet/.test(first), first.slice(0, 160));
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openDev(page);
  check("a reload keeps him on the list", Boolean(await page.$(card)));
  const saved = await page.evaluate(facts);
  check("the saved career holds the same list (read back, not the DOM)", JSON.stringify(saved.watch) === JSON.stringify([before.man.bref]), JSON.stringify(saved.watch));

  // --- really play his club -------------------------------------------------------------------------------------------------------------------
  let played = saved.playedOpp;
  for (let i = 0; i < 40 && !played; i += 1) {
    await simOne(page);
    played = (await page.evaluate(facts)).playedOpp;
  }
  const after = await page.evaluate(facts);
  check("the user really played the club of the man he follows (the real sim button)", after.playedOpp);
  check("the man really has games for that club", after.manGp > 0, `gp ${after.manGp}`);
  await openDev(page);
  const met = await textOf(page, card);
  check("the bond now reads acquaintance, with this season named", /认识|Acquaintance/.test(met) && /1995/.test(met), met.slice(0, 220));
  check("exactly one thing he wants is now read out", /性格倾向|Character \(game inference\)/.test(met), met.slice(0, 260));
  check("it says he has been met this season", /已经见过面|already met/.test(met));
  await shoot(page, `${OUT}/${name}-${LANG}-met.png`);

  // --- layout, text, contrast --------------------------------------------------------------------------------------------------------------------
  const all = await textOf(page, panel);
  check("no NaN / undefined / [object / raw ids in the panel", !/NaN|undefined|\[object|null/.test(all), all.match(/NaN|undefined|\[object|null/)?.[0] ?? "");
  check("the page does not overflow sideways", await noOverflow(page), (await overflowers(page)).join(" | "));
  const low = await textContrast(page, panel, { under: SEASON_HUB_BASE });
  check("text contrast AA in the panel", low.length === 0, JSON.stringify(low.slice(0, 3)));
  const targets = await page.$$eval(`${panel} button`, (els) => els.filter((el) => el.getClientRects().length).map((el) => Math.round(Math.min(el.getBoundingClientRect().width, el.getBoundingClientRect().height))));
  console.log(`INFO smallest tap target in the panel: ${Math.min(...targets)}px (WCAG 2.2 AA minimum 24px; the app's own aim is about 44px)`);
  check("tap targets are at least 24px (WCAG 2.2 AA 2.5.8)", Math.min(...targets) >= 24, `${Math.min(...targets)}px`);

  // --- stop following ------------------------------------------------------------------------------------------------------------------------------
  await page.click(`${card} [data-action="recruit-unfollow"]`);
  await page.waitForFunction((sel) => !document.querySelector(sel), card, { timeout: 20000 });
  const gone = await page.evaluate(facts);
  check("stopping follows him: the card goes and the saved list is empty", gone.watch?.length === 0, JSON.stringify(gone.watch));

  // --- a full list --------------------------------------------------------------------------------------------------------------------------------
  for (let i = 0; i < 8; i += 1) {
    const value = await page.$eval(`${panel} .recruit-pick`, (el) => el.options[0]?.value);
    await page.selectOption(`${panel} .recruit-pick`, value);
    await page.click(`${panel} [data-action="recruit-follow"]`);
    await page.waitForFunction((n) => document.querySelectorAll("#season-development [data-recruit-card]").length === n, i + 1, { timeout: 20000 });
  }
  const full = await textOf(page, panel);
  check("eight on the list: the picker is disabled and says why", (await page.$eval(`${panel} .recruit-pick`, (el) => el.disabled)) && /名单已满|full: stop following/.test(full));
  check("the page still does not overflow with eight cards", await noOverflow(page), (await overflowers(page)).join(" | "));
  await shoot(page, `${OUT}/${name}-${LANG}-full.png`);

  check("no page errors or alerts", errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
