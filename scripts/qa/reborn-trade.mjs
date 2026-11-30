// Browser smoke for B160 C5c: the offseason "seek a trade" card on the real Reborn home. The save is written to the end of an 82-game season with a
// settled contract (as reborn-playoffs.mjs does); clicks, the answer, the reload and the next season's start are real. The team to ask is chosen
// with the same pure rule the page uses (so one run is a yes and another a no, on purpose), not by hoping for a roll.
// Usage: node scripts/qa/reborn-trade.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, lowContrast, noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, startReborn } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-trade";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
const root = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3")).reborn);
const text = (page, sel) => page.$eval(sel, (el) => el.textContent.replace(/\s+/g, " ").trim()).catch(() => "");

async function seedOffseason(page, trust) {
  await page.evaluate(async (t) => {
    const { readRootSave, writeRootSave } = await import("/js/data/saveRoot.js");
    const { leagueSchedule, advanceLeague } = await import("/js/reborn/league.js");
    const rows = (await (await fetch("/js/data/roster.json")).json()).players;
    const root = readRootSave();
    const r = root.reborn;
    const year = r.player.seasonYear ?? r.startYear + 1;
    const me = r.player.teamId;
    const log = [];
    for (const g of leagueSchedule(r.seed, year).games) {
      if (g.homeId !== me && g.awayId !== me) continue;
      log.push({ year, game: log.length + 1, opp: g.homeId === me ? g.awayId : g.homeId, home: g.homeId === me, won: true, ptsFor: 100, ptsAgainst: 90, min: 20, pts: 10, gameId: `game:${r.seed}:${year}:${log.length + 1}` });
    }
    r.player.seasonLog = log;
    r.player.coachTrust = t;
    r.player.contractStatus = t >= 50 ? "resign" : t >= 30 ? "minimum" : "cut"; // the contract is settled: the card is for this stretch
    if (t < 30) r.player.freeAgency = { status: "tryout", sinceYear: year };
    advanceLeague(r, rows, { year, simulate: ({ game }) => ((game.ordinal + game.homeId.charCodeAt(0)) % 2 ? { home: 100, away: 90 } : { home: 90, away: 100 }) });
    writeRootSave(root);
  }, trust);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector('[data-testid="trade"]', { timeout: 20000 });
}

/** The teams the page will offer for an ask, and which of them would say yes / no, by the same pure rule. */
const plan = (page, motive) => page.evaluate(async (motive) => {
  const { readRootSave } = await import("/js/data/saveRoot.js");
  const { requestTrade, tradeCandidates } = await import("/js/reborn/teamchange.js");
  const { nextSeasonCard } = await import("/js/reborn/contract.js");
  const rows = (await (await fetch("/js/data/roster.json")).json()).players;
  const r = readRootSave().reborn;
  const year = r.player.seasonYear;
  const card = nextSeasonCard(r, { year: year + 1, players: rows });
  const teams = tradeCandidates(r, { players: rows, year, card, motive });
  const answers = teams.map((t) => ({ teamId: t.teamId, yes: requestTrade(r, { players: rows, year, card, motive, to: t.teamId }).result.accepted }));
  return { teams: teams.map((t) => t.teamId), yes: answers.find((a) => a.yes)?.teamId || null, no: answers.find((a) => !a.yes)?.teamId || null, from: r.player.teamId, trust: r.player.coachTrust, year };
}, motive);

async function flow(tag, width, height, { outcome, trust, motive = "minutes" }) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "trade-qa", accountId: `qa-trade-${tag}-${outcome}` });
  await seedOffseason(page, trust);
  const p = await plan(page, motive);
  const choice = p[outcome];
  const label = `${tag}/${outcome}/${motive}`;
  if (!choice) { console.log(`SKIP ${label}: none of ${p.teams.join(",")} would say ${outcome} for this hero`); await page.close(); return; }
  const card = await text(page, '[data-testid="trade"]');
  check(`${label}: the card is there with the three asks and no team yet`, (await page.$$("[data-trade-motive]")).length === 3 && (await page.$$("[data-trade-pick]")).length === 0, card.slice(0, 90));
  check(`${label}: it says asking is not a promise, a new team promises no start, one request`, LANG === "en" ? /Asking is not a promise.*does not promise you a start.*One request an offseason/.test(card) : /申请不代表球队一定同意.*不会保证你的首发位置.*只能申请一次/.test(card), card.slice(0, 160));
  await page.click(`[data-trade-motive="${motive}"]`);
  const offered = await page.$$eval("[data-trade-pick]", (els) => els.map((e) => e.dataset.tradePick));
  check(`${label}: three teams are offered, the ones the rule picked`, JSON.stringify(offered) === JSON.stringify(p.teams), offered.join(","));
  check(`${label}: ask waits for a pick, and is a dashed empty button`, await page.$eval("[data-trade-ask]", (el) => el.disabled && getComputedStyle(el).borderStyle === "dashed"));
  await page.click(`[data-trade-pick="${choice}"]`);
  check(`${label}: picking a team enables the ask`, await page.$eval("[data-trade-ask]", (el) => !el.disabled && /ask|提出/i.test(el.textContent)), await text(page, "[data-trade-ask]"));
  const heights = await page.$$eval('[data-testid="trade"] .btn', (els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  check(`${label}: every button is at least 44px tall`, heights.every((h) => h >= 44), heights.join(","));
  check(`${label}: no overflow with the teams open`, await noOverflow(page));
  const low = await lowContrast(page, '[data-testid="trade"]', ["h3", "p", "small", ".btn:not([disabled])"], 4.5);
  check(`${label}: every line of text on the card reads (4.5:1), the chosen team's fact line included`, low.length === 0, low.join(" | "));
  await shoot(page, `${OUT}/${tag}-${outcome}-${motive}-1-picked.png`);
  await page.click("[data-trade-ask]");
  await page.waitForSelector('[data-testid="trade-result"]', { timeout: 10000 });
  const result = await text(page, '[data-testid="trade-result"]');
  const saved = (await root(page)).player;
  check(`${label}: the answer is the one the rule predicted, and it is saved`, saved.tradeRequest?.to === choice && saved.tradeRequest.motive === motive && saved.tradeRequest.accepted === (outcome === "yes"), JSON.stringify(saved.tradeRequest));
  check(`${label}: nothing moves yet (same team, same trust) and nothing is lost`, saved.teamId === p.from && saved.coachTrust === p.trust, `${saved.teamId} ${saved.coachTrust}`);
  check(`${label}: the card says it plainly`, outcome === "yes" ? (LANG === "en" ? /said yes\. You join them when the next season starts.*nobody promises you a start/.test(result) : /同意了。下赛季开始时你会加入他们.*没有人保证你首发/.test(result)) : (LANG === "en" ? /said no\. You stay with .*nothing is lost/.test(result) : /没有同意。你留在 .*什么都没有损失/.test(result)), result);
  check(`${label}: and no second request is offered`, (await page.$$("[data-trade-motive], [data-trade-ask]")).length === 0);
  if (LANG === "en") check(`${label}: no Chinese in the English card`, !CJK.test(result), result);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector('[data-testid="trade-result"]', { timeout: 20000 });
  check(`${label}: after a reload the answer is still there`, (await text(page, '[data-testid="trade-result"]')) === result);
  await page.click("[data-rollover]");
  await page.waitForSelector("[data-play]", { timeout: 20000 });
  const next = (await root(page)).player;
  const header = await text(page, "#reborn-body");
  if (outcome === "yes") {
    check(`${label}: the next season starts on the new team`, next.teamId === choice && next.seasonYear === p.year + 1, `${next.teamId} ${next.seasonYear}`);
    check(`${label}: half of his standing above camp came with him (a hero below camp starts at camp), a fresh contract`, next.coachTrust === (p.trust > 25 ? 25 + Math.round((p.trust - 25) * 0.5) : 25) && next.contractStatus === "camp", `${next.coachTrust} ${next.contractStatus}`);
    check(`${label}: the home shows the new team`, new RegExp(`${choice} · `).test(header), header.slice(0, 120));
    const game = await page.$eval("[data-play]", (el) => el.textContent.replace(/\s+/g, " "));
    check(`${label}: the next game on offer is the new team's`, /VS|vs|对|主|客|Home|Away/i.test(game), game);
  } else {
    check(`${label}: after a no, the next season is on the same team, as it always was`, next.teamId === p.from && next.seasonYear === p.year + 1, `${next.teamId}`);
  }
  check(`${label}: no horizontal overflow`, await noOverflow(page));
  await shoot(page, `${OUT}/${tag}-${outcome}-${motive}-2-next-season.png`);
  check(`${label}: no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}

await flow("desktop", 1440, 900, { outcome: "yes", trust: 40 });
await flow("desktop", 1440, 900, { outcome: "no", trust: 40, motive: "contender" }); // strong teams are choosy: the way to a no
await flow("desktop", 1440, 900, { outcome: "yes", trust: 40, motive: "fit" });
await flow("mobile", 390, 844, { outcome: "yes", trust: 40 });
await flow("mobile", 390, 844, { outcome: "yes", trust: 10 }); // cut: the old dead "tryout" label, now with somewhere to go
await browser.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
