// Hosted league smoke (B47): turn it on from the Training Center, "go offline" for 3 days (the settled day is shifted back and
// the page reloaded = game closed and reopened), come back to the welcome-back card, check gold / XP / the log, reopen (nothing
// is paid twice), then turn it off; finally a 7-day catch-up (140 games) must not freeze the page. Desktop + 390px. Shots in OUT.
// Usage: node scripts/qa/hosted-league.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/hosted";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cls_accounts_v1")).accounts[0]);

async function seed(page) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 90000 });
  await page.evaluate(async () => {
    const { players } = await (await fetch("/js/data/roster.json")).json();
    const ids = [...new Map(players.filter((p) => p.season >= 2000 && p.mpg >= 28).map((p) => [p.bref, p])).values()].slice(0, 14).map((p) => p.id);
    const account = { id: "qa-hosted", name: "QA", createdAt: 1, playerIds: ids, coachIds: [], cardMods: {}, coachId: "thibs-2011-chi", tacticId: "balanced", gold: 600, onboardingDone: true, rankedWins: 0, rankedLosses: 0 };
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
    localStorage.setItem("cls_active_account", account.id);
  });
}

async function openCenter(page) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="players"]');
  const clickedAt = Date.now();
  await page.click("#btn-training-entry");
  await page.waitForSelector("#screen-training.active [data-hosted] select", { timeout: 20000 });
  return Date.now() - clickedAt;
}

const hostedText = (page) => page.$eval("[data-hosted]", (el) => el.textContent.replace(/\s+/g, " ").trim());

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} ==`);
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(() => localStorage.setItem("cls_guide_first_run_v1", "seen")); // the first-run guide dialog would cover every click
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await seed(page);
  const coldOpenMs = await openCenter(page);
  // Regression: the panel used to pick all ~1000 opponents' starters on first paint, freezing a cold open for ~4 s (5.3 s -> ~1-3 s).
  // The bound is loose on purpose: this is the browser's first page (cold JIT, roster cache still being written), 1-3 s is normal noise.
  check(`[${name}] a cold open of the Training Center is not frozen by the hosted panel (${coldOpenMs} ms; it was ~5300 ms+)`, coldOpenMs < 4000, `${coldOpenMs} ms`);

  check(`[${name}] the hosted league card is on the Training Center, off by default`, /托管联赛/.test(await hostedText(page)) && /未开启/.test(await hostedText(page)));
  check(`[${name}] nothing to report before the first day`, (await page.$("[data-hosted-report]")) === null);

  const firstId = await page.$eval("[data-hosted-player] option:not([value=''])", (o) => o.value);
  await page.selectOption("[data-hosted-player]", firstId);
  await page.waitForSelector("[data-hosted-attr]");
  await page.click('[data-hosted-attr="defense"]');
  check(`[${name}] picking the focus player shows attributes, the chosen one highlighted`, await page.$eval('[data-hosted-attr="defense"]', (b) => b.classList.contains("on")));
  await page.click("[data-hosted-save]");
  let acc = await store(page);
  check(`[${name}] turning it on saves the plan (focus + attribute)`, acc.hosted?.plan?.playerId === firstId && acc.hosted?.plan?.attr === "defense", JSON.stringify(acc.hosted?.plan));
  check(`[${name}] the card now reads "on" with the focus`, /托管中/.test(await hostedText(page)) && /防守/.test(await hostedText(page)));
  check(`[${name}] switching on pays nothing and plays nothing`, acc.gold === 600 && !(acc.hosted?.log || []).length, `gold=${acc.gold}`);

  // ---- 3 days away ----
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("cls_accounts_v1"));
    const today = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
    store.accounts[0].hosted.settledDay = today - 4; // days today-3 .. today-1 are owed
    localStorage.setItem("cls_accounts_v1", JSON.stringify(store));
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="players"]');
  // The games block the page's thread, so poll-based waiting cannot see a line that is only up for a moment. Watch the DOM
  // from inside the page: when ".hl-settling" is inserted, ask whether it is STILL there at the next animation frame
  // (= it was drawn before the games started, not just inserted and then frozen behind them).
  await page.evaluate(() => {
    window.__settlingPainted = false;
    new MutationObserver(() => {
      if (document.querySelector(".hl-settling")) requestAnimationFrame(() => { if (document.querySelector(".hl-settling")) window.__settlingPainted = true; });
    }).observe(document.body, { subtree: true, childList: true });
  });
  await page.click("#btn-training-entry");
  await page.waitForSelector("[data-hosted-report]", { timeout: 60000 });
  const sawSettling = await page.evaluate(() => window.__settlingPainted);
  check(`[${name}] a "settling" line shows while the games run (so the screen never looks frozen)`, sawSettling);
  const report = await page.$eval("[data-hosted-report]", (el) => el.textContent.replace(/\s+/g, " ").trim());
  check(`[${name}] the welcome-back card tells the story first`, /欢迎回来/.test(report) && /离线打了 3 天/.test(report) && /\d+ 场 \d+ 胜 \d+ 负/.test(report) && /(最精彩|最接近)/.test(report), report.slice(0, 160));
  const usage = await page.$eval("[data-hosted-usage]", (el) => el.textContent.replace(/\s+/g, " ").trim()).catch(() => "");
  check(`[${name}] the card shows how the hired coach used the squad: his name, minutes a game, rotation depth`, /汤姆·锡伯杜的用人/.test(usage) && /\d+\.\d/.test(usage) && /人场均打满 10 分钟/.test(usage), usage);
  check(`[${name}] ...and the legs are the league's own: saved on the hosted state, not on any card`, await page.evaluate(() => { const a = JSON.parse(localStorage.getItem("cls_accounts_v1")).accounts[0]; return !!a.hosted.workload && Object.keys(a.hosted.workload).length > 0 && !Object.values(a.cardMods || {}).some((m) => "workload" in m); }));
  const weights = await page.evaluate(() => ({ record: +getComputedStyle(document.querySelector("[data-hosted-report] .hl-story")).fontWeight, usage: +getComputedStyle(document.querySelector("[data-hosted-usage]")).fontWeight }));
  check(`[${name}] the usage line is one step quieter than the record (font weight ${weights.usage} < ${weights.record})`, weights.usage < weights.record, JSON.stringify(weights));
  const style = await page.$eval("[data-hosted-style]", (el) => el.textContent.replace(/\s+/g, " ").trim()).catch(() => "");
  check(`[${name}] the card also says how the squad played, from the engine's own counts: pace, main offence (Thibodeau: grind)`, /^节奏 \d+ 回合\/场/.test(style) && /主要进攻：.*铁血半场/.test(style) && /\d+%/.test(style), style);
  const styleWeight = await page.evaluate(() => +getComputedStyle(document.querySelector("[data-hosted-style]")).fontWeight);
  check(`[${name}] ...as quiet as the usage line (weight ${styleWeight} < ${weights.record})`, styleWeight < weights.record);
  check(`[${name}] ...and the numbers after it`, /金币 \+¤\d+/.test(report) && /经验 \+\d+/.test(report));
  await shoot(page, `${OUT}/${name}-1-welcome-back.png`);

  acc = await store(page);
  check(`[${name}] 3 days settled and logged`, (acc.hosted.log || []).length === 3, `log=${(acc.hosted.log || []).length}`);
  check(`[${name}] gold was paid (taper + weekly cap respected)`, acc.gold > 600 && acc.gold <= 600 + 3 * 195 * 2, `gold=${acc.gold}`);
  const bank = acc.cardMods?.[firstId]?.training;
  check(`[${name}] the focus card's defense XP went through the Training Center bank`, !!bank && ((bank.xp?.defense || 0) > 0 || (bank.attrs?.defense || 0) > 0), JSON.stringify(bank)?.slice(0, 120));
  check(`[${name}] the Training Center header shows the new gold`, (await page.$eval("[data-tc-gold]", (e) => e.textContent)).includes(`¤${acc.gold}`), `${await page.$eval("[data-tc-gold]", (e) => e.textContent)} vs ${acc.gold}`);
  check(`[${name}] the recent-days list shows the days`, (await page.$$(".hl-log li")).length === 3);
  const rows = await page.$$eval(".hl-log li", (lis) => lis.map((li) => li.textContent.replace(/\s+/g, " ").trim()));
  check(`[${name}] each day's row is the short form (core man, minutes, rotation size) and does not repeat the coach introduction`, rows.every((r) => /核心 .+ \d+\.\d 分钟 · \d+ 人轮换/.test(r) && !/锡伯杜|用人/.test(r)), rows[0]);
  check(`[${name}] a day with no paid games says the record still counts`, rows.some((r) => /本周奖励已领满，比赛战绩仍正常累计/.test(r)) || !rows.some((r) => /¤0 · \+0 XP/.test(r)), rows.find((r) => /¤0/.test(r)) || "(no unpaid day in this run)");
  check(`[${name}] no horizontal overflow`, await noOverflow(page));

  // ---- reopen: nothing is paid twice ----
  const goldBefore = acc.gold;
  await openCenter(page);
  await page.waitForTimeout(800);
  acc = await store(page);
  check(`[${name}] reopening settles nothing more (same gold, same log)`, acc.gold === goldBefore && acc.hosted.log.length === 3 && (await page.$("[data-hosted-report]")) === null, `gold ${goldBefore} -> ${acc.gold}`);
  check(`[${name}] the log is still there after leaving the screen`, (await page.$$(".hl-log li")).length === 3);

  // ---- turn it off ----
  await page.click("[data-hosted-off]");
  acc = await store(page);
  check(`[${name}] turning it off clears the plan and the settled day (no retroactive games)`, acc.hosted.plan === null && acc.hosted.settledDay === null, JSON.stringify({ plan: acc.hosted.plan, settledDay: acc.hosted.settledDay }));
  check(`[${name}] the card reads off again`, /未开启/.test(await hostedText(page)));
  await shoot(page, `${OUT}/${name}-2-off.png`);

  // ---- the 7-day catch-up (140 games): the page must stay responsive while it settles ----
  await page.click("[data-hosted-save]"); // on again (a fresh start: settledDay = today)
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("cls_accounts_v1"));
    const today = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
    store.accounts[0].hosted.settledDay = today - 9; // far more than the 7-day cap is owed
    localStorage.setItem("cls_accounts_v1", JSON.stringify(store));
  });
  const goldBeforeBig = (await store(page)).gold;
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="players"]');
  await page.evaluate(() => {
    // Longest gap between two animation frames = the longest the page was frozen. Recording starts when the "settling" line
    // first appears: before that the roster is still loading (openTraining awaits playersReady), which is not hosted-league's doing.
    window.__gaps = [];
    window.__lines = new Set();
    window.__started = false;
    let last = performance.now();
    const tick = () => { const now = performance.now(); if (window.__started) window.__gaps.push(now - last); last = now; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    new MutationObserver(() => {
      const el = document.querySelector(".hl-settling");
      if (!el) return;
      window.__lines.add(el.textContent);
      if (!window.__started) { window.__started = true; last = performance.now(); }
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.click("#btn-training-entry");
  await page.waitForSelector("[data-hosted-report]", { timeout: 90000 });
  const { maxGap, lines, top } = await page.evaluate(() => ({ maxGap: Math.max(...window.__gaps), lines: [...window.__lines], top: window.__gaps.map((g, i) => [Math.round(g), i]).sort((a, b) => b[0] - a[0]).slice(0, 3) }));
  const bigReport = await page.$eval("[data-hosted-report]", (el) => el.textContent.replace(/\s+/g, " "));
  check(`[${name}] 7-day catch-up: the page is never frozen for long (longest frame gap ${Math.round(maxGap)} ms; it was ~4000 ms in one block)`, maxGap < 700, `${Math.round(maxGap)} ms; slowest 3 frames (ms, index): ${JSON.stringify(top)}`);
  check(`[${name}] the settling line shows live progress (${lines.length} different texts)`, lines.filter((t) => /\d+%/.test(t)).length >= 3, lines.slice(0, 4).join(" | "));
  check(`[${name}] the catch-up is capped at 7 days and all 140 games were played`, /离线打了 7 天/.test(bigReport) && /140 场/.test(bigReport), bigReport.slice(0, 90));
  check(`[${name}] gold from the 7 days was paid once`, (await store(page)).gold > goldBeforeBig, `${goldBeforeBig} -> ${(await store(page)).gold}`);
  // The top-bar balance is on every screen: it must show the money the settlement just paid (it used to keep the old number).
  const chipGold = await page.$eval("#gold-chip-amt", (el) => el.textContent.trim());
  check(`[${name}] the top-bar gold chip shows the settled balance`, chipGold === String((await store(page)).gold), `chip ${chipGold} vs account ${(await store(page)).gold}`);
  const shown = await page.$eval("#screen-training", (el) => el.innerText);
  check(`[${name}] no internal team key (SEA|2008) is shown to the player`, !/[A-Z]{2,3}\|\d{4}/.test(shown), (shown.match(/[A-Z]{2,3}\|\d{4}/) || [""])[0]);
  await shoot(page, `${OUT}/${name}-3-seven-days.png`);

  check(`[${name}] no page errors`, errors.length === 0, errors.join(" | "));
  await ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
