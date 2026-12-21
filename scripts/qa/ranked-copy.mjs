// B267: the ranked card tells the player it is standard play (base ratings, training growth does not count), in zh and en,
// on desktop 1440 and mobile 390: the copy is really on screen and not clipped, no CJK in English, AA contrast, tap target, no overflow.
// Usage: node scripts/qa/ranked-copy.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, textContrast, CJK } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/ranked-copy";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};
const WANT = { zh: ["标准竞技", "基础能力", "培养成长不生效"], en: ["Standard play", "base ratings", "training growth does not count"] };

const browser = await chromium.launch({ executablePath: EXE });
for (const lang of ["zh", "en"]) {
  for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
    console.log(`\n== ${name} (${lang}) ==`);
    const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.evaluate((l) => { localStorage.clear(); localStorage.setItem("courtside.lang", l); localStorage.setItem("cls_guide_first_run_v1", "seen"); }, lang);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__rosterBootOk === true, null, { timeout: 90000 });
    await page.evaluate(async () => {
      const { players } = await (await fetch("/js/data/roster.json")).json();
      const ids = [...new Map(players.filter((p) => p.season >= 2000 && p.mpg >= 28).map((p) => [p.bref, p])).values()].slice(0, 14).map((p) => p.id);
      const acc = { id: "qa-ranked", name: "QA", createdAt: 1, playerIds: ids, coachIds: [], cardMods: {}, coachId: "balanced", tacticId: "balanced", gold: 500, onboardingDone: true, rankedWins: 0 };
      localStorage.setItem("cls_accounts_v1", JSON.stringify({ accounts: [acc] }));
      localStorage.setItem("cls_active_account", acc.id);
    });
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await homeActive(page);
    await page.click('.home-tab[data-category="players"]');
    const card = page.locator('[data-mode="ranked"]');
    await card.waitFor({ state: "visible", timeout: 20000 });
    const txt = (await card.innerText()).replace(/\s+/g, " ");
    for (const w of WANT[lang]) check(`copy contains "${w}"`, txt.includes(w), txt.slice(0, 90));
    if (lang === "en") check("no CJK left in the English card", !CJK.test(txt), txt.match(CJK)?.[0] || "");
    // every visible text box lies inside the card box (spans are inline: scrollHeight/clientHeight say nothing about them)
    const inside = await card.evaluate((el) => { const c = el.getBoundingClientRect(); return [...el.querySelectorAll("strong, span")].filter((n) => n.getClientRects().length).every((n) => { const r = n.getBoundingClientRect(); return r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1; }); });
    check("all text of the card lies inside the card", inside);
    const box = await card.boundingBox();
    check("the card is a usable tap target (>= 44px tall)", box.height >= 44, `${Math.round(box.width)}x${Math.round(box.height)}`);
    check("no page overflow", await noOverflow(page));
    const bad = await textContrast(page, '[data-mode="ranked"]');
    check("AA contrast on the card text", !bad.length, JSON.stringify(bad));
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `${OUT}/${name}-${lang}-ranked-card.png` });
    check("no page errors", errors.length === 0, errors.join(" | "));
    await ctx.close();
  }
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
