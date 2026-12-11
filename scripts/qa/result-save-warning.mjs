// B237 followup: the two autosaves that fire right after a career/tournament game ends (autosaveCareer,
// autosaveSafe) ran AFTER showResult() already painted the screen, and a failed one said nothing on the
// result screen itself -- only the in-game feed notice (afddd465) existed, which quick-sim/hosted players
// who never watch the feed would miss entirely. This checks the result screen now carries its own warning.
//   node scripts/qa/result-save-warning.mjs <baseUrl>
import { chromium } from "playwright-core";
import { openCareer, fastForwardToResult } from "./lib/career.mjs";

const BASE = process.argv[2] || "http://127.0.0.1:5173/";
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let pass = 0, fail = 0;
const check = (ok, msg) => { ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); };

const browser = await chromium.launch({ executablePath: EXE });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [], dialogs = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => { dialogs.push(d.message()); d.dismiss(); });
await page.addInitScript(() => { try { localStorage.setItem("cls_guide_first_run_v1", "seen"); } catch {} });

await openCareer(page, BASE);
await page.waitForSelector("#btn-season-play", { state: "visible", timeout: 20000 });
const clockState = {};
const failWrites = (on) => page.evaluate((on) => {
  if (!window.__realSetItem) window.__realSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = on
    ? function (k, v) { if (k === "cls_root_v3") throw new DOMException("quota", "QuotaExceededError"); return window.__realSetItem.call(this, k, v); }
    : window.__realSetItem;
}, on);
const warning = () => page.evaluate(() => {
  const el = document.querySelector("#result-save-warning");
  return { hidden: el.hidden, text: el.textContent.trim() };
});
const backToHub = async () => {
  await failWrites(false); // continuing to the hub saves again; with writes still broken that would just re-open the export dialog
  await page.click("#btn-result-continue");
  await page.waitForSelector("#season-hub-panel:not([hidden])", { timeout: 20000 });
  await page.waitForTimeout(300); // let the hub finish laying out before the next click
};
/**
 * Writes must stay healthy until the game is actually live -- saveSeasonAndCareer runs INSIDE the
 * #btn-season-play click handler, before openSetup/show("setup"); a failed write there bails the
 * handler out early and no game ever starts (that is a real, separate "pre-game save failed" surface,
 * not the one this script is about). `failOn` is flipped only once #screen-game.active is up, so it
 * only ever touches the end-of-game autosave this fix is for.
 */
async function playWithWritesFailingAtTheEnd(failOn) {
  await failWrites(false); // storage is healthy for the pre-game save; a failing one there blocks the start (separate, existing guard)
  await page.click("#btn-season-play");
  await page.waitForSelector("#screen-setup.active", { timeout: 10000 });
  if (!clockState.clockInstalled) { await page.clock.install(); clockState.clockInstalled = true; }
  await page.click("#btn-setup-confirm");
  await page.waitForSelector("#screen-game.active", { timeout: 10000 });
  await failWrites(failOn);
  const ended = await fastForwardToResult(page);
  // A failed save on a long career also opens a one-time export-offer dialog (offerLongCareerExportAfterSaveFailure);
  // decline it so the check below exercises the result screen's own lasting indicator, not just that dialog.
  while (await page.evaluate(() => !!document.querySelector("#app-confirm-dialog[open]"))) {
    const msg = await page.evaluate(() => document.querySelector("#app-confirm-message")?.textContent?.slice(0, 40));
    console.log("  (dialog open, dismissing):", msg);
    await page.click("#app-confirm-cancel");
    await page.waitForTimeout(200);
  }
  return ended;
}

check((await playWithWritesFailingAtTheEnd(false)), "1. the game actually finished (result screen up)");
let w = await warning();
check(w.hidden, "2. storage works: no save warning on the result screen");
await backToHub();

check((await playWithWritesFailingAtTheEnd(true)), "3. a second game finished");
w = await warning();
check(!w.hidden, "4. the write fails: the result screen shows a warning (even after the export-offer dialog is declined)");
check(/手动保存|Save by hand/.test(w.text), "   ... and it says what to do");
await backToHub();

check((await playWithWritesFailingAtTheEnd(false)), "5. a third game finished (storage recovered)");
w = await warning();
check(w.hidden, "6. no stale warning carried over from the earlier failure");
await backToHub();

// B237 P1: PAUSE the live game, then use the quick-sim button (the other way a game ends without the player watching).
// A paused game is also what a resumed save opens as, so this is the path hosted/away-from-keyboard players actually hit.
await failWrites(false);
await page.click("#btn-season-play");
await page.waitForSelector("#screen-setup.active", { timeout: 10000 });
await page.click("#btn-setup-confirm");
await page.waitForSelector("#screen-game.active", { timeout: 10000 });
await page.click("#btn-pause-sim");
await page.waitForSelector("#btn-resume", { state: "visible", timeout: 5000 });
await failWrites(true);
await page.click("#btn-quick-sim");
await page.waitForSelector("#app-confirm-dialog[open]", { timeout: 5000 });
await page.click("#app-confirm-accept"); // "quick-sim the rest of the game?"
await page.waitForSelector("#screen-result.active", { timeout: 60000 });
check(true, "7. paused game, quick-sim button: reached the result screen");
await page.waitForSelector("#app-confirm-dialog[open]", { timeout: 5000 }); // the long-career export offer
await page.click("#app-confirm-cancel");
w = await warning();
check(!w.hidden && /手动保存|Save by hand/.test(w.text), "8. ... and the failed save is visible on that result screen");

check(dialogs.length === 0, `no alert() for an automatic save (${dialogs.length})`);
check(errors.length === 0, `no page errors (${errors.length}) ${errors[0] || ""}`);
await browser.close();
console.log(fail ? `\n${fail} FAILED, ${pass} passed` : `\nALL PASS (${pass})`);
process.exit(fail ? 1 : 0);
