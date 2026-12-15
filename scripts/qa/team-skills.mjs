// Task E (?exp=teamskills): the signature-move row of the takeover panel in a REAL live game. Desktop + mobile.
//  - off (the default): the row is hidden, nothing about the panel changes
//  - on: the owners on the floor are listed; a click makes the move "pending" (waiting for our ball); the feed tells what happened; the budget text only goes down when
//        the engine really fired the move; the game still finishes
// Usage: node scripts/qa/team-skills.mjs /tmp/cls-qa/team-skills [http://127.0.0.1:5173/]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";

const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const OUT = process.argv[2] || "/tmp/cls-qa/team-skills";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
const report = [];
const check = (label, ok, detail = "") => report.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
const note = (label) => report.push(`NOTE ${label}`);
const browser = await chromium.launch({ executablePath: EXE });
const READY = "#takeover-skills-body .live-skill[data-state='ready']";
const RESULT = /发动「|没轮上|没有发动|Ran "|never got off|did not run/;
const visible = (page, sel) => page.$eval(sel, (el) => !el.hidden && el.getClientRects().length > 0).catch(() => false);

async function newGame(page, exp) {
  await page.goto(`${BASE}${exp ? "?exp=teamskills" : "?exp=off"}`, { waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click("#btn-play-now");
  await page.waitForSelector("#screen-game.active", { timeout: 15000 });
  await page.click("#btn-coach-drawer");
  await page.waitForFunction(() => document.querySelector("#btn-coach-drawer")?.getAttribute("aria-expanded") === "true", null, { timeout: 5000 });
}

/** Quick-sim asks first (confirmAction's own <dialog>, not a native one), then plays the game out to the result screen. */
async function quickSim(page) {
  await page.click("#btn-quick-sim");
  await page.click("#app-confirm-accept");
  await page.waitForSelector("#screen-result.active", { timeout: 40000 });
}

async function run(width, height, tag) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("console", (m) => { if (m.type() === "error") report.push(`NOTE [${tag}] console error: ${m.text().slice(0, 140)}`); });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("cls_coach_mode_v1", "advanced"); localStorage.setItem("cls_guide_first_run_v1", "seen"); });

  // A. off: hidden
  await newGame(page, false);
  check(`[${tag}] exp off: the skills row is hidden`, !(await visible(page, "#takeover-skills")));
  check(`[${tag}] exp off: the takeover panel itself is unchanged`, (await page.$$eval("#takeover-tempo-row [data-tempo]", (e) => e.length)) === 3);
  await quickSim(page);

  // B. on: find a game with an owner on the floor (the quick game draws its own stars)
  let seen = false;
  for (let attempt = 1; attempt <= 12 && !seen; attempt += 1) {
    await page.evaluate(() => document.querySelector("#btn-home")?.click());
    await homeActive(page); // let the in-page navigation finish before the URL changes under it
    await newGame(page, true);
    seen = await visible(page, "#takeover-skills");
    if (!seen) await quickSim(page);
  }
  if (!seen) {
    note(`[${tag}] no signature owner on the floor in 12 quick games: the on-state could not be exercised here`);
    report.push(...errors.map((e) => `FAIL [${tag}] page error: ${e}`));
    await page.close();
    return;
  }
  check(`[${tag}] exp on: the skills row shows`, true);
  const buttons = await page.$$eval("#takeover-skills-body .live-skill", (els) => els.map((el) => ({ state: el.dataset.state, text: el.textContent })));
  check(`[${tag}] every owner's move is a button with a state in words`, buttons.length > 0 && buttons.every((b) => b.state && b.text.includes("—")), JSON.stringify(buttons[0]));
  const budget0 = await page.$eval("[data-live-skill-budget]", (el) => Number(el.dataset.liveSkillBudget));
  check(`[${tag}] budget starts at 2`, budget0 === 2);
  check(`[${tag}] auto-fire checkbox is on by default`, await page.$eval("#takeover-skills-auto", (el) => el.checked));
  check(`[${tag}] no horizontal overflow with the row`, await noOverflow(page));
  await shoot(page, `${OUT}/${tag}-ready.png`);

  // C. the by-hand path. Untick the autopilot FIRST (it is on by default and would otherwise race the click: it may arm a move before we do), then wait for the
  // button to be ready - a move the autopilot armed earlier settles first - and make the call ourselves.
  await page.evaluate(() => { const box = document.querySelector("#takeover-skills-auto"); box.checked = false; box.dispatchEvent(new Event("change")); });
  await page.click("#btn-speed"); await page.click("#btn-speed"); // 3x
  const linesOf = () => page.$$eval("#play-feed > *", (els, src) => els.map((e) => e.textContent.trim()).filter((t) => new RegExp(src).test(t)), RESULT.source);
  const ready = await page.waitForSelector(READY, { timeout: 60000 }).catch(() => null);
  if (!ready) {
    note(`[${tag}] no move was ready (the autopilot spent the budget before the box was unticked, or the owner left the floor): the by-hand path was not exercised`);
  } else {
    const before = (await linesOf()).length;
    const leftBefore = await page.$eval("[data-live-skill-budget]", (el) => Number(el.dataset.liveSkillBudget));
    await page.click(READY, { timeout: 8000 }); // by selector: the row redraws when a state changes, a held handle would go stale
    const pendingNow = await page.$$eval("#takeover-skills-body .live-skill", (els) => els.map((el) => `${el.dataset.state}|${el.getAttribute("aria-pressed")}`));
    check(`[${tag}] a click makes it pending (asked to run on our next ball)`, pendingNow.some((x) => x.startsWith("pending|true")), pendingNow.join(" "));
    const settled = await page.waitForFunction(({ n, src }) => [...document.querySelectorAll("#play-feed > *")].filter((e) => new RegExp(src).test(e.textContent)).length > n, { n: before, src: RESULT.source }, { timeout: 90000 }).then(() => true).catch(() => false);
    check(`[${tag}] the feed tells what happened to the move`, settled);
    const line = (await linesOf())[0] || "";
    check(`[${tag}] ...and it is credited to the player's call, not the autopilot`, !/自动代点|autopilot/.test(line), line);
    const fired = /发动「|Ran "/.test(line);
    const left = await page.$eval("[data-live-skill-budget]", (el) => Number(el.dataset.liveSkillBudget)).catch(() => null);
    check(`[${tag}] the budget went down by exactly one if the engine fired it, by nothing if not`, left === leftBefore - (fired ? 1 : 0), `${line} -> ${left} left (was ${leftBefore})`);
  }
  await quickSim(page);
  check(`[${tag}] the game still finishes after using it`, true);
  check(`[${tag}] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}

// A crash in one viewport must not swallow what the other proved: record it as a FAIL (with the screen the page was on) and print everything.
for (const [w, h, tag] of [[1280, 900, "desktop"], [390, 844, "mobile"]]) {
  try {
    await run(w, h, tag);
  } catch (error) {
    report.push(`FAIL [${tag}] crashed: ${String(error.message).split("\n")[0]}`);
  }
}
await browser.close();
console.log(report.join("\n"));
console.log(report.some((l) => l.startsWith("FAIL")) ? `${report.filter((l) => l.startsWith("FAIL")).length} FAILED` : "ALL PASS");
