// Browser smoke for B160 C2: garbage time, on the real Reborn screens, on natural play (no rigged roster).
// A new historical run; play games until the post-game report says the game was decided and he was on the floor for it. Then check
// what the player is told (a chance to earn a place; half toward trust, none toward key games), that the trust line says what was
// halved, that it fits the screen, and that English is English. Desktop 1440 + mobile 390.
// Usage: node scripts/qa/reborn-garbage.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, opportunityPlacement, playOne, startReborn } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-garbage";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const browser = await chromium.launch({ executablePath: EXE });

async function session(width, height, tag, seedNo) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: `garbage-qa-${seedNo}`, accountId: "qa-garbage" });
  const found = { games: 0, line: null, report: "", overflow: true, place: null };
  for (let g = 0; g < 50 && !found.line; g++) {
    if (!(await page.$("[data-play]:not([disabled])"))) break;
    await playOne(page);
    found.games += 1;
    const line = await page.$eval("[data-testid=decided-feedback]", (el) => el.textContent.replace(/\s+/g, " ").trim()).catch(() => null);
    if (line) {
      found.line = line;
      found.report = await page.$eval(".reborn-report", (el) => el.textContent.replace(/\s+/g, " ").trim());
      found.overflow = await noOverflow(page);
      found.place = await opportunityPlacement(page);
      await shoot(page, `${OUT}/${tag}-decided.png`);
    }
  }
  await page.close();
  return { found, errors };
}

for (const [width, height, tag] of [[1440, 900, "desktop"], [390, 844, "mobile"]]) {
  let r = null;
  let seedNo = 1;
  for (; seedNo < 5; seedNo++) {
    r = await session(width, height, tag, seedNo);
    if (r.found.line) break;
    console.log(`note ${tag}: seed ${seedNo} had no decided stretch for him in ${r.found.games} games - trying the next seed`);
  }
  const { found, errors } = r;
  check(`${tag}: a real game's report says he was on the floor once it was decided`, !!found.line, `${found.games} games (seed ${seedNo}): ${found.line || ""}`.slice(0, 200));
  if (found.line) {
    const l = found.line;
    check(`${tag}: it says the game was decided, and for how long he played`, LANG === "en" ? /^Garbage time: the game was decided \(20\+ in the 4th quarter\) and you played \d+ minutes/.test(l) : /^垃圾时间：比赛已经分出胜负（第四节分差 20 分以上），你在场上打了 \d+ 分钟/.test(l), l.slice(0, 120));
    check(`${tag}: it is framed as a chance to earn a place`, LANG === "en" ? /a chance to earn a place in the rotation/.test(l) : /争取轮换位置的机会/.test(l));
    check(`${tag}: half toward trust, none toward key games, and how to really earn it`, LANG === "en" ? /only half toward the coach's trust.*not at all toward key-game evidence.*still in doubt/.test(l) : /信任只算一半.*不算关键比赛的证据.*悬念还没结束/.test(l));
    check(`${tag}: the trust line says what was halved (or he played too little to be judged)`, LANG === "en" ? /decided-time minutes count half|Didn't play/.test(found.report) : /垃圾时间 \d+ 分钟只算一半|没有上场/.test(found.report));
    if (LANG === "en") check(`${tag}: the English line has no Chinese or full-width punctuation`, !CJK.test(l), l.slice(0, 80));
    const place = found.place;
    check(`${tag}: the card sits ABOVE the play button and the report, within a screen and a half (not four screens down)`, !!place && (place.play == null || place.card < place.play) && (place.report == null || place.card < place.report) && place.card < place.viewport * 1.5, JSON.stringify(place));
    check(`${tag}: the report fits the screen`, found.overflow);
  }
  check(`${tag}: no page errors`, errors.length === 0, errors.join(" | "));
}
await browser.close();
console.log(failed ? `\nFAILED ${failed}` : "\nALL PASS");
process.exit(failed ? 1 : 0);
