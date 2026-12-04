// Browser smoke for B182 skill preparation, on the real Reborn screen behind ?exp=skilltree: fragments go into skills the hero cannot learn yet with REAL clicks,
// the balance and the progress follow, the unlock button quotes what is LEFT, a reload keeps everything, the panel has no Chinese in English and no overflow.
// Usage: node scripts/qa/reborn-skill-prep.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/skill-prep";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
const balance = (page) => page.$eval("[data-testid=skill-tree] [data-fragment-balance]", (el) => Number(el.textContent)).catch(() => null);
const prepOf = (page, id) => page.$eval(`[data-skill="${id}"] [data-testid=skill-prep]`, (el) => ({ paid: Number(el.dataset.paid), cost: Number(el.dataset.cost), text: el.textContent.trim() })).catch(() => null);
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3"))?.reborn?.player || {});

async function resume(page) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-testid=skill-tree]", { timeout: 20000 });
}

async function session(width, height, tag) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
  await page.goto(`${BASE}${BASE.includes("?") ? "&" : "?"}exp=skilltree&reborn-seed=prep-${tag}`, { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("courtside.lang", l);
    localStorage.setItem("cls_guide_first_run_v1", "seen");
    const account = { id: "qa-prep", name: "QA", createdAt: Date.now(), playerIds: [], coachIds: [], cardMods: {}, coachId: null, tacticId: "balanced", lastDailyDraw: null, drawHistory: [] };
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
    localStorage.setItem("cls_active_account", "qa-prep");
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
    root.reborn.player.fragments = { balance: 6, history: [] };
    localStorage.setItem("cls_root_v3", JSON.stringify(root));
  });
  await resume(page);

  check(`${tag} the tree starts with 6 fragments`, (await balance(page)) === 6);
  const target = await page.$eval("[data-prep-tree]", (el) => el.dataset.prepTree).catch(() => null);
  check(`${tag} a locked skill offers an invest button`, !!target, target);
  await page.locator(`[data-skill="${target}"]`).scrollIntoViewIfNeeded();
  await page.click(`[data-prep-tree="${target}"]`);
  check(`${tag} one real click: balance 6 -> 5 and progress 1`, (await balance(page)) === 5 && (await prepOf(page, target))?.paid === 1, JSON.stringify(await prepOf(page, target)));
  await page.click(`[data-prep-tree="${target}"]`).catch(() => {});
  const after2 = await prepOf(page, target);
  check(`${tag} a second click: balance matches the progress`, (await balance(page)) === 6 - after2.paid && after2.paid >= 2 - 0, JSON.stringify(after2));
  const other = await page.$eval(`[data-prep-tree]:not([data-prep-tree="${target}"])`, (el) => el.dataset.prepTree).catch(() => null);
  if (other) {
    await page.click(`[data-prep-tree="${other}"]`);
    check(`${tag} a second target keeps the first one's progress`, (await prepOf(page, target))?.paid === after2.paid && (await prepOf(page, other))?.paid === 1);
  }
  const unlockText = await page.$eval(`[data-skill="${target}"] [data-unlock-tree]`, (el) => ({ text: el.textContent.trim(), disabled: el.disabled }));
  check(`${tag} the unlock button quotes what is left, and stays closed while the rating is short`, unlockText.disabled && (after2.paid >= after2.cost ? /fully prepared|已研习完成/.test(unlockText.text) : /\d/.test(unlockText.text)), unlockText.text);
  const stored = await saved(page);
  check(`${tag} the save holds the progress apart from the fragment ledger`, stored.skillPrep?.byId?.[target]?.paid === after2.paid && typeof stored.fragments?.balance === "number", JSON.stringify(stored.skillPrep));
  check(`${tag} nothing was unlocked: the tree ledger and the card are unchanged`, !(stored.skillTree?.unlocked || []).some((u) => u.skillId === target));
  if (LANG === "en") {
    const text = await page.$eval("[data-testid=skill-tree]", (el) => el.textContent);
    check(`${tag} no Chinese and no full-width punctuation in the English tree`, !/[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/.test(text), (text.match(/[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]+/g) || []).slice(0, 3).join(" "));
  }
  await page.screenshot({ path: `${OUT}/${tag}-invested.png` });
  await resume(page);
  check(`${tag} a reload keeps the progress and the balance`, (await prepOf(page, target))?.paid === after2.paid && (await balance(page)) === (await saved(page)).fragments.balance);
  check(`${tag} no horizontal overflow`, await noOverflow(page));
  check(`${tag} no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await page.close();
}

await session(1440, 900, `${LANG}-desktop`);
await session(390, 844, `${LANG}-mobile`);
await browser.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
