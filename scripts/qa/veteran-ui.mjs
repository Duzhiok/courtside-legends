// Browser check of the VETERAN summer plan. The UI cannot reach a 30-year-old quickly (a custom hero starts at 24 at most, a rookie at 19-22), so the saved
// run is edited once: the fictional hero's age becomes 33, the page reloads, the season is played for real, the contract settled, and the plan buttons that
// only a veteran has (maintenance, change your game) are used for real. Desktop + mobile.
// Usage: node scripts/qa/veteran-ui.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";
import { EXE, finishSeason, startReborn } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/veteran-ui";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => { if (!ok) failed += 1; console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`); };
const panelText = (page) => page.$eval(".reborn-development", (el) => el.innerText).catch(() => "");
const pressed = (page, id) => page.$(`[data-offseason="${id}"][aria-pressed="true"]`).then(Boolean);

async function run(browser, { label, width, height, lang }) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang, width, height, seedName: `veteran-${label}`, destiny: "fictional" });
  // An old man: the saved hero's age becomes 33; reload and reopen the saved run.
  const edited = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("cls_root_v3") || "{}");
    if (!root.reborn?.identity?.generated) return false;
    root.reborn.identity.generated.age = 33;
    localStorage.setItem("cls_root_v3", JSON.stringify(root));
    return true;
  });
  check(`${label}/${lang}: the saved hero was found and made 33`, edited);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
  const settled = await finishSeason(page);
  check(`${label}/${lang}: the season reached the contract settlement`, settled);
  if (!settled) return;
  await page.click("[data-settle]");
  await page.waitForSelector(".reborn-development", { timeout: 10000 });
  const first = await panelText(page);
  check(`${label}/${lang}: the stage is a veteran's, with what it is about`, /(Veteran \(33\)|老将期（33 岁）)/.test(first) && /(change your game|换一种打法)/.test(first), first.replace(/\s+/g, " ").slice(0, 110));
  check(`${label}/${lang}: five plans are offered: balanced, skill, body, maintenance, change your game`, (await page.$$("[data-offseason]")).length === 5);
  await page.click('[data-offseason="maintain"]');
  const kept = await panelText(page);
  check(`${label}/${lang}: maintenance is pressed and says what it held back`, (await pressed(page, "maintain")) && /(held back part of the body|老将维护还挡住)/.test(kept), kept.replace(/\s+/g, " ").slice(0, 200));
  check(`${label}/${lang}: points kept for later or a slide held back are never called "at your potential"`, !/(at your potential|当前的潜力上限)/.test(kept), kept.replace(/\s+/g, " ").slice(0, 160));
  check(`${label}/${lang}: the veteran is told what his legs will carry next season`, /(stamina about \d+, enough to carry about \d+ minutes a night|明年体能约 \d+：每晚大约能稳打 \d+ 分钟)/.test(kept), kept.replace(/\s+/g, " ").slice(-130));
  await shoot(page, `${OUT}/${label}-${lang}-maintain.png`);
  await page.click('[data-offseason="transition"]');
  const changed = await panelText(page);
  check(`${label}/${lang}: change your game is pressed, holds nothing back, and buys something else`, (await pressed(page, "transition")) && !/(held back part of the body|老将维护还挡住)/.test(changed) && changed !== kept);
  check(`${label}/${lang}: the plan sits in the contract card above the button, no overflow`, await page.evaluate(() => { const plan = document.querySelector(".reborn-plan"), button = document.querySelector("[data-rollover]"); return !!plan && plan.closest(".reborn-contract") === button.closest(".reborn-contract") && plan.getBoundingClientRect().bottom <= button.getBoundingClientRect().top + 1; }) && (await noOverflow(page)));
  await shoot(page, `${OUT}/${label}-${lang}-transition.png`);
  await page.click("[data-rollover]");
  await page.waitForSelector("[data-play]", { timeout: 15000 });
  const last = await panelText(page);
  check(`${label}/${lang}: the new season recalls the plan he chose`, /(Your plan: Change your game|你的计划：转型)/.test(last), last.replace(/\s+/g, " ").slice(0, 200));
  check(`${label}/${lang}: a man who changed his game is not told his points slow his decline`, !/(slow the decline of the body|延缓身体的下滑)/.test(last));
  check(`${label}/${lang}: no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}

const browser = await chromium.launch({ executablePath: EXE });
await run(browser, { label: "desktop", width: 1280, height: 900, lang: "en" });
await run(browser, { label: "mobile", width: 390, height: 844, lang: "zh" });
await browser.close();
console.log(failed ? `FAILED ${failed}` : "ALL PASS");
process.exit(failed ? 1 : 0);
