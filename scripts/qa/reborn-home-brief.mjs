// B221 slice 2 browser check: the training line above the play button, and the recovery card that folds for a later cold-bench stretch.
//   fresh hero         the training line is above the play button (state "open", optional, with a jump button); the jump REALLY scrolls the training panel into view
//   REAL click         pick a focus -> the line becomes "this week's training: <focus>", the old duplicate line below is gone
//   first DNP stretch  (3 games under the line)  the recovery card is open in full, the tryout button is a 44px target above the play button
//   later DNP stretch  (3, played, 3)            the card shows its summary, folded, the tryout button is STILL visible; one tap opens the long reading
// Usage: node scripts/qa/reborn-home-brief.mjs [out=/tmp/cls-qa/brief] [base=http://127.0.0.1:5191/] [lang=en|zh] [viewport=desktop|mobile]
import { chromium } from "playwright-core";
import { CJK, EXE, startReborn } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/brief";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] || "en";
const VIEW = process.argv[5] || "desktop";
const [width, height] = VIEW === "mobile" ? [390, 844] : [1440, 900];
const tag = `${LANG}-${VIEW}`;
let fails = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${tag}: ${name}${ok ? "" : ` — ${detail}`}`); if (!ok) fails += 1; };
const resume = async (page) => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('.home-tab[data-category="career"]', { timeout: 20000 });
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector("[data-play]", { timeout: 20000 });
};
const setLog = (page, pattern) => page.evaluate((pat) => {
  const rootSave = JSON.parse(localStorage.getItem("cls_root_v3"));
  const r = rootSave.reborn;
  const year = r.season?.year || 1997;
  r.player.seasonLog = pat.map((min, i) => ({ year, game: i + 1, min, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, won: false }));
  delete r.player.tryout;
  localStorage.setItem("cls_root_v3", JSON.stringify(rootSave));
}, pattern);
const geometry = (page) => page.evaluate(() => {
  const top = (el) => (el ? el.getBoundingClientRect().top + scrollY : null);
  const q = (s) => document.querySelector(s);
  const more = q("[data-testid=recovery-more]");
  const btn = q("[data-testid=tryout-btn]");
  const vis = (el) => !!el && el.getClientRects().length > 0;
  return {
    play: top(q("[data-play]")), identityTop: top(q(".reborn-identity")), brief: top(q("[data-testid=training-brief]")), briefState: q("[data-testid=training-brief]")?.dataset.state, briefText: q("[data-testid=training-brief]")?.textContent || "",
    panel: q(".reborn-training"), panelTop: top(q(".reborn-training")), recovery: top(q("[data-testid=recovery]")), summary: q("[data-testid=recovery-summary]")?.textContent || "",
    moreOpen: more ? more.open : null, btnVisible: vis(btn), btnH: btn?.getBoundingClientRect().height || 0, btnTop: top(btn), vh: innerHeight,
    oldLine: [...document.querySelectorAll("#reborn-body > p")].filter((p) => /This week's training:|本周训练：/.test(p.textContent) && !p.dataset.testid).length,
    fits: document.documentElement.scrollWidth <= innerWidth + 1,
  };
});

const browser = await chromium.launch({ executablePath: EXE });
const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: "brief-qa", accountId: "qa-brief" });

let g = await geometry(page);
check("the training line is there, open, and ABOVE the play button", g.brief != null && g.briefState === "open" && g.brief < g.play, `brief ${g.brief} play ${g.play}`);
check("it says it is optional (nothing forced)", LANG === "en" ? /optional/.test(g.briefText) : /可跳过/.test(g.briefText), g.briefText);
if (LANG === "en") check("English is English", !CJK.test(g.briefText), g.briefText.match(CJK)?.[0]);
check("the full training panel stays BELOW the play button", g.panelTop != null && g.panelTop > g.play, `panel ${g.panelTop} play ${g.play}`);
// The owner's target is 0.8 screens from where the hero's page starts (the same yardstick as scripts/measure/reborn-page-density.mjs); the absolute position is printed, not asserted:
// above the button sit the page header, the hero card (half a screen of real information), the season line, the rotation line and this training line.
check("the play button is within 0.8 screens of the hero card's top (the owner's target)", (g.play - g.identityTop) <= 0.8 * g.vh, `${Math.round(g.play - g.identityTop)}px of ${Math.round(0.8 * g.vh)}px`);
console.log(`INFO ${tag}: the play button is ${Math.round(g.play)}px down the page (${(g.play / g.vh).toFixed(2)} screens), ${((g.play - g.identityTop) / g.vh).toFixed(2)} screens below the hero card's top`);
await page.screenshot({ path: `${OUT}/${tag}-fresh.png` });

await page.click("[data-train-jump]");
await page.waitForTimeout(300);
const jumped = await page.evaluate(() => { const r = document.querySelector(".reborn-training").getBoundingClientRect(); return { top: r.top, vh: innerHeight }; });
check("the jump button REALLY brings the training panel into view", jumped.top >= -2 && jumped.top < jumped.vh * 0.6, `top ${jumped.top} of ${jumped.vh}`);
await page.click("[data-train]");
g = await geometry(page);
check("after picking, the line says this week's training", g.briefState === "picked" && (LANG === "en" ? /This week's training:/.test(g.briefText) : /本周训练：/.test(g.briefText)), g.briefText);
check("the old duplicate line below is gone", g.oldLine === 0, `${g.oldLine} stray line(s)`);
check("the line is still above the play button", g.brief < g.play);

// First cold-bench stretch: open in full.
await setLog(page, [0, 0, 0]);
await resume(page);
g = await geometry(page);
check("first stretch: the card is open in full", g.moreOpen === true, `open=${g.moreOpen}`);
check("first stretch: the tryout button is a 44px target above the play button", g.btnVisible && g.btnH >= 44 && g.btnTop < g.play, `h ${g.btnH} top ${g.btnTop} play ${g.play}`);
await page.screenshot({ path: `${OUT}/${tag}-first-stretch.png` });
const firstPlay = g.play;

// A later stretch: the summary, folded; the tryout is still right there.
await setLog(page, [0, 0, 0, 25, 25, 0, 0, 0]);
await resume(page);
g = await geometry(page);
check("later stretch: folded, with the one-line state", g.moreOpen === false && g.summary.length > 20, `open=${g.moreOpen} summary="${g.summary}"`);
check("later stretch: the tryout button is STILL visible, a 44px target, above the play button", g.btnVisible && g.btnH >= 44 && g.btnTop < g.play, `h ${g.btnH} top ${g.btnTop} play ${g.play}`);
if (LANG === "en") check("later stretch: English is English", !CJK.test(g.summary), g.summary.match(CJK)?.[0]);
check("folding really saves room: the play button is higher than in the first stretch", g.play < firstPlay, `later ${g.play} vs first ${firstPlay}`);
console.log(`INFO ${tag}: play button ${Math.round(g.play)}px down (${(g.play / g.vh).toFixed(2)} screens) in a later stretch, ${Math.round(firstPlay)}px (${(firstPlay / g.vh).toFixed(2)}) in the first`);
await page.screenshot({ path: `${OUT}/${tag}-later-stretch.png` });
await page.click("[data-testid=recovery-more] summary");
const opened = await page.$eval("[data-testid=recovery-more]", (d) => d.open);
check("one tap opens the long reading", opened === true);
check("the page fits the screen", (await geometry(page)).fits);
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);
