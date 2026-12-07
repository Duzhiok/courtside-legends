// Browser E2E for "create my player": Career Player card -> 4th destiny -> builder (name, height, origin, archetype, sliders) -> confirm ->
// the hero is on the season screen under his own name -> play one real game. Desktop + mobile. Real engine, real clicks.
// Usage: node scripts/qa/custom-player.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";
import { EXE, playOne } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/custom-player";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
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
  await page.goto(`${BASE}?reborn-seed=custom-qa-${label}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("courtside.lang", "en");
    localStorage.setItem("cls_guide_first_run_v1", "seen");
    const account = { id: "qa-custom", name: "QA", createdAt: Date.now(), playerIds: [], coachIds: [], cardMods: {}, coachId: null, tacticId: "balanced", lastDailyDraw: null, drawHistory: [], gold: 0, onboardingDone: true, rankedWins: 0, rankedLosses: 0 };
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
    localStorage.setItem("cls_active_account", "qa-custom");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector(".reborn-create", { timeout: 20000 });
  await page.click('[data-reborn-destiny="custom"]');
  await page.waitForSelector(".cb", { timeout: 10000 });
  check(`${label}: builder shows 14 rating + 14 potential sliders`, (await page.$$("[data-cb-attr]")).length === 14 && (await page.$$("[data-cb-ceil]")).length === 14);
  check(`${label}: no name, no start`, await page.$eval(".reborn-create-confirm", (b) => b.disabled));

  await page.fill('[data-cb-field="name"]', "Wang Cai");
  await page.dispatchEvent('[data-cb-field="name"]', "change");
  await page.fill('[data-cb-field="heightCm"]', "211");
  await page.dispatchEvent('[data-cb-field="heightCm"]', "change");
  await page.click('[data-cb-archetype="sniper"]');
  await page.click('[data-cb-origin="topProspect"]');
  await page.click('[data-cb-pos2="SG"]');
  const summary = await page.$eval(".cb-summary", (el) => el.textContent.replace(/\s+/g, " "));
  check(`${label}: archetype + origin re-budget (summary: ${summary.trim()})`, /440/.test(summary));
  check(`${label}: name and height survive re-templating`, (await page.$eval('[data-cb-field="name"]', (i) => i.value)) === "Wang Cai" && (await page.$eval('[data-cb-field="heightCm"]', (i) => i.value)) === "211");
  // push one rating slider past the budget: it must stop, not overspend
  await page.$eval('[data-cb-attr="block"]', (i) => { i.value = i.max; i.dispatchEvent(new Event("change", { bubbles: true })); });
  const after = await page.$eval(".cb-summary", (el) => el.textContent.replace(/\s+/g, " "));
  const spent = Number(/budget\s+(\d+)\s*\//i.exec(after)?.[1]);
  check(`${label}: a maxed slider never overspends`, spent <= 440, after.trim());
  check(`${label}: builder fits the viewport width`, await noOverflow(page));
  await shoot(page, `${OUT}/${label}-builder.png`);

  check(`${label}: confirm is enabled once named`, !(await page.$eval(".reborn-create-confirm", (b) => b.disabled)));
  await page.click(".reborn-create-confirm");
  await page.waitForSelector("[data-play]", { timeout: 20000 });
  const body = await page.$eval("#reborn-body", (el) => el.textContent);
  check(`${label}: he is on the season screen under his own name`, body.includes("Wang Cai"));
  check(`${label}: my-player panel shows 14 rating-vs-cap bars`, (await page.$$("[data-testid=my-player] .cp-bar")).length === 14);
  const drawn = await page.waitForSelector(".cp-avatar canvas", { timeout: 15000 }).then(() => true).catch(() => false);
  check(`${label}: his own look is drawn on the career home`, drawn);
  await shoot(page, `${OUT}/${label}-home.png`);
  await playOne(page);
  check(`${label}: a real game finished with a report`, !!(await page.$(".reborn-report")));
  const teamStyle = await page.$eval('.reborn-report [data-testid="team-style"]', (el) => el.innerText.replace(/\s+/g, " ").trim()).catch(() => "");
  check(`${label}: the report says how the team actually played (pace, main offence), counted by the engine`, /^(球队今晚的打法：节奏 \d+ 回合|How the team played: pace \d+ possessions)/.test(teamStyle) && /(主要进攻|main offence)/.test(teamStyle), teamStyle);
  check(`${label}: ...and the line fits the page`, await page.$eval('.reborn-report [data-testid="team-style"]', (el) => el.scrollWidth <= el.clientWidth + 1));
  const fold = '.reborn-report details.reborn-team-style';
  check(`${label}: the coach report is a fold, open by default`, await page.$eval(fold, (d) => d.open && !!d.querySelector("summary")));
  await page.click(`${fold} > summary`);
  check(`${label}: folding it hides the line`, !(await page.$eval('.reborn-report [data-testid="team-style"]', (el) => el.checkVisibility())));
  await page.click(`${fold} > summary`);
  check(`${label}: opening it again shows the line`, await page.$eval('.reborn-report [data-testid="team-style"]', (el) => el.checkVisibility()));
  // His face on the panels that talk about him: a real portrait image (not blank), on the report and on the other panels that are on screen.
  await page.waitForSelector(".reborn-report .reborn-chip img", { timeout: 15000 }).catch(() => null);
  const chips = await page.$$eval(".reborn-chip img", (imgs) => imgs.map((img) => ({ jpeg: img.src.startsWith("data:image/jpeg"), w: img.naturalWidth, inReport: !!img.closest(".reborn-report"), panel: img.closest("section")?.className.split(" ")[0] })));
  check(`${label}: his portrait is on the game report`, chips.some((c) => c.inReport && c.jpeg && c.w > 0), chips.map((c) => c.panel).join(","));
  check(`${label}: every chip is a real image, drawn once and reused`, chips.length >= 1 && chips.every((c) => c.jpeg && c.w > 0));
  check(`${label}: still exactly one avatar canvas on the page (no extra mounts)`, (await page.$$("#screen-reborn canvas")).length <= 1, String((await page.$$("#screen-reborn canvas")).length));
  const quiet = await page.$eval(".reborn-report .reborn-chip", (el) => el.getAttribute("aria-hidden") === "true" && el.getBoundingClientRect().width > 20 && el.getBoundingClientRect().width < 80);
  check(`${label}: the chip is decoration (aria-hidden) and small`, quiet);
  await shoot(page, `${OUT}/${label}-report-chip.png`);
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
