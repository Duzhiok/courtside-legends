// B212: a REAL Career (league) game, played out on the live screen, ends on the shared result page with the coach report, next to the Career settlement card.
// The report is the same engine tally the other modes read (engine/tally.js): the line must be made of real numbers, say which coach, and be in the page's own language.
// Usage: node scripts/qa/result-style-career.mjs [out=/tmp/cls-qa/rs-career] [base=http://127.0.0.1:5191/] [lang=en|zh] [viewport=desktop|mobile]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE } from "./lib/reborn.mjs";
import { openCareer, playLive, resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/rs-career";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "zh" ? "zh" : "en";
const VIEW = process.argv[5] === "mobile" ? "mobile" : "desktop";
const [width, height] = VIEW === "mobile" ? [390, 844] : [1280, 900];
const tag = `${LANG}-${VIEW}`;
mkdirSync(OUT, { recursive: true });
let fails = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${tag}: ${name}${ok ? "" : ` — ${detail}`}`); if (!ok) fails += 1; };

const browser = await chromium.launch({ executablePath: EXE });
const page = await browser.newPage({ viewport: { width, height } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
await openCareer(page, BASE);
if (LANG === "en") {
  await page.evaluate(() => localStorage.setItem("courtside.lang", "en"));
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
}
const ended = await playLive(page, {});
check("the Career game was played out to the result page", ended === true);
const got = await page.evaluate(() => {
  const el = document.querySelector("[data-testid=result-style]");
  const card = document.querySelector("#result-rewards");
  return { text: el?.textContent.replace(/\s+/g, " ").trim() || "", cardShown: !!card && !card.hidden, visible: !!el && el.getClientRects().length > 0 };
});
check("the coach report line is on the result page and visible", got.text.length > 0 && got.visible, JSON.stringify(got));
check("it is made of real numbers (pace in possessions, the main offence, doubles)", /\d{2,3}/.test(got.text) && (LANG === "en" ? /Pace|pace/.test(got.text) : /节奏/.test(got.text)), got.text);
check("it says it is the coach report", LANG === "en" ? /Coach report/.test(got.text) : /教练战报/.test(got.text), got.text);
if (LANG === "en") check("English is English", !CJK.test(got.text), got.text.match(CJK)?.[0]);
check("the Career settlement card is still there beside it", got.cardShown);
check("the page fits the screen", await noOverflow(page));
check("no page errors", errors.length === 0, errors.join(" | "));
await shoot(page, `${OUT}/${tag}.png`);
console.log(`INFO ${tag}: ${got.text}`);
await browser.close();
console.log(fails ? `FAILED ${fails}` : "ALL PASS");
process.exit(fails ? 1 : 0);
