// B231 browser QA: the phone view of the Gold-challenge transfer market, driven through the real buttons.
// Categories (players / coaches / skills) filter what is already on the shelf; the roster and the premium block open on demand; on a desktop none of it exists.
// Usage: node scripts/qa/market-phone-tabs.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const OUT = process.argv[2] || "/tmp/cls-qa/market-phone-tabs";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const CJK = /[\u3400-\u9fff]/;
const report = [];
const check = (label, ok, detail = "") => report.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch({ executablePath: EXE });

// how many elements matching `sel` are really on screen (a hidden parent hides its children too)
const shown = (page, sel) => page.locator(sel).evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden").length);
const total = (page, sel) => page.locator(sel).count();
const size = (page, sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });

async function open(width, height, lang) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", "seen"); if (l === "en") localStorage.setItem("courtside.lang", "en"); }, lang);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector("#screen-home")?.classList.contains("active"), null, { timeout: 60000 });
  await page.click('.home-tab[data-category="custom"]');
  await page.click('.mode-card[data-mode="career"]');
  await page.waitForSelector("#screen-market.active #free-agent-list > .market-row", { state: "attached", timeout: 20000 });
  await page.waitForTimeout(500);
  return { page, errors };
}

// WCAG contrast of an element's text against what is really behind it (its own and its ancestors' backgrounds, composited)
const contrastOf = (page, sel) => page.locator(sel).first().evaluate((el) => {
  const rgba = (css) => { const m = css.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
  const mix = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => [r, g, b].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
  const layers = [];
  for (let n = el; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c.a > 0) layers.push(c); if (c.a >= 1) break; }
  const bg = layers.reverse().reduce((base, c) => mix(c, base), { r: 8, g: 20, b: 14, a: 1 }); // the arena page is dark green under any see-through layer
  const fg = mix(rgba(getComputedStyle(el).color), bg);
  const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
});

const LIST = "#free-agent-list";
const ROW = `${LIST} > .market-row`, COACH = `${LIST} > .career-coach-card`, SKILL = `${LIST} > .career-skill-card`;

async function phone(width, height, tag, lang) {
  const { page, errors } = await open(width, height, lang);
  const zh = lang !== "en";
  const L = `[${tag}]`;
  const tabs = "#market-phone-tabs .market-tab";
  const dom = { rows: await total(page, ROW), coaches: await total(page, COACH), skills: await total(page, SKILL) };
  check(`${L} the shelf has the three kinds this check needs`, dom.rows > 0 && dom.coaches > 0 && dom.skills > 0, JSON.stringify(dom));

  // the categories exist, are real tabs, and say how many each holds
  check(`${L} the category bar is on screen`, (await shown(page, "#market-phone-tabs")) === 1);
  const labels = await page.locator(tabs).allTextContents();
  check(`${L} three tabs, each with the real count`, labels.length === 3 && labels[0].includes(String(dom.rows)) && labels[1].includes(String(dom.coaches)) && labels[2].includes(String(dom.skills)), JSON.stringify(labels.map((t) => t.trim())));
  check(`${L} players is selected first`, (await page.locator(tabs).nth(0).getAttribute("aria-selected")) === "true");
  const small = await page.locator(`${tabs}, #btn-market-roster-toggle, #btn-market-premium-toggle`).evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 44));
  check(`${L} every tab / toggle is at least 44px tall`, small.length === 0, small.join(","));

  // players tab: only players
  check(`${L} players tab shows every player and no coach or skill card`, (await shown(page, ROW)) === dom.rows && (await shown(page, COACH)) === 0 && (await shown(page, SKILL)) === 0);
  check(`${L} players tab hides the coach / skill library`, (await shown(page, "#career-coach-panel")) === 0);
  check(`${L} the players sort is shown on the players tab`, (await shown(page, ".market-sort-wrap")) === 1);
  await page.screenshot({ path: `${OUT}/${tag}-1-players.png` });

  // coaches tab
  await page.click(`${tabs}[data-market-tab="coaches"]`);
  check(`${L} coaches tab shows the coaches only`, (await shown(page, COACH)) === dom.coaches && (await shown(page, ROW)) === 0 && (await shown(page, SKILL)) === 0);
  check(`${L} coaches tab shows the current coach, not the skill library`, (await shown(page, "#career-coach-current")) === 1 && (await shown(page, "#career-skill-inventory")) === 0);
  check(`${L} the coaches tab is the selected one`, (await page.locator(tabs).nth(1).getAttribute("aria-selected")) === "true" && (await page.locator(tabs).nth(0).getAttribute("aria-selected")) === "false");
  check(`${L} the players sort is not shown on the coaches tab`, (await shown(page, ".market-sort-wrap")) === 0);
  const cw = await size(page, COACH), lw = await size(page, LIST);
  check(`${L} a coach card is as wide as the shelf (it was a 154px column)`, cw.w >= lw.w - 2 && cw.w > 250, `${cw.w}px in a ${lw.w}px shelf`);
  await page.screenshot({ path: `${OUT}/${tag}-2-coaches.png` });

  // skills tab
  await page.click(`${tabs}[data-market-tab="skills"]`);
  check(`${L} skills tab shows the skill cards only`, (await shown(page, SKILL)) === dom.skills && (await shown(page, ROW)) === 0 && (await shown(page, COACH)) === 0);
  check(`${L} skills tab shows the skill library, not the coach line`, (await shown(page, "#career-skill-inventory")) === 1 && (await shown(page, "#career-coach-current")) === 0);
  check(`${L} nor on the skills tab`, (await shown(page, ".market-sort-wrap")) === 0);
  await page.screenshot({ path: `${OUT}/${tag}-3-skills.png` });

  // the "no strong lean" label only shows for some coaches, so put one in to measure it (it was 1.03:1: light text on a light chip)
  await page.click(`${tabs}[data-market-tab="coaches"]`);
  await page.evaluate(() => { const card = document.querySelector("#free-agent-list > .career-coach-card"); const n = document.createElement("span"); n.className = "coach-style-none"; n.id = "qa-style-none"; n.textContent = "no strong lean"; card.appendChild(n); });
  const ratio = await contrastOf(page, "#qa-style-none");
  check(`${L} the "no strong lean" label is readable (>= 4.5:1)`, ratio >= 4.5, `${ratio}:1`);
  await page.evaluate(() => document.querySelector("#qa-style-none")?.remove());
  await page.click(`${tabs}[data-market-tab="players"]`);

  // keyboard: arrows move along the tablist, one tab stop
  await page.click(`${tabs}[data-market-tab="players"]`);
  await page.locator(tabs).nth(0).focus();
  await page.keyboard.press("ArrowRight");
  check(`${L} ArrowRight moves to the next tab and focuses it`, (await page.locator(tabs).nth(1).getAttribute("aria-selected")) === "true" && (await page.evaluate(() => document.activeElement?.dataset?.marketTab)) === "coaches");
  await page.keyboard.press("ArrowLeft");
  check(`${L} ArrowLeft goes back`, (await page.locator(tabs).nth(0).getAttribute("aria-selected")) === "true");

  // an empty category says so (the count and the note follow the shelf)
  await page.click(`${tabs}[data-market-tab="coaches"]`);
  await page.evaluate(() => document.querySelectorAll("#free-agent-list > .career-coach-card").forEach((e) => e.remove()));
  await page.waitForTimeout(150);
  const note = await page.locator("#market-tab-empty").evaluate((e) => ({ hidden: e.hidden, shown: e.getClientRects().length > 0, text: e.textContent.trim() }));
  check(`${L} an emptied category shows its note`, !note.hidden && note.shown && note.text.length > 5 && (zh ? CJK.test(note.text) : !CJK.test(note.text)), note.text.slice(0, 50));
  check(`${L} the tab's count followed the shelf`, /\b0\b/.test((await page.locator(tabs).nth(1).textContent()) || ""));
  await page.click(`${tabs}[data-market-tab="players"]`);
  check(`${L} the note goes away on a tab that has cards`, (await page.locator("#market-tab-empty").evaluate((e) => e.hidden)) === true);

  // roster on demand
  const rosterShown = () => shown(page, "#my-market-roster");
  const sum = ((await page.locator("#my-roster-summary").textContent()) || "").trim();
  check(`${L} the roster summary line is always there`, sum.length > 4 && (await shown(page, "#my-roster-summary")) === 1, sum.slice(0, 40));
  check(`${L} the roster list starts closed`, (await rosterShown()) === 0 && (await page.getAttribute("#btn-market-roster-toggle", "aria-expanded")) === "false");
  await page.click("#btn-market-roster-toggle");
  check(`${L} the toggle opens the roster list`, (await rosterShown()) === 1 && (await page.getAttribute("#btn-market-roster-toggle", "aria-expanded")) === "true");
  await page.screenshot({ path: `${OUT}/${tag}-4-roster-open.png` });
  await page.click("#btn-market-roster-toggle");
  check(`${L} and closes it again`, (await rosterShown()) === 0);

  // premium on demand
  check(`${L} premium recruiting starts folded behind one row`, (await shown(page, "#btn-market-premium-toggle")) === 1 && (await shown(page, "#premium-market")) === 0);
  await page.click("#btn-market-premium-toggle");
  const refresh = await shown(page, "#premium-market [data-prem-refresh]");
  check(`${L} opening it shows all its refresh buttons`, refresh >= 6 && (await page.getAttribute("#btn-market-premium-toggle", "aria-expanded")) === "true", `${refresh} buttons`);
  const prem = await page.evaluate(() => {
    const pm = document.querySelector("#premium-market"), r = (e) => e.getBoundingClientRect();
    const rule = pm.querySelector(":scope > p.tiny"), groups = [...pm.querySelectorAll(".prem-group")];
    const row = pm.querySelector(".prem-row");
    return { ruleBelow: rule && groups.length ? r(rule).top >= Math.max(...groups.map((g) => r(g).bottom)) - 1 : null, ruleText: rule ? rule.textContent.trim().length : 0, rowH: row ? Math.round(r(row).height) : null };
  });
  check(`${L} the rules paragraph is kept, after the rows`, prem.ruleBelow === true && prem.ruleText > 20, JSON.stringify(prem));
  // the rows are untouched; the limit is what they measured BEFORE this change (zh 89px, en 85-125px: the English text is longer). An attempt to squeeze them into one line made them taller and was dropped.
  check(`${L} a premium row is no taller than before this change`, prem.rowH !== null && prem.rowH <= (zh ? 95 : 130), `${prem.rowH}px`);
  await page.screenshot({ path: `${OUT}/${tag}-5-premium-open.png` });
  await page.click("#btn-market-premium-toggle");
  check(`${L} and folds again`, (await shown(page, "#premium-market")) === 0);

  // buying still works, from the new layout, and the page follows
  const goldBefore = Number(await page.$eval("#gold-amt", (e) => e.textContent));
  const capBefore = await page.$eval("#roster-cap", (e) => e.textContent.trim());
  const buy = page.locator(`${ROW} > button:not([disabled]):not(.buy-disabled)`).first(); // by structure, not by the word (it is a different word per language)
  const buyText = ((await buy.textContent()) || "").trim();
  const rowsBefore = await total(page, ROW);
  await buy.click();
  await page.waitForTimeout(700);
  const goldAfter = Number(await page.$eval("#gold-amt", (e) => e.textContent));
  const capAfter = await page.$eval("#roster-cap", (e) => e.textContent.trim());
  check(`${L} buying a player spends gold and fills the roster`, goldAfter < goldBefore && Number(capAfter) === Number(capBefore) + 1, `button "${buyText}", gold ${goldBefore}->${goldAfter}, roster ${capBefore}->${capAfter}`);
  const labelsAfter = await page.locator(tabs).allTextContents();
  check(`${L} the players tab count dropped with the shelf`, (await total(page, ROW)) < rowsBefore && labelsAfter[0].includes(String(await total(page, ROW))), JSON.stringify(labelsAfter.map((t) => t.trim())));

  // language
  const chrome = await page.locator("#market-phone-tabs, #btn-market-roster-toggle, #btn-market-premium-toggle").allTextContents();
  const chromeText = chrome.join(" ");
  check(`${L} the new controls are in the right language`, zh ? CJK.test(chromeText) : !CJK.test(chromeText), chromeText.replace(/\s+/g, " ").slice(0, 80));

  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(`${L} no sideways scroll`, over <= 0, `${over}px`);
  check(`${L} no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await page.context().close();
}

async function desktop(lang) {
  const { page, errors } = await open(1280, 800, lang);
  const L = `[desktop-${lang}]`;
  check(`${L} none of the phone controls shows`, (await shown(page, "#market-phone-tabs")) + (await shown(page, "#btn-market-roster-toggle")) + (await shown(page, "#btn-market-premium-toggle")) === 0);
  check(`${L} the roster list, the premium block and every kind of card are all on the page`, (await shown(page, "#my-market-roster")) === 1 && (await shown(page, "#premium-market")) === 1 && (await shown(page, COACH)) > 0 && (await shown(page, ROW)) > 0);
  const cols = await page.evaluate(() => { const g = document.querySelector(".market-grid"); return getComputedStyle(g).display; });
  check(`${L} the two-column grid is still a grid`, cols === "grid", cols);
  check(`${L} no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await page.screenshot({ path: `${OUT}/desktop-${lang}.png` });
  await page.context().close();
}

await phone(390, 844, "phone-zh", "zh");
await phone(360, 740, "phone-small-zh", "zh");
await phone(390, 844, "phone-en", "en");
await desktop("zh");
await desktop("en");
await browser.close();

const bad = report.filter((l) => l.startsWith("FAIL"));
console.log(report.join("\n"));
console.log(`\n${report.length - bad.length}/${report.length} passed${bad.length ? `, ${bad.length} FAILED` : " — ALL PASS"}`);
process.exitCode = bad.length ? 1 : 0;
