// My Team league strength in a real browser: the picker on the lineup page and the clubhouse, the choice survives a reload, the season starts in the chosen
// league (confirm text, hub header, saved state) and a season in progress does not move when the choice changes later. Desktop + mobile.
// Usage: node scripts/qa/league-tier.mjs /tmp/cls-qa/tier [http://127.0.0.1:5188/]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot, text } from "./lib/page.mjs";

const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const OUT = process.argv[2] || "/tmp/cls-qa/tier";
const BASE = process.argv[3] || "http://127.0.0.1:5188/";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: EXE });
let failed = 0;
const check = (l, ok, d = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} ${l}${d ? " — " + d : ""}`); };
const reload = async (page) => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.evaluate(() => import("/js/data/players.js").then((m) => m.playersReady())); // perf-r3: home-active no longer means the card library is built
};
const seed = (page) => page.evaluate(async () => {
  const players = await import("/js/data/players.js");
  await players.playersReady(); // perf-r3: the library is built on demand, PLAYERS is empty right after boot
  const { PLAYERS, overall } = players;
  const { createAccount, getAccount, saveAccount, setActiveAccountId } = await import("/js/data/account.js");
  const sorted = [...PLAYERS].sort((a, b) => overall(b) - overall(a));
  const seen = new Set(), ids = [];
  for (const p of sorted) { if (!seen.has(p.bref)) { seen.add(p.bref); ids.push(p.id); } if (ids.length === 10) break; }
  const acc = createAccount("QA 联盟");
  saveAccount({ ...getAccount(acc.id), playerIds: ids, coachId: null });
  setActiveAccountId(acc.id);
});
const openEditor = async (page) => {
  await page.click('.home-tab[data-category="players"]');
  await page.click('.mtc-link[data-act="edit-lineup"]');
  await page.waitForSelector("#screen-my-team-lineup.active");
};
const checkedTier = (page, root) => page.$eval(`${root} .mt-tier-opt[aria-checked="true"]`, (b) => b.dataset.tier).catch(() => null);
const savedSeason = (page) => page.evaluate(() => { const st = JSON.parse(localStorage.getItem("cls_myteam_season_v1") || "null"); return st && { tier: st.leagueTier ?? null, rule: st.myTeam?.rules?.leagueTier ?? null }; });

for (const [w, h, tag] of [[1280, 800, "desktop"], [390, 844, "mobile"]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", "seen"); });
  await reload(page);
  await seed(page);
  await reload(page);

  await openEditor(page);
  const L = "#screen-my-team-lineup.active";
  check(`[${tag}] lineup page: three league options, radiogroup`, (await page.$$(`${L} .mt-tier-opt`)).length === 3 && !!(await page.$(`${L} .mt-tier[role="radiogroup"]`)));
  check(`[${tag}] first visit: Professional League is the one on`, (await checkedTier(page, L)) === "professional");
  check(`[${tag}] the "does not get stronger" note is on the page`, /不会自动变强|do not get stronger/.test(await text(page, `${L} .mt-tier-note`)));
  check(`[${tag}] lineup page: no horizontal overflow`, await noOverflow(page));
  await shoot(page, `${OUT}/${tag}-lineup-picker.png`);

  await page.click(`${L} .mt-tier-opt[data-tier="development"]`);
  check(`[${tag}] picking Development moves the check`, (await checkedTier(page, L)) === "development");
  await reload(page);
  await openEditor(page);
  check(`[${tag}] the choice survives a reload`, (await checkedTier(page, L)) === "development");
  const touch = await page.$eval(`${L} .mt-tier-opt`, (b) => b.getBoundingClientRect().height);
  check(`[${tag}] option is at least 44px tall (touch target)`, touch >= 44, `${touch.toFixed(0)}px`);

  await page.click(`${L} [data-act="start-quick"]`);
  await page.waitForSelector("#app-confirm-dialog[open]", { timeout: 8000 });
  const msg = await text(page, "#app-confirm-message");
  check(`[${tag}] the confirm box names the league`, /联盟：成长联盟|League: Development League/.test(msg), msg.slice(0, 40));
  await page.click("#app-confirm-accept");
  await page.waitForSelector("#season-hub-panel:not([hidden])", { timeout: 20000 });
  const hub = await text(page, "#season-hub-panel");
  check(`[${tag}] the season hub header shows the league`, /成长联盟|Development League/.test(hub));
  check(`[${tag}] saved season carries the tier (state + rules)`, JSON.stringify(await savedSeason(page)) === JSON.stringify({ tier: "development", rule: "development" }), JSON.stringify(await savedSeason(page)));
  check(`[${tag}] hub: no horizontal overflow`, await noOverflow(page));
  await shoot(page, `${OUT}/${tag}-hub.png`);

  await reload(page);
  await page.click('.home-tab[data-category="players"]');
  await page.waitForSelector('.mtc-card .mt-tier-opt, [data-act="resume-season"]', { timeout: 10000 });
  await openEditor(page);
  await page.click(`${L} .mt-tier-opt[data-tier="legends"]`);
  check(`[${tag}] changing the choice now does not move the season in progress`, JSON.stringify(await savedSeason(page)) === JSON.stringify({ tier: "development", rule: "development" }));
  check(`[${tag}] ...but it is remembered for the next season`, (await checkedTier(page, L)) === "legends");
  check(`[${tag}] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
