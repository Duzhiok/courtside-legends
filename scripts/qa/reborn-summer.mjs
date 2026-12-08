// Browser smoke for B234 B, "a bigger summer": on a FICTIONAL hero (his summer growth applies) the button is there, a REAL click pays the age price once and the panel says it is bought,
// a reload keeps it and charges nothing more; on a HISTORICAL hero (his next season is a real card) the block is not offered at all. English has no Chinese, no overflow, 44px target.
// Usage: node scripts/qa/reborn-summer.mjs [outDir] [baseUrl] [zh|en] [desktop|mobile]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE, CJK, startReborn } from "./lib/reborn.mjs";
import { shoot } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/summer";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const MOBILE = process.argv[5] === "mobile";
const [W, H] = MOBILE ? [390, 844] : [1440, 900];
const TAG = `${LANG}-${MOBILE ? "mobile" : "desktop"}`;
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} [${TAG}] ${label}${detail ? ` — ${detail}` : ""}`); };

const browser = await chromium.launch({ executablePath: EXE });
for (const destiny of ["fictional", "historical"]) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width: W, height: H, seedName: `summer-${destiny}-${TAG}`, accountId: "qa-summer", destiny, pick: destiny === "historical" ? /Derek Fisher/ : null });
  const toReborn = () => page.waitForSelector("[data-play]", { timeout: 20000 }).catch(async () => { await page.click('.home-tab[data-category="career"]'); await page.click('[data-career-identity="player"]'); await page.waitForSelector("[data-play]"); });
  const ledger = () => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3")).reborn.player.fragments || {});
  await page.evaluate(() => { const r = JSON.parse(localStorage.getItem("cls_root_v3")); r.reborn.player.fragments = { ...(r.reborn.player.fragments || {}), balance: 40 }; localStorage.setItem("cls_root_v3", JSON.stringify(r)); });
  await page.reload({ waitUntil: "domcontentloaded" });
  await toReborn();
  const label = `${destiny}`;
  if (destiny === "historical") {
    check(`${label}: no summer block when the next season is a real card`, (await page.locator("[data-summer-boost], [data-summer-on]").count()) === 0);
    check(`${label}: no page errors`, errors.length === 0, errors.join(" | "));
    await page.close();
    continue;
  }
  const btn = page.locator("[data-summer-boost]");
  check(`${label}: the button is there and enabled`, (await btn.count()) === 1 && !(await btn.isDisabled()));
  const box = await btn.boundingBox();
  check(`${label}: a 44px target`, !!box && box.height >= 43.5, box ? `${Math.round(box.height)}px` : "");
  const text = await btn.textContent();
  const price = Number((text.match(/−(\d+)/) || [])[1]);
  check(`${label}: the button shows an age price (16, 8 or 3)`, [16, 8, 3].includes(price), text.trim());
  await btn.click();
  await page.waitForSelector("[data-summer-on]", { timeout: 5000 });
  const after = await ledger();
  check(`${label}: the price is paid once`, 40 - after.balance === price, `${40} -> ${after.balance}`);
  check(`${label}: the ledger holds the flag`, after.summerBoost === true);
  check(`${label}: no buy button is left`, (await page.locator("[data-summer-boost]").count()) === 0);
  await shoot(page, `${OUT}/${TAG}-bought.png`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await toReborn();
  check(`${label}: a reload keeps it and charges nothing more`, (await page.locator("[data-summer-on]").count()) === 1 && (await ledger()).balance === after.balance);
  const panel = await page.$eval(".reborn-fragments", (el) => el.textContent);
  check(LANG === "en" ? `${label}: English has no Chinese` : `${label}: Chinese shows`, LANG === "en" ? !CJK.test(panel) : CJK.test(panel));
  check(`${label}: no horizontal overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  check(`${label}: no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
