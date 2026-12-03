// Shared scaffolding for the Reborn browser checks: a signed-in account, a new historical run on a seed, and "play one game to its report".
// Used by reborn-vacancy.mjs and reborn-garbage.mjs (and any later Reborn check): one place for the clicks that get a run on screen.
import { homeActive } from "./page.mjs";

export const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
export const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/;
export const visible = (page, sel) => page.$eval(sel, (el) => !el.hidden && el.getClientRects().length > 0).catch(() => false);

/**
 * Open a page, sign in a QA account, create a new historical Reborn run on `?reborn-seed=${seedName}`, and wait for the first game button.
 * `transformRoster(players)` (optional) rewrites roster.json as the page loads it (a "thin world" for the vacancy check).
 */
export async function startReborn(browser, { base, lang, width, height, seedName, accountId = "qa-reborn", transformRoster = null, pick = null, destiny = "historical" }) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
  if (transformRoster) {
    await page.route("**/roster.json*", async (route) => {
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({ response: res, json: { ...body, players: transformRoster(body.players) } });
    });
  }
  await page.goto(`${base}${base.includes("?") ? "&" : "?"}reborn-seed=${seedName}`, { waitUntil: "domcontentloaded" });
  await page.evaluate(([l, id]) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("courtside.lang", l);
    localStorage.setItem("cls_guide_first_run_v1", "seen");
    const account = { id, name: "QA", createdAt: Date.now(), playerIds: [], coachIds: [], cardMods: {}, coachId: null, tacticId: "balanced", lastDailyDraw: null, drawHistory: [], gold: 0, onboardingDone: true, rankedWins: 0, rankedLosses: 0 };
    localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [account] }));
    localStorage.setItem("cls_active_account", id);
  }, [lang, accountId]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="career"]');
  await page.click('[data-career-identity="player"]');
  await page.waitForSelector(".reborn-create", { timeout: 20000 });
  await page.click(`[data-reborn-destiny="${destiny}"]`);
  await page.waitForSelector(".reborn-create-pick", { timeout: 10000 });
  // `pick` (a RegExp on the candidate's text, e.g. /· C ·/) chooses WHICH hero; the default is the first on the list.
  if (pick) await page.locator(".reborn-create-pick", { hasText: pick }).first().click();
  else await page.click(".reborn-create-pick");
  await page.click(".reborn-create-confirm");
  // A home that never draws is nearly always a render error: say which, instead of a bare timeout.
  await page.waitForSelector("[data-play]", { timeout: 20000 }).catch((e) => { throw new Error(`${e.message.split("\n")[0]}; page errors: ${errors.join(" | ") || "none"}`); });
  return { page, errors };
}

/** Play one game to its report, answering any question that opens with its first option. */
export async function playOne(page) {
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

/** Where the "last game's chance" card sits, page-relative: null when there is none. Used to prove a chance is not buried. */
export const opportunityPlacement = (page) => page.evaluate(() => {
  const card = document.querySelector("[data-testid=opportunity]");
  const play = document.querySelector("[data-play]");
  const report = document.querySelector(".reborn-report");
  if (!card) return null;
  const top = (el) => Math.round(el.getBoundingClientRect().top + window.scrollY);
  return { card: top(card), play: play ? top(play) : null, report: report ? top(report) : null, viewport: window.innerHeight };
});

/** Fast-forward and play the playoffs (if his team is in them) until the contract can be settled. */
export async function finishSeason(page) {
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
