// B183 AC-QA: the player "last five games" readers in a real browser, with a real account, through the real screens.
// Every delivered reader slice shipped with "no browser on the VM, Mac QA owed"; only the Reborn hero panel had a script. This covers the rest:
//  - My Team: the clubhouse "Roster's last five games" panel, and the player detail page's My Card tab (reached the way a player does: My Cards -> tap a card).
// For each language x viewport (zh/en x desktop 1440 / phone 390 / narrow 320, the smallest width the handoff asks for): seed a collection (with a "twin": a second season's card of one man) -> start a season -> quick-sim
// more games than the five-game cap -> read the SAVED rows, then check that what the player sees is exactly what was saved, and that the panels are usable:
//  - Data: the latest five games per card, DNP rows kept, no row crossing between two cards of one player, an honest empty state for a card that never played,
//    only the My Team section on a card that never played gold / hosted, everything restored after a reload.
//  - Wording: English has no Chinese and no full-width punctuation (opponent names are stored as display names and must be translated when read),
//    facts come before the type's name, no grade, no leaked ids/values.
//  - Usable: an expandable line SHOWS it expands (a <summary> with display:flex loses the native marker), the chevron tells the truth about
//    nested entries, text >= 4.5:1 (WCAG AA), tap target >= 24px (WCAG 2.2 SC 2.5.8), nothing past the viewport.
// Browser automation is not a human playtest: it proves the readers work and read well, not that players want them.
// Usage: node scripts/qa/player-highlights-readers.mjs [outDir] [baseUrl] [gamesPerRun=7] [only]   (only: e.g. "phone/en" runs just that scenario)
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE } from "./lib/reborn.mjs";
import { readerChecks } from "./lib/highlightReaders.mjs";
import { homeActive, clickProfile, text, SEASON_HUB_BASE } from "./lib/page.mjs";
import { seedCollection, openFreshHome, startSeason } from "./lib/myTeam.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/highlight-readers";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const GAMES = Number(process.argv[4] || 7);
const ONLY = process.argv[5] || "";
const CAP = 5;
const VIEWPORTS = [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }], ["narrow", { width: 320, height: 640 }]];
const FULL_WIDTH = /[\uff0c\uff1a\uff1b\uff08\uff09\u3001\u3002]/;
const WHITE = [255, 255, 255];
mkdirSync(OUT, { recursive: true });

let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const { quiet, shoot, rowsIn, disagreement, chevronsLying, nestIndent, openAll, hygiene, rowGrammar } = readerChecks(check);

// ---------------------------------------------------------------- what is saved, and what is on screen

/** The My Team season as saved: per roster card, the stored last-five rows. */
const readSeason = (page) => page.evaluate(() => {
  const st = JSON.parse(localStorage.getItem("cls_myteam_season_v1") || "null");
  if (!st?.myTeam) return null;
  return { owner: st.myTeam.ownerAccountId, seq: st.myTeam.highlightsSeq, players: st.teams[st.userTeamId].players.map((p) => ({ id: p.id, rows: p.highlights || [] })) };
});

// ---------------------------------------------------------------- My Team

async function simOne(page) {
  await page.click("#btn-season-sim-one");
  await page.waitForSelector("#screen-result.active", { timeout: 20000 });
  await page.click("#btn-result-continue");
  await page.waitForSelector("#screen-season.active #season-hub-panel:not([hidden])", { timeout: 15000 });
}

/** My Cards -> tap a card's face -> Player Detail -> My Card tab: the way a player gets there. */
async function openDetail(page, id) {
  if (!(await page.$("#screen-collection.active"))) await clickProfile(page, "#btn-open-collection");
  await page.waitForSelector(`[data-player-detail="${id}"]`, { timeout: 15000 });
  await page.click(`[data-player-detail="${id}"]`, { position: { x: 12, y: 12 } });
  await page.waitForSelector("#screen-player-detail.active", { timeout: 10000 });
  await page.click('[data-pd-tab="card"]');
  await page.waitForSelector('[data-testid="pd-highlights"]', { timeout: 10000 });
  await quiet(page);
}
const closeDetail = async (page) => { await page.click("#btn-player-detail-back"); await page.waitForSelector("#screen-collection.active", { timeout: 10000 }); };

async function myTeamScenario(browser, { lang, label, viewport }) {
  const tag = `${label}/${lang}`;
  const page = await (await browser.newContext({ viewport })).newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e.message).slice(0, 140)));
  await openFreshHome(page, BASE, lang);
  const seeded = await seedCollection(page, "midpack", "QA Highlights", { twin: true });
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="players"]');
  await startSeason(page);
  for (let i = 0; i < GAMES; i += 1) await simOne(page);

  // --- what the season saved
  const fresh = await readSeason(page);
  const latestFive = fresh?.players.every((p) => p.rows.length === Math.min(CAP, GAMES)
    && p.rows.map((r) => Number(String(r.gameId).split(":").pop())).join() === Array.from({ length: Math.min(CAP, GAMES) }, (_, i) => GAMES - Math.min(CAP, GAMES) + 1 + i).join());
  check(`[${tag}] ${GAMES} games leave every roster card its latest ${Math.min(CAP, GAMES)} (${fresh?.players.length} cards), none lost, none beyond the cap`, !!latestFive);
  const rosterIds = fresh.players.map((p) => p.id);
  check(`[${tag}] two cards of one player are owned, the season roster took one (the twin must read as never played)`, !!seeded && rosterIds.includes(seeded.twinOf) && !rosterIds.includes(seeded.twin), JSON.stringify(seeded));

  // Whether anyone sat inside the latest five - and how the games ended - depends on the rotation and the sim, so those shapes would be on screen only
  // some runs. Turn saved rows into what the engine writes: a night on the bench (min 0, type dnp, no facts - the shape cleanHighlightRow accepts), and one
  // win and one loss, so a renderer that hard-codes a result letter cannot pass.
  await page.evaluate(() => {
    const st = JSON.parse(localStorage.getItem("cls_myteam_season_v1"));
    const rows = st.teams[st.userTeamId].players[0].highlights;
    rows[2] = { ...rows[2], min: 0, played: false, type: "dnp", facts: [], secondary: [] };
    rows[1] = { ...rows[1], won: true };
    rows[3] = { ...rows[3], won: false };
    localStorage.setItem("cls_myteam_season_v1", JSON.stringify(st));
  });

  // --- the clubhouse reader, after a reload (the season must come back from storage)
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="players"]');
  const saved = await readSeason(page);
  const first = saved.players[0].rows;
  check(`[${tag}] the injected rows survived the reload (a night on the bench, a win and a loss on the first card)`, first[2]?.type === "dnp" && first[1]?.won === true && first[3]?.won === false, JSON.stringify(first.map((r) => [r.type, r.won])));
  const root = '[data-testid="mtc-roster-highlights"]';
  await page.waitForSelector(root, { timeout: 15000 });
  await quiet(page);
  check(`[${tag}] clubhouse reader: closed until opened (one line in the season center)`, !(await page.$eval(root, (d) => d.open)));
  await page.click(`${root} > summary`);
  await page.click(`${root} > details > summary`);
  check(`[${tag}] clubhouse reader: a real tap opens the panel and then one player`, await page.$eval(root, (d) => d.open && d.querySelector(":scope > details").open));
  await quiet(page);
  const lying = await chevronsLying(page, root);
  check(`[${tag}] clubhouse reader: each chevron follows its own entry (outer open, one entry open, the rest closed)`, lying.length === 0, lying.slice(0, 3).join(" | "));
  const indent = await nestIndent(page, root);
  check(`[${tag}] clubhouse reader: each player is indented under the panel heading`, indent !== null && indent >= 8, `${indent}px`);
  await shoot(page, `${OUT}/${tag.replace("/", "-")}-clubhouse.png`, { of: root });

  const entryIds = await page.$$eval(`${root} [data-testid="mtc-roster-highlight"]`, (els) => els.map((e) => e.dataset.card));
  check(`[${tag}] clubhouse reader: one entry per roster card, in the roster's order`, entryIds.join() === saved.players.map((p) => p.id).join(), `${entryIds.length} entries / ${saved.players.length} cards`);
  await openAll(page, root);
  const clubhouseText = await text(page, root);
  const sat = (await rowsIn(page, `${root} [data-card="${saved.players[0].id}"]`))[2];
  check(`[${tag}] clubhouse reader: a night on the bench reads "${lang === "en" ? "Did not play" : "没上场"}" with no numbers`, sat?.type === "dnp" && !sat.played && sat.facts === "" && sat.name === (lang === "en" ? "Did not play" : "没上场"), JSON.stringify(sat));
  const wrong = [];
  for (const p of saved.players) {
    const bad = disagreement(p.rows, await rowsIn(page, `${root} [data-card="${p.id}"]`));
    if (bad) wrong.push(`${p.id}: ${bad}`);
  }
  check(`[${tag}] clubhouse reader: every card's lines are exactly its saved rows`, wrong.length === 0, wrong.slice(0, 2).join(" | "));
  rowGrammar(`[${tag}] clubhouse reader`, lang, await rowsIn(page, root));
  await hygiene(page, { label: `[${tag}] clubhouse reader`, root, lang, under: SEASON_HUB_BASE });

  // --- the same panel, after another reload
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="players"]');
  await page.waitForSelector(root, { timeout: 15000 });
  await openAll(page, root);
  check(`[${tag}] clubhouse reader: identical after another reload`, (await text(page, root)) === clubhouseText);

  // --- the player detail page, My Card tab: the roster card shows its own rows; its twin (same man, other season, never on the roster) shows none
  for (const [id, what] of [[seeded.twinOf, "on the roster"], [seeded.twin, "its twin: same player, other season, never played"]]) {
    await openDetail(page, id);
    const sections = await page.$$eval('[data-testid="pd-highlights"]', (els) => els.map((e) => e.dataset.source || "none"));
    if (rosterIds.includes(id)) {
      check(`[${tag}] detail (${what}): only the My Team section shows, no gold / hosted rows`, sections.join() === "myteam", sections.join());
      const heading = await text(page, '[data-testid="pd-highlights"] h3');
      check(`[${tag}] detail (${what}): the section says which mode it is`, lang === "en" ? /My Team season/.test(heading) : /我的赛季/.test(heading), heading);
      const shown = await rowsIn(page, '[data-testid="pd-highlights"]');
      const bad = disagreement(saved.players.find((p) => p.id === id).rows, shown);
      check(`[${tag}] detail (${what}): the lines are exactly this card's saved rows`, !bad, bad);
      rowGrammar(`[${tag}] detail (${what})`, lang, shown);
      await hygiene(page, { label: `[${tag}] detail highlights`, root: '[data-testid="pd-highlights"]', lang, under: WHITE });
      const card = await text(page, ".pd-card");
      if (lang === "en") check(`[${tag}] detail card tab: English has no full-width punctuation anywhere on the tab`, !FULL_WIDTH.test(card), (card.match(new RegExp(`.{0,14}${FULL_WIDTH.source}.{0,6}`)) || [""])[0]);
      await shoot(page, `${OUT}/${tag.replace("/", "-")}-detail.png`, { fullPage: true });
    } else {
      const empty = await text(page, '[data-testid="pd-highlights"]');
      check(`[${tag}] detail (${what}): one honest empty state and no rows (the sibling's rows never cross)`, sections.join() === "none" && (lang === "en" ? /No last-five record yet/ : /还没有最近五场记录/).test(empty) && !(await page.$('[data-testid="pd-highlights"] li')), empty.slice(0, 60));
    }
    await closeDetail(page);
  }
  check(`[${tag}] no uncaught page errors during the whole run`, pageErrors.length === 0, pageErrors.slice(0, 2).join(" | "));
  await page.context().close();
}

// ---------------------------------------------------------------- run

const browser = await chromium.launch({ executablePath: EXE });
for (const lang of ["zh", "en"]) {
  for (const [label, viewport] of VIEWPORTS) {
    if (ONLY && !`${label}/${lang}`.includes(ONLY)) continue;
    console.log(`\n== My Team ${label}/${lang} ==`);
    await myTeamScenario(browser, { lang, label, viewport });
  }
}
await browser.close();
console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
process.exit(failed ? 1 : 0);
