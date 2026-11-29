// Browser smoke for B160 C1: a real roster vacancy, on the real Reborn screens.
// Real flow: signed-in account -> new historical Reborn -> play games; in a world where each team's rotation men really missed games
// (roster.json is served with nine of every team's rotation men at 41 games played, i.e. half a season each: windows short enough to end) a
// teammate is out and the report says so: who, how many games he really played, what the coach did with the rookie's role
// ("a loan, not a promotion"); the game after the stretch says whether the coach kept him up. Then a reload: the flag is saved.
// Desktop 1440 + mobile 390. Usage: node scripts/qa/reborn-vacancy.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, shoot } from "./lib/page.mjs";
import { CJK, EXE, opportunityPlacement, playOne, startReborn } from "./lib/reborn.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-vacancy";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
/** The thin world: every team-season keeps its busiest man's games and nine of its other rotation men are cut to half a season. */
function thin(rows) {
  const byTeam = new Map();
  for (const r of rows) {
    if (r.mpg < 14) continue;
    const k = `${r.season}|${r.team}`;
    if (!byTeam.has(k)) byTeam.set(k, []);
    byTeam.get(k).push(r);
  }
  const cut = new Set([...byTeam.values()].flatMap((rs) => rs.sort((a, b) => b.mpg - a.mpg).slice(1, 10).map((r) => r.id)));
  return rows.map((r) => (cut.has(r.id) ? { ...r, gp: 41 } : r));
}

const browser = await chromium.launch({ executablePath: EXE });

async function session(width, height, tag, seedNo) {
  const { page, errors } = await startReborn(browser, { base: BASE, lang: LANG, width, height, seedName: `vacancy-qa-${seedNo}`, accountId: "qa-vacancy", transformRoster: thin });

  const found = { opening: null, ended: null, games: 0, overflow: true, place: null };
  for (let g = 0; g < 60 && !(found.opening && found.ended); g++) {
    if (!(await page.$("[data-play]:not([disabled])"))) break;
    await playOne(page);
    found.games += 1;
    const lines = await page.$$eval("[data-testid=vacancy-feedback]", (els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()));
    if (process.env.QA_DEBUG) {
      const head = await page.$eval(".reborn-report", (el) => el.textContent.replace(/\s+/g, " ").slice(0, 70)).catch(() => "");
      console.log(`  [${tag}] game ${found.games}: ${lines.length ? lines.map((l) => l.slice(0, 40)).join(" | ") : "-"}  ::  ${head}`);
    }
    for (const l of lines) {
      if (/^(替补机会|Opening)/.test(l) && !found.opening) {
        found.opening = l;
        found.overflow = await noOverflow(page);
        found.place = await opportunityPlacement(page);
        await shoot(page, `${OUT}/${tag}-opening.png`);
      } else if (/^(机会期结束|The opening is over)/.test(l) && !found.ended) {
        found.ended = l;
        await shoot(page, `${OUT}/${tag}-ended.png`);
      }
    }
  }
  found.saved = await page.evaluate(() => Object.keys(localStorage).some((k) => (localStorage.getItem(k) || "").includes('"open":true')));
  await page.reload({ waitUntil: "domcontentloaded" });
  found.savedAfterReload = await page.evaluate(() => Object.keys(localStorage).some((k) => (localStorage.getItem(k) || "").includes('"open":true')));
  await page.close();
  return { found, errors };
}

for (const [width, height, tag] of [[1440, 900, "desktop"], [390, 844, "mobile"]]) {
  let r = null;
  let seedNo = 1;
  for (; seedNo < 5; seedNo++) {
    r = await session(width, height, tag, seedNo);
    if (r.found.opening) break;
    console.log(`note ${tag}: seed ${seedNo} had no opening in ${r.found.games} games - trying the next seed`);
  }
  const { found, errors } = r;
  check(`${tag}: a real game's report names an opening`, !!found.opening, `${found.games} games (seed ${seedNo}): ${found.opening || ""}`.slice(0, 260));
  if (found.opening) {
    const o = found.opening;
    check(`${tag}: it says who is out, with the games he really played`, LANG === "en" ? /^Opening: .+ \(\d+ games this season\)( and \d+ more)? out/.test(o) : /^替补机会：.+（本赛季只出战 \d+ 场）(等 \d+ 人)?缺阵/.test(o), o.slice(0, 110));
    check(`${tag}: it says the role moved one step for tonight`, LANG === "en" ? /from .+ to .+ for tonight/.test(o) : /从「.+」提到「.+」/.test(o));
    check(`${tag}: and that it is a loan, not a promotion`, LANG === "en" ? /a loan, not a promotion/.test(o) : /临时机会，不是升职/.test(o));
    if (LANG === "en") check(`${tag}: the English line has no Chinese or full-width punctuation`, !CJK.test(o), o.slice(0, 90));
    const place = found.place;
    check(`${tag}: the card sits ABOVE the play button and the report, within a screen and a half (not four screens down)`, !!place && (place.play == null || place.card < place.play) && (place.report == null || place.card < place.report) && place.card < place.viewport * 1.5, JSON.stringify(place));
    check(`${tag}: the report fits the screen`, found.overflow);
  }
  check(`${tag}: the game after the stretch says whether the coach kept him up`, !!found.ended, (found.ended || "no stretch ended in the games played").slice(0, 200));
  if (found.ended && LANG === "en") check(`${tag}: English 'opening over' line has no Chinese`, !CJK.test(found.ended));
  check(`${tag}: the opening is saved in the season log, and still there after a reload`, found.saved && found.savedAfterReload);
  check(`${tag}: no page errors`, errors.length === 0, errors.join(" | "));
}
await browser.close();
console.log(failed ? `\nFAILED ${failed}` : "\nALL PASS");
process.exit(failed ? 1 : 0);
