// Browser smoke for Star Surge (experimental, ?exp=surge). Real flow, real engine: a new Reborn run made a starter, games played by clicking; `?surge-start=12` starts each game
// with the meter full so the question is certain (a natural fill is about a third of a quiet hero's games, and is covered by the measurement, not by this smoke). The question is checked (content, price said plainly, 44px options, fits the screen), taken, and
// the post-game line must say what happened. Then the same with the experiment OFF: no question, no note, no surge line in any game.
// Usage: node scripts/qa/reborn-surge.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, lowContrast, noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, startReborn, visible } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-surge";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const MAX_GAMES = 14;
const KIND = process.env.QA_KIND || ""; // glass / perimeter / playmaking: force the kind of the takeover (?surge-kind=) and expect ITS words
const KIND_RE = { glass: [/Glass Surge is ready.*Own the glass.*\+4 fatigue/, /篮板爆发已就绪.*统治篮板.*\+4 疲劳/, /^Glass Surge: (Q\d|OT\d), \d+ possessions of it — \d+ rebounds/, /^篮板爆发：(Q\d|OT\d)，持续 \d+ 个回合——\d+ 个篮板/], perimeter: [/Perimeter Defense Surge is ready.*Lock down the ball.*\+4 fatigue/, /外线防守爆发已就绪.*全力扑防.*\+4 疲劳/, /^Perimeter Defense Surge: (Q\d|OT\d), \d+ possessions of it — \d+ steals/, /^外线防守爆发：(Q\d|OT\d)，持续 \d+ 个回合——\d+ 次抢断/], playmaking: [/Playmaking Surge is ready.*Run the offence.*\+4 fatigue/, /组织爆发已就绪.*掌控进攻.*\+4 疲劳/, /^Playmaking Surge: (Q\d|OT\d), \d+ possessions of it — \d+ assists/, /^组织爆发：(Q\d|OT\d)，持续 \d+ 个回合——\d+ 次助攻/] }[KIND];
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
const report = (page) => page.$eval(".reborn-report", (el) => el.textContent.replace(/\s+/g, " ").trim()).catch(() => "");

/** A new hero starts at trust 25 and hardly plays, so his meter never fills (measured): the run is made a starter first, as the other Reborn smokes do. */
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
}

/** Play one game by clicking. A surge question is looked at and answered with `answer` ("surge" | "hold" | "escape"); any other question gets its first option. */
async function game(page, { answer, tag, shot }) {
  const before = await report(page);
  await page.click("[data-play]");
  const seen = { surge: null, others: 0 };
  const started = Date.now();
  while (Date.now() - started < 120000) {
    const info = await page.evaluate((choice) => {
      const dlg = document.querySelector(".reborn-takeover-dialog.reborn-surge");
      if (dlg && dlg.getClientRects().length) {
        const box = dlg.getBoundingClientRect();
        const opts = [...dlg.querySelectorAll("[data-option]")];
        const lines = [...dlg.querySelectorAll(".reborn-takeover-label")].map((l) => Math.round(l.getBoundingClientRect().height / parseFloat(getComputedStyle(l).lineHeight === "normal" ? parseFloat(getComputedStyle(l).fontSize) * 1.2 : getComputedStyle(l).lineHeight)));
        const out = { lines, text: dlg.textContent.replace(/\s+/g, " ").trim(), heights: opts.map((o) => Math.round(o.getBoundingClientRect().height)), ids: opts.map((o) => o.dataset.option), fits: box.left >= 0 && box.right <= window.innerWidth + 1 && box.top >= 0 && box.bottom <= window.innerHeight + 1, tier: dlg.closest("[data-tier]")?.dataset.tier || null, vw: window.innerWidth };
        return { surge: out };
      }
      return { other: !!document.querySelector(".reborn-agency, .reborn-takeover-dialog, .reborn-bubble") };
    }, answer);
    if (info.surge) {
      if (!seen.surge) {
        seen.surge = info.surge;
        if (shot) await shoot(page, shot);
        seen.noOverflow = await noOverflow(page);
        seen.low = await lowContrast(page, ".reborn-surge", ["h2", "p", ".reborn-takeover-label", ".reborn-takeover-desc"], 4.5);
      }
      if (answer === "escape") await page.keyboard.press("Escape");
      else await page.click(`.reborn-surge [data-option="${answer}"]`).catch(() => {});
    } else if (info.other) {
      seen.others += 1;
      await page.click('.reborn-takeover-option[data-option="pass"], .reborn-takeover-option, .reborn-bubble [data-option]').catch(() => {});
    }
    const now = await report(page);
    const playBtn = await page.$("[data-play]");
    if (now && now !== before && (!playBtn || !(await playBtn.isDisabled()))) { seen.report = now; break; }
    await page.waitForTimeout(150);
  }
  if (!seen.report) throw new Error(`${tag}: game did not finish`);
  seen.line = await page.$eval('[data-testid="surge-feedback"]', (el) => el.textContent.trim()).catch(() => null);
  return seen;
}

async function on(tag, width, height) {
  const { page, errors } = await startReborn(browser, { base: `${BASE}?exp=surge&surge-start=12${KIND ? `&surge-kind=${KIND}` : ""}`, lang: LANG, width, height, seedName: "surge-qa", accountId: `qa-surge-${tag}` });
  await makeStarter(page);
  check(`[${tag}] the home says the experiment is on`, await visible(page, '[data-testid="exp-surge"]'), (await page.$eval('[data-testid="exp-surge"]', (e) => e.textContent).catch(() => "")).slice(0, 80));
  let got = null;
  let n = 0;
  for (; n < MAX_GAMES && !got; n++) {
    const seen = await game(page, { answer: "surge", tag, shot: `${OUT}/${tag}-question.png` });
    if (seen.surge) got = seen;
  }
  check(`[${tag}] the question comes within ${MAX_GAMES} games for a starter`, !!got, got ? `game ${n}` : "never");
  if (!got) { await page.close(); return null; }
  const q = got.surge;
  console.log(`   [${tag}] the question came in game ${n}`);
  check(`[${tag}] two choices, "take over" first`, q.ids.join() === "surge,hold", q.ids.join());
  check(`[${tag}] it says what the surge is and what it costs`, KIND_RE ? KIND_RE[LANG === "en" ? 0 : 1].test(q.text) : LANG === "en" ? /Star Surge is ready.*the ball is yours.*\+4 fatigue each.*teammates touch it less/.test(q.text) : /球星爆发已就绪.*球都在你手里.*\+4 疲劳.*队友会少碰球/.test(q.text), q.text.slice(0, 200));
  check(`[${tag}] it is a docked L2 panel and fits the screen`, q.tier === "L2" && q.fits, `tier ${q.tier} fits ${q.fits}`);
  check(`[${tag}] every option is at least 44px tall`, q.heights.every((h) => h >= 44), q.heights.join());
  check(`[${tag}] nothing overflows sideways with it open`, got.noOverflow === true);
  check(`[${tag}] each option's label stays on ONE line ("Take over" / "Not yet" are not broken in two)`, q.lines.every((n) => n === 1), q.lines.join());
  check(`[${tag}] every line of text in the question reads (4.5:1)`, (got.low || []).length === 0, (got.low || []).join(" | "));
  if (LANG === "en") check(`[${tag}] no Chinese in the English question`, !CJK.test(q.text), q.text.slice(0, 80));
  check(`[${tag}] after taking it over the report says what he did with it`, KIND_RE ? KIND_RE[LANG === "en" ? 2 : 3].test(got.line || "") : LANG === "en" ? /^Star Surge: you took the game over in (Q\d|OT\d) — \d possessions?, \d+ points on \d+\/\d+ shooting/.test(got.line || "") : /^球星爆发：(Q\d|OT\d)你接管了比赛——\d 个回合，\d+\/\d+ 命中拿下 \d+ 分/.test(got.line || ""), got.line || "(no line)");
  if (LANG === "en") check(`[${tag}] and the line has no Chinese`, !CJK.test(got.line || ""));
  await shoot(page, `${OUT}/${tag}-after.png`);
  // "Not yet": Esc is a plain no. The game still finishes, and the meter stays usable (it may be asked again).
  const notYet = await game(page, { answer: "escape", tag });
  check(`[${tag}] "not yet" (Esc) finishes the game normally`, !!notYet.report);
  check(`[${tag}] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
  return got;
}

async function off(tag, width, height) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "surge-qa", accountId: `qa-surge-off-${tag}` });
  check(`[${tag}/off] no experiment note on the home`, !(await visible(page, '[data-testid="exp-surge"]')));
  let asked = 0;
  let lines = 0;
  for (let i = 0; i < 6; i++) {
    const seen = await game(page, { answer: "hold", tag });
    if (seen.surge) asked += 1;
    if (seen.line) lines += 1;
  }
  check(`[${tag}/off] six games, no surge question, no surge line`, asked === 0 && lines === 0, `asked ${asked}, lines ${lines}`);
  check(`[${tag}/off] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}

await on("desktop", 1440, 900);
await on("mobile", 390, 844);
await off("desktop", 1440, 900);
await browser.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
