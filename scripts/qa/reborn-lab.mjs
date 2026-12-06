// Browser smoke for P0-2, the lab on the real Reborn home: the panel is there and shut; every experiment has a switch and a 44px button; pressing one really
// switches the game (its hint appears / goes), the panel stays open, the answer is remembered and survives a reload, and a page opened with ?exp=name can still
// switch it off; real games fill the table with exactly what the save booked; English has no Chinese; no horizontal overflow.
// Usage: node scripts/qa/reborn-lab.mjs [outDir] [baseUrl] [zh|en] [desktop|mobile]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { EXE, CJK, startReborn, playOne } from "./lib/reborn.mjs";
import { homeActive } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/lab";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const MOBILE = process.argv[5] === "mobile";
const [W, H] = MOBILE ? [390, 844] : [1440, 900];
const TAG = `${LANG}-${MOBILE ? "mobile" : "desktop"}`;
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} [${TAG}] ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width: W, height: H, seedName: `lab-${TAG}` });
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("cls_exp_v1") || "[]"));
const booked = () => page.evaluate(() => JSON.parse(localStorage.getItem("cls_root_v3"))?.reborn?.playtest?.counts || null);
const isOpen = () => page.$eval('[data-testid="lab"]', (el) => el.open);
const reenter = async () => {
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector('[data-testid="lab"]', { timeout: 20000 });
};

check("the lab panel is on the home, shut", (await page.$('[data-testid="lab"]')) !== null && !(await isOpen()));
await page.click('[data-testid="lab"] summary');
check("opening it shows a row per experiment, all off, none played", (await page.$$eval('[data-testid="lab-exp"]', (r) => r.length)) >= 16 && (await page.$$eval('[data-testid="lab-exp"][data-on="1"]', (r) => r.length)) === 0);
check("nothing booked yet: the table says so", (await page.$('[data-testid="lab-empty"]')) !== null);
const small = await page.$$eval('[data-lab-toggle], [data-testid="lab"] summary', (els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.textContent.trim()));
check("every switch and the summary are at least 44px tall", small.length === 0, small.join(","));

await page.click('[data-lab-toggle="surge"]');
check("pressing a switch turns it on and the panel stays open", (await isOpen()) && (await page.getAttribute('[data-lab-toggle="surge"]', "aria-pressed")) === "true");
check("and it is remembered", JSON.stringify(await stored()) === '["surge"]', JSON.stringify(await stored()));
check("and the game really changed: the experiment's hint is on the home", (await page.$('[data-testid="exp-surge"]')) !== null);
await page.click('[data-lab-toggle="surge"]');
check("pressing it again turns it off, hint gone, storage clear", (await page.$('[data-testid="exp-surge"]')) === null && (await stored()).length === 0);

for (let i = 0; i < 4; i++) await playOne(page);
if (!(await isOpen())) await page.click('[data-testid="lab"] summary');
const counts = await booked();
check("the save booked the four games", counts?.games === 4, JSON.stringify(counts?.games));
const summary = await page.$eval('[data-testid="lab"] summary', (el) => el.textContent.trim());
check("the summary says four games", /4/.test(summary), summary);
const table = await page.$$eval('[data-testid="lab-option"]', (rows) => rows.map((r) => ({ option: r.dataset.option, offered: Number(r.children[1].textContent), taken: Number(r.children[2].textContent) })));
const sum = (kind, o) => (counts?.[`h.${kind}.${o}`] || 0) + (counts?.[`a.${kind}.${o}`] || 0);
const anyOffered = Object.keys(counts || {}).some((k) => /^[ha]\.offered\./.test(k)); // four games in a calm mode can ask nothing at all: then the honest table is the empty one
check("the table is exactly what the save booked (offered and taken, per option)", (anyOffered ? table.length > 0 : table.length === 0 && (await page.$('[data-testid="lab-empty"]')) !== null) && table.every((r) => r.offered === sum("offered", r.option) && r.taken === sum("taken", r.option)), JSON.stringify(table.slice(0, 3)));
check("nothing is taken more often than it was offered", table.every((r) => r.taken <= r.offered));
if (LANG === "en") check("English has no Chinese or full-width punctuation", !CJK.test(await page.$eval('[data-testid="lab"]', (el) => el.textContent)));
else check("Chinese shows Chinese", /[\u4e00-\u9fff]/.test(await page.$eval('[data-testid="lab"]', (el) => el.textContent)));
check("no horizontal overflow with the panel open", (await overflow()) <= 0, String(await overflow()));
await page.locator('[data-testid="lab"]').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/${TAG}.png` });

await page.click('[data-lab-toggle="status"]');
await page.reload({ waitUntil: "domcontentloaded" });
await reenter();
check("a reload keeps the switch and the books", (await stored()).includes("status") && (await booked())?.games === 4);

// A page opened with ?exp=status asks for the name on every read: the switch must still be able to turn it off.
await page.goto(`${BASE}?exp=status`, { waitUntil: "domcontentloaded" });
await reenter();
await page.click('[data-testid="lab"] summary');
check("opened with ?exp=status the switch reads on", (await page.getAttribute('[data-lab-toggle="status"]', "aria-pressed")) === "true");
await page.click('[data-lab-toggle="status"]');
check("pressing it turns it off even though the address asked for it", (await page.getAttribute('[data-lab-toggle="status"]', "aria-pressed")) === "false" && !(await stored()).includes("status"));
check("and the address no longer asks", !page.url().includes("exp="), page.url());
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
