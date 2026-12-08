// Browser QA: the Gold League premium recruiting market (E2 slice 2), driven through the real buttons.
// Scenarios are built by editing the saved game's gold and resuming it (the app keeps no global to poke).
// Usage: node scripts/qa/premium-market.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { textContrast } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/premium-market";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const CJK = /[\u3400-\u9fff]/;
const report = [];
const check = (label, ok, detail = "") => report.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch({ executablePath: EXE });

const gold = (page) => page.$eval("#gold-amt", (el) => Number(el.textContent));
const panelText = (page) => page.$eval("#premium-market", (el) => el.innerText.replace(/\s+/g, " ").trim());
// B231: on a phone the premium block is collapsed behind one row; open it (a no-op on desktop, where there is no such row) and wait for its buttons
const openPremium = async (page) => {
  await page.waitForSelector("#premium-market:not([hidden]) [data-prem-refresh]", { state: "attached", timeout: 15000 });
  const toggle = page.locator("#btn-market-premium-toggle");
  if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  await page.waitForSelector("#premium-market:not([hidden]) [data-prem-refresh]", { timeout: 15000 });
};
const cardIds = (page) => page.$$eval("[data-prem-card]", (els) => els.map((e) => e.dataset.premCard));
const settle = (page) => page.waitForTimeout(600); // longer than the app's 450 ms double-click lock

async function startMarket(page, lang) {
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", "seen"); if (l === "en") localStorage.setItem("courtside.lang", "en"); }, lang);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 60000 });
  await page.click('.home-tab[data-category="custom"]');
  await page.click('.mode-card[data-mode="career"]');
  await page.waitForSelector("#screen-market.active", { timeout: 15000 });
  await openPremium(page);
}

/** Save, then resume the market. g == null: a plain page refresh. g = number: the same save with that much gold.
 * The app autosaves on beforeunload, which would overwrite an edit made in place, so the edited save is written by an
 * init script into the NEXT page, after the old page has been unloaded. */
async function resumeWithGold(page, g) {
  await page.click("#btn-save-market");
  await settle(page);
  if (g == null) await page.reload({ waitUntil: "domcontentloaded" });
  else {
    const raw = await page.evaluate(() => localStorage.getItem("cls_savegame_v1"));
    const d = JSON.parse(raw);
    if (typeof d?.app?.career?.gold !== "number") throw new Error("the career is not at app.career in the save");
    d.app.career.gold = g;
    await page.goto("about:blank"); // the old page's unload autosave happens here
    const flag = `pm-applied-${Date.now()}`; // one shot: later plain reloads must see the app's own save, not this edit again
    await page.addInitScript(([k, v, f]) => { try { if (!sessionStorage.getItem(f)) { sessionStorage.setItem(f, "1"); localStorage.setItem(k, v); } } catch { /* about:blank */ } }, ["cls_savegame_v1", JSON.stringify(d), flag]);
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
  }
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 60000 });
  await page.click("#btn-continue-save");
  await page.waitForSelector("#screen-market.active", { timeout: 15000 });
  await openPremium(page);
  await settle(page);
}

async function run(width, height, tag, lang) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await startMarket(page, lang);
  const zh = lang !== "en";

  // 1 panel is there, six refreshes, nothing overflows, targets are big enough
  const refreshBtns = await page.$$("[data-prem-refresh]");
  check(`[${tag}] six premium refreshes are on the market page`, refreshBtns.length === 6, `${refreshBtns.length}`);
  check(`[${tag}] the page does not overflow sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const small = [];
  for (const b of await page.$$("#premium-market button")) { const bb = await b.boundingBox(); if (bb && (bb.height < 43.5 || bb.width < 43.5)) small.push(`${Math.round(bb.width)}x${Math.round(bb.height)}`); }
  check(`[${tag}] every premium button is at least 44x44`, small.length === 0, small.slice(0, 3).join(","));
  const txt0 = await panelText(page);
  check(`[${tag}] the panel explains the tier is not a real honour`, zh ? txt0.includes("不代表这个人真实获得过全明星、名人堂") : /not a claim that the person won real/i.test(txt0));
  if (!zh) check(`[${tag}] English panel has no Chinese`, !CJK.test(txt0), txt0.match(CJK)?.[0] || "");
  check(`[${tag}] no JS accident text on the panel (object / undefined / NaN)`, !/\[object|undefined|NaN/.test(await panelText(page)));
  const low1 = await textContrast(page, "#premium-market");
  check(`[${tag}] panel text reaches WCAG AA 4.5:1`, low1.length === 0, low1.slice(0, 3).join(" | "));
  await page.screenshot({ path: `${OUT}/${tag}-1-panel.png`, fullPage: true });

  // 2 plenty of gold: refresh charges exactly once; double click does not charge twice
  await resumeWithGold(page, 5000);
  const g0 = await gold(page);
  check(`[${tag}] resumed with the edited gold`, g0 === 5000, `${g0}`);
  await page.click('[data-prem-refresh="coach_famous"]', { clickCount: 2, delay: 40 });
  await settle(page);
  const g1 = await gold(page);
  check(`[${tag}] a double click on a refresh charges ONCE (fee 30)`, g0 - g1 === 30, `${g0} -> ${g1}`);
  const shelfBefore = await page.$$eval("#free-agent-list [data-buy]", (els) => els.map((e) => e.dataset.buy));
  await page.click('[data-prem-refresh="player_allstar"]');
  await settle(page);
  const g2 = await gold(page);
  check(`[${tag}] all-star refresh charges its fee (100)`, g1 - g2 === 100, `${g1} -> ${g2}`);
  const ids = await cardIds(page);
  const allstar = ids.filter((i) => i.startsWith("player_allstar:"));
  check(`[${tag}] the featured slot shows 1 all-star card and the coach offer is still there`, allstar.length === 1 && ids.filter((i) => i.startsWith("coach_famous:")).length === 1, ids.join(","));
  const shelfAfter = await page.$$eval("#free-agent-list [data-buy]", (els) => els.map((e) => e.dataset.buy));
  check(`[${tag}] the premium refresh also re-rolls the ordinary shelf (8 fresh cards, none from before)`, shelfAfter.length === 8 && shelfBefore.every((id) => !shelfAfter.includes(id)), `${shelfBefore.length} -> ${shelfAfter.length}`);
  check(`[${tag}] the featured card is not on the ordinary shelf`, !shelfAfter.includes(allstar[0]?.replace("player_allstar:", "")), allstar.join(","));
  await page.click('[data-prem-refresh="skill_premium"]');
  await settle(page);

  // 3 the offer survives a reload and costs nothing to look at
  const before = await cardIds(page);
  await resumeWithGold(page, null);
  const after = await cardIds(page);
  const g3 = await gold(page);
  check(`[${tag}] after saving + reloading the same cards are there`, JSON.stringify(before) === JSON.stringify(after), `${before.length} vs ${after.length}`);
  check(`[${tag}] ...and the gold is what it was (no free re-roll, no second charge)`, g3 === g2 - 25, `${g3} vs ${g2 - 25}`);

  check(`[${tag}] ...and none on the stored cards either`, !/\[object|undefined|NaN/.test(await panelText(page)), (await panelText(page)).match(/.{25}(\[object|undefined|NaN).{15}/)?.[0] || "");
  const low3 = await textContrast(page, "#premium-market");
  check(`[${tag}] with offers on the shelf the cards are readable (AA)`, low3.length === 0, low3.slice(0, 3).join(" | "));
  await page.screenshot({ path: `${OUT}/${tag}-3-offers.png`, fullPage: true });
  // 4 switching to other markets must not reset the premium shelves
  await page.click("#btn-refresh-coaches");
  await settle(page);
  await page.click("#btn-refresh-skills");
  await settle(page);
  await page.click("#btn-refresh-market");
  await settle(page);
  check(`[${tag}] ordinary / coach-only / skill-only refreshes leave the premium offers alone`, JSON.stringify(await cardIds(page)) === JSON.stringify(after));

  // 5 real purchases: player, coach, skill
  const rosterBefore = await page.$eval("#roster-cap", (el) => Number(el.textContent));
  const pBtn = await page.$('[data-prem-buy^="player_allstar:"]:not([disabled])');
  const pId = await pBtn.getAttribute("data-prem-buy");
  const pPrice = Number((await page.$eval(`[data-prem-card="${pId}"] .prem-price`, (el) => el.textContent)).replace(/\D/g, ""));
  const gp = await gold(page);
  await pBtn.click({ clickCount: 2, delay: 30 });
  await settle(page);
  const gp2 = await gold(page);
  check(`[${tag}] buying a premium player charges its price once, even on a double click`, gp - gp2 === pPrice, `${gp} -> ${gp2} (price ${pPrice})`);
  check(`[${tag}] ...he joins the roster and leaves the shelf`, (await page.$eval("#roster-cap", (el) => Number(el.textContent))) === rosterBefore + 1 && !(await cardIds(page)).includes(pId));

  const cBtn = await page.$('[data-prem-buy^="coach_famous:"]:not([disabled])');
  if (cBtn) {
    const cId = await cBtn.getAttribute("data-prem-buy");
    const coachBefore = await page.$eval("#career-coach-current", (el) => el.textContent);
    await cBtn.click();
    await settle(page);
    check(`[${tag}] hiring a premium coach works and he leaves the shelf`, !(await cardIds(page)).includes(cId) && (await page.$eval("#career-coach-current", (el) => el.textContent)) !== coachBefore);
  } else check(`[${tag}] premium coach was affordable to hire`, false, "no enabled coach button");

  const sBtn = await page.$('[data-prem-buy^="skill_premium:"]:not([disabled])');
  const sId = await sBtn.getAttribute("data-prem-buy");
  const sName = await page.$eval(`[data-prem-card="${sId}"] strong`, (el) => el.textContent.trim());
  const sPrice = Number((await page.$eval(`[data-prem-card="${sId}"] .prem-price`, (el) => el.textContent)).replace(/\D/g, ""));
  const gs = await gold(page);
  await sBtn.click();
  await settle(page);
  const invText = await page.$eval("#career-skill-inventory", (el) => el.textContent);
  const spent = gs - (await gold(page));
  const gone = !(await cardIds(page)).includes(sId);
  check(`[${tag}] a premium skill is charged once, goes to the skill library and leaves the shelf`, spent === sPrice && invText.includes(sName) && gone, `${sName}: spent ${spent}/${sPrice}, in library ${invText.includes(sName)}, off shelf ${gone}, library text "${invText.replace(/\s+/g, " ").slice(0, 120)}"`);

  // 6 blockers: no money / fee payable but nothing affordable
  await resumeWithGold(page, 20);
  const offAll = await page.$$eval("[data-prem-refresh]", (els) => els.every((e) => e.disabled));
  const t20 = await panelText(page);
  check(`[${tag}] with ¤20 every refresh is off and the reason is shown`, offAll && (zh ? t20.includes("金币不足") : /Not enough gold/.test(t20)));
  await resumeWithGold(page, 310);
  const legendOff = await page.$eval('[data-prem-refresh="player_legend"]', (e) => e.disabled);
  const t110 = await panelText(page);
  check(`[${tag}] with ¤310 the legend refresh is off BEFORE charging and says why`, legendOff && (zh ? t110.includes("所以不收费") : /so it is not charged/.test(t110)), (t110.match(/刷新后买不起[^。]*|After the fee[^.]*/) || [""])[0].slice(0, 90));
  check(`[${tag}] gold is untouched by looking at blocked buttons`, (await gold(page)) === 310);
  if (!zh) check(`[${tag}] English reasons have no Chinese`, !CJK.test(t110) && !CJK.test(t20), (t110 + t20).match(CJK)?.[0] || "");
  const low2 = await textContrast(page, "#premium-market");
  check(`[${tag}] blocked state: reasons stay readable (AA)`, low2.length === 0, low2.slice(0, 3).join(" | "));
  await page.screenshot({ path: `${OUT}/${tag}-2-blocked.png`, fullPage: true });

  check(`[${tag}] no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await ctx.close();
}

await run(1280, 800, "desktop-zh", "zh");
await run(390, 844, "mobile-zh", "zh");
await run(1280, 800, "desktop-en", "en");
await run(390, 844, "mobile-en", "en");
await browser.close();

console.log(report.join("\n"));
const failed = report.filter((l) => l.startsWith("FAIL")).length;
console.log(failed ? `\n${failed} FAILED of ${report.length}` : `\nALL PASS (${report.length})`);
process.exit(failed ? 1 : 0);
