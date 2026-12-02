// Browser smoke for AS4 (the offence's half) + AS5, first batch: the offensive glass and the screen he sets (experimental, ?exp=askills). Real flow, real engine: a new Reborn run made
// a starter CENTER (Robert Parish), Full control, games played by clicking until the question offers "Crash the glass" and "Set a screen". Both are looked at (what they are, what they
// cost, 44px, fits the screen, 4.5:1), TAKEN by click, and the post-game report must tell what they did. A guard must not be asked about either (the rules are pinned in tests).
// Usage: node scripts/qa/reborn-offense-moves.mjs [outDir] [baseUrl] [zh|en]     QA_ONLY=mobile: just the phone
// A point guard and the third move (run the offence): QA_PICK=Stockton QA_MOVES=organize node scripts/qa/reborn-offense-moves.mjs ...   (defaults: Parish, crash + setscreen)
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, lowContrast, noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, startReborn } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-offense-moves";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const MAX_GAMES = 12;
const PICK = new RegExp(process.env.QA_PICK || "Parish");
const MOVES = (process.env.QA_MOVES || "crash,setscreen").split(",");
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
const report = (page) => page.$eval(".reborn-report", (el) => el.textContent.replace(/\s+/g, " ").trim()).catch(() => "");

async function makeStarter(page) {
  await page.evaluate(async () => {
    const { readRootSave, writeRootSave } = await import("/js/data/saveRoot.js");
    const root = readRootSave();
    root.reborn.player.coachTrust = 85;
    writeRootSave(root);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
  await page.click('.reborn-identity [data-mode="full"]');
}

/** What is on the screen as an OFFENCE question (a panel or a bubble), or null. */
const look = (page) => page.evaluate(() => {
  const vis = (el) => el && el.getClientRects().length;
  const panel = [...document.querySelectorAll(".reborn-agency")].find((el) => vis(el) && !el.classList.contains("reborn-agency-defense"));
  const bubble = document.querySelector(".reborn-bubble");
  const el = panel || (vis(bubble) && !bubble.querySelector('[data-option="gamble"]') ? bubble : null);
  if (!el) return { defense: !!document.querySelector(".reborn-agency-defense, .reborn-bubble") };
  const opts = [...el.querySelectorAll("[data-option]")];
  const box = (panel ? panel.closest(".reborn-takeover-dialog") || panel : el).getBoundingClientRect();
  return {
    kind: panel ? "panel" : "bubble",
    ids: opts.map((o) => o.dataset.option),
    chips: opts.map((o) => o.textContent.replace(/\s+/g, " ").trim()),
    titles: opts.map((o) => o.title).join(" | "),
    text: el.textContent.replace(/\s+/g, " ").trim(),
    heights: opts.map((o) => Math.round(o.getBoundingClientRect().height)),
    fitsW: box.left >= 0 && box.right <= window.innerWidth + 1,
    fitsH: box.top >= 0 && box.bottom <= window.innerHeight + 1,
    geometry: `top ${Math.round(box.top)} h ${Math.round(box.height)} bottom ${Math.round(box.bottom)} of ${window.innerHeight}; content ${(panel || el).scrollHeight} in ${(panel || el).clientHeight}`,
    scrolls: (panel || el).scrollHeight > (panel || el).clientHeight + 1,
  };
});

/** Play one game by clicking. Offence questions with a move on offer are looked at once per kind, then answered with `prefer`. */
async function game(page, { prefer, tag }) {
  const before = await report(page);
  await page.click("[data-play]");
  const seen = { asks: [], used: [], low: {} };
  const started = Date.now();
  while (Date.now() - started < 60000) {
    const info = await look(page);
    if (info.ids) {
      const moves = info.ids.filter((i) => MOVES.includes(i));
      if (moves.length) {
        const form = info.kind;
        if (!seen.asks.some((a) => a.kind === form)) {
          seen.asks.push(info);
          seen.low[form] = await lowContrast(page, form === "panel" ? ".reborn-agency" : ".reborn-bubble", form === "panel" ? ["h2", "p", ".reborn-takeover-label", ".reborn-takeover-desc"] : ["p", ".reborn-bubble-hint"], 4.5);
          seen.noOverflow = await noOverflow(page);
          await shoot(page, `${OUT}/${tag}-${form}-${seen.asks.length}.png`);
        }
        const pick = moves.includes(prefer) ? prefer : moves[0];
        seen.used.push(pick);
        await page.click(`${info.kind === "panel" ? ".reborn-agency" : ".reborn-bubble"} [data-option="${pick}"]`).catch(() => {});
      } else await page.click('.reborn-takeover-option[data-option="pass"], .reborn-takeover-option[data-option="stay"], .reborn-bubble [data-option]').catch(() => {});
    } else if (info.defense) await page.click('.reborn-takeover-option[data-option="stay"], .reborn-bubble [data-option="stay"], .reborn-takeover-option, .reborn-bubble [data-option]').catch(() => {});
    const now = await report(page);
    const playBtn = await page.$("[data-play]");
    if (now && now !== before && (!playBtn || !(await playBtn.isDisabled()))) break;
    await page.waitForTimeout(150);
  }
  seen.crashLines = await page.$$eval("[data-testid=offense-feedback]", (els) => els.map((e) => e.textContent.trim()));
  seen.screenLines = await page.$$eval("[data-testid=teamplay-feedback]", (els) => els.map((e) => e.textContent.trim()));
  return seen;
}

async function run(tag, width, height) {
  const { page, errors } = await startReborn(browser, { base: `${BASE}?exp=askills`, lang: LANG, width, height, seedName: process.env.QA_SEED || "of-qa", accountId: `qa-of-${tag}`, pick: PICK, transformRoster: process.env.QA_SHOOTER ? (rows) => rows.map((r) => (new RegExp(process.env.QA_SHOOTER).test(r.name) ? { ...r, tp: 0.46, tpa: 8, fga: 13, fg: 0.5 } : r)) : null });
  await makeStarter(page);
  const asks = [];
  const used = new Set();
  let crashLine = null;
  let screenLine = null;
  let cutLine = null;
  let n = 0;
  for (; n < MAX_GAMES && !(asks.length >= 2 && crashLine && screenLine); n++) {
    const seen = await game(page, { prefer: n % 2 === 0 ? "setscreen" : "crash", tag });
    for (const a of seen.asks) asks.push({ ...a, low: seen.low[a.kind], noOverflow: seen.noOverflow });
    for (const u of seen.used) used.add(u);
    crashLine ||= seen.crashLines[0];
    screenLine ||= seen.screenLines.find((l) => (LANG === "en" ? /screen for|screened for/i : /掩护/).test(l));
    cutLine ||= seen.screenLines.find((l) => (LANG === "en" ? /you cut/i : /你空切/).test(l));
  }
  check(`[${tag}] he is offered ${MOVES.join(" and ")} within ${MAX_GAMES} games`, MOVES.some((m) => used.has(m) || asks.some((a) => a.ids.includes(m))), `${n} games, ${asks.length} looks`);
  if (MOVES.includes("setscreen")) check(`[${tag}] and the screen too`, asks.some((a) => a.ids.includes("setscreen")));
  if (!asks.length) { await page.close(); return; }
  for (const a of asks) {
    const where = `${tag}/${a.kind}`;
    check(`[${where}] no more than 8 options (the keys), "keep reading" last`, a.ids.length <= 8 && a.ids.at(-1) === "pass", a.ids.join());
    if (a.kind === "panel") {
      check(`[${where}] the panel stays on the screen (it scrolls inside itself if it must), so every option can be reached`, a.fitsH, a.geometry);
      if (a.scrolls) console.log(`NOTE [${where}] scrolls inside: ${a.geometry}`);
      check(`[${where}] every option is at least 44px`, a.heights.every((h) => h >= 44), a.heights.join());
      check(`[${where}] the moves say what they are and what they cost`, LANG === "en"
        ? /Space the floor[\s\S]*Basic move · anyone[\s\S]*−5 stamina · 8-possession cooldown/.test(a.text) || /Crash the glass[\s\S]*Basic move · anyone[\s\S]*−5 stamina · 8-possession cooldown/.test(a.text) || /Cut to the rim[\s\S]*Basic move · anyone[\s\S]*−5 stamina · 8-possession cooldown/.test(a.text) || /Run the offence[\s\S]*Basic move · anyone[\s\S]*−5 stamina · 8-possession cooldown/.test(a.text) || /Set a screen[\s\S]*Basic move · anyone[\s\S]*−5 stamina · 8-possession cooldown/.test(a.text)
        : /(冲抢进攻篮板|主动掩护|组织进攻|空切篮下|拉开接应)[\s\S]*基础操作 · 所有球员可用[\s\S]*体力 −5 · 冷却 8 个回合/.test(a.text), a.text.slice(0, 120) + " ... " + a.text.slice(-380));
    } else {
      check(`[${where}] every chip is a real label (no raw ids), 44px, and the bubble fits`, a.chips.every((c) => !/(^|\s)(crash|setscreen|organize|cut|space|press|rim|box)$/.test(c)) && a.heights.every((h) => h >= 44) && a.fitsW, a.chips.join(" | "));
      check(`[${where}] the tooltips say it is a basic move`, LANG === "en" ? /Basic move · anyone/.test(a.titles) : /基础操作 · 所有球员可用/.test(a.titles), a.titles.slice(0, 120));
    }
    check(`[${where}] every line of text reads (4.5:1)`, (a.low || []).length === 0, (a.low || []).join(" | "));
    check(`[${where}] nothing overflows sideways`, a.noOverflow === true);
    if (LANG === "en") check(`[${where}] no Chinese in the English text`, !CJK.test(`${a.text} ${a.titles}`));
  }
  check(`[${tag}] he took the moves by clicking`, used.size >= 1, [...used].join());
  if (used.has("crash")) {
    check(`[${tag}] after the game the glass is reported`, !!crashLine, crashLine || "(no line)");
    if (LANG === "en" && crashLine) check(`[${tag}] and the line has no Chinese`, !CJK.test(crashLine), crashLine);
  }
  if (used.has("organize") || used.has("space")) {
    check(`[${tag}] after the game running the offence is reported`, !!crashLine, crashLine || "(no line)");
    if (LANG === "en" && crashLine) check(`[${tag}] and the line has no Chinese`, !CJK.test(crashLine), crashLine);
  }
  if (used.has("setscreen")) {
    check(`[${tag}] after the game the screen he set is told as HIS screen`, !!screenLine, screenLine || "(no line)");
    if (LANG === "en" && screenLine) check(`[${tag}] and that line has no Chinese`, !CJK.test(screenLine), screenLine);
  }
  if (used.has("cut")) {
    check(`[${tag}] after the game the cut is told, and who ran the pick and roll`, !!cutLine, cutLine || "(no line)");
    if (LANG === "en" && cutLine) check(`[${tag}] and that line has no Chinese`, !CJK.test(cutLine), cutLine);
  }
  check(`[${tag}] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}

const ONLY = process.env.QA_ONLY || "";
if (!ONLY) await run("desktop", 1440, 900);
await run("mobile", 390, 844);
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
