// Browser QA for the Screen Shell screens (js/ui/screenShell.js): the screens migrated to mountScreen share one
// lifecycle + layout contract, so one state-free harness can hold all of them to it.
//   per screen, desktop 1280 + phone 390, zh then en:
//   - exactly ONE element with the screen id, hosted inside #app, mounted at boot (no duplicate on re-open)
//   - one panel-head: a visible back button left of ONE heading (no second <h2> with the same text in the body)
//   - activating it (the shell is driven by its own `.active` class, same as show()) focuses the heading
//   - Back returns home; Esc returns home (the app's global handler)
//   - switching language while it is open re-titles it (en: no CJK) without a second instance
//   - no horizontal overflow, back button inside the viewport, no page errors
// Screens are discovered from the DOM ([data-shell-host]) so a newly migrated screen is covered without editing this file.
// Usage: node scripts/qa/screen-shell.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { homeActive, noOverflow, overflowers, shoot, CJK } from "./lib/page.mjs";

const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const OUT = process.argv[2] || "/tmp/cls-qa/screen-shell";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
mkdirSync(OUT, { recursive: true });
const report = [];
const check = (label, ok, detail = "") => report.push(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
const browser = await chromium.launch({ executablePath: EXE });

const activeScreen = (page) => page.evaluate(() => document.querySelector("main.screen.active")?.id);

/** Drive a screen the way show() does: it is the one `.active` screen (the shell reacts to that class). */
const activate = (page, id) => page.evaluate((sid) => {
  document.querySelectorAll("main.screen.active").forEach((el) => el.classList.remove("active"));
  document.getElementById(sid).classList.add("active");
}, id);

const settle = (page) => page.waitForTimeout(400); // the shell focuses the heading on the next frame

async function freshHome(width, height, lang) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate((l) => {
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem("cls_guide_first_run_v1", "seen"); localStorage.setItem("cls_tip_play_now_v1", "seen");
    localStorage.setItem("courtside.lang", l);
  }, lang);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.evaluate(async () => { await (await import("/js/data/players.js")).playersReady(); });
  return { page, errors };
}

const shellIds = (page) => page.$$eval("[data-shell-host]", (els) => els.filter((e) => e.tagName === "MAIN").map((e) => e.id));

async function checkScreen(page, id, tag) {
  const name = `${tag} ${id}`;
  const facts = await page.evaluate((sid) => {
    const els = document.querySelectorAll(`[id="${sid}"]`);
    const el = els[0];
    return {
      count: els.length,
      inApp: !!el?.closest("#app"),
      heads: el ? el.querySelectorAll(":scope > .panel-head").length : 0,
      h2s: el ? [...el.querySelectorAll("h2")].map((h) => h.textContent.trim()) : [],
    };
  }, id);
  check(`${name}: exactly one instance, inside #app`, facts.count === 1 && facts.inApp, `count=${facts.count}`);
  check(`${name}: one panel-head`, facts.heads === 1, `heads=${facts.heads}`);

  await activate(page, id);
  await settle(page);
  check(`${name}: activating it makes it the only active screen`, (await activeScreen(page)) === id);

  const head = await page.evaluate((sid) => {
    const el = document.getElementById(sid);
    const back = el.querySelector(":scope > .panel-head .nav-back");
    const title = el.querySelector(":scope > .panel-head h2");
    const vis = (n) => !!n && !n.hidden && n.getClientRects().length > 0 && n.getBoundingClientRect().width > 0;
    const b = back?.getBoundingClientRect();
    const t = title?.getBoundingClientRect();
    const sameTextInBody = title ? [...el.querySelectorAll("h2")].filter((h) => h !== title && h.textContent.trim() === title.textContent.trim()).length : 0;
    return {
      backVisible: vis(back), titleVisible: vis(title), title: title?.textContent.trim() || "",
      backLeftOfTitle: !!(b && t && b.right <= t.left + 1 && Math.abs(b.top - t.top) < 40),
      backInside: !!(b && b.left >= 0 && b.right <= innerWidth && b.top >= 0),
      focusOnHeading: document.activeElement === title,
      sameTextInBody,
    };
  }, id);
  check(`${name}: back button visible, left of the title, inside the viewport`, head.backVisible && head.titleVisible && head.backLeftOfTitle && head.backInside, JSON.stringify({ ...head, title: head.title }));
  check(`${name}: heading takes focus on activation`, head.focusOnHeading);
  if (tag.endsWith("/en]")) check(`${name}: english heading and back label have no Chinese`, !CJK.test(head.title) && !CJK.test(await page.$eval(`#${id} > .panel-head .nav-back`, (n) => n.textContent)), head.title);
  check(`${name}: no second heading repeating the title in the body`, head.sameTextInBody === 0, `${head.sameTextInBody}`);
  check(`${name}: no horizontal overflow`, await noOverflow(page), (await overflowers(page)).join(" | "));
  await shoot(page, `${OUT}/${tag.replace(/[^a-z0-9]+/gi, "_")}-${id}.png`);

  // Language switch while open: re-titles in place, never a second instance.
  const before = head.title;
  await page.click("#btn-lang");
  await settle(page);
  const after = await page.evaluate((sid) => ({ count: document.querySelectorAll(`[id="${sid}"]`).length, title: document.querySelector(`#${sid} > .panel-head h2`)?.textContent.trim() || "", active: document.querySelector("main.screen.active")?.id }), id);
  check(`${name}: switching language re-titles it in place (no duplicate, still open)`, after.count === 1 && after.title !== before && after.active === id, `${before} -> ${after.title}`);
  if (/en/i.test(await page.evaluate(() => document.documentElement.lang || ""))) {
    check(`${name}: english title has no Chinese`, !CJK.test(after.title), after.title);
  }
  await page.click("#btn-lang"); // back to the starting language
  await settle(page);

  // Back and Esc both land home.
  await page.click(`#${id} > .panel-head .nav-back`);
  await settle(page);
  check(`${name}: Back returns home`, (await activeScreen(page)) === "screen-home", await activeScreen(page));
  await activate(page, id);
  await settle(page);
  await page.keyboard.press("Escape");
  await settle(page);
  check(`${name}: Esc returns home`, (await activeScreen(page)) === "screen-home", await activeScreen(page));
}

for (const [w, h, size] of [[1280, 800, "desktop"], [390, 844, "mobile"]]) {
  for (const lang of ["zh", "en"]) {
    const tag = `[${size}/${lang}]`;
    const { page, errors } = await freshHome(w, h, lang);
    const ids = await shellIds(page);
    check(`${tag} the shell screens are mounted at boot (found ${ids.length})`, ids.length >= 9, ids.join(","));
    for (const id of ids) await checkScreen(page, id, tag);
    check(`${tag} no page errors`, errors.length === 0, errors.slice(0, 3).join(" | "));
    await page.close();
  }
}

await browser.close();
writeFileSync(`${OUT}/report.txt`, `${report.join("\n")}\n`);
console.log(report.join("\n"));
const fails = report.filter((l) => l.startsWith("FAIL"));
console.log(fails.length ? `\n${fails.length} FAILED` : "\nALL PASSED");
process.exit(fails.length ? 1 : 0);
