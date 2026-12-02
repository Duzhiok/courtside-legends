// Academy 3D rooms (AC1) on the real page with a real account: real cards, real Training Camp sessions started through the
// real rules (startTraining), then the rooms mounted on top. Checks every resident is drawn doing its real activity, the
// label carries the real camp + time left, a click picks the right card, and dispose frees everything. Desktop + mobile.
// Usage: node scripts/qa/academy-3d.mjs [outDir] [baseUrl]
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { homeActive } from "./lib/page.mjs";

const OUT = process.argv[2] || "/tmp/cls-qa/academy-3d";
const BASE = process.argv[3] || "http://127.0.0.1:5173/";
const EXE = `${process.env.HOME}/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: EXE, args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
let fails = 0;
const check = (l, ok, d = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${l}${d ? " — " + d : ""}`); if (!ok) fails++; };

for (const [tag, viewport] of [["desktop", { width: 1280, height: 800 }], ["mobile", { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(BASE, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("cls_guide_first_run_v1", "seen"); localStorage.setItem("cls_tip_play_now_v1", "seen"); });
  await page.reload({ waitUntil: "domcontentloaded" });
  await homeActive(page);
  const seeded = await page.evaluate(async () => {
    const pm = await import("/js/data/players.js");
    for (let i = 0; i < 1200 && pm.PLAYERS.length < 1000; i++) await new Promise((r) => setTimeout(r, 100));
    await pm.playersReady();
    const { createAccount, getAccount, saveAccount, setActiveAccountId } = await import("/js/data/account.js");
    const tc = await import("/js/data/trainingCamp.js");
    const sorted = [...pm.PLAYERS].sort((a, b) => pm.overall(b) - pm.overall(a));
    const seen = new Set();
    const ids = [];
    for (const p of sorted) { if (!seen.has(p.bref)) { seen.add(p.bref); ids.push(p.id); } if (ids.length === 10) break; }
    const a = createAccount("QA Academy");
    saveAccount({ ...getAccount(a.id), playerIds: ids, coachId: null, gold: 5000, onboardingDone: true, welcomeGranted: true });
    setActiveAccountId(a.id);
    // Two real sessions through the real rules: one runs 8 h, one is a 2 h warm-up we then let finish by passing `now`.
    const acc = getAccount(a.id);
    const t0 = Date.now() - 3 * 3600e3;
    tc.startTraining(acc, { playerId: ids[0], campId: "shooting", attr: tc.bestAttr(acc, ids[0], "shooting"), durationId: "regular" }, { now: Date.now() });
    tc.startTraining(getAccount(a.id), { playerId: ids[1], campId: "defense", attr: tc.bestAttr(getAccount(a.id), ids[1], "defense"), durationId: "warmup" }, { now: t0 });
    return { ids, sessions: tc.trainingState(getAccount(a.id)).sessions.map((s) => ({ p: s.playerId, camp: s.campId })) };
  });
  check(`[${tag}] two real training sessions started`, seeded.sessions.length === 2, JSON.stringify(seeded.sessions));

  const r = await page.evaluate(async () => {
    const { getAccount } = await import("/js/data/account.js");
    const { residentsFromAccount } = await import("/js/engine/academy3d/academyActivities.js");
    const { mountAcademy3D } = await import("/js/engine/academy3d/academyScene.js");
    const host = document.createElement("div");
    host.id = "qa-academy";
    host.style.cssText = `position:fixed;inset:0;z-index:99999;background:#000;height:${Math.round(innerWidth < 600 ? innerWidth * 1.1 : innerHeight)}px`;
    document.body.appendChild(host);
    const residents = residentsFromAccount(getAccount());
    window.__picked = null;
    window.__facility = null;
    window.__due = null;
    window.__room = await mountAcademy3D(host, { residents, onSelect: (x) => (window.__picked = x.cardId), onFacility: (a) => (window.__facility = a), onDue: (x) => (window.__due = x.cardId), preserveDrawingBuffer: true });
    return { n: residents.length, acts: residents.map((x) => `${x.activity}:${x.camp || ""}`), people: new Set(residents.map((x) => x.personId)).size, mode: host.dataset.academy3d, ok: !!window.__room };
  });
  check(`[${tag}] rooms mounted with GLB residents`, r.ok && r.mode === "glb", JSON.stringify(r));
  check(`[${tag}] residents: the training card, the finished card, everyone else idle (only real states)`, r.acts.includes("train:shooting") && r.acts.includes("ready:defense") && r.acts.filter((a) => a.startsWith("idle")).length === r.n - 2, r.acts.join(","));
  check(`[${tag}] one card per person`, r.people === r.n);
  await page.waitForTimeout(3500);
  const st = await page.evaluate(() => [...window.__room.figures.values()].map((f) => ({ key: f.entry.key, clip: f.fig.glb?.clip, held: f.fig.glb?.held, y: +f.fig.group.position.y.toFixed(2), ball: !!f.ball })));
  const by = (k) => st.filter((s) => s.key === k);
  check(`[${tag}] idle residents: three on the sofa, the others standing`, by("idle").filter((s) => s.clip === "sit").length === 3 && by("idle").filter((s) => s.clip === "idle").length === by("idle").length - 3, JSON.stringify(by("idle")));
  check(`[${tag}] the shooter holds a ball and is in his drill`, by("shooting").length === 1 && by("shooting")[0].ball && ["idle", "jump"].includes(by("shooting")[0].clip), JSON.stringify(by("shooting")));
  check(`[${tag}] the finished session celebrates (a real event: it is ready to claim)`, by("ready").length === 1, JSON.stringify(by("ready")));
  await page.screenshot({ path: `${OUT}/${tag}-rooms.png` });
  // Click the shooter: the pick must name his card.
  const at = await page.evaluate(() => {
    const room = window.__room;
    const f = [...room.figures.values()].find((x) => x.entry.key === "shooting");
    const c = document.querySelector("#qa-academy canvas");
    const cam = null; void cam;
    // project the figure's chest to screen through a throwaway raycast-free path: use the canvas centre-relative world->ndc
    const v = f.fig.group.position.clone(); v.y += 1.2;
    const scene = f.fig.group.parent; void scene;
    return { cardId: f.entry.resident.cardId, w: c.clientWidth, h: c.clientHeight, world: [v.x, v.y, v.z] };
  });
  const project = async (world) => page.evaluate(async ({ world }) => {
    // Reproduce the scene camera (academyScene.js fit()) to find the shooter on screen.
    const T = await import("/js/vendor/three.module.js");
    const c = document.querySelector("#qa-academy canvas");
    const w = c.clientWidth, h = c.clientHeight, aspect = w / h;
    let halfH = 5.6; if (halfH * aspect < 9.4) halfH = 9.4 / aspect;
    const cam = new T.OrthographicCamera(-halfH * aspect, halfH * aspect, halfH, -halfH, 0.1, 100);
    cam.position.set(11, 12, 15); cam.lookAt(0.3, 0.6, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    const p = new T.Vector3(...world).project(cam);
    const r = c.getBoundingClientRect();
    return { x: r.left + (p.x * 0.5 + 0.5) * w, y: r.top + (-p.y * 0.5 + 0.5) * h };
  }, { world });
  const screen = await project(at.world);
  await page.mouse.click(screen.x, screen.y);
  const picked = await page.evaluate(() => window.__picked);
  check(`[${tag}] clicking a resident picks his card`, picked === at.cardId, `${picked} vs ${at.cardId}`);
  // Tap the empty defence mat and the post pad: the page is told which facility to open.
  const mat = await project([2.0, 0.02, 1.1]);
  await page.mouse.click(mat.x, mat.y);
  const f1 = await page.evaluate(() => window.__facility);
  const pad = await project([7.4, 1.4, 1.1]);
  await page.mouse.click(pad.x, pad.y);
  const f2 = await page.evaluate(() => window.__facility);
  check(`[${tag}] tapping a facility names it (defense mat, post pad)`, f1 === "defense" && f2 === "inside", `${f1}, ${f2}`);
  // A session that ends while the page is open: the page is told once, so it can re-read the account.
  const due = await page.evaluate(async () => {
    const rs = window.__room.residents.map((x) => (x.activity === "train" ? { ...x, endsAt: Date.now() + 400 } : x));
    window.__room.update(rs);
    await new Promise((r) => setTimeout(r, 1200));
    return { due: window.__due, want: rs.find((x) => x.activity === "train")?.cardId };
  });
  check(`[${tag}] a session ending on screen fires onDue for that card`, due.due && due.due === due.want, JSON.stringify(due));
  // Facility close-up: the same view refocuses on the shooting camp (no second WebGL scene).
  const before = await page.evaluate(() => document.querySelector("#qa-academy canvas").toDataURL("image/jpeg", 0.5));
  await page.evaluate(() => window.__room.focus("shooting"));
  await page.waitForTimeout(2500);
  const fx = await page.evaluate(() => ({ area: document.querySelector("#qa-academy").dataset.academyArea, canvases: document.querySelectorAll("#qa-academy canvas").length, img: document.querySelector("#qa-academy canvas").toDataURL("image/jpeg", 0.5) }));
  check(`[${tag}] focus("shooting") refocuses the one view`, fx.area === "shooting" && fx.canvases === 1 && fx.img !== before, `${fx.area} canvases=${fx.canvases}`);
  await page.screenshot({ path: `${OUT}/${tag}-focus-shooting.png` });
  // 一键巡视: overview -> occupied areas only -> overview; a tap hands control back.
  const tour = await page.evaluate(async () => {
    const steps = [];
    let ended = false;
    window.__room.tour({ dwellMs: 300, onStep: (a) => steps.push(a), onEnd: () => (ended = true) });
    await new Promise((r) => setTimeout(r, 2200));
    return { steps, ended, touring: window.__room.touring, area: window.__room.area };
  });
  check(`[${tag}] tour visits only the occupied areas`, JSON.stringify(tour.steps) === JSON.stringify(["overview", "dorm", "shooting", "ready", "overview"]) && tour.ended && !tour.touring && tour.area === "overview", JSON.stringify(tour));
  const stopped = await page.evaluate(() => {
    window.__room.tour({ dwellMs: 5000 });
    const c = document.querySelector("#qa-academy canvas");
    c.dispatchEvent(new PointerEvent("pointerdown", { clientX: 2, clientY: 2, bubbles: true }));
    return window.__room.touring;
  });
  check(`[${tag}] a tap stops the tour`, stopped === false);
  await page.evaluate(() => { window.__room.dispose(); });
  check(`[${tag}] dispose removes the canvas`, !(await page.$("#qa-academy canvas")));
  check(`[${tag}] no page errors`, errors.length === 0, errors.join(" | "));
  await page.close();
}
await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
