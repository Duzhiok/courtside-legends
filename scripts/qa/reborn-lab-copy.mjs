// Browser smoke for B232, the lab's "Copy record", on the real Reborn home: real games are played, the lab is opened, the button is pressed with a REAL click and the CLIPBOARD
// is read back. What must be true: the text is the record (format line, the switches that are really on, the hero, the games the save really holds, the fragment balance
// the page really shows), it carries no account id, no token and no save, the line under the button says it worked (and is announced), the panel stays open, the button is
// a 44px target, there is no horizontal overflow, English has no Chinese; and when the clipboard refuses, the text appears in a box he can select, with the failure said.
// Usage: node scripts/qa/reborn-lab-copy.mjs [outDir] [baseUrl] [zh|en] [desktop|mobile]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE, CJK, startReborn, playOne } from "./lib/reborn.mjs";
import { shoot } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/lab-copy";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const MOBILE = process.argv[5] === "mobile";
const [W, H] = MOBILE ? [390, 844] : [1440, 900];
const TAG = `${LANG}-${MOBILE ? "mobile" : "desktop"}`;
const ACCOUNT = "qa-acct-ZQX9";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} [${TAG}] ${label}${detail ? ` — ${detail}` : ""}`); };

const browser = await chromium.launch({ executablePath: EXE });
const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width: W, height: H, seedName: `labcopy-${TAG}`, accountId: ACCOUNT });
await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(BASE).origin });
await page.evaluate(() => { localStorage.setItem("cls_exp_v1", JSON.stringify(["askills", "surge"])); localStorage.setItem("cls_cloud_session", "tok-SECRET-QA"); });
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector("[data-play]", { timeout: 20000 }).catch(async () => { await page.click('.home-tab[data-category="career"]'); await page.click('[data-career-identity="player"]'); await page.waitForSelector("[data-play]"); });
await page.click('[data-mode="auto"]').catch(() => {});
await playOne(page);
await playOne(page);

const root = () => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3")));
const saved = (await root()).reborn;
const copyBtn = page.locator("[data-lab-copy]");
check("the lab is there and shut, the button is inside it", (await page.$eval('[data-testid="lab"]', (d) => !d.open)) && (await copyBtn.count()) === 1);
await page.click('[data-testid="lab"] summary');
const box = await copyBtn.boundingBox();
check("the button is a 44px target", !!box && box.height >= 44 - 0.5, box ? `${Math.round(box.height)}px` : "no box");

await copyBtn.click();
await page.waitForFunction(() => document.querySelector("[data-testid=lab-copy-status]")?.textContent.trim().length > 0, null, { timeout: 5000 });
const status = await page.$eval("[data-testid=lab-copy-status]", (el) => el.textContent.trim());
const text = await page.evaluate(() => navigator.clipboard.readText());
check("the line under the button says it worked", LANG === "en" ? /Copied/.test(status) : /已复制/.test(status), status);
check("the panel stays open under the finger", await page.$eval('[data-testid="lab"]', (d) => d.open));
check("the clipboard holds the record", /== Courtside Legends playtest record \(format 1\) ==/.test(text), `${text.length} chars`);
check("the switches that are really on are in it", /experiments on: askills, surge/.test(text));
const pageLine = (text.match(/^page: .*$/m) || [""])[0];
check("the page line is a short build marker (the Reborn and arena stylesheet versions), not every stylesheet", /reborn\.css\?v=\d+/.test(pageLine) && /arena\.css\?v=\d+/.test(pageLine) && pageLine.length < 120 && !/tokens|style\.css|home\.css/.test(pageLine), pageLine);
check("the mode and the hero are in it", /participation: auto/.test(text) && text.includes(`name: ${saved.identity.name}`), saved.identity.name);
const log = saved.player.seasonLog || [];
check("the games in the record are the games the save holds", new RegExp(`games in the log \\(all seasons / this season / played this season\\): ${log.length} /`).test(text), `${log.length} in the save`);
check("the fragment balance in the record is the save's", new RegExp(`balance: ${saved.player.fragments?.balance ?? 0}\\b`).test(text));
check("the games booked by the lab are the games played", new RegExp(`games booked by the lab: ${saved.playtest?.counts?.games ?? 0}\\b`).test(text), `${saved.playtest?.counts?.games ?? 0}`);
check("no account id, no token, no save in it", !text.includes(ACCOUNT) && !/SECRET|cls_root|cls_accounts|accessToken|\{"/.test(text));
check("no page errors listed for a clean session", /## errors on this page load\n {2}none/.test(text));
if (LANG === "en") check("an English panel has no Chinese or full-width characters outside the hero's own name", !CJK.test(text.replace(`name: ${saved.identity.name}`, "")) , (text.match(CJK) || [""])[0]);
check("no horizontal overflow", (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
await shoot(page, `${OUT}/${TAG}-copied.png`);

// The browser says no (no permission, an old webview): the text must still reach him, in a box, and the failure must be said.
await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("denied")) } }); });
await copyBtn.click();
await page.waitForSelector(".reborn-lab-record", { timeout: 5000 });
const fallback = await page.$eval(".reborn-lab-record", (t) => ({ value: t.value, ro: t.readOnly, label: t.getAttribute("aria-label") }));
const failStatus = await page.$eval("[data-testid=lab-copy-status]", (el) => el.textContent.trim());
check("a refused clipboard puts the same record in a box he can select", fallback.value.startsWith("== Courtside Legends playtest record") && fallback.ro && !!fallback.label);
check("and says it failed", LANG === "en" ? /Copy failed/.test(failStatus) : /复制失败/.test(failStatus), failStatus);
await copyBtn.click();
check("pressing it again does not stack a second box", (await page.locator(".reborn-lab-record").count()) === 1);
await shoot(page, `${OUT}/${TAG}-fallback.png`);
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
