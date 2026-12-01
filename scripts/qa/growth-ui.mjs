// Browser check of the offseason development panel: a fictional rookie plays a whole season in the real UI (fast-forward, playoffs if any),
// settles the contract and sees the PREVIEW of the summer, rolls over, and sees what the summer bought on the new season's opening screen.
// Desktop + mobile. Usage: node scripts/qa/growth-ui.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";
import { EXE, startReborn, visible } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/growth-ui";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); };

/** Fast-forward and play the playoffs (if his team is in them) until the contract can be settled. */
async function finishSeason(page) {
  const started = Date.now();
  while (Date.now() - started < 300000) {
    if (await page.$("[data-settle]")) return true;
    for (const sel of ["[data-po-enter]", "[data-po-play]", "[data-ff]"]) {
      const button = await page.$(sel);
      if (button && !(await button.isDisabled())) { await button.click(); await page.waitForTimeout(300); break; }
    }
    if (await visible(page, ".reborn-agency, .reborn-takeover-dialog")) await page.click(".reborn-takeover-option").catch(() => {});
    await page.waitForTimeout(150);
  }
  return false;
}

async function run(browser, { label, width, height, lang }) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang, width, height, seedName: `growth-${label}`, destiny: "fictional" });
  check(`${label}/${lang}: a fictional rookie is on the season screen`, !!(await page.$("[data-play]")));
  const settled = await finishSeason(page);
  check(`${label}/${lang}: the season reached the contract settlement`, settled);
  if (!settled) return;
  await page.click("[data-settle]");
  await page.waitForSelector(".reborn-development", { timeout: 10000 }).catch(() => null);
  const preview = await page.$eval(".reborn-development", (el) => el.innerText).catch(() => "");
  check(`${label}/${lang}: the summer's development is previewed before the rollover`, /preview|预览/i.test(preview) && /\+\d/.test(preview) || /potential|潜力上限/.test(preview), preview.replace(/\s+/g, " ").slice(0, 160));
  check(`${label}/${lang}: it says why (minutes, games, training) and that potential is a ceiling`, /minutes|分钟/.test(preview) && /ceiling|上限/.test(preview));
  // What the player SEES, not DOM order (the arena layout reorders panels with CSS): the preview is in the same card as the button, just above it.
  const geometry = await page.evaluate(() => {
    const panel = document.querySelector(".reborn-development"), button = document.querySelector("[data-rollover]");
    if (!panel || !button) return null;
    const p = panel.getBoundingClientRect(), b = button.getBoundingClientRect();
    return { above: p.bottom <= b.top + 1, gap: Math.round(b.top - p.bottom), sameCard: panel.closest(".reborn-contract") === button.closest(".reborn-contract") };
  });
  check(`${label}/${lang}: the preview is in the contract card, directly above the button that applies it`, !!geometry && geometry.above && geometry.sameCard && geometry.gap < 400, JSON.stringify(geometry));
  check(`${label}/${lang}: no horizontal overflow`, await noOverflow(page));
  await shoot(page, `${OUT}/${label}-${lang}-preview.png`);
  const ratingsBefore = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /root|save/i.test(k) && localStorage.getItem(k)?.includes("reborn")) || "") || "{}")?.reborn?.player?.growth ?? null).catch(() => null);
  await page.click("[data-rollover]");
  await page.waitForSelector("[data-play]", { timeout: 15000 });
  const last = await page.$eval(".reborn-development", (el) => el.innerText).catch(() => "");
  check(`${label}/${lang}: the new season opens with what the summer bought`, /summer|夏天/.test(last) && /\+\d|潜力/.test(last), last.replace(/\s+/g, " ").slice(0, 160));
  check(`${label}/${lang}: no page errors`, errors.length === 0, errors.join(" | "));
  await shoot(page, `${OUT}/${label}-${lang}-newseason.png`);
  void ratingsBefore;
  await page.close();
}

const browser = await chromium.launch({ executablePath: EXE });
await run(browser, { label: "desktop", width: 1280, height: 900, lang: "en" });
await run(browser, { label: "mobile", width: 390, height: 844, lang: "zh" });
await browser.close();
console.log(failed ? `FAILED ${failed}` : "ALL PASS");
process.exit(failed ? 1 : 0);
