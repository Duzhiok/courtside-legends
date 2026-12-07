// Browser smoke for Skills M3a: skill study (career fragments) and the level-up announcement, on the real Reborn screen.
// Real flow: signed-in account -> new historical Reborn -> an awakened, equipped dream_shake at 97 XP and 5 fragments -> buy a PRACTICE
// study with a REAL click -> play one game in Auto mode -> the level-up banner appears (97 + a lone use is 99 WITHOUT the x1.5 and 100 with
// it, so the banner itself proves the multiplier ran), the XP gained equals round(min(6, 2 x uses + makes) x 1.5) of the engine's own
// count, the report names the study -> a reload keeps XP and the study. Also: if the identity has a move it could go for, a LEARN study
// is bought by click and the awakening progress shows "2" needed. Desktop 1440 + mobile 390.
// Usage: node scripts/qa/reborn-study.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-study";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const urlFor = (n) => `${BASE}${BASE.includes("?") ? "&" : "?"}reborn-seed=study-qa-${n}`;
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};

const profText = (page) => page.$eval("[data-skill=dream_shake] [data-testid=proficiency]", (el) => el.textContent.trim()).catch(() => "");
const xpOf = (t) => Number((t.match(/(\d+)\s*(?:经验|XP)/) || [])[1]);
const balance = (page) => page.$eval("[data-fragment-balance]", (el) => Number(el.textContent)).catch(() => null);

async function playOne(page) {
  const before = await page.$eval(".reborn-report", (el) => el.textContent).catch(() => "");
  await page.click("[data-play]");
  const started = Date.now();
  while (Date.now() - started < 120000) {
    await page.evaluate(() => {
      const o = [...document.querySelectorAll(".reborn-takeover-dialog [data-option], .reborn-bubble [data-option]")].find((x) => !x.hidden && x.getClientRects().length > 0);
      o?.click();
    });
    const now = await page.$eval(".reborn-report", (el) => el.textContent).catch(() => "");
    const btn = await page.$("[data-play]");
    if (now && now !== before && (!btn || !(await btn.isDisabled()))) return;
    await page.waitForTimeout(150);
  }
  throw new Error("game did not finish");
}

const browser = await chromium.launch({ executablePath: EXE });

async function resume(page) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
}

async function session(width, height, tag, seedNo, learn = false) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
  await page.goto(urlFor(seedNo), { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("courtside.lang", l);
    localStorage.setItem("cls_guide_first_run_v1", "seen");
    const account = { id: "qa-study", name: "QA", createdAt: Date.now(), playerIds: [], coachIds: [], cardMods: {}, coachId: null, tacticId: "balanced", lastDailyDraw: null, drawHistory: [] };
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
    localStorage.setItem("cls_active_account", "qa-study");
  }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector(".reborn-create", { timeout: 20000 });
  await page.click('[data-reborn-destiny="historical"]');
  await page.waitForSelector(".reborn-create-pick", { timeout: 10000 });
  await page.click(".reborn-create-pick");
  await page.click(".reborn-create-confirm");
  await page.waitForSelector("[data-play]", { timeout: 20000 });
  await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("cls_root_v3"));
    const r = root.reborn;
    const year = r.season?.year || 1997;
    r.player.awakening = { version: 1, season: year, form: [], ready: [], awakened: [{ skillId: "dream_shake", source: "awakened", game: 1, season: year, evidence: {} }] };
    r.player.loadout = { version: 1, equipped: ["dream_shake"], known: ["dream_shake"], stats: {}, xp: { dream_shake: 97 }, settled: [] };
    r.player.fragments = { balance: 5, history: [] };
    localStorage.setItem("cls_root_v3", JSON.stringify(root));
  });
  await resume(page);
  await page.click('.reborn-identity [data-mode="auto"]').catch(() => {});
  const out = { errors, start: await profText(page), balanceStart: await balance(page) };
  if (learn) {
    // GO FOR A NEW MOVE: a REAL click on a move he does not have; the awakening progress then asks for 2 games for THAT move only
    const rowOf = (name) => page.$$eval(".reborn-awakening li", (els, n) => els.map((e) => e.textContent).find((t) => t.includes(n)) || "", name);
    const names = LANG === "en" ? { fade: "Fadeaway", rim: "Rim Protector" } : { fade: "后仰杀手", rim: "护框神" };
    out.rowBefore = await rowOf(names.fade);
    await page.locator(".reborn-fragments").scrollIntoViewIfNeeded();
    await page.locator("[data-study=fadeaway]").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${tag}-study-before.png`, fullPage: false });
    await page.click("[data-study=fadeaway]");
    await page.locator("[data-study-on]").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${tag}-study-after.png`, fullPage: false });
    out.on = await page.$eval("[data-study-on]", (el) => ({ text: el.textContent.trim(), id: el.dataset.studyOn, kind: el.dataset.studyKind })).catch(() => null);
    out.balanceAfterBuy = await balance(page);
    out.rowAfter = await rowOf(names.fade);
    out.otherRow = await rowOf(names.rim);
    await resume(page);
    out.stillOn = await page.$eval("[data-study-on]", (el) => el.dataset.studyOn).catch(() => null);
    out.rowReloaded = await rowOf(names.fade);
    await page.screenshot({ path: `${OUT}/${tag}-learn.png`, fullPage: false });
    await page.close();
    return out;
  }
  // the study block, a REAL click on the move he has (practice)
  await page.locator("[data-study=dream_shake]").first().scrollIntoViewIfNeeded().catch(() => {});
  out.hasButton = (await page.$("[data-study=dream_shake]")) !== null;
  out.learnButtons = await page.$$eval("[data-study]", (els) => els.map((e) => e.dataset.study).filter((id) => id !== "dream_shake"));
  out.disabledBeforeBuy = await page.$eval("[data-study=dream_shake]", (el) => el.disabled).catch(() => null);
  await page.click("[data-study=dream_shake]");
  out.on = await page.$eval("[data-study-on]", (el) => ({ text: el.textContent.trim(), id: el.dataset.studyOn, kind: el.dataset.studyKind })).catch(() => null);
  out.balanceAfterBuy = await balance(page);
  out.noMoreButtons = (await page.$("[data-study]")) === null;
  out.overflow = await noOverflow(page);
  for (let g = 0; g < 6; g++) {
    await playOne(page);
    out.after = await profText(page);
    out.usage = await page.$eval("[data-skill=dream_shake]", (el) => el.textContent).catch(() => "");
    if (xpOf(out.after) > 97) break;
  }
  out.banner = await page.$eval("[data-testid=levelup]", (el) => el.textContent.trim()).catch(() => null);
  out.report = await page.$eval(".reborn-report", (el) => el.textContent).catch(() => "");
  await page.screenshot({ path: `${OUT}/${tag}-banner.png`, fullPage: false });
  await page.locator("[data-testid=loadout]").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/${tag}-loadout.png`, fullPage: false });
  await resume(page);
  out.reloaded = await profText(page);
  out.reloadedBanner = await page.$("[data-testid=levelup]");
  out.stillOn = await page.$eval("[data-study-on]", (el) => el.dataset.studyOn).catch(() => null);
  await page.close();
  return out;
}

for (const [width, height, tag] of [[1440, 900, "desktop"], [390, 844, "mobile"]]) {
  let r = null;
  for (let seedNo = 3; seedNo < 9; seedNo++) {
    r = await session(width, height, tag, seedNo);
    if (xpOf(r.after) > 97) break;
    console.log(`note ${tag}: seed ${seedNo} never fired the move (a bench rookie may not play) - trying the next seed`);
  }
  check(`${tag}: starts at Lv.1 / 97 XP with 5 fragments and a study button for the move he has`, xpOf(r.start) === 97 && r.balanceStart === 5 && r.hasButton && r.disabledBeforeBuy === false, `${r.start} | balance ${r.balanceStart}`);
  check(`${tag}: a REAL click buys the practice study for 2 fragments`, r.on?.id === "dream_shake" && r.on?.kind === "practice" && r.balanceAfterBuy === 3 && r.noMoreButtons, `${r.on?.text} | balance ${r.balanceAfterBuy}`);
  const counts = r.usage.match(LANG === "en" ? /Used (\d+)× · (\d+) made/ : /使用 (\d+) 次 · 命中 (\d+)/);
  const u = counts ? Number(counts[1]) : NaN;
  const m = counts ? Number(counts[2]) : NaN;
  const expected = Math.round(Math.min(6, 2 * u + Math.min(m, u)) * 1.5);
  check(`${tag}: XP gained is EXACTLY round(min(6, 2 x uses + makes) x 1.5) of the engine's count`, xpOf(r.after) - 97 === expected, `gained ${xpOf(r.after) - 97}, uses ${u} makes ${m} -> expected ${expected} :: ${r.usage.replace(/\s+/g, " ").slice(0, 120)}`);
  check(`${tag}: the level-up banner shows when the move gains a level (the x1.5 itself is proven by the exact-gain check above)`, !!r.banner && /Lv\.1 → Lv\.2/.test(r.banner) && (LANG === "en" ? /Proficiency up: Dream Shake/.test(r.banner) && !/[\u4e00-\u9fff]/.test(r.banner) : /熟练度提升：梦幻脚步/.test(r.banner)), r.banner || "no banner");
  check(`${tag}: the post-game report names the study`, LANG === "en" ? /This week's skill study: Dream Shake \(proficiency XP ×1\.5\)/.test(r.report) : /本周技能专项：梦幻脚步（熟练度经验 ×1\.5）/.test(r.report), "");
  check(`${tag}: a reload keeps XP and the study, drops the one-time banner`, xpOf(r.reloaded) === xpOf(r.after) && r.stillOn === "dream_shake" && r.reloadedBanner === null, `${r.after} / ${r.reloaded}, study ${r.stillOn}`);
  check(`${tag}: panel fits the screen`, r.overflow === true);
  check(`${tag}: no page errors`, r.errors.length === 0, r.errors.join(" | "));
  console.log(`info ${tag}: moves this identity could go for (learn targets): ${r.learnButtons.join(", ") || "none"}`);
}
for (const [width, height, tag] of [[1440, 900, "desktop"], [390, 844, "mobile"]]) {
  const r = await session(width, height, tag, 3, true);
  check(`${tag}: LEARN study bought by a real click (2 fragments, kind learn)`, r.on?.id === "fadeaway" && r.on?.kind === "learn" && r.balanceAfterBuy === 3, `${r.on?.text} | balance ${r.balanceAfterBuy}`);
  check(`${tag}: that move's awakening evidence goes from /3 to /2, marked as studying`, /\/3/.test(r.rowBefore) && /\/2/.test(r.rowAfter) && (LANG === "en" ? /\(studying\)/.test(r.rowAfter) : /专项训练中/.test(r.rowAfter)), `${r.rowBefore.slice(0, 70)} -> ${r.rowAfter.slice(0, 80)}`);
  check(`${tag}: another move's evidence still asks for 3`, /\/3/.test(r.otherRow) && !/\/2/.test(r.otherRow), r.otherRow.slice(0, 70));
  check(`${tag}: a reload keeps the study and the /2`, r.stillOn === "fadeaway" && /\/2/.test(r.rowReloaded), r.rowReloaded.slice(0, 80));
  check(`${tag}: no page errors (learn)`, r.errors.length === 0, r.errors.join(" | "));
}
await browser.close();
console.log(failed ? `FAILED ${failed}` : "ALL PASS");
process.exit(failed ? 1 : 0);
