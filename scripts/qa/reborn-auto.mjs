// Browser smoke for C5d: in Automatic mode nobody is asked anything, yet the hero's own calls are graded and the coach's line says so.
// A real run, the real mode switch, real games; the hero starts at trust 60 (written into the save) so he is on court enough to be graded.
// Usage: node scripts/qa/reborn-auto.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, playOne, startReborn, visible } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-auto";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });
for (const [tag, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]]) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "auto-graded-qa", accountId: `qa-auto-${tag}` });
  await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("cls_root_v3"));
    root.reborn.player.coachTrust = 60;
    localStorage.setItem("cls_root_v3", JSON.stringify(root));
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('.home-tab[data-category="career"]', { timeout: 20000 });
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
  await page.click('[data-mode="auto"]');
  check(`${tag}: the Automatic mode is on`, await page.$eval('[data-mode="auto"]', (el) => el.getAttribute("aria-pressed") === "true"));
  let seen = "";
  let dialogs = 0;
  for (let g = 0; g < 6 && !seen; g++) {
    // Count what would have opened for the player: in Automatic nothing may.
    const watcher = setInterval(async () => { if (await visible(page, ".reborn-agency, .reborn-takeover-dialog")) dialogs += 1; }, 150);
    await playOne(page);
    clearInterval(watcher);
    seen = await page.$eval('[data-testid="agency-feedback"]', (el) => el.textContent.replace(/\s+/g, " ").trim()).catch(() => "");
  }
  check(`${tag}: no question was put to the player`, dialogs === 0, `${dialogs} dialogs`);
  check(`${tag}: a game's coach line shows his own graded calls`, seen.length > 0, seen);
  check(`${tag}: and says they were his own`, LANG === "en" ? /Automatic: your player made the calls/.test(seen) : /自动：球员自己做的判断/.test(seen), seen);
  if (LANG === "en") check(`${tag}: no Chinese in the English line`, !CJK.test(seen), seen);
  check(`${tag}: no horizontal overflow`, await noOverflow(page));
  check(`${tag}: no page errors`, errors.length === 0, errors.join(" | "));
  await shoot(page, `${OUT}/${tag}.png`);
  await page.close();
}
await browser.close();
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
