// My Team season playoffs on the shared bracket: the next game leads, then the road, the full bracket folded away; the joins and
// the conferences are drawn; a finished round shows its real result. Real engine, real UI, desktop and phone, both languages.
//   node scripts/qa/season-bracket.mjs <outDir> <baseUrl>
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { noOverflow, openSingleSeason, settled, textContrast } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/season-bracket";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const report = [];
const check = (label, ok, detail = "") => report.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch({ executablePath: EXE });

const inspect = (page) => page.evaluate(() => {
  const q = (s) => document.querySelector(s);
  const top = (s) => q(s)?.getBoundingClientRect().top ?? null;
  const bt = q("#season-playoffs .bt");
  const svg = bt?.querySelector("svg.bt-links");
  const paths = [...(svg?.querySelectorAll("path") || [])];
  const w = Number(svg?.getAttribute("width") || 0);
  return {
    head: q("#season-playoffs .po-next")?.innerText.replace(/\s+/g, " ").trim() || "",
    order: [top("#season-playoffs .po-next"), top("#btn-season-night-po"), top("#season-playoffs .bt-path-wrap"), top("#season-playoffs details.season-bracket")],
    open: !!q("#season-playoffs details.season-bracket")?.open,
    games: bt ? bt.querySelectorAll(".bt-game").length : 0,
    groups: bt ? [...bt.querySelectorAll(".bt-group h6")].map((h) => h.textContent.trim()) : [],
    paths: paths.length,
    pathsInside: paths.every((p) => { const b = p.getBBox(); return b.x >= -1 && b.x + b.width <= w + 1 && b.y >= -1; }),
    stroke: paths[0] ? getComputedStyle(paths[0]).stroke : "",
    mine: paths.filter((p) => p.classList.contains("is-mine")).length,
    tbd: bt ? [...bt.querySelectorAll(".bt-game")].filter((g) => /待定|TBD/.test(g.innerText)).length : 0,
    firstColTbd: /待定|TBD/.test(bt?.querySelector(".bt-round")?.innerText || ""),
    steps: [...document.querySelectorAll("#season-playoffs .bt-step")].map((s) => s.className.replace("bt-step is-", "")),
    geo: bt ? (() => {
      const b = bt.getBoundingClientRect();
      const games = [...bt.querySelectorAll(".bt-game")].map((g) => g.getBoundingClientRect());
      const next = bt.closest("details")?.nextElementSibling?.getBoundingClientRect();
      const labels = [...bt.querySelectorAll(".bt-group h6")].map((h) => h.getBoundingClientRect());
      const hit = (a, c) => a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom;
      return {
        height: Math.round(b.height),
        gamesInside: games.every((g) => g.bottom <= b.bottom + 1 && g.top >= b.top - 1),
        clearOfNext: !next || b.bottom <= next.top + 1,
        gamesApart: games.every((g, i) => games.every((o, k) => k <= i || !hit(g, o))),
        labelsClear: labels.every((l) => games.every((g) => !hit(l, g))),
      };
    })() : null,
    scrolls: bt ? bt.scrollWidth > bt.clientWidth : false,
    panelRight: Math.round(q("#season-playoffs")?.getBoundingClientRect().right || 0),
    vw: document.documentElement.clientWidth,
  };
});
const openTree = async (page) => {
  if (!(await page.$eval("#season-playoffs details.season-bracket", (d) => d.open))) await page.click("#season-playoffs details.season-bracket summary");
  await page.waitForFunction(() => document.querySelectorAll("#season-playoffs svg.bt-links path").length > 0, null, { timeout: 5000 }).catch(() => {});
};

/** The joins must be dark enough to see on the page, and every piece of text of the new parts must pass AA on what it sits on. */
const legible = async (page, s, tag, when) => {
  const [r, g, b, a = 1] = (s.stroke.match(/[\d.]+/g) || []).map(Number);
  check(`[${tag}] ${when}: the joins are visible (dark, not nearly transparent)`, r + g + b < 300 && a >= 0.25, s.stroke);
  const bad = [];
  for (const root of ["#season-playoffs .po-next", "#season-playoffs .bt-path-wrap", "#season-playoffs details.season-bracket", "#season-playoffs .playoff-live-stats"]) bad.push(...(await textContrast(page, root, { min: 4.5 })));
  check(`[${tag}] ${when}: every piece of text of the head, the road, the bracket and the stats card passes AA (4.5:1)`, bad.length === 0, bad.slice(0, 4).join(" | "));
};

/** A bulk playoff sim ends on the result page when the user played in it; "continue" lands back on the playoffs tab. */
const bulk = async (page, selector) => {
  await page.click(selector);
  const onResult = await page.waitForSelector("#screen-result.active", { timeout: 90000 }).then(() => true).catch(() => false);
  if (onResult) await page.click("#btn-result-continue");
  await page.waitForSelector("#season-playoffs .bt-path-wrap", { timeout: 20000 });
  await settled(page);
};

async function run(width, height, tag, lang) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await flow(page, errors, width, tag, lang);
  } catch (e) { // keep the evidence: where the page was when the flow stopped
    const where = await page.evaluate(() => ({ screen: document.querySelector(".screen.active")?.id, dialog: !!document.querySelector("dialog[open]"), dialogText: document.querySelector("dialog[open]")?.innerText.slice(0, 120) })).catch(() => ({}));
    await page.screenshot({ path: `${OUT}/${tag}-ERR.png` }).catch(() => {});
    check(`[${tag}] the flow ran to the end`, false, `${String(e.message).split("\n")[0]} @ ${JSON.stringify(where)}; page errors: ${errors.slice(0, 2).join(" | ")}`);
  }
  await page.close();
}

async function flow(page, errors, width, tag, lang) {
  await page.addInitScript((l) => { localStorage.setItem("cls_guide_first_run_v1", "seen"); localStorage.setItem("courtside.lang", l); }, lang);
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k !== "cls_guide_first_run_v1" && k !== "courtside.lang") localStorage.removeItem(k); sessionStorage.clear(); });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 60000 });
  await page.evaluate(async () => {
    const acc = await import("/js/data/account.js");
    const players = await import("/js/data/players.js");
    const coaches = await import("/js/data/coaches.js");
    const market = await import("/js/engine/seasonMarket.js");
    await players.playersReady(); // the library is built lazily: PLAYERS is empty until it is
    const a = acc.createAccount("QA");
    const perPlayerCap = Math.floor(1950 / 12);
    const sorted = players.PLAYERS.map((p) => ({ id: p.id, bref: p.bref, ovr: players.overall(p), sal: market.playerSalary(p) })).filter((p) => p.sal <= perPlayerCap).sort((x, y) => y.ovr - x.ovr);
    const picked = []; const seen = new Set(); let budget = 0;
    for (const p of sorted) {
      if (picked.length >= 12) break;
      if (p.bref && seen.has(p.bref)) continue;
      if (budget + p.sal > 1950) continue;
      picked.push(p.id); if (p.bref) seen.add(p.bref); budget += p.sal;
    }
    a.playerIds = picked; a.onboardingDone = true; a.gold = 500; a.fragments = 200;
    a.coachId = coaches.COACHES[0].id; a.coachIds = [a.coachId];
    acc.saveAccount(a); acc.setActiveAccountId(a.id);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 60000 });
  await openSingleSeason(page);
  await page.waitForSelector("#screen-season.active");
  await page.click("#btn-season-roster-account");
  await page.waitForFunction(() => !document.querySelector("#btn-season-start").disabled, null, { timeout: 10000 });
  await page.click("#btn-season-start");
  await page.waitForSelector("#season-hub-panel:not([hidden])", { timeout: 20000 });
  await page.click("#btn-season-sim-one");
  await page.waitForSelector("#screen-result.active", { timeout: 10000 });
  await page.click("#btn-result-sim-season");
  await page.waitForSelector("#app-confirm-dialog[open]", { timeout: 5000 });
  await page.click("#app-confirm-accept");
  await page.waitForFunction(() => /常规赛结束|regular season/i.test(document.querySelector("#result-summary")?.textContent || ""), null, { timeout: 60000 });
  await page.click("#btn-result-continue");
  await page.waitForSelector("#season-hub-panel:not([hidden])", { timeout: 10000 });
  await page.evaluate(() => { // a clear #1 seed, so the run reaches the playoffs deterministically; everything after is real
    const st = JSON.parse(localStorage.getItem("cls_season_v1"));
    st.standings[st.userTeamId] = { w: 70, l: 12, pf: 9200, pa: 7600, streak: 6, last10: Array(10).fill("W") };
    localStorage.setItem("cls_season_v1", JSON.stringify(st));
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 60000 });
  await openSingleSeason(page);
  await page.click("#btn-season-resume");
  await page.waitForSelector("#season-hub-panel:not([hidden])", { timeout: 10000 });
  await page.click('[data-season-tab="awards"]');
  await page.click("#btn-season-to-playoffs");
  await page.waitForSelector("#season-playoffs .bt-path-wrap", { timeout: 10000 });
  await settled(page);

  // 1) round one just started
  let s = await inspect(page);
  const nextRe = lang === "en" ? /Your next game/ : /你的下一场比赛/;
  check(`[${tag}] the tab leads with the user's next game (game number, home/away, opponent)`, nextRe.test(s.head) && (lang === "en" ? /Game 1 · (home|away) · vs \S+/.test(s.head) : /第 1 场 · (主场|客场) · vs \S+/.test(s.head)), s.head);
  check(`[${tag}] order: next game, then the buttons, then my road, then the folded bracket`, s.order.every((t) => t != null) && s.order.every((t, i, a) => i === 0 || t > a[i - 1]), s.order.join(" < "));
  check(`[${tag}] the full bracket is folded while the playoffs are on`, s.open === false);
  await openTree(page);
  s = await inspect(page);
  check(`[${tag}] 15 series (8-4-2-1) and the conference labels in every column that has two`, s.games === 15 && s.groups.length === 6, `${s.games} games, groups ${s.groups.join("/")}`);
  check(`[${tag}] East and West are named in the page language`, lang === "en" ? s.groups.includes("East") && s.groups.includes("West") : s.groups.includes("东部") && s.groups.includes("西部"));
  check(`[${tag}] the joins are drawn, and all of them lie inside the tree`, s.paths >= 6 && s.pathsInside, `${s.paths} joins`);
  check(`[${tag}] the bracket is actually visible: tall enough, every card inside it, no card on another, no label on a card, clear of what follows`,
    !!s.geo && s.geo.height > 300 && s.geo.gamesInside && s.geo.gamesApart && s.geo.labelsClear && s.geo.clearOfNext, JSON.stringify(s.geo));
  await legible(page, s, tag, "round one");
  const panel = await page.$("#season-playoffs");
  await panel.screenshot({ path: `${OUT}/${tag}-1-round-one.png` });

  // 2) play round one for everybody: the finished round must still be on the page, and the joins into round two appear
  const before = s.paths;
  await bulk(page, "#btn-season-advance-po");
  await openTree(page);
  await page.waitForTimeout(300);
  s = await inspect(page);
  check(`[${tag}] after round one the road has my first result, and round one is still in the bracket with real results`, /won|lost/.test(s.steps[0]) && s.games === 15 && !s.firstColTbd, s.steps.join(","));
  check(`[${tag}] after round one the bracket is still visible and unobstructed`, !!s.geo && s.geo.height > 300 && s.geo.gamesInside && s.geo.gamesApart && s.geo.labelsClear && s.geo.clearOfNext, JSON.stringify(s.geo));
  await legible(page, s, tag, "after round one");
  check(`[${tag}] the real joins into round two appear (derived from who actually advanced)`, s.paths > before, `${before} -> ${s.paths}`);
  await (await page.$("#season-playoffs")).screenshot({ path: `${OUT}/${tag}-2-after-round-one.png` });
  if (width < 500) {
    check(`[${tag}] phone: the bracket scrolls inside itself and the page does not`, s.scrolls && (await noOverflow(page)) && s.panelRight <= s.vw, `panel right ${s.panelRight} of ${s.vw}`);
    await page.evaluate(() => { const bt = document.querySelector("#season-playoffs .bt"); bt.scrollLeft = bt.scrollWidth; });
    await page.waitForTimeout(150);
    await (await page.$("#season-playoffs")).screenshot({ path: `${OUT}/${tag}-2b-scrolled-right.png` });
    const still = await inspect(page);
    check(`[${tag}] the joins scroll with the bracket (still inside it after scrolling)`, still.paths === s.paths && still.pathsInside);
  }

  // 3) to the end: the champion is crowned, everything is decided, the bracket opens by itself
  await bulk(page, "#btn-season-sim-all-po");
  await page.waitForTimeout(400);
  s = await inspect(page);
  check(`[${tag}] when the season is over the bracket opens by itself and says how my run ended`, s.open && /总冠军|结束|champions|ended/i.test(s.head), s.head);
  check(`[${tag}] every series is decided: no TBD left in the bracket`, s.tbd === 0, `${s.tbd} TBD`);
  check(`[${tag}] my road has no unfinished step`, s.steps.length > 0 && !s.steps.some((x) => x === "todo" || x === "next"), s.steps.join(","));
  await (await page.$("#season-playoffs")).screenshot({ path: `${OUT}/${tag}-3-season-over.png` });
  check(`[${tag}] no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
}

const only = process.env.ONLY;
if (!only || only === "desktop-zh") await run(1440, 900, "desktop-zh", "zh");
if (!only || only === "mobile-zh") await run(390, 844, "mobile-zh", "zh");
if (!only || only === "mobile-en") await run(390, 844, "mobile-en", "en");
await browser.close();
console.log(report.join("\n"));
console.log(report.some((r) => r.startsWith("FAIL")) ? "FAILED" : "ALL PASS");
process.exit(report.some((r) => r.startsWith("FAIL")) ? 1 : 0);
