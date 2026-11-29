// Browser checks for two shared-lifecycle fixes (the Legends Cup T4 report):
//  A) boot race: the loader forced show("home") 200ms after boot WITHOUT looking at where the player already was. The page is made to be
//     on another screen (the account screen) at the instant that timer is registered, exactly as a player who got there in those
//     200ms would be; the page must stay there. (Before the fix it was dragged back to home.)
//  B) the unload hook must still save a LIVE game, and a flow whose save was cleared on purpose must stay gone:
//     live + paused -> beforeunload -> the slot has the game; save-and-go-home, then discard it from the home bar -> beforeunload -> still empty.
// Usage: node scripts/qa/boot-and-unload.mjs [baseUrl]
import { chromium } from "playwright-core";
import { homeActive } from "./lib/page.mjs";

const BASE = process.argv[2] || "http://127.0.0.1:5191/";
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const SLOT = "cls_savegame_v1";
const browser = await chromium.launch({ executablePath: EXE });

async function freshPage({ raceScript = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.route((url) => !/^(127\.0\.0\.1|localhost)$/.test(url.hostname), (route) => route.abort());
  if (raceScript) {
    // At the moment the loader registers its 200ms "go home" timer, put the page on the account screen (what a player who navigated
    // in those 200ms looks like to the app: activeScreenName() reads the .active class).
    await page.addInitScript(() => {
      const real = window.setTimeout.bind(window);
      window.setTimeout = (fn, ms, ...rest) => {
        if (ms === 200 && typeof fn === "function" && String(fn).includes('show("home")')) {
          document.querySelector("#screen-loading")?.classList.remove("active");
          document.querySelector("#screen-account")?.classList.add("active");
          window.__raceArmed = true;
        }
        return real(fn, ms, ...rest);
      };
    });
  }
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("cls_guide_first_run_v1", "seen");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  return { page, errors };
}

// --- A) the race
{
  const { page, errors } = await freshPage({ raceScript: true });
  await page.waitForFunction(() => window.__raceArmed === true, null, { timeout: 20000 });
  await page.waitForTimeout(1200); // well past the 200ms timer and the 400ms guide timer
  const active = await page.evaluate(() => [...document.querySelectorAll(".screen.active")].map((el) => el.id));
  check("A: a player already on another screen is not dragged back to home by the boot timer", active.length === 1 && active[0] === "screen-account", active.join(","));
  check("A: no page errors", errors.length === 0, errors.join(" | "));
  await page.close();
}
// --- A control: nothing else happened, boot lands on home as always
{
  const { page, errors } = await freshPage();
  await homeActive(page);
  check("A control: an ordinary boot still lands on home", true);
  check("A control: no page errors", errors.length === 0, errors.join(" | "));
  await page.close();
}
// --- B) unload: live game saves, finished game stays gone
{
  const { page, errors } = await freshPage();
  await homeActive(page);
  await page.click("#btn-play-now");
  await page.waitForSelector("#screen-game.active", { timeout: 20000 });
  await page.click("#btn-pause-sim");
  await page.waitForSelector("#btn-resume:not([hidden])", { timeout: 10000 });
  await page.evaluate((slot) => { localStorage.removeItem(slot); window.dispatchEvent(new Event("beforeunload", { cancelable: true })); }, SLOT);
  const live = await page.evaluate((slot) => localStorage.getItem(slot), SLOT);
  check("B: a live, paused game IS saved by the unload hook (the guard never silences a live game)", !!live && live.length > 100, `${live ? live.length : 0} bytes`);
  // The player leaves the paused game with "save and go home", then DISCARDS that saved progress from the home bar. The game object is
  // still paused in memory; closing the tab must not write the discarded game back (before the fix the unload hook did exactly that).
  await page.waitForFunction(() => !document.querySelector("#btn-pause-leave").hidden, null, { timeout: 10000 });
  await page.click("#btn-pause-leave");
  await page.waitForSelector("#screen-home.active", { timeout: 15000 });
  const saved = await page.evaluate((slot) => localStorage.getItem(slot), SLOT);
  check("B: save-and-go-home wrote the game to the slot", !!saved && saved.length > 100, `${saved ? saved.length : 0} bytes`);
  await page.click("#btn-clear-save");
  await page.waitForSelector("#app-confirm-dialog[open]", { timeout: 10000 });
  await page.click("#app-confirm-accept");
  await page.waitForFunction((slot) => localStorage.getItem(slot) === null, SLOT, { timeout: 10000 });
  check("B: discarding the saved progress empties the slot", true);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  const after = await page.evaluate((slot) => localStorage.getItem(slot), SLOT);
  check("B: closing the tab afterwards does NOT bring the discarded game back", after === null, after ? `${after.length} bytes came back` : "");
  check("B: no page errors", errors.length === 0, errors.join(" | "));
  await page.close();
}
// --- C) a challenge flow (state.career.kind === "career", set the moment the market opens): the unload hook autosaves it while it
//        is live, but once the player has discarded that saved progress it must not write it back (the finished-challenge button
//        clears the same slot the same way). This is the path the unconditional career autosave resurrected.
{
  const { page, errors } = await freshPage();
  await homeActive(page);
  await page.click('.home-tab[data-category="custom"]');
  await page.click('.mode-card[data-mode="career"]');
  await page.waitForSelector("#screen-market.active", { timeout: 20000 });
  await page.waitForSelector("#free-agent-list .market-row", { timeout: 20000 });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  const live = await page.evaluate((slot) => localStorage.getItem(slot), SLOT);
  check("C: a live challenge flow IS autosaved by the unload hook", !!live && live.length > 100, `${live ? live.length : 0} bytes`);
  await page.click("#btn-market-back");
  await page.waitForSelector("#screen-home.active", { timeout: 10000 });
  await page.click("#btn-clear-save");
  await page.waitForSelector("#app-confirm-dialog[open]", { timeout: 10000 });
  await page.click("#app-confirm-accept");
  await page.waitForFunction((slot) => localStorage.getItem(slot) === null, SLOT, { timeout: 10000 });
  check("C: discarding the saved progress empties the slot", true);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  const after = await page.evaluate((slot) => localStorage.getItem(slot), SLOT);
  check("C: closing the tab afterwards does NOT bring the discarded challenge back", after === null, after ? `${after.length} bytes came back` : "");
  check("C: no page errors", errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\nFAILED ${failed}` : "\nALL PASS");
process.exit(failed ? 1 : 0);
