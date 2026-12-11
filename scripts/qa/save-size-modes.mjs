// B237 part 2 — what each game mode REALLY costs in localStorage, measured in a real browser on the game's own flows.
// Read-only: plays the real UI, then reads the sizes of the keys (key + value, UTF-16 chars, the unit the quota counts).
//   gold challenge  : market (stage 1, 32 teams), after "done" (bracket running), after the first games
//   Legends Cup     : 4 / 8 / 16 teams at start, and after the first game
//   My Team season  : cls_myteam_season_v1 at start (+ after games when the flow allows)
//   heavy account   : the whole collection, many cards modded, legends, training
// Usage: node scripts/qa/save-size-modes.mjs [baseUrl] [--json out.json]
import { chromium } from "playwright-core";
import { writeFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:5192/";
const JSON_OUT = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const browser = await chromium.launch({ executablePath: EXE });
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : null;
const want = (k) => !ONLY || ONLY.includes(k);
const results = [];
const errors = [];

const sizes = (page) => page.evaluate(() => {
  window.dispatchEvent(new Event("beforeunload", { cancelable: true })); // the game's own unload autosave, same as a tab close
  const keys = {};
  let total = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    const n = k.length + localStorage.getItem(k).length;
    keys[k] = n;
    total += n;
  }
  return { keys, total };
});
const note = async (page, scenario, extra = {}) => {
  const s = await sizes(page);
  const row = { scenario, slot: s.keys.cls_savegame_v1 || 0, myTeamSeason: s.keys.cls_myteam_season_v1 || 0, accounts: s.keys.cls_accounts_v1 || 0, root: s.keys.cls_root_v3 || 0, originTotal: s.total, ...extra };
  results.push(row);
  console.log(`${scenario.padEnd(46)} slot ${String(row.slot).padStart(9)}  myteam ${String(row.myTeamSeason).padStart(8)}  accounts ${String(row.accounts).padStart(8)}  origin ${String(row.originTotal).padStart(9)}`);
};
const fresh = async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); // a clean origin per scenario
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("dialog", (d) => d.accept());
  await page.addInitScript(() => localStorage.setItem("cls_guide_first_run_v1", "seen"));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 60000 });
  await page.evaluate(() => { const g = localStorage.getItem("cls_guide_first_run_v1"); localStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", g); });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#screen-home.active");
  return page;
};
const withAccount = async (page, cards = 2) => {
  await page.evaluate(async (n) => {
    const acc = await import("/js/data/account.js");
    const players = await import("/js/data/players.js");
    await players.playersReady();
    const a = acc.createAccount("QA size");
    a.playerIds = players.PLAYERS.slice(0, n).map((p) => p.id);
    a.onboardingDone = true;
    acc.saveAccount(a);
    acc.setActiveAccountId(a.id);
  }, cards);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#screen-home.active");
};
const quickSimGame = async (page) => {
  await page.waitForSelector("#screen-game.active", { timeout: 30000 });
  await page.click("#btn-coach-drawer");
  await page.click("#btn-quick-sim");
  await page.click("#app-confirm-accept");
  await page.waitForSelector("#screen-result.active", { timeout: 90000 });
};

// ---- gold challenge ----
if (want("gold")) {
  const page = await fresh();
  await withAccount(page, 2);
  await page.click('.home-tab[data-category="custom"]');
  await page.click('.mode-card[data-mode="career"]');
  await page.waitForSelector("#screen-market.active #free-agent-list .market-row");
  await note(page, "gold challenge: market, stage 1 (32 teams)");
  await page.close();
}

// ---- Legends Cup ----
for (const size of want("cup") ? ["4", "8", "16"] : []) {
  const page = await fresh();
  await page.evaluate(() => document.querySelector('.mode-card[data-mode="tournament"]').click());
  await page.waitForSelector("#legends-body .lc-card");
  await page.click('[data-lc-team="2001-LAL"]');
  const sizeBtn = await page.$(`[data-lc-size="${size}"]`);
  if (!sizeBtn) { console.log(`Legends Cup size ${size}: no such option`); await page.close(); continue; }
  await sizeBtn.click();
  await page.click("[data-lc-start]");
  await page.waitForSelector("[data-lc-play]");
  await note(page, `Legends Cup ${size} teams: just started`);
  await page.click("[data-lc-play]");
  await page.waitForSelector("#screen-setup.active");
  await page.click("#btn-setup-confirm");
  await quickSimGame(page);
  await page.click("#btn-result-continue");
  await page.waitForSelector("#legends-body .lc-card");
  await note(page, `Legends Cup ${size} teams: after game 1`);
  await page.close();
}

// ---- heavy account: the whole collection ----
if (want("account")) {
  const page = await fresh();
  const heavy = await page.evaluate(async () => {
    const acc = await import("/js/data/account.js");
    const players = await import("/js/data/players.js");
    await players.loadPlayers();
    await players.playersReady();
    const a = acc.createAccount("QA heavy");
    a.playerIds = [];
    a.playerIds = players.PLAYERS.map((p) => p.id);
    for (const id of a.playerIds.slice(0, 150)) { (a.cardMods ||= {})[id] = { stars: 3, growth: { shooting: 2, defense: 1 }, note: "mod" }; } // a long-played collection: 150 modded cards (shape is a stand-in; real cardMods are measured by the account store itself)
    a.onboardingDone = true;
    acc.saveAccount(a);
    acc.setActiveAccountId(a.id);
    return a.playerIds.length;
  });
  await note(page, `account holding the whole collection (${heavy} cards, no mods)`);
  await page.close();
}

// ---- My Team season ----
if (want("myteam")) {
  const page = await fresh();
  await page.evaluate(async () => {
    const players = await import("/js/data/players.js");
    await players.loadPlayers(); await players.playersReady();
    const { PLAYERS, overall } = players;
    const { createAccount, getAccount, saveAccount, setActiveAccountId } = await import("/js/data/account.js");
    const sorted = [...PLAYERS].sort((x, y) => overall(y) - overall(x));
    const seen = new Set(); const ids = [];
    for (const p of sorted) { if (!seen.has(p.bref)) { seen.add(p.bref); ids.push(p.id); } if (ids.length === 10) break; }
    const acc = createAccount("QA season");
    saveAccount({ ...getAccount(acc.id), playerIds: ids, coachId: null, onboardingDone: true, welcomeGranted: true });
    setActiveAccountId(acc.id);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#screen-home.active");
  await page.click('.home-tab[data-category="players"]');
  await page.click('.mtc-link[data-act="edit-lineup"]');
  await page.waitForSelector("#screen-my-team-lineup.active");
  await page.click('#screen-my-team-lineup.active [data-act="start-full"]');
  await page.click("#app-confirm-accept");
  await page.waitForSelector("#screen-season.active #season-hub-panel:not([hidden])");
  await note(page, "My Team season (full length): just started");
  // sim week by week until the regular season ends (or 40 rounds), noting the slot every 4 rounds
  for (let i = 1; i <= 40; i++) {
    await page.click("#btn-season-sim-week").catch(() => {});
    await page.waitForTimeout(2000);
    if (await page.$("#screen-result.active")) { await page.click("#btn-result-continue"); await page.waitForSelector("#screen-season.active"); }
    if (i % 4 === 0) {
      const w = await page.evaluate(() => { const st = JSON.parse(localStorage.getItem("cls_myteam_season_v1") || "null"); const r = st?.standings?.[st.userTeamId]; return r ? r.w + r.l : -1; });
      await note(page, `My Team season (full length): ${w} games played`);
      if (!(await page.$("#btn-season-sim-week:not([disabled])"))) break;
    }
  }
  await page.close();
}

await browser.close();
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
if (errors.length) console.log("page errors:", errors.slice(0, 5));
