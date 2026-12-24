// B278: the ?exp=contracts flag through the REAL hiring wizard (clicks, no helper that builds the career for us).
// The other QA script (gm4-contracts.mjs) builds careers by calling the same function the wizard calls; this one proves the wizard calls it
// with the flag. Home -> legend career -> 1995 -> interview -> hired -> the foresight decision -> saved. With the flag the saved season carries the
// rule and every player a stamped deal; without it nothing in the season changes (the default stays byte-for-byte the old one).
// Usage: node scripts/qa/gm4-contracts-wizard.mjs [baseUrl]
import { chromium } from "playwright-core";
import { enterTimeTravel } from "./lib/career.mjs";
import { homeActive } from "./lib/page.mjs";
import { openInterview, sitInterview } from "./lib/interview.mjs";

const BASE = process.argv[2] || "http://127.0.0.1:5291/";
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch({ executablePath: EXE });
for (const flag of [true, false]) {
  const tag = flag ? "?exp=contracts" : "no flag";
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(flag ? `${BASE}?exp=contracts` : BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", "seen"); });
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await enterTimeTravel(page);
  await page.waitForSelector("#time-travel-year option", { state: "attached", timeout: 10000 });
  await page.evaluate(() => { const y = document.querySelector("#time-travel-year"); y.value = "1995"; y.dispatchEvent(new Event("change")); });
  await page.click("#btn-time-travel-interview");
  await page.waitForSelector("#time-travel-offers .tt-offer", { timeout: 10000 });
  await openInterview(page, "middle");
  await sitInterview(page, "middle", [1, 1, 0]);
  await page.waitForSelector("#time-travel-decision:not([hidden])", { timeout: 15000 });
  await page.click('[data-story-choice="introduce-load-management"]');
  await page.click("#time-travel-decision > .tt-confirm-slot [data-act=confirm]");
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("cls_root_v3") || "null")?.leagueCareer?.season, null, { timeout: 20000 });
  const seen = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("cls_root_v3")).leagueCareer.season;
    const men = Object.values(s.teams).flatMap((t) => t.players);
    return { rule: s.contractRule ?? null, men: men.length, stamped: men.filter((p) => p.contract && p.contract.yearsRemaining >= 1).length, anyStamp: men.filter((p) => p.contract).length };
  });
  if (flag) {
    check(`[${tag}] the hired season carries the contract rule`, seen.rule === "gm4-s1", String(seen.rule));
    check(`[${tag}] every player in the league holds a stamped deal with years left`, seen.men > 100 && seen.stamped === seen.men, `${seen.stamped}/${seen.men}`);
  } else {
    check(`[${tag}] the season has no rule`, seen.rule === null);
    check(`[${tag}] no player carries a contract stamp`, seen.anyStamp === 0, `${seen.anyStamp}/${seen.men}`);
  }
  check(`[${tag}] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
