// B213: coach comparison in the Gold-challenge coach market, in a real browser. Usable, not merely present: the real width the table gets, content that is clipped, sideways
// scrolling inside it, whether every coach can be read on every trait, and the contrast of the text (measured). Then the real clicks: open, take out, close, open again, repaint.
// The Gold shelf holds ONE coach (CAREER_COACH_SHOP_SIZE = 1), so here a player compares that coach with the one he has. Three coaches and long names are rendered by the real
// module into the real page's slot (labelled "synthetic" below); picking several offers and the cap of three are covered by tests/coachCompareView.test.js.
// Usage: node scripts/qa/coach-compare.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const OUT = process.argv[2] || "/tmp/cls-qa/coach-compare";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const report = [];
const check = (l, ok, d = "") => { report.push(`${ok ? "PASS" : "FAIL"} ${l}${d ? ` — ${d}` : ""}`); console.log(report.at(-1)); };
// Contrast of what the page really shows. A selector that matched nothing is never a silent pass. A card with a style block always shows EITHER the note OR (a coach with no
// measured lean) the "no strong lean" line, so for each card group at least one of the two must be there (none of them = FAIL: nothing about the text was measured).
// Chips / history exist only for some coaches (the shelf is random), so no element = an explicit SKIP line in the log, and the run says how much it could not measure.
const skipped = [];
const checkContrast = (results, name, T) => {
  const group = (sel) => sel.replace(/\.coach-style-(note|none)$/, "");
  const textOf = (r) => /\.coach-style-(note|none)$/.test(r.s);
  const hasText = (g) => results.some((x) => x.n && textOf(x) && group(x.s) === g);
  for (const r of results) {
    const label = `${T} contrast ${name(r.s)} >= 4.5:1`;
    if (r.n) check(label, r.min >= 4.5, `${r.min.toFixed(2)}:1 over ${r.n}`);
    else if (textOf(r) && !hasText(group(r.s))) check(label, false, "neither the style note nor the 'no strong lean' line matched: nothing was measured");
    else { skipped.push(label); console.log(`SKIP ${label} — no such element in this run's coaches`); }
  }
};
const browser = await chromium.launch({ executablePath: EXE });
const CJK = /[\u3400-\u9fff]/;
const FORBIDDEN = /更强|更好|最好|推荐|评分|排名|最优|\bbest\b|\bbetter\b|\bscore\b|\brank|winner|recommend/i;
const SLOT = "#coach-compare-slot";

/** In the page: how usable is the table in `root`? Width it gets, sideways scroll inside, text clipped, anything past the screen edge, and whether each coach reads on each row. */
const USABILITY = ({ root, coaches }) => {
  const panel = document.querySelector(root);
  const r = panel.getBoundingClientRect();
  const scroll = panel.querySelector(".coach-compare-scroll");
  const clipped = [];
  const outside = [];
  for (const el of panel.querySelectorAll("*")) {
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    if (el.closest("thead") && getComputedStyle(el.closest("thead")).position === "absolute") continue; // the stacked layout keeps the column heads for a screen reader only
    if (b.right > innerWidth + 1 || b.left < -1) outside.push(el.tagName + ":" + (el.textContent || "").trim().slice(0, 14));
    const ov = getComputedStyle(el).overflowX;
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && el !== scroll && (ov !== "visible" || el.tagName === "TD" || el.tagName === "TH")) clipped.push(el.tagName + ":" + (el.textContent || "").trim().slice(0, 14));
  }
  const rows = [...panel.querySelectorAll("tbody tr")];
  const readable = rows.every((tr) => {
    const tds = [...tr.querySelectorAll("td")];
    if (tds.length !== coaches) return false;
    return tds.every((td) => {
      const label = getComputedStyle(td, "::before").content;
      const shownLabel = label && label !== "none" && label !== "normal";
      const tb = td.getBoundingClientRect();
      const inCol = !shownLabel && !!panel.querySelector(`thead th[scope=col]`);
      return tb.width > 20 && tb.right <= innerWidth + 1 && (shownLabel ? label.replace(/["']/g, "") === td.dataset.label.replace(/["']/g, "") : inCol) && td.textContent.trim().length > 0;
    });
  });
  // the content width of the market page: the screen minus its padding. (It used to be the .market-grid's width, but on a phone that grid is `display: contents` now (B231), which has no box.)
  const screen = document.querySelector("#screen-market"), cs = getComputedStyle(screen);
  const content = screen.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  return { width: Math.round(r.width), content: Math.round(content), vw: innerWidth, innerScroll: scroll ? scroll.scrollWidth - scroll.clientWidth : 0, clipped, outside, readable, rows: rows.length,
    stacked: getComputedStyle(panel.querySelector("table")).display === "block", pageOverflow: document.documentElement.scrollWidth - innerWidth };
};

/** Contrast of text against what is really behind it: the ancestors' rgba backgrounds composited over the page colour. `pseudo` reads a ::before. */
const CONTRAST = ({ sels, pseudo }) => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
  const ratio = (el) => {
    const chain = []; for (let n = el; n; n = n.parentElement) chain.push(n);
    let bg = { r: 8, g: 20, b: 14, a: 1 };
    for (const n of chain.reverse()) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) bg = over(c, bg); }
    const cs = getComputedStyle(el, pseudo || null); const fg0 = parse(cs.color); const op = Number(getComputedStyle(el).opacity) || 1;
    const [a, b] = [lum(over({ ...fg0, a: fg0.a * op }, bg)), lum(bg)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  };
  return sels.map((s) => { const els = [...document.querySelectorAll(s)]; return { s, n: els.length, min: els.length ? Math.min(...els.map(ratio)) : null }; });
};

async function run(tag, viewport, lang) {
  const page = await browser.newPage({ viewport });
  await page.addInitScript(() => localStorage.setItem("cls_guide_first_run_v1", "seen"));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => { localStorage.clear(); sessionStorage.clear(); if (l === "en") localStorage.setItem("courtside.lang", "en"); }, lang);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 60000 });
  await page.evaluate(async () => {
    const acc = await import("/js/data/account.js"); const players = await import("/js/data/players.js");
    await players.playersReady(); // perf-r3: home-active no longer implies the pool is built — wait before reading PLAYERS (B162)
    const a = acc.createAccount("QA 教练"); a.playerIds = players.PLAYERS.slice(0, 2).map((p) => p.id); a.onboardingDone = true;
    acc.saveAccount(a); acc.setActiveAccountId(a.id);
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 60000 });
  await page.click('.home-tab[data-category="custom"]');
  await page.click('.mode-card[data-mode="career"]');
  await page.waitForSelector("#screen-market.active #free-agent-list .career-coach-card", { state: "attached", timeout: 20000 });
  // B231: on a phone the coach cards sit under the Coaches tab and the premium coaches behind a folded row; open both (no-ops on a desktop)
  if (await page.locator("#market-phone-tabs").isVisible()) await page.click('#market-phone-tabs [data-market-tab="coaches"]');
  const premToggle = page.locator("#btn-market-premium-toggle");
  if ((await premToggle.isVisible()) && (await premToggle.getAttribute("aria-expanded")) === "false") await premToggle.click();
  await page.waitForSelector("#screen-market.active #free-agent-list .career-coach-card", { timeout: 20000 });
  const T = `[${tag}]`;
  const mobile = viewport.width <= 560;
  const toggle = () => page.$("#free-agent-list [data-compare-coach]");
  const pressed = async () => (await toggle())?.getAttribute("aria-pressed");
  const tableUp = async () => !!(await page.$(`${SLOT} [data-coach-compare]`));

  check(`${T} the coach card has a compare toggle, not pressed, and no table yet`, !!(await toggle()) && (await pressed()) === "false" && !(await tableUp()));
  await (await toggle()).click();
  await page.waitForSelector(`${SLOT} [data-coach-compare]`, { timeout: 5000 });
  check(`${T} picking the offered coach presses his toggle and opens the table beside the coach you have`, (await pressed()) === "true" && (await tableUp()) && !(await page.$(`${SLOT} [data-compare-hint]`)));
  check(`${T} the table is NOT inside the market columns (it has the page width, not a 155px column)`, await page.$eval(SLOT, (s) => !s.closest(".market-grid")));
  const cols = await page.$$eval(`${SLOT} [data-compare-col]`, (hs) => hs.map((h) => h.textContent.replace(/\s+/g, " ").trim()));
  check(`${T} two coaches: the current one (tagged) and the offer`, cols.length === 2 && /现任|Current/.test(cols[0]), cols.join(" | "));
  const text = await page.$eval(`${SLOT} [data-coach-compare]`, (el) => el.textContent.replace(/\s+/g, " ").trim());
  check(`${T} never scores, ranks or recommends; names the differences; says style is not strength`, !FORBIDDEN.test(text) && /不同之处|Where they differ|几乎一样|almost the same/.test(text) && /不比较强弱|not strength/.test(text));
  if (lang === "en") check(`${T} English: no Chinese outside the coach names`, !CJK.test(await page.$eval(`${SLOT} [data-coach-compare]`, (el) => { const c = el.cloneNode(true); c.querySelectorAll("[data-compare-col],[data-label]").forEach((x) => { x.removeAttribute("data-label"); }); c.querySelectorAll("[data-compare-col]").forEach((x) => x.remove()); return c.textContent; })));

  const u = await page.evaluate(USABILITY, { root: `${SLOT} [data-coach-compare]`, coaches: 2 });
  check(`${T} the table gets the whole content width, not a market column (>= 98% of the page content)`, u.content > 100 && u.width >= u.content * 0.98, `${u.width}px of ${u.content}px content (viewport ${u.vw})`);
  check(`${T} ${mobile ? "stacked, not a sideways table" : "a real table (columns side by side)"}`, u.stacked === mobile, `stacked=${u.stacked}`);
  check(`${T} no scrolling sideways inside the table`, u.innerScroll <= 1, `${u.innerScroll}px`);
  check(`${T} no text clipped, nothing past the screen edge`, u.clipped.length === 0 && u.outside.length === 0, JSON.stringify({ clipped: u.clipped.slice(0, 3), outside: u.outside.slice(0, 3) }));
  check(`${T} every coach reads on every trait row (${u.rows} rows x 2 coaches, each with its coach's name)`, u.readable && (u.rows === 6 || u.rows === 7), `${u.rows}`);
  check(`${T} the page does not overflow sideways`, u.pageOverflow <= 1, `${u.pageOverflow}`);

  const emph = await page.evaluate(() => {
    const th = (v) => [...document.querySelectorAll(`#coach-compare-slot tr[data-differs="${v}"] > th`)];
    const w = (els) => els.map((e) => Number(getComputedStyle(e).fontWeight));
    const c = (els) => els.map((e) => getComputedStyle(e).color);
    const [d, same] = [th(1), th(0)];
    return { nd: d.length, ns: same.length, wd: Math.min(...w(d)), ws: Math.max(...w(same)), cd: new Set(c(d)).size === 1 ? c(d)[0] : "mixed", cs: new Set(c(same)).size === 1 ? c(same)[0] : "mixed" };
  });
  check(`${T} rows where the coaches differ are visibly set apart from rows where they read the same (measured: heavier weight or a different colour)`, emph.nd === 0 || emph.ns === 0 || emph.wd > emph.ws || emph.cd !== emph.cs, JSON.stringify(emph));
  const sel = `${SLOT} .coach-compare`, card = "#free-agent-list .career-coach-card";
  const list = [`${sel} td`, `${sel} tbody th`, `${sel} td i`, `${sel} [data-compare-summary]`, `${sel} .coach-style-note`, `${sel} .coach-compare-close`, `${card} .coach-style-history`, `${card} .coach-style-note`, `${card} .coach-style-none`, `${card} .coach-style-chip`, `${card} .coach-style-chip i`, `${card} .coach-compare-toggle`];
  checkContrast(await page.evaluate(CONTRAST, { sels: list, pseudo: null }), (x) => x.replace(SLOT + " ", "").replace("#free-agent-list ", ""), T);
  if (mobile) for (const r of await page.evaluate(CONTRAST, { sels: [`${sel} td`], pseudo: "::before" })) check(`${T} contrast of the coach labels in the stacked layout >= 4.5:1`, r.n > 0 && r.min >= 4.5, `${r.min?.toFixed(2)}:1 over ${r.n}`);
  await page.locator(SLOT).scrollIntoViewIfNeeded(); // the slot is above the two columns: bring it into the shot
  await page.screenshot({ path: `${OUT}/${tag}-table.png` });
  await page.locator(SLOT).screenshot({ path: `${OUT}/${tag}-table-only.png` });

  // real clicks: repaint keeps it, close, open again, take out
  await page.selectOption("#market-sort", { index: 1 }).catch(() => {});
  check(`${T} the market repainting (sort changed) keeps the table and the pressed toggle`, (await tableUp()) && (await pressed()) === "true");
  await page.click(`${SLOT} [data-compare-close]`);
  check(`${T} Close removes the table and unpresses the toggle`, !(await tableUp()) && (await pressed()) === "false");
  await (await toggle()).click();
  check(`${T} opening it again works`, (await tableUp()) && (await pressed()) === "true");
  await (await toggle()).click();
  check(`${T} tapping the picked coach again takes him out and the table goes with it`, !(await tableUp()) && (await pressed()) === "false");

  // premium shelves: the one place a player really gets several coaches at once (shelf 1 + a famous one + a legend, fees 30 + 60). Real market, no synthetic.
  const gold = await page.$eval("#gold-amt", (e) => Number(e.textContent.replace(/\D/g, "")));
  for (const kind of ["coach_famous", "coach_legend"]) {
    const btn = await page.$(`#premium-market [data-prem-refresh="${kind}"]`);
    if (btn && !(await btn.isDisabled())) await btn.click();
    await page.waitForTimeout(500);
  }
  const premCards = await page.$$eval('#premium-market [data-prem-kind^="coach_"] .prem-card', (c) => c.map((x) => ({ style: !!x.querySelector("[data-coach-style]"), toggle: !!x.querySelector("[data-compare-coach]") })));
  check(`${T} premium: refreshing the famous and legend coach shelves (gold ¤${gold}) puts a coach on each`, premCards.length === 2, `cards=${premCards.length}`);
  check(`${T} premium: each premium coach card shows his style block and a compare toggle`, premCards.length > 0 && premCards.every((x) => x.style && x.toggle));
  if (premCards.length === 2) {
    // The same coach can sit on the shelf AND on a premium shelf at once (the premium market does not hide the shelf's coaches), so count DISTINCT coaches, not buttons.
    const ids = await page.$$eval("[data-compare-coach]", (els) => [...new Set(els.map((e) => e.dataset.compareCoach))]);
    const dupes = (await page.$$("[data-compare-coach]")).length - ids.length;
    const tog = (id) => page.locator(`[data-compare-coach="${id}"]`).first();
    await tog(ids[0]).click();
    const y1 = await page.evaluate(() => scrollY);
    await page.locator("#premium-market").scrollIntoViewIfNeeded();
    // Where the tapped toggle sits ON THE SCREEN is what the player feels. (scrollY alone lies: the table above grows, the browser re-anchors scrollY to keep the card where it was.)
    const topOf = (id) => tog(id).evaluate((el) => Math.round(el.getBoundingClientRect().top));
    // On screen first, or Playwright scrolls it there itself while clicking and that is what we would measure. Centred, not "if needed": that can leave it in the bottom strip under the fixed "done" bar, and Playwright then scrolls it clear of the bar (a 400px jump that is the test's, not the page's: the card's page position does not change).
    await tog(ids[1]).evaluate((el) => el.scrollIntoView({ block: "center" }));
    const tBefore = await topOf(ids[1]);
    const wBefore = await tog(ids[1]).evaluate((el) => Math.round(el.getBoundingClientRect().width));
    await tog(ids[1]).click(); // the 2nd coach, from a card far down the page
    await page.waitForTimeout(250);
    const tAfter = await topOf(ids[1]);
    const wAfter = await tog(ids[1]).evaluate((el) => Math.round(el.getBoundingClientRect().width));
    check(`${T} premium: pressing a toggle does not change its width (${wBefore} -> ${wAfter}px), so the card does not reflow`, wAfter === wBefore);
    const tableTop = await page.$eval(SLOT, (e) => Math.round(e.getBoundingClientRect().top));
    check(`${T} premium: adding a 2nd coach from a card far down the page leaves the card where it was on screen (top ${tBefore} -> ${tAfter}px) (the table is ${tableTop}px from the top of the screen)`, Math.abs(tAfter - tBefore) <= 1, `first jump landed at ${y1}`);
    if (ids[2]) await tog(ids[2]).click();
    await page.waitForTimeout(150);
    const want = 1 + ids.length;
    const names = await page.$$eval(`${SLOT} [data-compare-col]`, (hs) => hs.map((h) => h.textContent.replace(/\s+/g, " ").trim()));
    check(`${T} premium: ${ids.length} distinct coaches offered${dupes ? ` (${dupes} also on a second shelf)` : ""} + the current one = ${want} columns, current first`, names.length === want && /现任|Current/.test(names[0]), names.join(" | "));
    const u4 = await page.evaluate(USABILITY, { root: `${SLOT} [data-coach-compare]`, coaches: want });
    check(`${T} premium: ${want} real coaches: full content width, no inner scroll, nothing clipped, every coach reads on every row`, u4.content > 100 && u4.width >= u4.content * 0.98 && u4.innerScroll <= 1 && u4.clipped.length === 0 && u4.outside.length === 0 && u4.readable && u4.pageOverflow <= 1, JSON.stringify({ w: u4.width, c: u4.content, s: u4.innerScroll, cl: u4.clipped.slice(0, 2), r: u4.readable }));
    const states = await page.evaluate(() => [...document.querySelectorAll("[data-compare-coach]")].map((b) => b.getAttribute("aria-pressed")));
    check(`${T} premium: every toggle of every picked coach reads pressed, on both lists (a coach on two shelves lights both)`, states.length >= 3 && states.every((v) => v === "true"), states.join(","));
    checkContrast(await page.evaluate(CONTRAST, { sels: ["#premium-market .prem-card .coach-style-history", "#premium-market .prem-card .coach-style-note", "#premium-market .prem-card .coach-style-none", "#premium-market .prem-card .coach-style-chip", "#premium-market .prem-card .coach-style-chip i", "#premium-market .prem-card .coach-compare-toggle"], pseudo: null }), (x) => `premium: ${x.replace("#premium-market .prem-card ", "")}`, T);
    await page.locator("#premium-market").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${tag}-premium-cards.png` });
    await page.locator(SLOT).scrollIntoViewIfNeeded();
    await page.locator(SLOT).screenshot({ path: `${OUT}/${tag}-coaches-only.png` });
    await tog(ids[0]).click();
    const afterOne = await page.$$eval(`${SLOT} [data-compare-col]`, (hs) => hs.length);
    const off = await page.evaluate((id) => [...document.querySelectorAll(`[data-compare-coach="${id}"]`)].map((b) => b.getAttribute("aria-pressed")), ids[0]);
    const others = await page.evaluate((id) => [...document.querySelectorAll("[data-compare-coach]")].filter((b) => b.dataset.compareCoach !== id).map((b) => b.getAttribute("aria-pressed")), ids[0]);
    check(`${T} premium: taking one coach out drops one column and unpresses all of his toggles only`, afterOne === want - 1 && off.every((v) => v === "false") && others.every((v) => v === "true"), `${afterOne} cols; his ${off.join(",")}; others ${others.join(",")}`);
    await page.click(`${SLOT} [data-compare-close]`);
    const st2 = await page.evaluate(() => [...document.querySelectorAll("[data-compare-coach]")].map((b) => b.getAttribute("aria-pressed")));
    check(`${T} premium: Close clears the table and every toggle on both lists`, !(await tableUp()) && st2.every((v) => v === "false"), st2.join(","));
    check(`${T} premium: the Buy buttons are still there and untouched`, (await page.$$("#premium-market [data-prem-buy]")).length >= 2);
  }

  // synthetic: three coaches, a very long name, the real module in the real slot
  await page.evaluate(async (lg) => {
    const { coachCompareHtml } = await import("/js/ui/coachCompareView.js");
    const { COACHES } = await import("/js/data/coaches.js");
    const by = (id) => COACHES.find((c) => c.id === id);
    const long = { ...by("dantonio-2018-hou"), id: "long-name", name: "一个名字非常非常长的教练名字用来测试换行与裁切是否正常显示完整", nameEn: "A Very Long Coach Name Used To Test Wrapping And Clipping Junior III" };
    document.querySelector("#coach-compare-slot").innerHTML = coachCompareHtml([{ coach: by("thibs-2011-chi"), tag: lg === "en" ? "Current" : "现任" }, { coach: long }, { coach: by("pop-2003-sas") }], lg);
  }, lang);
  const u3 = await page.evaluate(USABILITY, { root: `${SLOT} [data-coach-compare]`, coaches: 3 });
  check(`${T} synthetic, 3 coaches + a very long name: full content width, no inner scroll, nothing clipped or past the edge`, u3.content > 100 && u3.width >= u3.content * 0.98 && u3.innerScroll <= 1 && u3.clipped.length === 0 && u3.outside.length === 0 && u3.pageOverflow <= 1, JSON.stringify({ w: u3.width, s: u3.innerScroll, c: u3.clipped.slice(0, 2), o: u3.outside.slice(0, 2) }));
  check(`${T} synthetic: each of the 3 coaches reads on every one of the ${u3.rows} rows`, u3.readable, `${u3.rows}`);
  await page.locator(SLOT).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/${tag}-three-long.png` });
  await page.locator(SLOT).screenshot({ path: `${OUT}/${tag}-three-long-only.png` });
  check(`${T} the hire button is still there`, !!(await page.$("#free-agent-list [data-hire-career-coach]")));
  check(`${T} no page errors`, errors.length === 0, errors[0] || "");
  await page.close();
}
await run("desktop-zh", { width: 1280, height: 900 }, "zh");
await run("mobile-zh", { width: 390, height: 844 }, "zh");
await run("mobile-en", { width: 390, height: 844 }, "en");
await run("tablet-en", { width: 768, height: 1024 }, "en");
await browser.close();
const fails = report.filter((l) => l.startsWith("FAIL"));
if (skipped.length) console.log(`\n${skipped.length} contrast check(s) skipped: no such element in this run's coaches (they exist only for some coaches)`);
console.log(fails.length ? `\n${fails.length} FAILED` : `\nALL PASS (${report.length})`);
process.exit(fails.length ? 1 : 0);
