// B273 (GM1-S1) in a real browser: the "player development" tab of a real 1995 managed career shows each player's character
// focus (two labels, flagged as a game inference) in the UI language, it is the same after a reload, and it differs between players.
// Usage: node scripts/qa/gm1-player-needs.mjs [outDir] [baseUrl] [zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, shoot } from "./lib/page.mjs";
import { createCareerInPage, resumeToHub } from "./lib/career.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/gm1-needs";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const readFoci = (page) => page.$$eval("#season-development .development-needs", (els) => els.map((el) => el.textContent.replace(/\s+/g, " ").trim()));
const open = async (page) => {
  await page.click('[data-season-tab="development"]');
  await page.waitForSelector("#season-development .development-needs", { timeout: 20000 });
};

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((lang) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("courtside.lang", lang); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.evaluate(createCareerInPage, {});
  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page);

  const foci = await readFoci(page);
  const label = LANG === "zh" ? /^性格倾向（游戏推断）: .+ · .+$/ : /^Character \(game inference\): .+ · .+$/;
  check("every rostered player has a focus line", foci.length >= 10, `${foci.length} players`);
  check("each is two labels, flagged as a game inference, in the UI language", foci.every((t) => label.test(t)), foci[0]);
  check("no NaN / undefined / raw ids", foci.every((t) => !/NaN|undefined|\[object|championship|roleAmbition/.test(t)));
  const kinds = new Set(foci.map((t) => t.split(": ")[1]));
  check("players differ from one another", kinds.size >= 4, `${kinds.size} distinct foci`);
  await shoot(page, `${OUT}/${name}-${LANG}.png`);

  await page.reload({ waitUntil: "domcontentloaded" });
  await resumeToHub(page);
  await open(page);
  check("a reload gives exactly the same foci", JSON.stringify(await readFoci(page)) === JSON.stringify(foci));
  check("no horizontal overflow", await noOverflow(page));
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
