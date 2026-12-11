// B237 slice 2 in a REAL browser: the gold-challenge slot no longer writes `roundMatches` twice (they are pointers into the pods).
// Save -> reload -> Continue must bring back exactly the same market and the same bracket scouting panel (the panel reads roundMatches).
//   node scripts/qa/gold-save-roundtrip.mjs [baseUrl]
import { chromium } from "playwright-core";

const BASE = process.argv[2] || "http://127.0.0.1:5192/";
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const browser = await chromium.launch({ executablePath: EXE });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
page.setDefaultTimeout(60000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("dialog", (d) => d.accept());
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) fails++; };

await page.addInitScript(() => localStorage.setItem("cls_guide_first_run_v1", "seen"));
await page.goto(BASE, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 60000 });
await page.evaluate(() => { const g = localStorage.getItem("cls_guide_first_run_v1"); localStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", g); });
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector("#screen-home.active");
await page.evaluate(async () => { // an account, like a real player (the gold challenge needs one)
  const acc = await import("/js/data/account.js");
  const players = await import("/js/data/players.js");
  await players.playersReady();
  const a = acc.createAccount("QA roundtrip");
  a.playerIds = players.PLAYERS.slice(0, 2).map((p) => p.id);
  a.onboardingDone = true;
  acc.saveAccount(a);
  acc.setActiveAccountId(a.id);
});
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector("#screen-home.active");

await page.click('.home-tab[data-category="custom"]');
await page.click('.mode-card[data-mode="career"]');
await page.waitForSelector("#screen-market.active #free-agent-list .market-row");

const snapshot = () => page.evaluate(() => ({
  scoutHidden: document.querySelector("#market-scout").hidden,
  scoutText: document.querySelector("#market-scout").innerText.replace(/\s+/g, " ").trim(),
  rows: document.querySelectorAll("#free-agent-list .market-row").length,
}));
const slot = () => page.evaluate(() => {
  window.dispatchEvent(new Event("beforeunload", { cancelable: true })); // the game's own unload autosave
  const raw = localStorage.getItem("cls_savegame_v1") || "";
  return { chars: raw.length, pointers: (raw.match(/"__podRef"/g) || []).length };
});

const before = await snapshot();
const saved = await slot();
check(!before.scoutHidden && before.scoutText.length > 40, `bracket scouting panel is up before the reload (${before.scoutText.length} chars)`);
check(saved.pointers > 20, `the slot stores roundMatches as pointers (${saved.pointers} of them)`);
console.log(`      slot ${saved.chars.toLocaleString()} chars`);

await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 60000 });
await page.waitForSelector("#screen-home.active");
await page.click("#btn-continue-save");
await page.waitForSelector("#screen-market.active #free-agent-list .market-row");
const after = await snapshot();
check(after.rows === before.rows, `same market after Continue (${before.rows} rows)`);
check(after.scoutHidden === before.scoutHidden && after.scoutText === before.scoutText, "the bracket scouting panel is word-for-word the same after Continue");

const saved2 = await slot();
check(saved2.pointers === saved.pointers, `saving the REVIVED run still dedupes (${saved2.pointers} pointers; identity survived the reload)`);
check(Math.abs(saved2.chars - saved.chars) < saved.chars * 0.02, `...and the slot does not creep back up (${saved.chars.toLocaleString()} -> ${saved2.chars.toLocaleString()})`);

await page.click("#btn-market-done");
await page.waitForFunction(() => !document.querySelector("#screen-market.active"), null, { timeout: 30000 });
const screen = await page.evaluate(() => document.querySelector(".screen.active")?.id || "?");
check(screen !== "screen-market", `"done" leaves the market on the revived run (now on ${screen})`);
check(errors.length === 0, `no page errors (${errors.length})${errors.length ? ` ${errors[0]}` : ""}`);

await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);
