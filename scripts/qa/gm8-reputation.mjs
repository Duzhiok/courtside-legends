// GM8 (team reputation) in a real browser, with the page's real CSS and the real module: render what the league says of the club inside a locker-room panel
// and measure it on a phone. Every reputation name is ONE line box with computed `white-space: nowrap` (`.nowrap` is region-scoped, not global), nothing overflows,
// and a club with nothing earned renders nothing. No career needed: the block is a pure function of the evidence.
// Usage: node scripts/qa/gm8-reputation.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { shoot } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/gm8-reputation";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 320, height: 700 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async (lang) => {
    const { reputationHtml } = await import("/js/ui/lockerRoomHtml.js");
    const { teamReputation } = await import("/js/career/teamReputation.js");
    const finishes = ["champion", "playoffs", "finals", "playoffs", "playoffs"].map((finish, i) => ({ year: 2020 + i, finish }));
    const worst = teamReputation({ word: { kept: 1, broken: 9, forgiven: { a: 2 } }, seasonHistory: finishes.map((s) => ({ ...s, finish: "lottery" })) });
    const best = teamReputation({ word: { kept: 9, broken: 1 }, seasonHistory: finishes });
    const mount = document.createElement("div");
    mount.id = "gm8-qa";
    mount.style.cssText = "position:fixed;inset:0;overflow:auto;background:#fff;padding:12px;z-index:99999";
    mount.innerHTML = `<section class="locker-room-panel" data-locker-room>${reputationHtml(best, lang)}${reputationHtml(worst, lang)}${reputationHtml([], lang)}</section>`;
    document.body.appendChild(mount);
    const labels = [...mount.querySelectorAll(".team-reputation .nowrap")];
    return {
      blocks: mount.querySelectorAll(".team-reputation").length,
      items: mount.querySelectorAll("[data-team-reputation]").length,
      ids: [...mount.querySelectorAll("[data-team-reputation]")].map((el) => el.dataset.teamReputation),
      labelCount: labels.length,
      brokenLabels: labels.filter((el) => el.getClientRects().length !== 1).map((el) => el.textContent),
      noWrapStyle: labels.every((el) => getComputedStyle(el).whiteSpace === "nowrap"),
      overflowX: mount.scrollWidth > mount.clientWidth + 1,
      text: mount.textContent.replace(/\s+/g, " "),
    };
  }, LANG);
  check("nothing earned renders nothing (2 blocks, not 3)", result.blocks === 2, `${result.blocks}`);
  check("the earned ones are shown by id", result.ids.join() === "champion,keepsWord,outside,breaksWord", result.ids.join());
  check("every reputation name is whole: computed nowrap, one line box each", result.labelCount === 4 && result.noWrapStyle && result.brokenLabels.length === 0, JSON.stringify(result.brokenLabels));
  check("no sideways overflow inside the panel", !result.overflowX);
  check("no NaN / undefined anywhere", !/NaN|undefined|\[object/.test(result.text));
  await shoot(page, `${OUT}/${name}-${LANG}-reputation.png`);
  check("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
