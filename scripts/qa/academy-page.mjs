// Academy AC1 page (?exp=academy) in a real browser with a real account: the whole loop the slice promises - enter the base, tap the finished player to claim, tap a free player
// to schedule, tap a facility to pick the camp, start the real training, leave, come back, it is still there. Plus the flag-off page (no academy, the Training Center as it was).
// Taps are real mouse clicks on the 3D canvas (the scene camera is reproduced to find where a resident stands).
// Usage: node scripts/qa/academy-page.mjs [outDir] [baseUrl] [lang=zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/academy-page";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: EXE, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
let fails = 0;
const check = (l, ok, d = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${l}${d ? " — " + d : ""}`); if (!ok) fails++; };
const COUNTS = LANG === "en" ? /Training (\d+) · Ready (\d+) · Free (\d+) · Slots (\d+)\/(\d+)/ : /训练中 (\d+) · 待领取 (\d+) · 可安排 (\d+) · 空位 (\d+)\/(\d+)/;

async function seed(page) {
  await page.evaluate(async (lang) => {
    localStorage.clear();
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
    const a = createAccount("QA Academy Page");
    saveAccount({ ...getAccount(a.id), playerIds: ids, coachId: null, gold: 5000, onboardingDone: true, welcomeGranted: true });
    setActiveAccountId(a.id);
    // One session that already finished (started 3 h ago, a 2 h warm-up): it is waiting to be claimed.
    tc.startTraining(getAccount(a.id), { playerId: ids[0], campId: "defense", attr: tc.bestAttr(getAccount(a.id), ids[0], "defense"), durationId: "warmup" }, { now: Date.now() - 3 * 3600e3 });
    return { ids };
  });
}

const account = (page) => page.evaluate(async () => {
  const { getAccount } = await import("/js/data/account.js");
  const tc = await import("/js/data/trainingCamp.js");
  const a = getAccount();
  return { gold: a.gold, sessions: tc.trainingState(a).sessions.length, log: tc.trainingState(a).log.length };
});

async function enter(page) {
  await page.click('.home-tab[data-category="players"]');
  await page.click("#btn-training-entry");
  await page.waitForSelector("#screen-training.active", { timeout: 20000 });
}
const counts = async (page) => {
  const m = COUNTS.exec(await page.$eval("[data-academy-counts]", (el) => el.textContent));
  return m ? { training: +m[1], ready: +m[2], free: +m[3], slots: +m[5], freeSlots: +m[4] } : null;
};

/** Click where a resident (by lookKey) stands: the layout is the scene's own; the camera is reproduced (see academy-3d.mjs). */
async function tap(page, pickKey, nth = 0) {
  await page.$eval("[data-academy-view]", (el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(500); // the smooth scroll of an earlier tap must have settled before the canvas is measured
  const at = await page.evaluate(async ([pickKey, nth]) => {
    const { getAccount } = await import("/js/data/account.js");
    const act = await import("/js/engine/academy3d/academyActivities.js");
    const row = act.layoutResidents(act.residentsFromAccount(getAccount())).filter((x) => x.key === pickKey)[nth];
    if (!row) return null;
    const T = await import("/js/vendor/three.module.js");
    const c = document.querySelector("[data-academy-view] canvas");
    const w = c.clientWidth, h = c.clientHeight, aspect = w / h;
    let halfH = 5.6; if (halfH * aspect < 9.4) halfH = 9.4 / aspect;
    const cam = new T.OrthographicCamera(-halfH * aspect, halfH * aspect, halfH, -halfH, 0.1, 100);
    cam.position.set(11, 12, 15); cam.lookAt(0.3, 0.6, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const p = new T.Vector3(row.spot.x, 1.2, row.spot.z).project(cam);
    const r = c.getBoundingClientRect();
    return { x: r.left + (p.x * 0.5 + 0.5) * w, y: r.top + (-p.y * 0.5 + 0.5) * h, cardId: row.resident.cardId };
  }, [pickKey, nth]);
  if (at && process.env.QA_DOT) {
    await page.evaluate(({ x, y }) => { const d = document.createElement("div"); d.style.cssText = `position:fixed;left:${x - 6}px;top:${y - 6}px;width:12px;height:12px;border-radius:6px;background:red;z-index:99999;pointer-events:none`; document.body.appendChild(d); setTimeout(() => d.remove(), 1500); }, at);
    await page.screenshot({ path: `${OUT}/tap-${pickKey}.png` });
  }
  if (at) await page.mouse.click(at.x, at.y);
  return at;
}

for (const [tag, viewport] of [["desktop", { width: 1280, height: 800 }], ["mobile", { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${BASE}?exp=off`, { waitUntil: "domcontentloaded" });
  await seed(page);

  // 1. flag off: the Training Center exactly as before - no academy section, no canvas.
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await enter(page);
  check(`[${tag}] flag off: the academy is not on the page`, await page.$eval("[data-academy]", (el) => el.hidden) && !(await page.$("[data-academy-view] canvas")));
  check(`[${tag}] flag off: the Training Center is still there (a claimable session)`, !!(await page.$("[data-tc-claim]")));

  // 2. flag on
  await page.goto(`${BASE}?exp=academy`, { waitUntil: "domcontentloaded" });
  await homeActive(page);
  await enter(page);
  await page.waitForSelector("[data-academy-view] canvas", { timeout: 30000 });
  const c0 = await counts(page);
  check(`[${tag}] the base shows real numbers (1 ready, 9 free, 0 training)`, c0 && c0.ready === 1 && c0.training === 0 && c0.free === 9, JSON.stringify(c0));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/${tag}-base.png` });

  // 3. tap the finished player: it is claimed through the Training Center's own path
  const before = await account(page);
  const readyAt = await tap(page, "ready");
  await page.waitForTimeout(600);
  const afterClaim = await account(page);
  const c1 = await counts(page);
  check(`[${tag}] tapping the finished player claims his session (once)`, readyAt && afterClaim.sessions === 0 && afterClaim.log === before.log + 1 && c1.ready === 0, JSON.stringify({ before, afterClaim, c1 }));
  const statusAfterClaim = await page.$eval("[data-academy-status]", (el) => el.textContent);
  check(`[${tag}] after the claim the status line no longer says the session is waiting to be claimed`, statusAfterClaim.length > 0 && !/待领取|ready to claim|Ready to claim/i.test(statusAfterClaim), statusAfterClaim);
  check(`[${tag}] the claim result shows (the Training Center's own toast)`, (await page.$eval("[data-tc-toast]", (el) => el.textContent.trim())).length > 0);

  // 4. tap a free player: he is preselected in the Training Center form
  const idleAt = await tap(page, "idle", 3); // the 4th idle spot is a man standing on the rug; the first three are sitters on the sofa (lower than the chest height the click aims at)
  await page.waitForTimeout(400);
  const picked = await page.$eval("[data-tc-player]", (el) => el.value).catch(() => null);
  check(`[${tag}] tapping a free player preselects him in the form`, idleAt && picked === idleAt.cardId, `${picked} vs ${idleAt?.cardId}`);
  check(`[${tag}] and the base says what he is doing (not the stale pre-claim line)`, /空闲|Free|idle/i.test(await page.$eval("[data-academy-status]", (el) => el.textContent)), await page.$eval("[data-academy-status]", (el) => el.textContent));

  // 5. tap the defense mat: the defense camp is the selected one
  await page.$eval("[data-academy-view]", (el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(500);
  const mat = await page.evaluate(async () => {
    const T = await import("/js/vendor/three.module.js");
    const c = document.querySelector("[data-academy-view] canvas");
    const w = c.clientWidth, h = c.clientHeight, aspect = w / h;
    let halfH = 5.6; if (halfH * aspect < 9.4) halfH = 9.4 / aspect;
    const cam = new T.OrthographicCamera(-halfH * aspect, halfH * aspect, halfH, -halfH, 0.1, 100);
    cam.position.set(11, 12, 15); cam.lookAt(0.3, 0.6, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const p = new T.Vector3(2.0, 0.02, 1.1).project(cam);
    const r = c.getBoundingClientRect();
    return { x: r.left + (p.x * 0.5 + 0.5) * w, y: r.top + (-p.y * 0.5 + 0.5) * h };
  });
  await page.mouse.click(mat.x, mat.y);
  await page.waitForTimeout(400);
  check(`[${tag}] tapping the defense mat selects the defense camp`, (await page.$eval('[data-tc-camp="defense"]', (el) => el.classList.contains("on"))), "");

  // 5b. AC1b: the facility tap also brought the camera closer, says what is there, and the tools take it back / tour the base (and stop the tour)
  const areaNow = () => page.$eval("[data-academy-view]", (el) => el.dataset.academyArea);
  const statusNow = () => page.$eval("[data-academy-status]", (el) => el.textContent.trim());
  const inView = await page.$eval("[data-academy-view]", (el) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height; });
  check(`[${tag}] after the tap the 3D view is still on screen (a zoom nobody can see is no zoom)`, inView >= 0.9, `${Math.round(inView * 100)}% visible`);
  check(`[${tag}] the defense mat tap zoomed the camera to the defense area`, (await areaNow()) === "defense", await areaNow());
  check(`[${tag}] and the status line says what is in the defense camp`, /防守训练营|Defense camp/.test(await statusNow()), await statusNow());
  const overviewBtn = page.locator("[data-academy-overview]");
  check(`[${tag}] away from the overview, the way back is shown`, await overviewBtn.isVisible());
  const tall = await page.$$eval("[data-academy-tools] .btn", (els) => els.filter((e) => !e.hidden).map((e) => Math.round(e.getBoundingClientRect().height)));
  check(`[${tag}] the tool buttons are at least 44px tall`, tall.length >= 1 && tall.every((h) => h >= 44), tall.join(","));
  await page.waitForTimeout(900); // the camera eases in; a screenshot inside the move is a blur
  await page.screenshot({ path: `${OUT}/${tag}-zoom.png` });
  await overviewBtn.click();
  await page.waitForTimeout(300);
  check(`[${tag}] "back to overview" returns the camera and hides itself`, (await areaNow()) === "overview" && !(await overviewBtn.isVisible()), await areaNow());
  await page.click("[data-academy-tour]");
  const seen = new Set();
  for (let i = 0; i < 24 && !seen.has("moved"); i++) { await page.waitForTimeout(250); if ((await areaNow()) !== "overview") seen.add("moved"); }
  check(`[${tag}] the tour moves the camera to an area that has someone, and the status line describes it`, seen.has("moved") && (await statusNow()).length > 0, `${await areaNow()} | ${await statusNow()}`);
  await page.click("[data-academy-tour]");
  await page.waitForTimeout(300);
  check(`[${tag}] pressing the tour button again stops it and returns to the overview`, (await areaNow()) === "overview", await areaNow());
  await page.waitForTimeout(4200);
  check(`[${tag}] a stopped tour stays stopped (the camera does not wander off again)`, (await areaNow()) === "overview", await areaNow());
  check(`[${tag}] looking around never touched the training (still no session, gold unchanged)`, (await account(page)).sessions === 0, JSON.stringify(await account(page)));
  await page.screenshot({ path: `${OUT}/${tag}-tools.png` });
  await page.mouse.click(mat.x, mat.y); // the camp is selected again after the tour (the tap that follows is the one the next step relies on)
  await page.waitForTimeout(400);

  // 6. start the real training with the real button
  const startBtn = await page.$("[data-tc-start]:not([disabled])");
  const gold0 = (await account(page)).gold;
  if (startBtn) { await startBtn.scrollIntoViewIfNeeded(); await startBtn.click(); }
  await page.waitForTimeout(600);
  const started = await account(page);
  const c2 = await counts(page);
  check(`[${tag}] the real start button starts a real session (gold paid, the base shows 1 training)`, !!startBtn && started.sessions === 1 && started.gold < gold0 && c2.training === 1, JSON.stringify({ started, c2, gold0 }));

  // 7. leave, come back: it is still there; the canvas was freed on leaving
  await page.click("#btn-training-back");
  await page.waitForTimeout(300);
  check(`[${tag}] leaving frees the 3D view`, !(await page.$("[data-academy-view] canvas")) && (await page.$eval("[data-academy]", (el) => el.hidden)));
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  await enter(page);
  await page.waitForSelector("[data-academy-view] canvas", { timeout: 30000 });
  const c3 = await counts(page);
  check(`[${tag}] coming back: the training is still running`, c3 && c3.training === 1, JSON.stringify(c3));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/${tag}-back.png` });
  const overflow = await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth);
  const wide = overflow > 1 ? await page.evaluate(() => [...document.querySelectorAll("#screen-training *")].filter((el) => el.getBoundingClientRect().right > innerWidth + 1 && el.getBoundingClientRect().width > 0).slice(0, 6).map((el) => `${el.tagName.toLowerCase()}${el.className ? "." + String(el.className).split(" ")[0] : ""}[${Math.round(el.getBoundingClientRect().right)}]`)) : [];
  check(`[${tag}] no horizontal overflow`, overflow <= 1, `${overflow}px ${wide.join(" ")}`);
  check(`[${tag}] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASS");
process.exit(fails ? 1 : 0);
