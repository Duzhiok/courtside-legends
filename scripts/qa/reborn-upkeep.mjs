// Browser smoke for B234 P1, "extra upkeep": a FICTIONAL hero aged to 31 plays a real season to the contract card; the offer is NOT there until Maintenance is chosen, then a REAL click
// pays the age price once, the card says it is bought and the preview holds back more of the body's slide than before; English has no Chinese, no overflow, 44px target.
// QA_AGE=19 runs the YOUTH flow instead: no Maintenance plan (too young), no upkeep offer, the bigger summer on the card is enabled and a real click pays 16.
// At 31 the bigger summer buys nothing (+10% of a 2-point budget rounds away): its button is disabled with a visible reason, and no click is made.
// Usage: [QA_AGE=31|19] node scripts/qa/reborn-upkeep.mjs [outDir] [baseUrl] [zh|en] [desktop|mobile]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE, CJK, startReborn, finishSeason } from "./lib/reborn.mjs";
import { shoot } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/upkeep";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const MOBILE = process.argv[5] === "mobile";
const [W, H] = MOBILE ? [390, 844] : [1440, 900];
const AGE = Number(process.env.QA_AGE) || 31;
const VET = AGE >= 27;
const TAG = `${LANG}-${MOBILE ? "mobile" : "desktop"}-${AGE}`;
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} [${TAG}] ${label}${detail ? ` — ${detail}` : ""}`); };

const browser = await chromium.launch({ executablePath: EXE });
const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width: W, height: H, seedName: `upkeep-${TAG}`, accountId: "qa-upkeep", destiny: "fictional" });
const ledger = () => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3")).reborn.player.fragments || {});
const aged = await page.evaluate((age) => { const r = JSON.parse(localStorage.getItem("cls_root_v3")); const c = r.reborn.identity.generated; if (!c) return null; c.age = age; r.reborn.player.fragments = { ...(r.reborn.player.fragments || {}), balance: 60 }; localStorage.setItem("cls_root_v3", JSON.stringify(r)); return c.age; }, AGE);
check(`the saved hero could be aged to ${AGE}`, aged === AGE, String(aged));
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector("[data-play]", { timeout: 20000 }).catch(async () => { await page.click('.home-tab[data-category="career"]'); await page.click('[data-career-identity="player"]'); await page.waitForSelector("[data-play]"); });
check("the season finished to the contract button", await finishSeason(page));
await page.click("[data-settle]");
await page.waitForSelector('[data-testid="development"]', { timeout: 10000 });
if (VET) {
check("the summer plan is offered (he is old enough)", (await page.locator('[data-offseason="maintain"]').count()) === 1);
check("no upkeep offer before Maintenance is chosen", (await page.locator("[data-upkeep]").count()) === 0);
const heldLine = () => page.$eval('[data-testid="development"]', (el) => (el.textContent.match(/(?:挡住了一部分身体的下滑|held back part of the body's slide)[：:]\s*([^。.]*)/) || [])[1] || "");
await page.click('[data-offseason="maintain"]');
await page.waitForSelector("[data-upkeep]", { timeout: 5000 });
const beforeHeld = await heldLine();
const btn = page.locator("[data-upkeep]");
check("the offer shows once Maintenance is chosen, enabled", (await btn.count()) === 1 && !(await btn.isDisabled()));
const box = await btn.boundingBox();
check("a 44px target", !!box && box.height >= 43.5, box ? `${Math.round(box.height)}px` : "");
const price = Number(((await btn.textContent()).match(/−(\d+)/) || [])[1]);
check("the price is the age price (15 at 31)", price === 15, String(price));
const before = (await ledger()).balance;
await btn.click();
await page.waitForSelector("[data-upkeep-on]", { timeout: 5000 });
const after = await ledger();
check("the price is paid once", before - after.balance === price, `${before} -> ${after.balance}`);
check("the ledger holds the flag", after.upkeep === true);
check("no buy button is left", (await page.locator("[data-upkeep]").count()) === 0);
const afterHeld = await heldLine();
check("the preview now holds back more of the slide", afterHeld !== beforeHeld && afterHeld.length > 0, `${beforeHeld} -> ${afterHeld}`);
// B234 B sits next to the plan too. At 31 it buys nothing: disabled, with the reason as visible text; the ledger stays as it is.
const boostBtn = page.locator("[data-summer-boost]");
check("the bigger-summer offer is on the contract card", (await boostBtn.count()) === 1);
check("at 31 it is disabled (it would buy nothing)", await boostBtn.isDisabled());
check("the reason is visible text", /too small|太少/.test(await page.$eval('[data-testid="development"]', (el) => el.textContent)));
check("nothing was spent on it", (await ledger()).summerBoost !== true);
} else {
check("a 19-year-old is not offered the Maintenance plan", (await page.locator('[data-offseason="maintain"]').count()) === 0);
check("and no upkeep offer", (await page.locator("[data-upkeep]").count()) === 0);
const boostBtn = page.locator("[data-summer-boost]");
check("the bigger-summer offer is on the contract card, enabled", (await boostBtn.count()) === 1 && !(await boostBtn.isDisabled()));
const boostPrice = Number(((await boostBtn.textContent()).match(/−(\d+)/) || [])[1]);
check("its price is the age price (16 at 19)", boostPrice === 16, String(boostPrice));
const dev = () => page.$eval('[data-testid="development"]', (el) => el.textContent);
const pointsOf = (t) => Number((t.match(/(\d+) (?:growth points|点成长点数)/) || [])[1]);
const before = pointsOf(await dev());
const bal = (await ledger()).balance;
await boostBtn.click();
await page.waitForSelector("[data-summer-on]", { timeout: 5000 });
const after = await ledger();
check("the click pays it once and flags the ledger", bal - after.balance === boostPrice && after.summerBoost === true, `${bal} -> ${after.balance}`);
check("the preview's growth points grew", pointsOf(await dev()) > before, `${before} -> ${pointsOf(await dev())}`);
const box = await page.locator("[data-summer-on]").boundingBox();
check("the bought line is visible", !!box && box.height > 0);
}
const text = await page.$eval('[data-testid="development"]', (el) => el.textContent);
check(LANG === "en" ? "English has no Chinese" : "Chinese shows", LANG === "en" ? !CJK.test(text) : CJK.test(text));
check("no horizontal overflow", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
await shoot(page, `${OUT}/${TAG}-bought.png`);
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
