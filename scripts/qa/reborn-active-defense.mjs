// Browser smoke for AS3 / AS4, first slice: the basic defensive moves every player has, and the better version a skill gives (experimental, ?exp=askills). Real flow, real engine: a new Reborn run made a starter who owns "Lockdown",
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
async function makeDefender(page, skillId = "lockdown") {
  await page.evaluate(async (skill) => {
    const { readRootSave, writeRootSave } = await import("/js/data/saveRoot.js");
    const { normalizeAwakeningState } = await import("/js/career/player/signatureAwakening.js");
    const root = readRootSave();
    root.reborn.player.coachTrust = 85;
    root.reborn.player.awakening = normalizeAwakeningState(root.reborn.player.awakening);
    if (skill) root.reborn.player.awakening.awakened.push({ skillId: skill, source: "awakened", game: 1, season: 1997, evidence: {} });
    writeRootSave(root);
  }, skillId);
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
  const seen = { defense: [], bubbles: [], pressed: false };
  const started = Date.now();
  while (Date.now() - started < 120000) {
    const info = await page.evaluate(() => {
      const el = document.querySelector(".reborn-agency-defense");
      if (el && el.getClientRects().length) {
        const box = el.getBoundingClientRect();
        const opts = [...el.querySelectorAll("[data-option]")];
        return { defense: { text: el.textContent.replace(/\s+/g, " ").trim(), ids: opts.map((o) => o.dataset.option), heights: opts.map((o) => Math.round(o.getBoundingClientRect().height)), fits: box.left >= 0 && box.right <= window.innerWidth + 1, fitsHeight: box.top >= 0 && box.bottom <= window.innerHeight + 1, geometry: (() => { const out = []; for (let n = el; n && n !== document.body && out.length < 6; n = n.parentElement) { const r = n.getBoundingClientRect(); const c = getComputedStyle(n); out.push(`${n.tagName.toLowerCase()}.${String(n.className).split(" ")[0]} top ${Math.round(r.top)} h ${Math.round(r.height)} (scroll ${n.scrollHeight}/${n.clientHeight}) pos ${c.position} oy ${c.overflowY} maxh ${c.maxHeight}`); } return `viewport ${window.innerWidth}x${window.innerHeight}; ` + out.join(" < "); })(), tier: el.closest("[data-tier]")?.dataset.tier || null } };
      }
      const bub = document.querySelector(".reborn-bubble");
      if (bub && bub.getClientRects().length && bub.querySelector('[data-option="gamble"]')) {
        const opts = [...bub.querySelectorAll("[data-option]")];
        const r = bub.getBoundingClientRect();
        return { bubble: { text: bub.textContent.replace(/\s+/g, " ").trim(), ids: opts.map((o) => o.dataset.option), chips: opts.map((o) => o.textContent.replace(/\s+/g, " ").trim()), titles: opts.map((o) => o.title).join(" | "), heights: opts.map((o) => Math.round(o.getBoundingClientRect().height)), fits: r.left >= 0 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1 } };
      }
      return { other: !!document.querySelector(".reborn-agency, .reborn-takeover-dialog, .reborn-bubble") };
    });
    if (info.defense) {
      const d = info.defense;
      const first = seen.noOverflow === undefined; // the first panel that offers the press (an earlier bubble may have used it, and then it is cooling down)
      seen.defense.push(d);
      if (first && d.ids.includes("press") && shot) {
        seen.noOverflow = await noOverflow(page);
        seen.low = await lowContrast(page, ".reborn-agency-defense", ["h2", "p", ".reborn-takeover-label", ".reborn-takeover-desc"], 4.5);
        await shoot(page, shot);
      }
      const pick = d.ids.includes(answer) ? answer : d.ids.includes("stay") ? "stay" : d.ids[0];
      if (pick === "press" || pick === "box") seen.pressed = true;
      await page.click(`.reborn-agency-defense [data-option="${pick}"]`).catch(() => {});
    } else if (info.bubble) {
      // L1: what an ordinary hero is asked in. Looked at once (a bubble times out by itself), then answered by clicking.
      const b = info.bubble;
      const first = !seen.bubbles.length;
      seen.bubbles.push(b);
      if (first && b.ids.includes("press") && shot) {
        seen.bubbleLow = await lowContrast(page, ".reborn-bubble", ["p", ".reborn-bubble-hint"], 4.5);
        await shoot(page, shot.replace(".png", "-bubble.png"));
      }
      const pick = b.ids.includes(answer) ? answer : b.ids.includes("stay") ? "stay" : b.ids[0];
      if (pick === "press" || pick === "box" || pick === "rim") seen.pressed = true;
      await page.click(`.reborn-bubble [data-option="${pick}"]`).catch(() => {});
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
  check(`[${tag}] the basic moves come first, then the gamble and staying home`, d.ids.join() === "press,rim,box,gamble,stay", d.ids.join());
  check(`[${tag}] the skill's version is marked as a skill, the others as basic moves`, LANG === "en" ? /Skill · .{0,8}Lockdown/.test(d.text) && /Basic move · anyone/.test(d.text) : /专业主动技能 · 「铁壁盯防」/.test(d.text) && /基础操作 · 所有球员可用/.test(d.text), d.text.slice(0, 160));
  check(`[${tag}] the whole panel fits the screen height, so every option can be reached`, d.fitsHeight, d.geometry);
  check(`[${tag}] it says what it is and what it costs`, LANG === "en" ? /Press the ball.*Lockdown.*−5 stamina · 8-possession cooldown/.test(d.text) : /持球压迫.*体力 −5 · 冷却 8 个对手回合/.test(d.text), d.text.slice(0, 220));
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

/** A hero with NO skill, experiment on: the basic moves are there, said to be basic; he can take one; the report says what it did. */
async function basic(tag, width, height) {
  const { page, errors } = await startReborn(browser, { base: `${BASE}?exp=askills`, lang: LANG, width, height, seedName: "ad-qa-basic", accountId: `qa-adb-${tag}` });
  await makeDefender(page, null);
  let hit = null;
  let n = 0;
  for (; n < MAX_GAMES * 2 && !hit; n++) {
    const seen = await game(page, { answer: "box", tag, shot: `${OUT}/${tag}-basic-panel.png` });
    if (seen.defense.some((d) => d.ids.includes("press")) || seen.bubbles.some((b) => b.ids.includes("press"))) hit = seen;
  }
  check(`[${tag}/basic] a hero with no skill is offered the basic moves`, !!hit, hit ? `game ${n}` : "never");
  if (!hit) { await page.close(); return; }
  const panel = hit.defense.find((x) => x.ids.includes("press"));
  const bubble = hit.bubbles.find((x) => x.ids.includes("press"));
  const text = panel ? panel.text : `${bubble.titles} | ${bubble.chips.join(" | ")}`;
  console.log(`   [${tag}/basic] what he was asked in: ${panel ? "the L2 panel" : "the L1 bubble"}`);
  check(`[${tag}/basic] they are marked as basic moves, not as skills`, LANG === "en" ? /Basic move · anyone/.test(text) && !/Skill ·/.test(text) : /基础操作 · 所有球员可用/.test(text) && !/专业主动技能/.test(text), text.slice(0, 200));
  if (bubble) {
    check(`[${tag}/basic] every chip has a real label (no raw ids)`, bubble.chips.every((c) => !/(^|\s)(press|rim|box)$/.test(c)), bubble.chips.join(" | "));
    check(`[${tag}/basic] the bubble fits the screen, chips at least 44px`, bubble.fits && bubble.heights.every((h) => h >= 44), `${bubble.fits} ${bubble.heights.join()}`);
    check(`[${tag}/basic] the bubble's text reads (4.5:1)`, (hit.bubbleLow || []).length === 0, (hit.bubbleLow || []).join(" | "));
  } else {
    check(`[${tag}/basic] the panel fits the screen`, panel.fitsHeight, panel.geometry);
    check(`[${tag}/basic] every line of text reads (4.5:1)`, (hit.low || []).length === 0, (hit.low || []).join(" | "));
  }
  check(`[${tag}/basic] nothing overflows sideways`, panel ? hit.noOverflow === true : true);
  if (LANG === "en") check(`[${tag}/basic] no Chinese in the English text`, !CJK.test(text));
  check(`[${tag}/basic] he took a basic move by clicking`, hit.pressed);
  const line = hit.lines.find((l) => (LANG === "en" ? /basic defense|boxed out|rebound/ : /基本功|卡位/).test(l));
  check(`[${tag}/basic] after the game the report names his basics`, !!line, line || hit.lines.join(" | ") || "(no line)");
  check(`[${tag}/basic] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}

const ONLY = process.env.QA_ONLY || ""; // QA_ONLY=mobile: just the phone runs (a quick re-check of a layout fix)
if (!ONLY) await on("desktop", 1440, 900);
await on("mobile", 390, 844);
if (!ONLY) await basic("desktop", 1440, 900);
await basic("mobile", 390, 844);
if (!ONLY) await off("desktop", 1440, 900);
await browser.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
