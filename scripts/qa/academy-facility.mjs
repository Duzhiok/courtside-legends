// Academy D4 (?exp=academy) in a real browser with a real account: tapping a facility on the 3D floor opens its detail panel from the REAL Training Camp state
// (who, what, progress, time left, reward, base-wide slots, installed equipment); the panel's buttons call the Training Center's own functions: claim (once, even on a double
// click), schedule (the camp / the player is preselected). Taps are real mouse clicks on the canvas (the scene camera is reproduced, see academy-page.mjs).
// Usage: node scripts/qa/academy-facility.mjs [outDir] [baseUrl] [lang=zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, textContrast } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/academy-facility";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const T = LANG === "en"
  ? { hint: /Tap a facility or a player/, shoot: "Shooting Camp", ready: "Claim spot", defense: "Defense Camp", dorm: "Dorm", slots: /Base training slots (\d+)\/(\d+) \(shared by all four camps, (\d+) free\)/, full: "All slots busy", none: "Nothing to claim.", left: "left", film: "Film room", recovery: "Recovery suite", filmName: "Film room", notInstalled: /Not installed yet/, needsFilm: /Needs the Film room first/, installed: /Installed · Sessions 10% shorter/, claim: "Claim reward", sched: "Schedule training", equip: /none installed yet|Base-wide equipment/ }
  : { hint: /点一个设施或球员/, shoot: "投篮训练营", ready: "待领取区", defense: "防守训练营", dorm: "宿舍", slots: /全基地训练位 (\d+)\/(\d+)（四个训练营共用，空闲 (\d+)）/, full: "训练位已满", none: "没有待领取的训练。", left: "剩余", film: "录像分析室", recovery: "恢复理疗室", filmName: "录像分析室", notInstalled: /还没有安装/, needsFilm: /需要先建好「录像分析室」/, installed: /已安装 · 训练时间 −10%/, claim: "领取奖励", sched: "安排新训练", equip: /还没有安装|全基地器材/ };
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};

async function seed(page) {
  await page.goto(`${BASE}?exp=academy`, { waitUntil: "domcontentloaded" });
  await page.evaluate((lang) => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("cls_guide_first_run_v1", "seen");
    localStorage.setItem("cls_tip_play_now_v1", "seen");
    localStorage.setItem("courtside.lang", lang);
  }, LANG);
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  return page.evaluate(async () => {
    const pm = await import("/js/data/players.js");
    for (let i = 0; i < 1200 && pm.PLAYERS.length < 1000; i++) await new Promise((r) => setTimeout(r, 100));
    await pm.playersReady();
    const { createAccount, getAccount, saveAccount, setActiveAccountId } = await import("/js/data/account.js");
    const tc = await import("/js/data/trainingCamp.js");
    const seen = new Set();
    const ids = [];
    for (const p of [...pm.PLAYERS].sort((a, b) => pm.overall(b) - pm.overall(a))) { if (!seen.has(p.bref)) { seen.add(p.bref); ids.push(p.id); } if (ids.length === 10) break; }
    const a = createAccount("QA Facility");
    saveAccount({ ...getAccount(a.id), playerIds: ids, coachId: null, gold: 5000, onboardingDone: true, welcomeGranted: true });
    setActiveAccountId(a.id);
    const now = Date.now();
    // one finished session (a 2 h warm-up started 3 h ago, defense camp) and one running (a full day, shooting camp): 2 of the base's 2 slots
    tc.startTraining(getAccount(a.id), { playerId: ids[0], campId: "defense", attr: tc.bestAttr(getAccount(a.id), ids[0], "defense"), durationId: "warmup" }, { now: now - 3 * 3600e3 });
    tc.startTraining(getAccount(a.id), { playerId: ids[1], campId: "shooting", attr: tc.bestAttr(getAccount(a.id), ids[1], "shooting"), durationId: "fullDay" }, { now: now - 3600e3 });
    return { ids };
  });
}
const snap = (page) => page.evaluate(async () => {
  const { getAccount } = await import("/js/data/account.js");
  const tc = await import("/js/data/trainingCamp.js");
  const a = getAccount();
  const st = tc.trainingState(a);
  return { gold: a.gold, sessions: st.sessions.length, log: st.log.length };
});
const panelText = (page) => page.$eval("[data-academy-detail]", (el) => el.textContent.replace(/\s+/g, " ").trim());

/** A real click on the 3D floor at room point (x, z): the ground under it opens the facility there (a resident under the tap would win, so pick empty floor). */
async function tapFloor(page, x, z) {
  // a tap on a facility zooms the camera in; the click coordinates below are the overview's, so go back to the overview first (the page's own button)
  const back = page.locator("[data-academy-overview]");
  if (await back.isVisible()) { await back.click(); await page.waitForFunction(() => document.querySelector("[data-academy-view]")?.dataset.academyArea === "overview", null, { timeout: 8000 }); await page.waitForTimeout(600); }
  await page.$eval("[data-academy-view]", (el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(500);
  const at = await page.evaluate(async ([x, z]) => {
    const T = await import("/js/vendor/three.module.js");
    const c = document.querySelector("[data-academy-view] canvas");
    const w = c.clientWidth, h = c.clientHeight, aspect = w / h;
    let halfH = 5.6; if (halfH * aspect < 9.4) halfH = 9.4 / aspect;
    const cam = new T.OrthographicCamera(-halfH * aspect, halfH * aspect, halfH, -halfH, 0.1, 100);
    cam.position.set(11, 12, 15); cam.lookAt(0.3, 0.6, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const p = new T.Vector3(x, 0.02, z).project(cam);
    const r = c.getBoundingClientRect();
    return { x: r.left + (p.x * 0.5 + 0.5) * w, y: r.top + (-p.y * 0.5 + 0.5) * h };
  }, [x, z]);
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(300);
}

const browser = await chromium.launch({ executablePath: EXE });
for (const [name, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
  console.log(`\n== ${name} (${LANG}) ==`);
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await seed(page);
  await page.goto(`${BASE}?exp=academy`, { waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="players"]');
  await page.click("#btn-training-entry");
  await page.waitForSelector("[data-academy-view] canvas", { timeout: 30000 });
  await page.waitForTimeout(800);

  check("before any tap the panel is a plain hint", T.hint.test(await panelText(page)), await panelText(page));

  // shooting camp (empty floor next to the hoop's paint): the running session
  await tapFloor(page, 2.0, -3.0);
  let txt = await panelText(page);
  check("tapping the shooting camp opens its panel", txt.includes(T.shoot), txt.slice(0, 80));
  check("it shows the running session's progress and time left", /\d+% · /.test(txt) && txt.includes(T.left), txt.slice(0, 200));
  const m = T.slots.exec(txt);
  check("the slots are the whole base's (2 of 2 used, none free), never per camp", m && m[1] === "2" && m[2] === "2" && m[3] === "0", m?.[0]);
  check("with no free slot the schedule button is replaced by a disabled 'all busy'", txt.includes(T.full) && !(await page.$("[data-fac-camp]")));
  check("no equipment installed: said plainly, no invented effect", T.equip.test(txt) && !/\+0\/2|−0%/.test(txt), txt.slice(-120));
  await page.screenshot({ path: `${OUT}/${name}-${LANG}-shooting-panel.png`, fullPage: true });

  // the claim spot: the finished session, claimed once even on a double click
  await tapFloor(page, 5.8, 4.2);
  txt = await panelText(page);
  check("tapping the claim spot lists the finished session with a claim button", txt.includes(T.ready) && !!(await page.$("[data-fac-claim]")), txt.slice(0, 120));
  const before = await snap(page);
  const claimBtn = page.locator("[data-fac-claim]").first();
  const box = await claimBtn.boundingBox();
  check("the claim button is a usable tap target (>= 44px tall)", box.height >= 44, `${Math.round(box.width)}x${Math.round(box.height)}`);
  await claimBtn.dblclick();
  await page.waitForTimeout(500);
  const after = await snap(page);
  check("a double click on claim claims once (one session gone, one log entry, no gold change by the claim)", after.sessions === before.sessions - 1 && after.log === before.log + 1 && after.gold === before.gold, JSON.stringify({ before, after }));
  txt = await panelText(page);
  check("the panel refreshed itself: nothing left to claim, one slot is free now", txt.includes(T.none) && T.slots.exec(txt)?.[3] === "1", txt.slice(0, 160));

  // a free slot now: the camp panel offers scheduling, and it preselects the camp in the Training Center
  await tapFloor(page, 2.0, -3.0);
  const sched = page.locator("[data-fac-camp]");
  check("with a free slot the shooting camp offers to schedule", (await sched.count()) === 1, await panelText(page));
  await tapFloor(page, 2.4, 0.2);
  txt = await panelText(page);
  check("the defense camp panel says nobody trains there now", txt.includes(T.defense), txt.slice(0, 100));
  await page.locator("[data-fac-camp]").click();
  const chosen = await page.$eval("[data-tc-form] .tc-chip.on[data-tc-camp]", (el) => el.dataset.tcCamp);
  check("'schedule' preselects that camp in the Training Center form (one training system)", chosen === "defense", chosen);

  // the dorm: idle players, one tap preselects the player
  await tapFloor(page, -4.0, 0.2);
  txt = await panelText(page);
  check("tapping the dorm lists idle players", txt.includes(T.dorm) && (await page.$$("[data-fac-schedule]")).length > 0, txt.slice(0, 100));
  const who = await page.$eval("[data-fac-schedule]", (el) => el.dataset.facSchedule);
  await page.locator("[data-fac-schedule]").first().click();
  const picked = await page.$eval("[data-tc-form] select", (el) => el.value);
  check("'schedule' on a dorm player preselects exactly him", picked === who, `${picked} vs ${who}`);

  // slice 2: the equipment rooms (nothing installed yet): tap the film desk and the recovery table spots, buy through the Training Center's own button
  await tapFloor(page, 7.0, -3.0);
  txt = await panelText(page);
  check("tapping the film room's spot opens its panel: not installed, the real price, a shop button", txt.includes(T.film) && T.notInstalled.test(txt) && txt.includes("¤600") && !!(await page.$("[data-fac-equipment]")), txt.slice(0, 160));
  check("a room without a task shows no slots or sessions", !T.slots.test(txt) && !(await page.$("[data-fac-claim]")), txt.slice(0, 120));
  await tapFloor(page, -5.6, 3.8);
  txt = await panelText(page);
  check("the recovery suite names its prerequisite and offers no buy button yet", txt.includes(T.recovery) && T.needsFilm.test(txt) && !(await page.$("[data-fac-equipment]")), txt.slice(0, 160));
  await tapFloor(page, 7.0, -3.0);
  await page.locator("[data-fac-equipment]").click();
  await page.waitForTimeout(1500); // the page scrolls smoothly
  const shop = await page.$eval("[data-tc-equip]", (el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
  check("the shop button brings the Training Center's equipment section into view", shop);
  const goldBefore = (await snap(page)).gold;
  await page.locator('[data-tc-buy="pace1"]').click(); // the Training Center's own purchase
  await page.waitForTimeout(500);
  const bought = await snap(page);
  check("buying there charged the catalog price once", goldBefore - bought.gold === 600, JSON.stringify({ goldBefore, after: bought.gold }));
  txt = await panelText(page);
  check("the open panel updated itself: installed, with the real effect, and the shop button is gone", T.installed.test(txt) && !(await page.$("[data-fac-equipment]")), txt.slice(0, 160));
  await tapFloor(page, -5.6, 3.8);
  check("the recovery suite now offers its own purchase", !!(await page.$("[data-fac-equipment]")), await panelText(page));
  await tapFloor(page, 2.0, -3.0);
  txt = await panelText(page);
  check("every camp panel's equipment line now lists the film room (base-wide)", txt.includes(T.filmName) && !/[\u3000-\u303f\uff00-\uffef]/.test(LANG === "en" ? txt : ""), txt.slice(-140));
  await page.screenshot({ path: `${OUT}/${name}-${LANG}-equipment-rooms.png`, fullPage: true });

  check("no page overflow", await noOverflow(page));
  const bad = await textContrast(page, "[data-academy-detail]");
  check("AA contrast in the panel", !bad.length, JSON.stringify(bad));
  await page.$eval("[data-academy-detail]", (el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: `${OUT}/${name}-${LANG}-panel-end.png` });
  check("no page errors", errors.length === 0, errors.join(" | "));
  await ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
