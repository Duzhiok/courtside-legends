// Academy D1 equipment in a real browser: the Training Center's equipment shop (only behind ?exp=academy), a REAL click to buy,
// the slot row growing, the shorter session time on the duration buttons and on a started session, a reload keeping it all,
// the flag-off page having no shop at all, and no horizontal overflow. Desktop 1440 + mobile 390.
// Usage: node scripts/qa/training-equipment.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/training-equipment";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const account = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cls_accounts_v1")).accounts[0]);
const textOf = (page, selector) => page.$eval(selector, (el) => el.textContent.replace(/\s+/g, " ").trim());

async function seed(page, query, { gold = 3000, equipment, sessions } = {}) {
  await page.goto(`${BASE}${query}`, { waitUntil: "domcontentloaded" });
  await page.evaluate((lang) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("courtside.lang", lang); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 90000 });
  await page.evaluate(async ({ gold, equipment, sessions }) => {
    const { players } = await (await fetch("/js/data/roster.json")).json();
    const ids = [...new Map(players.filter((p) => p.season >= 2000 && p.mpg >= 28).map((p) => [p.bref, p])).values()].slice(0, 14).map((p) => p.id);
    const acc = { id: "qa-equip", name: "QA", createdAt: 1, playerIds: ids, coachIds: [], cardMods: {}, coachId: "balanced", tacticId: "balanced", gold, onboardingDone: true, rankedWins: 0 };
    if (equipment) acc.academy = { equipment };
    if (sessions) { // real Training Camp sessions, as startTraining writes them: `camp` + `state` = "train" (running) or "ready" (finished)
      const now = Date.now();
      acc.training = { seq: sessions.n, log: [], sessions: ids.slice(0, sessions.n).map((playerId, i) => ({ id: `tr-${i + 1}-${playerId}`, playerId, campId: sessions.camp, attr: { inside: "paint", playmaking: "pass" }[sessions.camp], durationId: "regular", startedAt: now - 3600000, completesAt: sessions.state === "ready" ? now - 1000 : now + 3600000, seed: i + 1 })) };
    }
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [acc] }));
    localStorage.setItem("cls_active_account", acc.id);
  }, { gold, equipment, sessions });
}
async function openCenter(page, query, ready = "#screen-training.active [data-tc-form] select") {
  await page.goto(`${BASE}${query}`, { waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="players"]');
  await page.click("#btn-training-entry");
  await page.waitForSelector(ready, { timeout: 20000 }); // with every slot busy there is no start form, so a full camp waits for the base instead
}
const freeSlots = (page) => page.$$eval("[data-tc-slots] .tc-slot.empty", (els) => els.length);

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  // flag off: the Training Center as it always was, no shop, and the shipped two slots
  await seed(page, "?exp=off");
  await openCenter(page, "?exp=off");
  check("flag off: no equipment shop is visible", await page.$eval("[data-tc-equip]", (el) => el.hidden || el.innerHTML.trim() === ""));
  check("flag off: two free slots", (await freeSlots(page)) === 2);

  // flag on
  await openCenter(page, "?exp=academy");
  await page.waitForSelector("[data-tc-equip] [data-tc-buy]", { timeout: 20000 });
  check("shop is visible with four items", (await page.$$eval("[data-tc-equip] [data-equip]", (els) => els.length)) === 4);
  check("shop says what equipment does NOT do", /XP|经验/.test(await textOf(page, "[data-tc-equip] .tiny")));
  check("second tier is locked until the first is owned", await page.$eval('[data-tc-buy="bay2"]', (b) => b.disabled));
  const fullDayBefore = await textOf(page, '[data-tc-dur="fullDay"] small');
  check("full-day camp shows 24h before equipment", /^24h 00m/.test(fullDayBefore) || /^1d 0h/.test(fullDayBefore), fullDayBefore);
  await page.screenshot({ path: `${OUT}/${name}-${LANG}-shop.png`, fullPage: true });

  // the 3D base: with motion reduced it only redraws on change, so two shots with no change must be identical (control)
  await page.waitForSelector("[data-academy-view] canvas", { timeout: 20000 });
  const viewShot = () => page.locator("[data-academy-view]").screenshot();
  const same = (a, b) => Buffer.compare(a, b) === 0;
  const shot0 = await viewShot();
  check("3D control: two shots with nothing bought are identical", same(shot0, await viewShot()));

  // real clicks
  const gold0 = (await account(page)).gold;
  await page.click('[data-tc-buy="bay1"]');
  await page.waitForSelector('[data-equip="bay1"] .tc-owned');
  const afterBay = await account(page);
  check("buy a bay: gold spent exactly once and the item is owned", afterBay.gold === gold0 - 800 && afterBay.academy.equipment.join() === "bay1", `gold ${gold0} -> ${afterBay.gold}`);
  check("buy a bay: three free slots now", (await freeSlots(page)) === 3);
  const shot1 = await viewShot();
  check("3D: buying the bay changes the base picture", !same(shot0, shot1));
  check("owned item can't be bought again (no button)", (await page.$$('[data-tc-buy="bay1"]')).length === 0);
  await page.click('[data-tc-buy="pace1"]');
  await page.waitForSelector('[data-equip="pace1"] .tc-owned');
  check("3D: buying the film room changes it again", !same(shot1, await viewShot()));
  const fullDayAfter = await textOf(page, '[data-tc-dur="fullDay"] small');
  check("film room I: full-day camp now 21h 36m (-10%)", /^21h 36m/.test(fullDayAfter), fullDayAfter);
  const fullDayButton = await textOf(page, '[data-tc-dur="fullDay"]');
  check("price and XP on the duration button are unchanged", /¤150/.test(fullDayButton) && /\+100 XP/.test(fullDayButton), fullDayButton);

  // start a session with it, and see the shortened end time on the slot
  await page.selectOption("[data-tc-player]", { index: 1 });
  await page.click('[data-tc-dur="fullDay"]');
  const goldBeforeStart = (await account(page)).gold;
  await page.click("[data-tc-start]");
  await page.waitForSelector("[data-tc-slots] .tc-slot.active");
  const session = (await account(page)).training.sessions[0];
  check("session ends in 21h 36m, frozen into the session", session.completesAt - session.startedAt === 21.6 * 3600e3, `${(session.completesAt - session.startedAt) / 3600e3}h`);
  check("session cost is the plain camp price", goldBeforeStart - (await account(page)).gold === 150);
  check("slot card counts down from the short time", /21h 3\d/.test(await textOf(page, "[data-tc-slots] .tc-eta")), await textOf(page, "[data-tc-slots] .tc-eta"));

  // buying more later must not move the running session
  await page.click('[data-tc-buy="pace2"]');
  await page.waitForSelector('[data-equip="pace2"] .tc-owned');
  const sameSession = (await account(page)).training.sessions[0];
  check("buying film room II does not move the running session (still 21h 36m)", sameSession.completesAt === session.completesAt);

  // reload keeps everything
  await openCenter(page, "?exp=academy");
  await page.waitForSelector('[data-equip="pace2"] .tc-owned');
  check("after reload all three purchases are still installed", (await page.$$eval("[data-tc-equip] .tc-owned", (els) => els.length)) === 3);
  check("after reload: 3 slots, one busy", (await freeSlots(page)) === 2);
  check("after reload: full day is now 24h x 0.8 = 19h 12m", /^19h 12m/.test(await textOf(page, '[data-tc-dur="fullDay"] small')));
  check("no page overflow", await noOverflow(page));
  const target = await page.$eval('[data-tc-buy="bay2"]', (b) => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; });
  check("buy button is a usable tap target (>= 40px tall)", target.h >= 40, `${Math.round(target.w)}x${Math.round(target.h)}`);
  await page.screenshot({ path: `${OUT}/${name}-${LANG}-after.png`, fullPage: true });
  // the whole set, owned from the start: the base must draw it right after loading, and it must not be the empty base
  await seed(page, "?exp=academy", { gold: 6000, equipment: ["bay1", "bay2", "pace1", "pace2"] });
  await openCenter(page, "?exp=academy");
  await page.waitForSelector("[data-academy-view] canvas", { timeout: 20000 });
  const full = await viewShot();
  check("3D: a base that owns the whole set looks different from the empty base", !same(shot0, full));
  await page.locator("[data-academy-view]").screenshot({ path: `${OUT}/${name}-${LANG}-fullset-3d.png` });
  // four slots, four people in ONE place: every one of them must be drawn on the floor (the overflow grid used to push the 4th out of the room)
  for (const [tag, sessions] of [["four-inside", { n: 4, camp: "inside", state: "train" }], ["four-ready", { n: 4, camp: "inside", state: "ready" }], ["four-playmaking", { n: 4, camp: "playmaking", state: "train" }]]) {
    await seed(page, "?exp=academy", { gold: 6000, equipment: ["bay1", "bay2", "pace1", "pace2"], sessions });
    try {
      await openCenter(page, "?exp=academy", "[data-academy-view] canvas");
    } catch {
      await page.screenshot({ path: `${OUT}/${name}-${LANG}-${tag}-FAILED.png` });
      console.log(`FAIL ${tag}: could not open the Training Center — page errors: ${errors.join(" | ") || "none"}`);
      failed += 1;
      continue;
    }
    const slots = (await account(page)).training.sessions.length;
    check(`${tag}: the account really holds 4 sessions (4 slots, bought with the equipment)`, slots === 4, String(slots));
    await page.waitForTimeout(600);
    await page.locator("[data-academy-view]").screenshot({ path: `${OUT}/${name}-${LANG}-${tag}-3d.png` });
  }
  check("no page errors", errors.length === 0, errors.join(" | "));
  await ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
