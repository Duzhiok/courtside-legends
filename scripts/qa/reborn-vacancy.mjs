// Browser smoke for B160 C1: a real roster vacancy, on the real Reborn screens.
// Real flow: signed-in account -> new historical Reborn -> play games; in a world where each team's rotation men really missed games
// (roster.json is served with nine of every team's rotation men at 41 games played, i.e. half a season each: windows short enough to end) a
// teammate is out and the report says so: who, how many games he really played, what the coach did with the rookie's role
// ("a loan, not a promotion"); the game after the stretch says whether the coach kept him up. Then a reload: the flag is saved.
// Desktop 1440 + mobile 390. Usage: node scripts/qa/reborn-vacancy.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/reborn-vacancy";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const urlFor = (n) => `${BASE}${BASE.includes("?") ? "&" : "?"}reborn-seed=vacancy-qa-${n}`;
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/;
const visible = (page, sel) => page.$eval(sel, (el) => !el.hidden && el.getClientRects().length > 0).catch(() => false);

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

/** Play one game to its report. */
async function playOne(page) {
  const before = await page.$eval(".reborn-report", (el) => el.textContent).catch(() => "");
  await page.click("[data-play]");
  const started = Date.now();
  while (Date.now() - started < 120000) {
    if (await visible(page, ".reborn-agency, .reborn-takeover-dialog")) {
      await page.click('.reborn-takeover-option[data-option="pass"], .reborn-takeover-option').catch(() => {});
    }
    const now = await page.$eval(".reborn-report", (el) => el.textContent).catch(() => "");
    const playBtn = await page.$("[data-play]");
    if (now && now !== before && (!playBtn || !(await playBtn.isDisabled()))) return;
    await page.waitForTimeout(200);
  }
  throw new Error("game did not finish");
}

const browser = await chromium.launch({ executablePath: EXE });

async function session(width, height, tag, seedNo) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
  await page.route("**/roster.json*", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    await route.fulfill({ response: res, json: { ...body, players: thin(body.players) } });
  });
  await page.goto(urlFor(seedNo), { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("courtside.lang", l);
    localStorage.setItem("cls_guide_first_run_v1", "seen");
    const account = { id: "qa-vacancy", name: "QA", createdAt: Date.now(), playerIds: [], coachIds: [], cardMods: {}, coachId: null, tacticId: "balanced", lastDailyDraw: null, drawHistory: [], gold: 0, onboardingDone: true, rankedWins: 0, rankedLosses: 0 };
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
    localStorage.setItem("cls_active_account", "qa-vacancy");
  }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector(".reborn-create", { timeout: 20000 });
  await page.click('[data-reborn-destiny="historical"]');
  await page.waitForSelector(".reborn-create-pick", { timeout: 10000 });
  await page.click(".reborn-create-pick");
  await page.click(".reborn-create-confirm");
  await page.waitForSelector("[data-play]", { timeout: 20000 });

  const found = { opening: null, ended: null, games: 0, overflow: true };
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
