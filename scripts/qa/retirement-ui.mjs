// Browser check of Reborn retirement (R1-R3): play two real games, retire through the confirm, see the review, reload (still retired, the account
// holds ONE record), start a new career, find the retired hero in the collection room and open his review. Desktop zh + mobile en.
// Usage: node scripts/qa/retirement-ui.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";
import { EXE, playOne, startReborn } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/retirement-ui";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); };
const legends = (page) => page.evaluate(() => {
  const store = JSON.parse(localStorage.getItem("cls_accounts_v1") || "{}");
  const a = (store.accounts || []).find((x) => x.id === localStorage.getItem("cls_active_account"));
  return { n: (a?.rebornLegends || []).length, legacy: (a?.careerRelationships?.legacy || []).filter((e) => String(e.id).startsWith("retire:")).length };
});
const reopen = async (page) => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
};

async function run(browser, { label, width, height, lang }) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang, width, height, seedName: `retire-${label}`, destiny: "fictional" });
  for (let g = 0; g < 2; g += 1) await playOne(page);   // real games; any question that opens is answered
  check(`${label}/${lang}: the retire button is on the season screen`, !!(await page.$("[data-retire]")));
  await page.click("[data-retire]");
  await page.waitForSelector("#app-confirm-dialog[open], #app-confirm-dialog:not([hidden])", { timeout: 5000 }).catch(() => null);
  const asked = await page.$eval("#app-confirm-message", (el) => el.textContent).catch(() => "");
  check(`${label}/${lang}: retiring asks first, and says it cannot be resumed`, /(cannot be resumed|不能回来继续)/.test(asked), asked);
  await page.click("#app-confirm-accept");
  await page.waitForSelector(".reborn-legacy", { timeout: 10000 });
  const review = await page.$eval(".reborn-legacy", (el) => el.innerText);
  check(`${label}/${lang}: the review shows the career and says what is not recorded`, /(The end of an era|一个时代的结束)/.test(review) && /(not recorded|未记录)/.test(review), review.replace(/\s+/g, " ").slice(0, 160));
  check(`${label}/${lang}: two games on record`, /\b2\b/.test(await page.$eval(".reborn-legacy-seasons", (el) => el.innerText)));
  check(`${label}/${lang}: no horizontal overflow`, await noOverflow(page));
  // Only a custom hero carries a frozen look; a drawn hero has none, and then no portrait is the honest answer.
  const hasLook = await page.evaluate(() => !!JSON.parse(localStorage.getItem("cls_root_v3") || "{}").reborn?.retired?.look);
  check(`${label}/${lang}: a portrait exactly when the record has a look`, hasLook === !!(await page.$(".reborn-legacy [data-reborn-avatar] canvas")), `look=${hasLook}`);
  await shoot(page, `${OUT}/${label}-${lang}-review.png`);
  let l = await legends(page);
  check(`${label}/${lang}: the account holds one record and one legacy line`, l.n === 1 && l.legacy === 1, JSON.stringify(l));
  await reopen(page);
  await page.waitForSelector(".reborn-legacy", { timeout: 15000 });
  l = await legends(page);
  check(`${label}/${lang}: after a reload the run is still retired and nothing was written twice`, l.n === 1 && l.legacy === 1 && !(await page.$("[data-play]")), JSON.stringify(l));
  await page.click("[data-reborn-new-career]");
  await page.waitForSelector(".reborn-create", { timeout: 15000 });
  check(`${label}/${lang}: a new career starts, and the collection room lists the retired hero`, (await page.$$("[data-reborn-legend]")).length === 1);
  await shoot(page, `${OUT}/${label}-${lang}-room.png`);
  await page.click("[data-reborn-legend]");
  await page.waitForSelector(".reborn-legacy", { timeout: 5000 });
  check(`${label}/${lang}: his review opens from the room`, !!(await page.$("[data-reborn-legend-close]")));
  await page.click("[data-reborn-legend-close]");
  await page.waitForSelector(".reborn-create", { timeout: 5000 });
  l = await legends(page);
  check(`${label}/${lang}: still one record after the new career began`, l.n === 1, JSON.stringify(l));
  check(`${label}/${lang}: no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}

const browser = await chromium.launch({ executablePath: EXE });
try {
  await run(browser, { label: "desktop", width: 1280, height: 900, lang: "zh" });
  await run(browser, { label: "mobile", width: 390, height: 844, lang: "en" });
} finally {
  await browser.close();
}
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
