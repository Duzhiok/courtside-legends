// Academy AC5-B' slice 2 (?exp=academy) in a real browser with a real account: the partner drill, played through the real screens.
// Training Center form -> start (charged once, one cell for the pair, two slots) -> tap the drill spot on the 3D floor (its panel) -> cancel (full refund) ->
// start again -> time passes -> claim at the claim spot (a double click claims once; the ledger gets ONE academy `teammate` record; no card growth).
// Taps are real mouse clicks on the canvas (the scene camera is reproduced, see academy-facility.mjs).
// Usage: node scripts/qa/academy-drill.mjs [outDir] [baseUrl] [lang=zh|en]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive, noOverflow, textContrast } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/academy-drill";
const BASE = process.argv[3] || "http://127.0.0.1:5191/";
const LANG = process.argv[4] === "en" ? "en" : "zh";
mkdirSync(OUT, { recursive: true });
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const T = LANG === "en"
  ? { drillTitle: "Partner drill", noXp: /builds the bond only, no XP/, formNoXp: /no XP/, toast: /Acquaintances 24/, bondNow: /Bond now: Acquaintances 20/, price: "¤60 for both", claimSpot: "Claim spot", schedule: "Schedule a partner drill", pickTwo: /Pick two different players/, nothing: "Nothing to claim.", friends: /Acquaintances 24/ }
  : { drillTitle: "搭档练习", noXp: /只增进关系，没有经验/, formNoXp: /没有经验/, toast: /点头之交 24/, bondNow: /现在的关系: 点头之交 20/, price: "¤60 两人合计", claimSpot: "待领取区", schedule: "安排搭档练习", pickTwo: /选两名不同的球员/, nothing: "没有待领取的训练。", friends: /点头之交 24/ };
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
    const seen = new Set();
    const ids = [];
    for (const p of [...pm.PLAYERS].sort((a, b) => pm.overall(b) - pm.overall(a))) { if (!seen.has(p.bref)) { seen.add(p.bref); ids.push(p.id); } if (ids.length === 10) break; }
    const a = createAccount("QA Drill");
    saveAccount({ ...getAccount(a.id), playerIds: ids, coachId: null, gold: 5000, onboardingDone: true, welcomeGranted: true, academy: { equipment: ["bay1", "bay2"] } });
    setActiveAccountId(a.id);
    return { ids, names: ids.slice(0, 2).map((id) => pm.PLAYERS.find((p) => p.id === id).name) };
  });
}
async function openAcademy(page) {
  await page.goto(`${BASE}?exp=academy`, { waitUntil: "domcontentloaded" });
  await homeActive(page);
  await page.click('.home-tab[data-category="players"]');
  await page.click("#btn-training-entry");
  await page.waitForSelector("[data-academy-view] canvas", { timeout: 30000 });
  await page.waitForTimeout(800);
}
const snap = (page) => page.evaluate(async () => {
  const { getAccount } = await import("/js/data/account.js");
  const tc = await import("/js/data/trainingCamp.js");
  const { relationshipsOf } = await import("/js/career/careerRelationships.js");
  const a = getAccount();
  const st = tc.trainingState(a);
  return {
    gold: a.gold, sessions: st.sessions.length, log: st.log.length, mods: JSON.stringify(a.cardMods || {}),
    rels: relationshipsOf(a).filter((r) => r.source === "academy").map((r) => ({ kind: r.kind, strength: r.strength })),
    pairs: a.academy?.pairs || {},
  };
});
/** Time passes: every running session started `hours` earlier (as if the player had been away), saved like any account change. */
const rewind = (page, hours) => page.evaluate(async (h) => {
  const { getAccount, saveAccount } = await import("/js/data/account.js");
  const a = getAccount();
  a.training.sessions = a.training.sessions.map((s) => ({ ...s, startedAt: s.startedAt - h * 3600e3, completesAt: s.completesAt - h * 3600e3 }));
  saveAccount(a);
}, hours);
const panelText = (page) => page.$eval("[data-academy-detail]", (el) => el.textContent.replace(/\s+/g, " ").trim());
const drillText = (page) => page.$eval("[data-tc-drill]", (el) => el.textContent.replace(/\s+/g, " ").trim());

async function tapFloor(page, x, z) {
  const back = page.locator("[data-academy-overview]");
  if (await back.isVisible()) { await back.click(); await page.waitForFunction(() => document.querySelector("[data-academy-view]")?.dataset.academyArea === "overview", null, { timeout: 8000 }); await page.waitForTimeout(400); }
  await page.$eval("[data-academy-view]", (el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(500);
  const at = await page.evaluate(async ([x, z]) => {
    const T3 = await import("/js/vendor/three.module.js");
    const c = document.querySelector("[data-academy-view] canvas");
    const w = c.clientWidth, h = c.clientHeight, aspect = w / h;
    let halfH = 5.6; if (halfH * aspect < 9.4) halfH = 9.4 / aspect;
    const cam = new T3.OrthographicCamera(-halfH * aspect, halfH * aspect, halfH, -halfH, 0.1, 100);
    cam.position.set(11, 12, 15); cam.lookAt(0.3, 0.6, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const p = new T3.Vector3(x, 0.02, z).project(cam);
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
  const { ids, names } = await seed(page);
  await openAcademy(page);

  // ---- the Training Center's drill form ----
  await page.$eval("[data-tc-drill]", (el) => el.scrollIntoView({ block: "center" }));
  let txt = await drillText(page);
  check("the partner drill form is there, says it gives no XP, and asks for two players", txt.includes(T.drillTitle) && T.formNoXp.test(txt) && T.pickTwo.test(txt), txt.slice(0, 140));
  check("start is disabled until two different players are chosen", await page.$eval("[data-tc-drill-start]", (b) => b.disabled));
  check("the first hint is plain, not drawn as an error", !(await page.$("[data-tc-drill-why].tc-why")));
  await page.selectOption("[data-tc-drill-a]", ids[0]);
  await page.selectOption("[data-tc-drill-b]", ids[1]);
  txt = await drillText(page);
  check("with two players: the real price for both and the bond they have now", txt.includes(T.price) && T.bondNow.test(txt), txt.slice(0, 200));
  check("a card cannot be its own partner (A's pick is disabled in B's list)", await page.$eval(`[data-tc-drill-b] option[value="${ids[0]}"]`, (o) => o.disabled));
  check("start is enabled now", !(await page.$eval("[data-tc-drill-start]", (b) => b.disabled)));
  await page.click('[data-tc-drill-dur="fullDay"]');
  const before = await snap(page);

  // ---- start (charged once) ----
  const startBox = await page.locator("[data-tc-drill-start]").boundingBox();
  check("the start button is a usable tap target (>= 44px tall)", startBox.height >= 44, `${Math.round(startBox.width)}x${Math.round(startBox.height)}`);
  await page.locator("[data-tc-drill-start]").dblclick();
  await page.waitForTimeout(600);
  let s1 = await snap(page);
  check("a double click on start started ONE drill: charged ¤60 once, two sessions", before.gold - s1.gold === 60 && s1.sessions === 2, JSON.stringify({ gold: s1.gold, sessions: s1.sessions }));
  const cells = await page.$$eval(".tc-slot.pair", (els) => els.map((e) => e.textContent.replace(/\s+/g, " ")));
  check("the Training Center shows ONE cell for the pair with both names and no XP promise", cells.length === 1 && names.every((n) => cells[0].includes(n)) && T.noXp.test(cells[0]), (cells[0] || "").slice(0, 160));
  check("two free slots are left of the four", (await page.$$eval(".tc-slot.empty", (e) => e.length)) === 2);
  await page.locator(".tc-slot.pair").screenshot({ path: `${OUT}/${name}-${LANG}-drill-cell.png` });
  await page.locator("[data-tc-drill]").screenshot({ path: `${OUT}/${name}-${LANG}-drill-form.png` });
  const sel = await page.$eval("[data-tc-drill-a]", (e) => e.getBoundingClientRect().width);
  const btn = await page.$eval("[data-tc-drill-start]", (e) => e.getBoundingClientRect().width);
  check("the player picker is as wide as the form on a phone (not a narrow stub)", viewport.width > 600 || sel >= btn - 2, `select ${Math.round(sel)} vs button ${Math.round(btn)}`);

  // ---- the 3D floor: tap the drill spot ----
  await tapFloor(page, 3.2, -3.2);
  txt = await panelText(page);
  check("tapping the drill spot on the floor opens the Partner drill panel with the real pair", txt.includes(T.drillTitle) && names.every((n) => txt.includes(n)), txt.slice(0, 160));
  check("the panel says it builds the bond only, and offers a second drill (2 slots free)", T.noXp.test(txt.replace("Builds their bond only, no XP", "builds the bond only, no XP").replace("只增进他们的关系，没有经验", "只增进关系，没有经验")) && txt.includes(T.schedule), txt.slice(0, 220));
  const y0 = await page.evaluate(() => scrollY);
  await page.locator("[data-fac-drill]").click();
  await page.waitForTimeout(1200);
  const inView = await page.$eval("[data-tc-drill]", (el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
  check("the panel's schedule button brings the Training Center's drill form into view", inView, `scrollY ${y0} -> ${await page.evaluate(() => scrollY)}`);

  // ---- cancel: full refund, nothing recorded ----
  const cancelBtn = page.locator("[data-tc-drill-cancel]");
  await cancelBtn.scrollIntoViewIfNeeded();
  await cancelBtn.click();
  await page.waitForTimeout(500);
  const s2 = await snap(page);
  check("cancelling a fresh drill refunds both halves in full and records nothing", s2.gold === before.gold && s2.sessions === 0 && s2.rels.length === 0 && Object.keys(s2.pairs).length === 0, JSON.stringify({ gold: s2.gold, sessions: s2.sessions }));

  // ---- start again, let time pass, claim at the claim spot ----
  await page.selectOption("[data-tc-drill-a]", ids[0]);
  await page.selectOption("[data-tc-drill-b]", ids[1]);
  await page.click('[data-tc-drill-dur="fullDay"]');
  await page.locator("[data-tc-drill-start]").click();
  await page.waitForTimeout(500);
  await rewind(page, 25);
  await openAcademy(page);
  await tapFloor(page, 5.8, 4.2);
  txt = await panelText(page);
  check("after 25 hours the claim spot lists the finished drill with ONE claim button for the pair", txt.includes(T.claimSpot) && (await page.$$("[data-fac-claim-drill]")).length === 1 && !(await page.$("[data-fac-claim]")), txt.slice(0, 160));
  const pre = await snap(page);
  const claim = page.locator("[data-fac-claim-drill]").first();
  const box = await claim.boundingBox();
  check("the claim button is a usable tap target (>= 44px tall)", box.height >= 44, `${Math.round(box.width)}x${Math.round(box.height)}`);
  await claim.dblclick();
  await page.waitForTimeout(600);
  const post = await snap(page);
  check("a double click on claim claims ONCE: both sessions gone, gold unchanged, one academy teammate record at 24", post.sessions === 0 && post.gold === pre.gold && post.rels.length === 1 && post.rels[0].kind === "teammate" && post.rels[0].strength === 24, JSON.stringify(post.rels));
  check("the exact units are kept in Academy data (1 unit), and no XP / growth was written", Object.values(post.pairs)[0]?.units === 1 && post.mods === pre.mods && post.log === pre.log, JSON.stringify(post.pairs));
  const toast = await page.$eval("[data-tc-toast]", (el) => el.textContent.trim());
  check("the claim toast names the pair and how close they are now", names.every((n) => toast.includes(n)) && T.toast.test(toast), toast);
  txt = await panelText(page);
  check("the panel refreshed itself: nothing left to claim", txt.includes(T.nothing), txt.slice(0, 120));
  await page.$eval("[data-tc-drill]", (el) => el.scrollIntoView({ block: "center" }));
  await page.selectOption("[data-tc-drill-a]", ids[0]);
  await page.selectOption("[data-tc-drill-b]", ids[1]);
  txt = await drillText(page);
  check("the next drill's form already shows the bond they earned", T.friends.test(txt), txt.slice(0, 140));
  await page.screenshot({ path: `${OUT}/${name}-${LANG}-drill-after-claim.png`, fullPage: true });

  if (LANG === "en") check("English carries no Chinese or full-width punctuation in the drill form or the panel", !/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(txt + (await panelText(page))), txt.slice(0, 80));
  check("no page overflow", await noOverflow(page));
  const bad = [...(await textContrast(page, "[data-tc-drill]")), ...(await textContrast(page, "[data-academy-detail]"))];
  check("AA contrast in the drill form and the panel", !bad.length, JSON.stringify(bad));
  check("no page errors", errors.length === 0, errors.join(" | "));
  await ctx.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
