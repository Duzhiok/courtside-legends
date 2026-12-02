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
  // The plan: balanced is the default; skill work asks for abilities, changes the preview, and survives the re-render.
  check(`${label}/${lang}: the life stage is named with a line on what it is about`, /(Rookie development|Rising|新秀成长期|上升期)/.test(preview) && /(Fight for minutes|Build your game|争取出场|形成自己的打法)/.test(preview), preview.replace(/\s+/g, " ").slice(0, 120));
  check(`${label}/${lang}: balanced (automatic) is the default plan`, !!(await page.$('.reborn-plan [data-offseason="auto"][aria-pressed="true"]')));
  check(`${label}/${lang}: a fictional rookie is offered balanced, skill work and body work, not the veteran plans`, (await page.$$("[data-offseason]")).length === 3);
  await page.click('[data-offseason="skill"]');
  check(`${label}/${lang}: skill work lists every ability to pick`, (await page.$$("[data-offseason-attr]")).length === 14);
  await page.click('[data-offseason-attr="pass"]');
  await page.click('[data-offseason-attr="iq"]');
  await page.click('[data-offseason-attr="clutch"]');
  const closed = await page.$$eval("[data-offseason-attr]:not([aria-pressed=\"true\"])", (els) => els.every((el) => el.disabled));
  check(`${label}/${lang}: three picked closes the rest`, closed && (await page.$$('[data-offseason-attr][aria-pressed="true"]')).length === 3);
  const planned = await page.$eval(".reborn-development", (el) => el.innerText);
  check(`${label}/${lang}: the preview changed with the plan and buys the abilities he picked`, planned !== preview && /(Passing|传球)/.test(planned.split("Your summer plan")[0].split("你的休赛期计划")[0]) , planned.replace(/\s+/g, " ").slice(0, 150));
  check(`${label}/${lang}: the plan stays inside the contract card, above the button, without overflow`, await page.evaluate(() => { const plan = document.querySelector(".reborn-plan"), button = document.querySelector("[data-rollover]"); return !!plan && plan.closest(".reborn-contract") === button.closest(".reborn-contract") && plan.getBoundingClientRect().bottom <= button.getBoundingClientRect().top + 1; }) && (await noOverflow(page)));
  await shoot(page, `${OUT}/${label}-${lang}-plan.png`);
  await page.click("[data-rollover]");
  await page.waitForSelector("[data-play]", { timeout: 15000 });
  const last = await page.$eval(".reborn-development", (el) => el.innerText).catch(() => "");
  check(`${label}/${lang}: the new season opens with what the summer bought, and the plan he chose`, /summer|夏天/.test(last) && /\+\d|潜力/.test(last) && /(Your plan: Skill work|你的计划：专项技术)/.test(last), last.replace(/\s+/g, " ").slice(0, 200));
  check(`${label}/${lang}: no page errors`, errors.length === 0, errors.join(" | "));
  await shoot(page, `${OUT}/${label}-${lang}-newseason.png`);
  await page.close();
}

const browser = await chromium.launch({ executablePath: EXE });
await run(browser, { label: "desktop", width: 1280, height: 900, lang: "en" });
await run(browser, { label: "mobile", width: 390, height: 844, lang: "zh" });
await browser.close();
console.log(failed ? `FAILED ${failed}` : "ALL PASS");
process.exit(failed ? 1 : 0);
