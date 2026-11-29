// Browser smoke for Skills M3b: STUDYING a move in the offline Training Camp (My Team cards, gold), on the real Training Center screen.
// Real flow: an account that owns real cards -> Training Center -> pick a card -> a REAL click on a move to study (the attribute chips go
// away, the durations show what they add to the move) -> Start (the camp's own gold) -> the slot card names the move -> "time passes"
// (the session is moved into the past and the page reloaded = the game closed and reopened) -> Claim -> the progress shows, NO attribute
// moved, a reload keeps it -> a second study with the progress topped up to 5 short -> Claim -> the card LEARNS it (the toast, the card's
// skills, no longer a target). Desktop 1440 + mobile 390, zh + en.
// Usage: node scripts/qa/training-study.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/training-study";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const CJK = /[\u4e00-\u9fff]/;
const account = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cls_accounts_v1")).accounts[0]);

async function seed(page) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((lang) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("courtside.lang", lang); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 90000 });
  await page.evaluate(async () => {
    const { players } = await (await fetch("/js/data/roster.json")).json();
    const ids = [...new Map(players.filter((p) => p.season >= 2000 && p.mpg >= 28).map((p) => [p.bref, p])).values()].slice(0, 14).map((p) => p.id);
    const acc = { id: "qa-study-camp", name: "QA", createdAt: 1, playerIds: ids, coachIds: [], cardMods: {}, coachId: "balanced", tacticId: "balanced", gold: 5000, onboardingDone: true, rankedWins: 0, rankedLosses: 0 };
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [acc] }));
    localStorage.setItem("cls_active_account", acc.id);
  });
}

async function openCenter(page) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="players"]');
  await page.click("#btn-training-entry");
  await page.waitForSelector("#screen-training.active [data-tc-form] select", { timeout: 20000 });
}

/** Move every running session into the past (the game was closed for a day) and reopen. */
async function timePasses(page) {
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem("cls_accounts_v1"));
    const t = store.accounts[0].training;
    t.sessions = t.sessions.map((s) => ({ ...s, startedAt: s.startedAt - 9 * 3600e3 * 24, completesAt: s.completesAt - 9 * 3600e3 * 24 }));
    localStorage.setItem("cls_accounts_v1", JSON.stringify(store));
  });
  await openCenter(page);
}

/** Pick the first card + camp that offers something to study; returns { playerId, campId, skills }. */
async function pickStudyable(page) {
  const players = await page.$$eval("[data-tc-player] option:not([value=''])", (os) => os.map((o) => o.value));
  for (const playerId of players) {
    await page.selectOption("[data-tc-player]", playerId);
    for (const campId of ["shooting", "inside", "playmaking", "defense"]) {
      await page.click(`[data-tc-camp="${campId}"]`);
      const skills = await page.$$eval("[data-tc-skill]:not([data-tc-skill=''])", (bs) => bs.map((b) => b.dataset.tcSkill));
      if (skills.length >= 2) return { playerId, campId, skills };
    }
  }
  return null;
}

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await seed(page);
  await openCenter(page);

  const pick = await pickStudyable(page);
  check(`[${name}] a real card has moves to study in some camp`, !!pick, pick ? `${pick.playerId} / ${pick.campId}: ${pick.skills.join(", ")}` : "none");
  const { playerId, campId, skills } = pick;
  const [skill, other] = skills;

  const before = await account(page);
  check(`[${name}] attribute chips are there while training an attribute`, (await page.$("[data-tc-attr]")) !== null);
  await page.click(`[data-tc-skill="${skill}"]`);
  check(`[${name}] a REAL click on a move selects it and the attribute chips go away`, (await page.$eval(`[data-tc-skill="${skill}"]`, (b) => b.classList.contains("on"))) && (await page.$("[data-tc-attr]")) === null);
  const durText = await page.$eval('[data-tc-dur="warmup"]', (b) => b.textContent.replace(/\s+/g, " "));
  check(`[${name}] a duration says what it adds to the move`, (LANG === "en" ? /study \+10\/1200/ : /学习 \+10\/1200/).test(durText), durText);
  const studyText = await page.$eval("[data-tc-study]", (el) => el.textContent.replace(/\s+/g, " ").trim());
  check(`[${name}] the price is said plainly (the XP goes into the move, none into an attribute)`, LANG === "en" ? /none into an attribute/.test(studyText) : /不再加属性/.test(studyText), studyText.slice(0, 120));
  if (LANG === "en") check(`[${name}] English study row: no Chinese`, !CJK.test(studyText), studyText.slice(0, 100));
  await page.screenshot({ path: `${OUT}/${name}-form.png`, fullPage: false });

  await page.click('[data-tc-dur="warmup"]');
  await page.click("[data-tc-start]");
  await page.waitForSelector("[data-session]");
  let acc = await account(page);
  const session = acc.training.sessions[0];
  check(`[${name}] Start charges the camp's own gold (warm-up 20) and the session targets the move`, acc.gold === 4980 && session.skill === skill && session.xp === 0 && session.skillXp === 10, `gold ${acc.gold}, ${JSON.stringify({ skill: session.skill, xp: session.xp, skillXp: session.skillXp })}`);
  const slotText = await page.$eval("[data-tc-slots]", (el) => el.textContent.replace(/\s+/g, " "));
  check(`[${name}] the slot card names the move and never says "+0 XP"`, !/\+0 XP/.test(slotText) && (LANG === "en" ? /study \+10/.test(slotText) : /学习进度 \+10/.test(slotText)), slotText.slice(0, 140));

  await timePasses(page);
  await page.waitForSelector("[data-tc-claim]");
  await page.click("[data-tc-claim]");
  await page.waitForFunction(() => document.querySelector("[data-tc-toast]")?.textContent.trim().length > 0);
  const toast = await page.$eval("[data-tc-toast]", (el) => el.textContent.trim());
  acc = await account(page);
  const t = acc.cardMods[playerId]?.training || {};
  check(`[${name}] claiming shows the progress (10/1200), not a learned skill`, /10\/1200/.test(toast), toast);
  check(`[${name}] the progress is on the card and NO attribute moved`, t.progress?.[skill] === 10 && Object.values(t.attrs || {}).every((v) => v === 0) && Object.values(t.xp || {}).every((v) => v === 0), JSON.stringify({ progress: t.progress, attrs: t.attrs, xp: t.xp }));
  const logText = await page.$eval("[data-tc-log]", (el) => el.textContent.replace(/\s+/g, " "));
  check(`[${name}] the log line shows the move and its progress`, /10\/1200/.test(logText), logText.slice(0, 120));

  await openCenter(page);
  await page.selectOption("[data-tc-player]", playerId);
  await page.click(`[data-tc-camp="${campId}"]`);
  const chip = await page.$eval(`[data-tc-skill="${skill}"]`, (b) => b.textContent.replace(/\s+/g, " ").trim());
  check(`[${name}] after a reload the move's chip still shows 10/1200`, /10\/1200/.test(chip), chip);
  const otherChip = await page.$eval(`[data-tc-skill="${other}"]`, (b) => b.textContent.replace(/\s+/g, " ").trim());
  check(`[${name}] another move still shows 0/1200 (progress is per move)`, /0\/1200/.test(otherChip) && !/10\/1200/.test(otherChip), otherChip);

  // second study: 5 short of the finish line -> a warm-up (+10) learns it
  await page.evaluate(([pid, sk]) => {
    const store = JSON.parse(localStorage.getItem("cls_accounts_v1"));
    store.accounts[0].cardMods[pid].training.progress[sk] = 1195;
    localStorage.setItem("cls_accounts_v1", JSON.stringify(store));
  }, [playerId, skill]);
  await openCenter(page);
  await page.selectOption("[data-tc-player]", playerId);
  await page.click(`[data-tc-camp="${campId}"]`);
  await page.click(`[data-tc-skill="${skill}"]`);
  await page.click('[data-tc-dur="warmup"]');
  await page.click("[data-tc-start]");
  await page.waitForSelector("[data-session]");
  await timePasses(page);
  await page.click("[data-tc-claim]");
  await page.waitForFunction(() => document.querySelector("[data-tc-toast]")?.textContent.trim().length > 0);
  const toast2 = await page.$eval("[data-tc-toast]", (el) => el.textContent.trim());
  acc = await account(page);
  const t2 = acc.cardMods[playerId]?.training || {};
  check(`[${name}] at the finish line the card LEARNS it (the toast says so)`, LANG === "en" ? /^Learned/.test(toast2) : /学会了/.test(toast2), toast2);
  check(`[${name}] the move is on the card, the progress record is gone`, (acc.cardMods[playerId].skills || []).includes(skill) && (t2.skills || []).includes(skill) && !(skill in (t2.progress || {})), JSON.stringify({ skills: acc.cardMods[playerId].skills, progress: t2.progress }));
  await openCenter(page);
  await page.selectOption("[data-tc-player]", playerId);
  await page.click(`[data-tc-camp="${campId}"]`);
  check(`[${name}] a learned move is no longer a study target`, (await page.$(`[data-tc-skill="${skill}"]`)) === null);
  await page.screenshot({ path: `${OUT}/${name}-after.png`, fullPage: false });

  check(`[${name}] no horizontal overflow`, await noOverflow(page));
  check(`[${name}] no page errors`, errors.length === 0, errors.join(" | "));
  check(`[${name}] gold was only ever spent by the camp's own prices`, (await account(page)).gold === 5000 - 40, `gold ${(await account(page)).gold}`);
  void before;
  await ctx.close();
}
await browser.close();
console.log(failed ? `\nFAILED ${failed}` : "\nALL PASS");
process.exit(failed ? 1 : 0);
