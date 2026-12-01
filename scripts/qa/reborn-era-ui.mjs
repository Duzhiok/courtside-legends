// Browser check for a newly opened Reborn era (default 2001): the year chip is on the creation screen, the era's words and honest limits are
// shown, a historical bench player of that season can be picked, and one real game is played. Desktop + mobile.
// The full-season proof is scripts/qa/reborn-era.mjs; this is the real-clicks half.
// Usage: node scripts/qa/reborn-era-ui.mjs [startYear=2001] [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";
import { EXE, playOne } from "./lib/reborn.mjs";

const YEAR = Number(process.argv[2]) || 2001;
const OUT = process.argv[3] || `/tmp/cls-qa/reborn-era-${YEAR}`;
const BASE = process.argv[4] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};

async function run(browser, { label, width, height }) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
  await page.goto(`${BASE}?reborn-seed=era-ui-${YEAR}-${label}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("courtside.lang", "en");
    localStorage.setItem("cls_guide_first_run_v1", "seen");
    const account = { id: "qa-era", name: "QA", createdAt: Date.now(), playerIds: [], coachIds: [], cardMods: {}, coachId: null, tacticId: "balanced", lastDailyDraw: null, drawHistory: [], gold: 0, onboardingDone: true, rankedWins: 0, rankedLosses: 0 };
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
    localStorage.setItem("cls_active_account", "qa-era");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector(".reborn-create", { timeout: 20000 });
  check(`${label}: the ${YEAR} chip is offered`, !!(await page.$(`[data-reborn-year="${YEAR}"]`)));
  await page.click(`[data-reborn-year="${YEAR}"]`);
  const era = await page.$eval(".reborn-create-era", (el) => el.textContent.replace(/\s+/g, " "));
  check(`${label}: the era is named and its limits are stated`, era.includes(`${YEAR}–${String(YEAR + 1).slice(2)}`) && /not reproduced|Uniform rules/.test(era), era.slice(0, 140));
  await page.click('[data-reborn-destiny="historical"]');
  await page.waitForSelector(".reborn-create-pick", { timeout: 10000 });
  const picks = await page.$$eval(".reborn-create-pick span", (els) => els.map((e) => e.textContent.split(" · ")[0]));
  check(`${label}: ${picks.length} bench players, every one on a real club`, picks.length >= 60 && picks.every((t) => /^[A-Z]{3}$/.test(t) && t !== "NBA"), [...new Set(picks)].length + " clubs");
  check(`${label}: creation fits the viewport`, await noOverflow(page));
  await shoot(page, `${OUT}/${label}-creation.png`);
  await page.click(".reborn-create-pick");
  await page.click(".reborn-create-confirm");
  await page.waitForSelector("[data-play]", { timeout: 20000 });
  const head = await page.$eval("#reborn-body", (el) => el.textContent);
  check(`${label}: the season screen is ${YEAR + 1}`, head.includes(`Season ${YEAR + 1}`), (/Season \d+/.exec(head) || [""])[0]);
  await playOne(page);
  check(`${label}: a real game finished with a report`, !!(await page.$(".reborn-report")));
  await shoot(page, `${OUT}/${label}-after-game.png`);
  check(`${label}: no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}

const browser = await chromium.launch({ executablePath: EXE });
try {
  await run(browser, { label: "desktop", width: 1280, height: 900 });
  await run(browser, { label: "mobile", width: 390, height: 844 });
} finally {
  await browser.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
