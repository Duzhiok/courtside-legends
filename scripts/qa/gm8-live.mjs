// GM8 (reputation + its first effect) in a real browser, on a REAL managed career with the contract rule.
//  - control: after 24 real games nothing is earned, so there is no reputation block and no card says "name for keeping its word";
//  - then ONE INJECTED fact (stated, never hidden): the saved book gets 5 kept / 1 broken promises and three past seasons (finals, playoffs, champion),
//    exactly what months of play would have written. After a reload the panel must show both reputations with their evidence numbers,
//    and EXACTLY the cards contractBoard() tags `reputed` (men with no history who stay) carry the discount phrase, no others;
//  - layout: reputation names whole (computed nowrap, one line box), no overflow, AA contrast on the block; a reload keeps it.
// Usage: node scripts/qa/gm8-live.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, overflowers, shoot, SEASON_HUB_BASE, textContrast } from "./lib/page.mjs";
import { createContractsCareer, resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/gm8-live";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const PHRASE = LANG === "zh" ? /言出必行的名声/ : /name for keeping its word/;
const confirmDialog = (page) => page.evaluate(() => document.querySelector("dialog[open] [data-confirm-ok], dialog[open] .btn.primary")?.click());
const simWeek = async (page) => {
  await page.evaluate(() => document.querySelector("#btn-season-sim-week")?.click());
  await page.waitForTimeout(500);
  await confirmDialog(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => { if (document.querySelector("#screen-result")?.classList.contains("active")) document.querySelector("#btn-result-continue")?.click(); });
};
const openDevelopment = async (page) => {
  await page.click('[data-season-tab="development"]');
  await page.waitForSelector("#season-development [data-contracts]", { timeout: 20000 });
};

/** Runs IN the page: write what the play would have written (stated in the header), and report what the real board says. */
async function injectEarned() {
  const sr = await import("/js/data/saveRoot.js");
  const root = sr.readRootSave(localStorage);
  const career = root.leagueCareer;
  const year = career.season.year;
  career.management = {
    ...career.management,
    lockerRoom: { ...(career.management?.lockerRoom || {}), kept: 5, broken: 1 },
    seasonHistory: [["finals", 58], ["playoffs", 49], ["champion", 63]].map(([finish, w], i) => ({ year: year - 3 + i, teamId: career.season.userTeamId, record: { w, l: 82 - w }, finish })),
  };
  sr.writeRootSave(root, localStorage);
}

/** Runs IN the page: which men does the real board tag, read off the saved career. */
async function boardTags() {
  const sr = await import("/js/data/saveRoot.js");
  const cc = await import("/js/modes/careerContracts.js");
  const lr = await import("/js/modes/careerLockerRoom.js");
  const career = sr.readRootSave(localStorage).leagueCareer;
  const board = cc.contractBoard(career);
  return {
    expiring: board.expiring.map((row) => ({ bref: row.bref, stays: row.stance.stays, tags: row.stance.tags })),
    reputation: lr.lockerBoard(career).reputation.map((r) => r.id),
  };
}

const browser = await chromium.launch({ executablePath: EXE });
// A timeout must not leave headless browsers behind (they slow every later run): close the browser whatever happens.
process.on("uncaughtException", async (error) => { console.error(error); await browser.close().catch(() => {}); process.exit(1); });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const page = await browser.newPage({ viewport });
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
  for (let i = 0; i < 6; i += 1) await simWeek(page); // 24 real games
  await openDevelopment(page);

  // --- control ----------------------------------------------------------------------------------------------------------------------------------
  const before = await page.evaluate(boardTags);
  check("control: nothing is earned yet, so the real board has no reputation", before.reputation.length === 0, before.reputation.join());
  check("control: no reputation block on the page", !(await page.$("#season-development .team-reputation")));
  check("control: no card mentions the club's name for keeping its word", !PHRASE.test(await page.$eval("#season-development [data-contracts]", (el) => el.textContent)));

  // --- earned -----------------------------------------------------------------------------------------------------------------------------------
  await page.evaluate(injectEarned);
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openDevelopment(page);
  const real = await page.evaluate(boardTags);
  check("the real board now reads champion and keepsWord off the saved book", real.reputation.join() === "champion,keepsWord", real.reputation.join());
  const ids = await page.$$eval("#season-development [data-team-reputation]", (els) => els.map((el) => el.dataset.teamReputation));
  check("the panel shows exactly those two reputations", ids.join() === "champion,keepsWord", ids.join());
  const block = await page.$eval("#season-development .team-reputation", (el) => el.textContent.replace(/\s+/g, " ").trim());
  check("each reputation shows its real evidence numbers (no NaN/undefined)", !/NaN|undefined|\[object/.test(block) && (LANG === "zh" ? /夺冠 1 次/.test(block) && /守约 5 · 违约 1/.test(block) : /1 title/.test(block) && /kept 5 · broken 1/.test(block)), block);
  if (LANG === "en") check("the English block has no Chinese", !/[\u3400-\u9fff]/.test(block));
  check("reputation names are whole: computed nowrap, one line box each", await page.$$eval("#season-development .team-reputation .nowrap", (els) => els.length === 2 && els.every((el) => getComputedStyle(el).whiteSpace === "nowrap" && el.getClientRects().length === 1)));

  const phraseCards = await page.$$eval("#season-development [data-contract-card]", (els, source) => els.filter((el) => new RegExp(source).test(el.textContent)).map((el) => el.dataset.contractCard), PHRASE.source);
  const tagged = real.expiring.filter((row) => row.stays && row.tags.includes("reputed")).map((row) => row.bref);
  check("exactly the men the real board tags `reputed` carry the phrase on their card", JSON.stringify([...phraseCards].sort()) === JSON.stringify([...tagged].sort()), `cards ${phraseCards.length}, board ${tagged.length}`);
  check("at least one man is named (a real career, not a vacuous comparison)", tagged.length >= 1, `${real.expiring.length} expiring`);
  check("a man who will not stay is never tagged", real.expiring.every((row) => row.stays || !row.tags.includes("reputed")));

  // --- layout -----------------------------------------------------------------------------------------------------------------------------------
  check("no sideways overflow on the page", await noOverflow(page));
  const wide = await overflowers(page);
  check("no element spills out of the development panel", wide.length === 0, JSON.stringify(wide.slice(0, 2)));
  const contrast = await textContrast(page, "#season-development .team-reputation", { under: SEASON_HUB_BASE });
  check("AA contrast on the reputation block", !contrast || contrast.length === 0, JSON.stringify(contrast)?.slice(0, 160));
  await shoot(page, `${OUT}/${name}-${LANG}-live.png`);

  // --- survives a reload ------------------------------------------------------------------------------------------------------------------------
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await openDevelopment(page);
  check("after another reload the reputations are still there", (await page.$$("#season-development [data-team-reputation]")).length === 2);
  check("no page errors or alerts", errors.length === 0, errors.slice(0, 2).join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
