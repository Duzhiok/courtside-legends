// B223: how usable is the Gold-challenge transfer market on a phone, MEASURED (width the content really gets, clipped text, tap targets, how far down things are) and shot.
// Usable, not merely "no overflow". Read-only; run before and after a layout change and compare the numbers.
// Usage: node scripts/qa/gold-market-layout.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const OUT = process.argv[2] || "/tmp/cls-qa/gold-market";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const VIEWS = [["phone", { width: 390, height: 844 }], ["phone-small", { width: 360, height: 740 }], ["tablet", { width: 768, height: 1024 }], ["desktop", { width: 1280, height: 800 }]];
const browser = await chromium.launch({ executablePath: EXE });

const MEASURE = () => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
  const root = document.querySelector("#screen-market");
  const grid = [...root.querySelectorAll(".market-grid")].find(vis);
  const cols = grid ? [...grid.children].filter(vis).map((c) => ({ id: c.id || c.className.split(" ")[0], w: Math.round(c.getBoundingClientRect().width), h: Math.round(c.getBoundingClientRect().height) })) : [];
  const cards = [...root.querySelectorAll(".player-card, .mini-card, .market-card, .career-coach-card, .prem-card, .skill-card")].filter(vis);
  const clipped = [...root.querySelectorAll("*")].filter((e) => vis(e) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible" && e.clientWidth > 0 && !e.closest("[data-coach-compare]")).slice(0, 8).map((e) => `${e.tagName.toLowerCase()}.${(e.className + "").split(" ")[0]} ${e.clientWidth}<${e.scrollWidth}`);
  const buttons = [...root.querySelectorAll("button, .btn, [role=button], a.btn")].filter(vis);
  const small = buttons.filter((b) => { const r = b.getBoundingClientRect(); return r.height < 36 || r.width < 36; }).map((b) => `${(b.textContent || b.getAttribute("aria-label") || b.className).trim().slice(0, 14)} ${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`);
  const done = [...root.querySelectorAll("button")].find((b) => /完成备战|Done/.test(b.textContent) && vis(b));
  const seq = (sel) => { const e = [...root.querySelectorAll(sel)].find(vis); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : null; };
  const own = [...root.querySelectorAll(".roster-box:has(#my-market-roster)")].find(vis);
  return {
    pageH: Math.round(document.documentElement.scrollHeight), vh: innerHeight, sideScroll: document.documentElement.scrollWidth - innerWidth,
    cols, cardCount: cards.length, cardW: cards.slice(0, 40).map((c) => Math.round(c.getBoundingClientRect().width)).sort((a, b) => a - b),
    clipped, smallTargets: small.length, smallSample: small.slice(0, 5), doneTop: done ? Math.round(done.getBoundingClientRect().top) : null, doneFixed: done ? getComputedStyle(done.closest("[style*=fixed], .sticky, .bottom-bar") || done).position : null,
    firstCard: (() => { const e = [...root.querySelectorAll("#free-agent-list > .market-row")].find(vis); if (!e) return null; const r = e.getBoundingClientRect(); return { top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY), h: Math.round(r.height), w: Math.round(r.width) }; })(),
    doneBarH: done ? Math.round(done.closest(".actions, .sticky-actions, div")?.getBoundingClientRect().height || done.getBoundingClientRect().height) : null,
    tabs: [...root.querySelectorAll("#market-phone-tabs .market-tab")].filter(vis).map((t) => `${t.textContent.trim()}:${Math.round(t.getBoundingClientRect().height)}h`),
    rosterTop: own ? Math.round(own.getBoundingClientRect().top + scrollY) : null, rosterH: own ? Math.round(own.getBoundingClientRect().height) : null,
    outline: [...root.querySelectorAll("[id]")].filter((e) => vis(e) && e.getBoundingClientRect().height > 40).slice(0, 40).map((e) => `${e.id}@${Math.round(e.getBoundingClientRect().top + scrollY)}+${Math.round(e.getBoundingClientRect().height)}x${Math.round(e.getBoundingClientRect().width)}`),
    // every chip on a coach card, as the lines it is really wrapped into: a short word (\"节奏偏慢\") broken across two lines shows up as a line ending mid-word
    chips: [...root.querySelectorAll(".coach-style-chip")].filter(vis).slice(0, 14).map((chip) => {
      const parts = []; // one entry per text node (the label, then the tag), each as the lines it is really wrapped into
      const walker = document.createTreeWalker(chip, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const lines = [];
        const range = document.createRange();
        let top = null;
        for (let i = 0; i < node.length; i += 1) {
          range.setStart(node, i); range.setEnd(node, i + 1);
          const r = range.getBoundingClientRect();
          if (!r.width) continue;
          if (top === null || Math.abs(r.top - top) > 4) { lines.push(""); top = r.top; }
          lines[lines.length - 1] += node.data[i];
        }
        const clean = lines.map((l) => l.trim()).filter(Boolean);
        if (clean.length) parts.push(clean);
      }
      return parts;
    }),
    firstPlayer: seq("#free-agent-list > .market-row"), firstCoach: seq(".career-coach-card"), premium: seq("#premium-market"),
  };
};

for (const [tag, viewport] of VIEWS) {
  const page = await browser.newPage({ viewport });
  await page.addInitScript(() => localStorage.setItem("cls_guide_first_run_v1", "seen"));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 60000 });
  await page.evaluate(async () => {
    const acc = await import("/js/data/account.js"); const players = await import("/js/data/players.js");
    await players.playersReady(); // perf-r3: home-active no longer implies the pool is built — wait before reading PLAYERS (B162)
    const a = acc.createAccount("QA"); a.playerIds = players.PLAYERS.slice(0, 2).map((p) => p.id); a.onboardingDone = true;
    acc.saveAccount(a); acc.setActiveAccountId(a.id);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 60000 });
  await page.click('.home-tab[data-category="custom"]');
  await page.click('.mode-card[data-mode="career"]');
  await page.waitForSelector("#screen-market.active #free-agent-list .career-coach-card", { state: "attached", timeout: 20000 });
  await page.waitForTimeout(400);
  const m = await page.evaluate(MEASURE);
  console.log(`\n[${tag} ${viewport.width}x${viewport.height}] page ${m.pageH}px = ${(m.pageH / m.vh).toFixed(1)} screens, side-scroll ${m.sideScroll}px, errors ${errors.length}`);
  console.log("  columns:", JSON.stringify(m.cols));
  console.log(`  cards ${m.cardCount}; widths ${m.cardW.slice(0, 12).join(",")}; clipped: ${m.clipped.join(" | ") || "none"}`);
  console.log(`  tap targets <36px: ${m.smallTargets} ${JSON.stringify(m.smallSample)}; "Done" button top ${m.doneTop}px (${m.doneFixed})`);
  if (m.firstCard) console.log(`  first player card: ${m.firstCard.top}..${m.firstCard.bottom}px (${m.firstCard.w}w x ${m.firstCard.h}h); usable first screen ~${m.vh - (m.doneBarH || 64)}px => ${m.firstCard.bottom <= m.vh - (m.doneBarH || 64) ? "ONE FULL CARD VISIBLE" : m.firstCard.top < m.vh - (m.doneBarH || 64) ? "card starts on screen but is cut" : "no card on the first screen"}; tabs ${JSON.stringify(m.tabs)}`)
  console.log(`  down the page (px from top): own roster ${m.rosterTop}${m.rosterH ? ` (${m.rosterH} tall)` : ""}, first player ${m.firstPlayer}, first coach ${m.firstCoach}, premium ${m.premium}`);
  // B231: on a phone the coach cards live under the Coaches tab, so a chip can only be measured (and a tab only judged) with that tab open
  const tabsShown = await page.locator("#market-phone-tabs").isVisible();
  if (tabsShown) {
    await page.screenshot({ path: `${OUT}/${tag}-tab-players.png` });
    for (const id of ["coaches", "skills"]) {
      await page.click(`#market-phone-tabs [data-market-tab="${id}"]`);
      await page.waitForTimeout(150);
      if (id === "coaches") m.chips = (await page.evaluate(MEASURE)).chips;
      await page.screenshot({ path: `${OUT}/${tag}-tab-${id}.png` });
    }
    await page.click('#market-phone-tabs [data-market-tab="players"]');
    await page.waitForTimeout(150);
  }
  if (!m.chips.length) console.log("  NOTE: no coach chip on this shelf (a coach with no strong lean has none, which is legitimate); the chip check measured nothing this run")
  // a chip may wrap BETWEEN its label and its tag; a word broken across lines (a one-character line of a longer text) is the defect
  const broken = m.chips.filter((parts) => parts.some((lines) => lines.length > 1 && lines.some((l) => l.length === 1)));
  const between = m.chips.filter((parts) => parts.length > 1 && parts.every((lines) => lines.length === 1)).length;
  console.log(`  coach chips: ${m.chips.length}, ${between} wrapped between label and tag (fine), ${broken.length} with a word broken across lines ${broken.length ? "FAIL " + broken.map((p) => p.map((l) => `「${l.join("/")}」`).join(" ")).join(" ") : "ok"}`);
  if (broken.length) process.exitCode = 1;
  console.log("  blocks (id@top+height x width):", "\n    " + m.outline.join("\n    "));
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: `${OUT}/${tag}-viewport.png` });
  // the whole page in readable chunks (one viewport tall each), so every part can be looked at, not only the top
  if (viewport.width <= 560) for (let n = 0; n * viewport.height < m.pageH; n += 1) await page.screenshot({ path: `${OUT}/${tag}-part${n + 1}.png`, fullPage: true, clip: { x: 0, y: n * viewport.height, width: viewport.width, height: Math.min(viewport.height, m.pageH - n * viewport.height) } });
  await page.screenshot({ path: `${OUT}/${tag}-full.png`, fullPage: true });
  await page.close();
}
await browser.close();
