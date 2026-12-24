// Shared QA steps for My Team seasons: a seeded collection, a clean first-run home in a chosen language, "start my first season", and the
// "can the player actually reach it" layout probe. Used by adaptive-coaching.mjs and player-highlights-readers.mjs.
import { homeActive } from "./page.mjs";

/** The My Team clubhouse's "start a season" button, in either language. */
export const START = /开始我的第一个赛季|Start my first season/;

/** Ten famous players for the "stars" roster. Their five has real threats to answer, so the planner cross-matches against ~20 of 31 clubs; a mid-pack five against 0 of 31. */
export const STAR_BREFS = ["doncilu01", "hardati02", "dragigo01", "millspa01", "mutomdi01", "curryst01", "goberru01", "thompkl01", "duncati01", "jordami01"];

/**
 * Create + activate an account whose collection is:
 * "midpack": OVR 66-78 inside the 1500 salary cap, like a real player's first cards (deterministic for a given data set).
 * "stars": STAR_BREFS, so the pregame "Cross-match" section actually appears and gets a real-browser look.
 * `twin`: also own a DIFFERENT season's card of one picked player (12 + the twin). A season roster takes one card per player, so the twin stays
 * in the collection only. Returns `{ twinOf, twin }` (card ids) or null.
 */
export const seedCollection = (page, roster = "midpack", name = "QA Team", { twin = false } = {}) => page.evaluate(async ([kind, brefs, who, wantTwin]) => {
  const players = await import("/js/data/players.js");
  await players.playersReady();
  const acc = await import("/js/data/account.js");
  const coaches = await import("/js/data/coaches.js");
  const lineup = await import("/js/myteam/lineup.js");
  const market = await import("/js/engine/seasonMarket.js");
  const a = acc.createAccount(who);
  const pool = players.PLAYERS.filter((p) => players.overall(p) >= 66 && players.overall(p) <= 78)
    .map((p) => ({ id: p.id, sal: market.playerSalary(p) })).sort((x, y) => x.sal - y.sal);
  const picked = [];
  let total = 0;
  for (const p of pool) { if (picked.length >= 12) break; if (total + p.sal > 1500) continue; picked.push(p); total += p.sal; }
  // Not every card has another season in the data: twin the first pick that does.
  const otherSeason = (id) => { const c = players.PLAYERS.find((p) => p.id === id); return c ? players.PLAYERS.find((p) => p.bref === c.bref && p.id !== c.id) : null; };
  const baseId = wantTwin ? picked.find((p) => otherSeason(p.id))?.id : null;
  const sibling = baseId ? otherSeason(baseId) : null;
  if (sibling) picked.push({ id: sibling.id });
  const stars = brefs.map((b) => players.PLAYERS.filter((p) => p.bref === b).sort((x, y) => players.overall(y) - players.overall(x))[0]?.id).filter(Boolean);
  Object.assign(a, { playerIds: kind === "stars" ? stars : picked.map((p) => p.id), onboardingDone: true, welcomeGranted: true, gold: 500, fragments: 200, coachId: coaches.COACHES[0].id, coachIds: [coaches.COACHES[0].id] });
  a.myTeamLineup = lineup.autoLineup(a);
  acc.saveAccount(a);
  acc.setActiveAccountId(a.id);
  return sibling ? { twinOf: baseId, twin: sibling.id } : null;
}, [roster, STAR_BREFS, name, twin]);

/** A first-run browser: guides and tips already seen, the language chosen, storage empty. Leaves the home screen clickable. */
export async function openFreshHome(page, base, lang) {
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("cls_guide_first_run_v1", "seen");
    localStorage.setItem("cls_tip_play_now_v1", "seen");
    localStorage.setItem("courtside.lang", l);
  }, lang);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
}

/** From the My Team clubhouse: "Start my first season" -> confirm -> the season hub. */
export async function startSeason(page) {
  await page.getByText(START).first().click();
  await page.waitForSelector("#app-confirm-dialog[open]", { timeout: 8000 });
  await page.click("#app-confirm-accept");
  await page.waitForSelector("#screen-season.active #season-hub-panel:not([hidden])", { timeout: 20000 });
}

/** Normalised text of every element matching `sel`, empty ones dropped. */
export const lines = (page, sel) => page.$$eval(sel, (els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()).filter(Boolean));

/**
 * What the player cannot reach: the page scrolling sideways, or an element past the viewport that is NOT inside a box they can swipe
 * (`overflow-x: auto|scroll`, itself inside the viewport). The wide box-score table is fine because it scrolls inside its card;
 * `overflow-x: hidden` is not, it would hide columns for good.
 */
export const escapes = (page) => page.evaluate(() => {
  const swipeable = (el) => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) if (/auto|scroll/.test(getComputedStyle(n).overflowX) && n.getBoundingClientRect().right <= window.innerWidth + 1) return true; return false; };
  const stuck = [...document.querySelectorAll("body *")]
    .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 1 && !swipeable(el))
    .slice(0, 4).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} right=${Math.round(el.getBoundingClientRect().right)}`);
  return document.documentElement.scrollWidth > window.innerWidth ? ["the page scrolls sideways", ...stuck] : stuck;
});
