// Browser smoke for AS3, first slice: the ordinary defensive skill (experimental, ?exp=askills). Real flow, real engine: a new Reborn run made a starter who owns "Lockdown",
// Full control, games played by clicking, until the defensive panel offers "Press the ball" in front of the gamble. The panel is checked (the skill's own name, the price in
// stamina and cooldown, 44px options, fits, 4.5:1), taken by CLICK, and the post-game line must say what it did (that cooldown is pinned in tests/rebornActiveDefense.test.js; a browser run only meets two questions that close together by luck). Then the same hero with the experiment OFF: six games, never offered.
// Usage: node scripts/qa/reborn-active-defense.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, lowContrast, noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, startReborn } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-active-defense";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const MAX_GAMES = 14;
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
const report = (page) => page.$eval(".reborn-report", (el) => el.textContent.replace(/\s+/g, " ").trim()).catch(() => "");

/** The run becomes a starter who owns Lockdown (the one defensive skill every hero can hold), then Full control. */
async function makeDefender(page) {
  await page.evaluate(async () => {
    const { readRootSave, writeRootSave } = await import("/js/data/saveRoot.js");
    const { normalizeAwakeningState } = await import("/js/career/player/signatureAwakening.js");
    const root = readRootSave();
    root.reborn.player.coachTrust = 85;
    root.reborn.player.awakening = normalizeAwakeningState(root.reborn.player.awakening);
    root.reborn.player.awakening.awakened.push({ skillId: "lockdown", source: "awakened", game: 1, season: 1997, evidence: {} });
    writeRootSave(root);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
  await page.click('.reborn-identity [data-mode="full"]');
}

/** Play one game by clicking; a defensive panel is looked at and answered with `answer` ("press" | "stay" | "gamble"). Returns what was seen. */
async function game(page, { answer, tag, shot }) {
  const before = await report(page);
  await page.click("[data-play]");
  const seen = { defense: [], pressed: false };
  const started = Date.now();
  while (Date.now() - started < 120000) {
    const info = await page.evaluate(() => {
      const el = document.querySelector(".reborn-agency-defense");
      if (el && el.getClientRects().length) {
        const box = el.getBoundingClientRect();
        const opts = [...el.querySelectorAll("[data-option]")];
        return { defense: { text: el.textContent.replace(/\s+/g, " ").trim(), ids: opts.map((o) => o.dataset.option), heights: opts.map((o) => Math.round(o.getBoundingClientRect().height)), fits: box.left >= 0 && box.right <= window.innerWidth + 1, tier: el.closest("[data-tier]")?.dataset.tier || null } };
      }
      return { other: !!document.querySelector(".reborn-agency, .reborn-takeover-dialog, .reborn-bubble") };
    });
    if (info.defense) {
      const d = info.defense;
      const first = !seen.defense.length;
      seen.defense.push(d);
      if (first && d.ids.includes("press") && shot) {
        seen.noOverflow = await noOverflow(page);
        seen.low = await lowContrast(page, ".reborn-agency-defense", ["h2", "p", ".reborn-takeover-label", ".reborn-takeover-desc"], 4.5);
        await shoot(page, shot);
      }
      const pick = d.ids.includes(answer) ? answer : d.ids.includes("stay") ? "stay" : d.ids[0];
      if (pick === "press") seen.pressed = true;
      await page.click(`.reborn-agency-defense [data-option="${pick}"]`).catch(() => {});
    } else if (info.other) await page.click('.reborn-takeover-option[data-option="pass"], .reborn-takeover-option, .reborn-bubble [data-option]').catch(() => {});
    const now = await report(page);
    const playBtn = await page.$("[data-play]");
    if (now && now !== before && (!playBtn || !(await playBtn.isDisabled()))) break;
    await page.waitForTimeout(150);
  }
  seen.lines = await page.$$eval("[data-testid=defense-feedback]", (els) => els.map((e) => e.textContent.trim()));
  return seen;
}

async function on(tag, width, height) {
  const { page, errors } = await startReborn(browser, { base: `${BASE}?exp=askills`, lang: LANG, width, height, seedName: "ad-qa", accountId: `qa-ad-${tag}` });
  await makeDefender(page);
  let hit = null;
  let n = 0;
  for (; n < MAX_GAMES && !hit; n++) {
    const seen = await game(page, { answer: "press", tag, shot: `${OUT}/${tag}-panel.png` });
    if (seen.defense.some((d) => d.ids.includes("press"))) hit = seen;
  }
  check(`[${tag}] the panel offers the press within ${MAX_GAMES} games for a starter who owns Lockdown`, !!hit, hit ? `game ${n}` : "never");
  if (!hit) { await page.close(); return; }
  const d = hit.defense.find((x) => x.ids.includes("press"));
  check(`[${tag}] the skill is in front of the gamble`, d.ids.join().startsWith("press,gamble,stay"), d.ids.join());
  check(`[${tag}] it says what it is and what it costs`, LANG === "en" ? /Press the ball.*Lockdown.*Costs 5 stamina, then 8 of their possessions before you can again/.test(d.text) : /持球压迫.*体力 −5，之后 8 个对手回合内不能再用/.test(d.text), d.text.slice(0, 220));
  check(`[${tag}] it is a compact panel that fits the screen`, d.tier === "L2" && d.fits, `tier ${d.tier} fits ${d.fits}`);
  check(`[${tag}] every option is at least 44px tall`, d.heights.every((h) => h >= 44), d.heights.join());
  check(`[${tag}] nothing overflows sideways`, hit.noOverflow === true);
  check(`[${tag}] every line of text reads (4.5:1)`, (hit.low || []).length === 0, (hit.low || []).join(" | "));
  if (LANG === "en") check(`[${tag}] no Chinese in the English panel`, !CJK.test(d.text), d.text.slice(0, 90));
  check(`[${tag}] he pressed it by clicking`, hit.pressed);
  const line = hit.lines.find((l) => (LANG === "en" ? /ball handler/ : /持球人/).test(l));
  check(`[${tag}] after the game the report says what it did`, !!line, line || hit.lines.join(" | ") || "(no line)");
  if (LANG === "en" && line) check(`[${tag}] and the line has no Chinese`, !CJK.test(line), line);
  check(`[${tag}] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}

async function off(tag, width, height) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "ad-qa", accountId: `qa-ad-off-${tag}` });
  await makeDefender(page);
  let offered = 0;
  for (let i = 0; i < 6; i++) {
    const seen = await game(page, { answer: "press", tag });
    if (seen.defense.some((d) => d.ids.includes("press") || d.ids.includes("rim"))) offered += 1;
  }
  check(`[${tag}/off] six games with the same Lockdown hero: no skill option, ever`, offered === 0, `offered in ${offered}`);
  check(`[${tag}/off] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}

await on("desktop", 1440, 900);
await on("mobile", 390, 844);
await off("desktop", 1440, 900);
await browser.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
