// Browser QA for B183 slice 5's reader: the Player Detail page's "Last five games (Hosted League)" section.
// HONEST SCOPE: a hosted league settles on the real calendar, so no game can be PLAYED in a QA run. The account's hosted rows are SEEDED by calling the
// real recorder (engine/highlights.js recordTeamHighlights) with box lines this script invents; the classifier is real, the games are not.
// What this proves is the reader: section, heading, line grammar, the opponent KEY ("SEA|2008") shown as a readable name in each language, DNP, the five-row cap, empty state, reload.
// Usage: node scripts/qa/hosted-highlights.mjs [outDir] [baseUrl] [zh|en] [desktop|mobile|narrow]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE } from "./lib/reborn.mjs";
import { homeActive, clickProfile } from "./lib/page.mjs";
import { readerChecks } from "./lib/highlightReaders.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/hosted-highlights";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const SIZES = { desktop: [1440, 900], mobile: [390, 844], narrow: [320, 640] };
const SIZE = SIZES[process.argv[5]] ? process.argv[5] : "desktop";
const [W, H] = SIZES[SIZE];
const TAG = `${LANG}-${SIZE}`;
const ROOT = '[data-testid="pd-highlights"]';
mkdirSync(OUT, { recursive: true });

let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} [${TAG}] ${label}${detail ? ` — ${detail}` : ""}`);
};
const { shoot, rowsIn, disagreement, hygiene, rowGrammar } = readerChecks(check);
console.log(`NOTE [${TAG}] hosted rows are SEEDED through the real recorder; no hosted game is played in this run`);

const browser = await chromium.launch({ executablePath: EXE });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.setDefaultTimeout(60000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
page.on("dialog", (d) => d.accept());
await page.addInitScript(([l]) => { localStorage.setItem("cls_guide_first_run_v1", "seen"); localStorage.setItem("courtside.lang", l); }, [LANG]);
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 60000 });

// Six seeded games for the first card (the oldest must fall off), one of them a DNP; the second card has none (the control).
const seeded = await page.evaluate(async (who) => {
  const acc = await import("/js/data/account.js");
  const players = await import("/js/data/players.js");
  const hl = await import("/js/engine/highlights.js");
  await players.playersReady();
  const coaches = await import("/js/data/coaches.js");
  // The collection screen needs a finished account: at least five cards and a head coach (requireAccountReady), else it sends the player to onboarding.
  const owned = players.PLAYERS.filter((p) => players.overall(p) >= 66 && players.overall(p) <= 78).slice(0, 5);
  const [subject, control] = owned;
  const a = acc.createAccount(who);
  a.playerIds = owned.map((p) => p.id);
  a.coachIds = [coaches.COACHES[0].id];
  a.coachId = coaches.COACHES[0].id;
  a.onboardingDone = true;
  const line = (min, pts, reb, ast, stl, blk, tov, fgm, fga, fta) => ({ min, pts, reb, ast, stl, blk, tov, fgm, fga, fta });
  const games = [
    { opp: "SEA|2008", won: true, stats: line(30, 12, 4, 3, 1, 0, 2, 5, 11, 2) }, // the 6th-newest: must be dropped
    { opp: "CHI|1996", won: false, stats: line(34, 31, 5, 2, 1, 0, 2, 12, 20, 8) },
    { opp: "ZZZ|1999", won: true, stats: null }, // DNP: no box line at all
    { opp: "SEA|2008", won: false, stats: line(36, 8, 18, 1, 0, 1, 3, 3, 9, 2) },
    { opp: "CHI|1996", won: true, stats: line(28, 14, 5, 11, 2, 0, 1, 5, 10, 4) },
    { opp: "ZZZ|1999", won: true, stats: line(32, 17, 6, 4, 1, 0, 2, 6, 13, 5) },
  ];
  const squad = [{ ...subject, highlights: undefined }];
  games.forEach((g, i) => hl.recordTeamHighlights(squad, g.stats ? [{ id: subject.id, stats: g.stats }] : [], { gameId: `hosted:${i + 1}:0`, opp: g.opp, won: g.won }));
  a.hosted = { highlights: { [subject.id]: squad[0].highlights } };
  acc.saveAccount(a);
  acc.setActiveAccountId(a.id);
  return { subject: subject.id, control: control.id, games: games.length };
}, `QA hosted ${TAG}`);
await page.reload({ waitUntil: "domcontentloaded" });
await homeActive(page);

const storedRows = (id) => page.evaluate(async (cardId) => (await import("/js/data/account.js")).getAccount()?.hosted?.highlights?.[cardId] || [], id);
const openDetail = async (id) => {
  if (!(await page.$("#screen-collection.active"))) await clickProfile(page, "#btn-open-collection");
  await page.waitForSelector(`[data-player-detail="${id}"]`);
  await page.click(`[data-player-detail="${id}"]`, { position: { x: 12, y: 12 } });
  await page.waitForSelector("#screen-player-detail.active");
  await page.click('[data-pd-tab="card"]');
  await page.waitForSelector(ROOT);
};
const closeDetail = async () => { await page.click("#btn-player-detail-back"); await page.waitForSelector("#screen-collection.active"); };
/** What a player should read for a stored key: "SEA|2008" -> "2008 超音速" / "2008 SuperSonics"; an unknown abbreviation stays itself. */
const label = (key) => {
  const [abbr, season] = key.split("|");
  const names = { SEA: ["超音速", "SuperSonics"], CHI: ["公牛", "Bulls"] }[abbr];
  return `${season} ${names ? names[LANG === "en" ? 1 : 0] : abbr}`;
};

// ---- the seeded card
const stored = await storedRows(seeded.subject);
check("the seeded account kept exactly five rows of six games (the oldest fell off)", stored.length === 5 && !stored.some((r) => r.gameId === "hosted:1:0"), `${stored.length} rows`);
check("the seed includes a DNP among the five, so the check below is not vacuous", stored.some((r) => r.type === "dnp" && r.played === false));
await openDetail(seeded.subject);
const sections = await page.$$eval(ROOT, (els) => els.map((e) => e.dataset.source || "none"));
check("one section, and it is the hosted one", sections.join() === "hosted", sections.join());
const heading = await page.$eval(`${ROOT} h3`, (el) => el.textContent.trim());
check("the heading names the hosted league", heading === (LANG === "en" ? "Last five games (Hosted League)" : "最近五场（托管联赛）"), heading);
const shown = await rowsIn(page, ROOT);
const bad = disagreement(stored, shown);
check("the five lines are exactly the stored rows (count, order, type, played, result, values)", bad === "", bad);
check("the DNP line is shown as a line, not skipped", shown.some((r) => r.type === "dnp" && !r.played));
const wrongOpp = stored.map((r, i) => [r.opp, shown[i]?.line || ""]).filter(([key, line]) => !line.includes(` vs ${label(key)} `) && !line.includes(`对 ${label(key)} `));
check("each line names its opponent readably in this language (key -> name; an unknown abbreviation stays itself)", wrongOpp.length === 0, wrongOpp.slice(0, 2).map(([k, l]) => `${k} in "${l.slice(0, 40)}"`).join(" | "));
check("no raw opponent key (SEA|2008) reaches the screen", !/[A-Z]{2,4}\|\d{4}/.test(await page.$eval(ROOT, (el) => el.textContent)));
rowGrammar("hosted reader", LANG, shown);
await hygiene(page, { label: "hosted reader", root: ROOT, lang: LANG, under: [255, 255, 255] });
await page.locator(ROOT).scrollIntoViewIfNeeded();
await shoot(page, `${OUT}/${TAG}-hosted-reader.png`);
const lineSet = async () => JSON.stringify((await rowsIn(page, ROOT)).map((r) => r.line));
const before = await lineSet();

// ---- the control card: nothing recorded for him, and the sibling's rows never cross
await closeDetail();
await openDetail(seeded.control);
const none = await page.$$eval(ROOT, (els) => els.map((e) => e.dataset.source || "none"));
const emptyText = await page.$eval(ROOT, (el) => el.textContent.replace(/\s+/g, " ").trim());
check("a card with no hosted rows shows one honest empty state and no line (the sibling's rows never cross)", none.join() === "none" && (await rowsIn(page, ROOT)).length === 0 && (LANG === "en" ? /No last-five record yet/ : /还没有最近五场记录/).test(emptyText), `${none.join()} / ${emptyText.slice(0, 50)}`);

// ---- survives a reload
await page.reload({ waitUntil: "domcontentloaded" });
await homeActive(page);
await openDetail(seeded.subject);
check("a reload brings back the same five lines", (await lineSet()) === before);
check("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));

await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
