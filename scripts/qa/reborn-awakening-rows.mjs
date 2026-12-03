// Browser smoke for AS8/AS9: the awakening progress panel on the real Reborn screen lists the catch-and-shoot rule (Splash Spot-Up) and the playmaker rule
// (Dime Magician, now on chances created) with their own names and counts, in both languages, with no Chinese in the English panel and no overflow; one real
// Auto game is played and the panel is read again after a reload (the new report fields must survive the save and the render).
// Usage: node scripts/qa/reborn-awakening-rows.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/awakening-rows";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const NAMES = LANG === "en" ? { splash: "Splash Spot-Up", dime: "Dime Magician" } : { splash: "水花接投", dime: "传球魔术" };
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });

async function resume(page) {
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
}
const rows = (page) => page.$$eval(".reborn-awakening li", (els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()));

async function session(width, height, tag) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
  await page.goto(`${BASE}${BASE.includes("?") ? "&" : "?"}reborn-seed=awk-rows-${tag}`, { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("courtside.lang", l);
    localStorage.setItem("cls_guide_first_run_v1", "seen");
    const account = { id: "qa-awk", name: "QA", createdAt: Date.now(), playerIds: [], coachIds: [], cardMods: {}, coachId: null, tacticId: "balanced", lastDailyDraw: null, drawHistory: [] };
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
    localStorage.setItem("cls_active_account", "qa-awk");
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
  await page.click('.reborn-identity [data-mode="auto"]').catch(() => {});

  const before = await rows(page);
  const splash = before.find((t) => t.includes(NAMES.splash));
  const dime = before.find((t) => t.includes(NAMES.dime));
  check(`${tag} the panel lists ${NAMES.splash}`, !!splash, splash);
  check(`${tag} the panel lists ${NAMES.dime}`, !!dime, dime);
  check(`${tag} each row carries an evidence count`, /\d+\/\d+/.test(splash || "") && /\d+\/\d+/.test(dime || ""));
  if (LANG === "en") {
    const text = (await page.$eval(".reborn-awakening", (el) => el.textContent)) || "";
    check(`${tag} no Chinese and no full-width punctuation in the English panel`, !/[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/.test(text), (text.match(/[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]+/g) || []).slice(0, 4).join(" "));
  }
  await page.locator(".reborn-awakening").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/${tag}-before.png` });

  // one real game in Auto mode
  await page.click("[data-play]");
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) {
    const btn = await page.$("[data-play]");
    const rep = await page.$(".reborn-report");
    if (rep && btn && !(await btn.isDisabled())) break;
    await page.waitForTimeout(200);
  }
  const report = await page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3"))?.reborn?.player?.seasonLog?.length || 0);
  check(`${tag} a game was played and saved`, report >= 1, `seasonLog ${report}`);
  await resume(page);
  const after = await rows(page);
  const splash2 = after.find((t) => t.includes(NAMES.splash));
  const dime2 = after.find((t) => t.includes(NAMES.dime));
  check(`${tag} both rows are still there after the game and a reload`, !!splash2 && !!dime2, `${splash2} | ${dime2}`);
  check(`${tag} no horizontal overflow`, await noOverflow(page));
  await page.locator(".reborn-awakening li", { hasText: NAMES.splash }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/${tag}-splash-row.png` });
  await page.locator(".reborn-awakening li", { hasText: NAMES.dime }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/${tag}-dime-row.png` });
  const empty = (await page.$eval(".reborn-awakening", (el) => el.textContent)).includes(LANG === "en" ? "Key performance —" : "关键表现 —");
  check(`${tag} no bare dash where the key game should be named`, !empty);
  check(`${tag} no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await page.close();
}

await session(1440, 900, `${LANG}-desktop`);
await session(390, 844, `${LANG}-mobile`);
await browser.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
