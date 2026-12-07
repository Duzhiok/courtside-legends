// Browser smoke for B234 A, "aim a skill": real Reborn home, balance seeded, a REAL click on [data-aim]; the ledger must hold the aim, the price must be paid once, the panel must show the
// aimed week (and no second button), a reload must keep it, English has no Chinese, no horizontal overflow, buttons are 44px.
// Usage: node scripts/qa/reborn-aim.mjs [outDir] [baseUrl] [zh|en] [desktop|mobile]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE, CJK, startReborn } from "./lib/reborn.mjs";
import { shoot } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/aim";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const MOBILE = process.argv[5] === "mobile";
const [W, H] = MOBILE ? [390, 844] : [1440, 900];
const TAG = `${LANG}-${MOBILE ? "mobile" : "desktop"}`;
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} [${TAG}] ${label}${detail ? ` — ${detail}` : ""}`); };

const browser = await chromium.launch({ executablePath: EXE });
const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width: W, height: H, seedName: `aim-${TAG}`, accountId: "qa-aim", pick: "· C ·" });
const toReborn = () => page.waitForSelector("[data-play]", { timeout: 20000 }).catch(async () => { await page.click('.home-tab[data-category="career"]'); await page.click('[data-career-identity="player"]'); await page.waitForSelector("[data-play]"); });
const ledger = () => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3")).reborn.player.fragments);
await page.evaluate(() => { const r = JSON.parse(localStorage.getItem("cls_root_v3")); r.reborn.player.fragments = { ...(r.reborn.player.fragments || {}), balance: 10 }; localStorage.setItem("cls_root_v3", JSON.stringify(r)); });
await page.reload({ waitUntil: "domcontentloaded" });
await toReborn();

await page.click('[data-train="defense"]');
await page.waitForSelector("[data-aim]:not([disabled])", { timeout: 5000 }).catch(() => {});
const buttons = await page.$$("[data-aim]");
if (!buttons.length) { console.log(`SKIP [${TAG}] this hero has no future skill to aim at`); await browser.close(); process.exit(0); }
const first = page.locator("[data-aim]:not([disabled])").first();
check("an enabled aim button is there", (await first.count()) === 1);
const box = await first.boundingBox();
check("the button is a 44px target", !!box && box.height >= 43.5, box ? `${Math.round(box.height)}px` : "");
const skill = await first.getAttribute("data-aim");
const before = (await ledger()).balance;
await first.click();
await page.waitForSelector("[data-aim-on]", { timeout: 5000 });
const after = await ledger();
check("the price (2) is paid once", before - after.balance === 2, `${before} -> ${after.balance}`);
check("the ledger holds the aimed skill and ratings", after.specialSkill === skill && Array.isArray(after.specialAttrs) && after.specialAttrs.length >= 1 && after.specialAttrs.length <= 3, JSON.stringify(after.specialAttrs));
check("the panel shows the aimed week", (await page.locator(`[data-aim-on="${skill}"]`).count()) === 1);
check("no enabled aim button is left this week", (await page.locator("[data-aim]:not([disabled])").count()) === 0);
await shoot(page, `${OUT}/${TAG}-after.png`);
await page.reload({ waitUntil: "domcontentloaded" });
await toReborn();
await page.waitForSelector("[data-aim-on]", { timeout: 10000 });
check("a reload keeps the aim and does not charge again", (await ledger()).balance === after.balance);
const text = await page.$eval(".reborn-fragments", (el) => el.textContent);
check(LANG === "en" ? "English has no Chinese" : "Chinese shows", LANG === "en" ? !CJK.test(text) : CJK.test(text));
check("no horizontal overflow", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
process.exit(failed ? 1 : 0);
