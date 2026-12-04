/**
 * Academy AC1 page module (js/ui/academyView.js, ?exp=academy): a view of the real account whose taps become the Training Center's own actions. Nothing here trains, pays or writes:
 * the stubs below stand in for the 3D scene and the Training Center, and the tests pin what the page asks of them. The Training Center's three new seams (preselect, claim by id,
 * onAccountChange) are tested against its real code with a minimal fake DOM.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { actionFor, areaLine, countsLine, createAcademy } from "../js/ui/academyView.js";
import { createTrainingScreen } from "../js/ui/trainingView.js";
import { EXPERIMENTS, activeExperiments } from "../js/core/experiments.js";

globalThis.CSS = { escape: (s) => String(s) };
const noop = () => {};

function fakeEl() {
  const el = { style: {}, hidden: false, _text: "", _html: "", dataset: {}, addEventListener: noop, contains: () => true, matches: () => false, scrollIntoView: noop, classList: { add: noop, remove: noop, contains: (n) => n === "active" } };
  Object.defineProperty(el, "textContent", { get: () => el._text, set: (v) => { el._text = v; } });
  Object.defineProperty(el, "innerHTML", { get: () => el._html, set: (v) => { el._html = v; } });
  return el;
}

/** A page root with persistent children (so the test can read what was written), and the academy host markup. */
function page() {
  const els = {};
  const get = (s) => (els[s] ||= fakeEl());
  const root = fakeEl();
  root.querySelector = get;
  els["[data-academy]"] = Object.assign(fakeEl(), { hidden: true, querySelector: get });
  return { root, els, host: els["[data-academy]"] };
}
const ACCOUNT = { playerIds: [], gold: 100, training: { sessions: [], log: [], seq: 0 } };

function academyWith({ made = {}, lang = "zh" } = {}) {
  const { root, els, host } = page();
  const calls = [];
  const training = { open: (a) => calls.push(["open", a]), claim: (id) => calls.push(["claim", id]) };
  const room = made === null ? null : { updates: [], disposed: false, update(r) { this.updates.push(r); }, dispose() { this.disposed = true; }, ...made };
  let opts = null;
  let mounts = 0;
  const academy = createAcademy({ root, getAccount: () => ACCOUNT, getLang: () => lang, getTraining: () => training, now: () => 1000, mount: async (_el, o) => { mounts += 1; opts = o; return room; } });
  return { academy, els, host, calls, room, get opts() { return opts; }, get mounts() { return mounts; } };
}

test("1. the header says real numbers, in both languages, and an empty account says zeros", () => {
  const c = { training: 2, ready: 1, idle: 5, slots: 3, freeSlots: 0 };
  assert.equal(countsLine(c, "zh"), "训练中 2 · 待领取 1 · 可安排 5 · 空位 0/3");
  assert.equal(countsLine(c, "en"), "Training 2 · Ready 1 · Free 5 · Slots 0/3");
  assert.equal(countsLine(undefined, "en"), "Training 0 · Ready 0 · Free 0 · Slots 0/0");
});

test("2. a tap becomes the Training Center's own action: finished -> claim, free -> schedule, training -> look, a camp -> that camp, the dorm -> the list", () => {
  assert.deepEqual(actionFor({ kind: "resident", resident: { activity: "ready", sessionId: "s9", cardId: "c1" } }), { type: "claim", sessionId: "s9" });
  assert.deepEqual(actionFor({ kind: "resident", resident: { activity: "idle", cardId: "c1" } }), { type: "schedule", playerId: "c1" });
  assert.deepEqual(actionFor({ kind: "resident", resident: { activity: "train", cardId: "c1", sessionId: "s1" } }), { type: "look", target: "slots" });
  assert.deepEqual(actionFor({ kind: "resident", resident: { activity: "ready", cardId: "c1" } }), { type: "schedule", playerId: "c1" }, "a finished card with no session id cannot be claimed: it is just a free card");
  for (const camp of ["shooting", "playmaking", "defense", "inside"]) assert.deepEqual(actionFor({ kind: "facility", area: camp }), { type: "camp", campId: camp });
  assert.deepEqual(actionFor({ kind: "facility", area: "ready" }), { type: "look", target: "slots" });
  assert.deepEqual(actionFor({ kind: "facility", area: "dorm" }), { type: "look", target: "form" });
  assert.deepEqual(actionFor({ kind: "facility", area: "bogus" }), { type: "look", target: "form" }, "an unknown area is never a camp");
});

test("3. opening mounts the scene once, shows the real header, and feeds the scene the account", async () => {
  const t = academyWith();
  await t.academy.open();
  assert.equal(t.host.hidden, false);
  assert.equal(t.els["[data-academy-counts]"].textContent, "训练中 0 · 待领取 0 · 可安排 0 · 空位 " + t.els["[data-academy-counts]"].textContent.split("空位 ")[1]);
  assert.equal(t.mounts, 1);
  assert.ok(t.room.updates.length >= 1, "the scene is given the residents once it exists");
  await t.academy.open();
  assert.equal(t.mounts, 1, "a second open() does not mount a second scene");
  t.academy.refresh();
  assert.ok(t.room.updates.length >= 2, "refresh redraws the same scene");
});

test("4. taps run the Training Center's own functions and nothing else", async () => {
  const t = academyWith();
  await t.academy.open();
  t.opts.onSelect({ activity: "ready", sessionId: "s7", cardId: "c1", name: "A", endsAt: 0 });
  t.opts.onSelect({ activity: "idle", cardId: "c2", name: "B" });
  t.opts.onFacility("defense");
  t.opts.onFacility("dorm");
  t.opts.onFacility("ready");
  assert.deepEqual(t.calls, [["claim", "s7"], ["open", { playerId: "c2" }], ["open", { campId: "defense" }]], "claim, schedule, camp; the dorm and the claim spot only look");
  assert.ok(t.els["[data-academy-status]"].textContent.length > 0, "a player tap says what he is doing");
});

test("5. no WebGL: the scene is hidden, the page says so and the Training Center below is untouched", async () => {
  const t = academyWith({ made: null, lang: "en" });
  await t.academy.open();
  assert.equal(t.els["[data-academy-view]"].hidden, true);
  assert.match(t.els["[data-academy-status]"].textContent, /cannot draw the 3D base/);
  assert.deepEqual(t.calls, []);
});

test("6. leaving while the scene is still loading: it is disposed, never kept, and a later refresh draws nothing", async () => {
  const { root, host } = (() => { const p = page(); return p; })();
  let release;
  const room = { updates: [], disposed: false, update(r) { this.updates.push(r); }, dispose() { this.disposed = true; } };
  const academy = createAcademy({ root, getAccount: () => ACCOUNT, getTraining: () => ({}), mount: () => new Promise((res) => { release = () => res(room); }) });
  const opening = academy.open();
  academy.dispose(); // the back button, before the scene finished loading
  release();
  await opening;
  assert.equal(room.disposed, true, "the late scene is disposed");
  assert.equal(host.hidden, true);
  academy.refresh();
  assert.equal(room.updates.length, 0, "nothing is drawn into a closed page");
  const t = academyWith();
  await t.academy.open();
  t.academy.dispose();
  assert.equal(t.room.disposed, true);
  assert.equal(t.host.hidden, true);
});

/** A scene that records where the camera was told to go and runs the tour by hand (the real one steps on a timer). */
function sceneWith() {
  const log = [];
  const room = { updates: [], area: "overview", touring: false, update(r) { this.updates.push(r); }, dispose() {},
    focus(a) { this.area = a; log.push(["focus", a]); return a; },
    stopTour() { this.touring = false; log.push(["stop"]); },
    tour(o) { this.touring = true; this.hooks = o; log.push(["tour"]); } };
  return { room, log };
}
const R = (activity, extra = {}) => ({ activity, cardId: `c${Math.random()}`, name: "P", ...extra });

test("11. areaLine says what is REALLY in the area, in both languages, and what a tap does next", () => {
  const res = [R("train", { camp: "shooting" }), R("train", { camp: "shooting" }), R("idle"), R("ready", { sessionId: "s1" })];
  const n = (area, lang) => areaLine(area, res, lang);
  const camps = res.filter((r) => r.activity === "train").length;
  assert.match(n("shooting", "en"), new RegExp(`Shooting camp: ${camps} training now`));
  assert.match(n("shooting", "zh"), new RegExp(`投篮训练营：${camps} 人正在训练`));
  assert.match(n("defense", "en"), /nobody here now/, "an empty camp says so and what to do");
  assert.match(n("dorm", "en"), /Dorm: 1 resting/);
  assert.match(n("ready", "en"), /1 finished/);
  assert.match(areaLine("ready", [], "en"), /Nothing to claim/);
  assert.match(areaLine("dorm", [], "zh"), /宿舍里没人/);
  assert.match(areaLine("overview", res, "en"), /^Overview/);
  assert.match(areaLine("nonsense", res, "en"), /^Overview/, "an unknown area is the overview, never a camp");
  assert.doesNotMatch(["shooting", "playmaking", "defense", "inside", "dorm", "ready", "overview"].map((a) => areaLine(a, res, "en")).join(" "), /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/, "English has no Chinese");
});

test("12. a facility tap does the Training Center's action AND brings the camera closer; the overview button takes it back", async () => {
  const { room, log } = sceneWith();
  const t = academyWith({ made: room });
  await t.academy.open();
  t.opts.onFacility("shooting");
  assert.deepEqual(t.calls, [["open", { campId: "shooting" }]], "the same single action as before");
  assert.deepEqual(log, [["focus", "shooting"]]);
  assert.match(t.els["[data-academy-status]"].textContent, /投篮训练营/, "and says what is there");
  assert.doesNotMatch(t.els["[data-academy-tools]"].innerHTML, /data-academy-overview hidden/, "away from the overview the way back is shown");
  t.academy.overview();
  assert.deepEqual(log.slice(-2), [["stop"], ["focus", "overview"]]);
  assert.match(t.els["[data-academy-tools]"].innerHTML, /data-academy-overview hidden/, "back at the overview the button hides");
});

test("12b. the page does NOT scroll away from a zoom: a camera that can zoom is the feedback (a tap that also scrolled to the form pushed the 3D view off a phone screen); without a zoom the old scroll stays", async () => {
  const withZoom = academyWith({ made: sceneWith().room });
  let scrolls = 0;
  withZoom.els["[data-tc-form]"] = Object.assign(fakeEl(), { scrollIntoView: () => { scrolls += 1; } });
  await withZoom.academy.open();
  withZoom.opts.onFacility("shooting");
  withZoom.opts.onFacility("dorm");
  withZoom.opts.onFacility("ready");
  assert.equal(scrolls, 0, "the camera zooms, the page stays where it is");
  withZoom.opts.onSelect({ activity: "idle", cardId: "c2", name: "B" });
  assert.equal(scrolls, 1, "a player tap (no zoom) still takes you to the form, as before");
  const plain = academyWith();
  let plainScrolls = 0;
  plain.els["[data-tc-form]"] = Object.assign(fakeEl(), { scrollIntoView: () => { plainScrolls += 1; } });
  await plain.academy.open();
  plain.opts.onFacility("inside");
  assert.equal(plainScrolls, 1, "no 3D camera: the facility tap scrolls to the form exactly as before");
});

test("13. the tour button starts the tour, says what each stop shows, and is its own stop: pressed while touring it ends it and returns to the overview", async () => {
  const { room, log } = sceneWith();
  const t = academyWith({ made: room, lang: "en" });
  await t.academy.open();
  assert.match(t.els["[data-academy-tools]"].innerHTML, /Tour the base/);
  t.academy.tour();
  assert.deepEqual(log, [["tour"]]);
  t.room.hooks.onStep("dorm");
  assert.match(t.els["[data-academy-status]"].textContent, /^The dorm is empty|^Dorm:/, "each stop is described");
  t.academy.tour();
  assert.deepEqual(log.slice(-2), [["stop"], ["focus", "overview"]], "pressing it again stops and returns");
  assert.equal(t.room.touring, false);
  assert.equal(t.calls.length, 0, "a tour is only looking: it never calls the Training Center");
});

test("14. without a scene (no WebGL) or a scene with no camera, the tools do nothing and never throw", async () => {
  const none = academyWith({ made: null });
  await none.academy.open();
  assert.doesNotThrow(() => { none.academy.tour(); none.academy.overview(); });
  const plain = academyWith();
  await plain.academy.open();
  assert.doesNotThrow(() => { plain.academy.tour(); plain.academy.overview(); plain.opts.onFacility("inside"); });
  assert.deepEqual(plain.calls, [["open", { campId: "inside" }]], "a scene without focus still gets the camp preselect");
});

test("7. the flag: it exists, is named in both languages, and is off unless asked for", () => {
  assert.ok(EXPERIMENTS.academy.zh && EXPERIMENTS.academy.en);
  assert.equal(activeExperiments({ search: "", storage: null }).has("academy"), false);
  assert.equal(activeExperiments({ search: "?exp=academy", storage: null }).has("academy"), true);
});

// --- the Training Center's three new seams, against its real code ---
const SESSION = { id: "s1", playerId: "p1", campId: "shooting", attr: "three", durationId: "fullDay", startedAt: 0, completesAt: 100000, cost: 60, xp: 32 };
function trainingScreen(onChange, { playerIds = [], pool = [] } = {}) {
  const { root, els } = page();
  root.classList.contains = () => true;
  const account = { playerIds, gold: 100, training: { sessions: [SESSION], log: [], seq: 1 } };
  const screen = createTrainingScreen({ root, getAccount: () => account, pool: () => pool, getLang: () => "zh", now: () => 50000, onAccountChange: onChange });
  return { screen, els };
}

test("8. the Training Center: open() with no arguments is what it was; with a camp it preselects it; every repaint tells the academy", () => {
  let changes = 0;
  const { screen, els } = trainingScreen(() => { changes += 1; });
  try {
  screen.open();
  assert.ok(changes >= 1, "painting the slots notifies the academy page");
  assert.match(els["[data-tc-form]"].innerHTML, /tc-chip on" data-tc-camp="shooting"/, "no arguments: the default camp");
  screen.open({ campId: "defense" });
  assert.match(els["[data-tc-form]"].innerHTML, /tc-chip on" data-tc-camp="defense"/);
  screen.open({ campId: "not-a-camp" });
  assert.match(els["[data-tc-form]"].innerHTML, /tc-chip on" data-tc-camp="defense"/, "an unknown camp keeps what was selected");
  } finally { screen.dispose(); } // the 1 Hz timer must never outlive a failing assertion
});

test("9. the Training Center: claim(id) is the claim button's own path (a session that cannot be claimed says why in the toast, it does not throw)", () => {
  const { screen, els } = trainingScreen();
  try {
    screen.open();
    assert.doesNotThrow(() => screen.claim("no-such-session"));
    assert.ok(els["[data-tc-toast]"].textContent.length > 0, "the same error toast the button gives");
  } finally { screen.dispose(); }
});

test("10. the Training Center: a camp alone keeps the player already picked (tap a free player, then a facility); no argument still clears him", () => {
  const CARD = { id: "p9", bref: "p9", name: "Ann Test", season: 2001, pos: "SG", scoring: 70, three: 70, mid: 70, paint: 60, pass: 60, iq: 60, speed: 60, strength: 50, stamina: 60, perimDef: 55, interiorDef: 50, rebound: 50, steal: 50, block: 40, handle: 60 };
  const { screen, els } = trainingScreen(null, { playerIds: ["p9"], pool: [CARD] });
  try {
    screen.open({ playerId: "p9" });
    assert.match(els["[data-tc-form]"].innerHTML, /<option value="p9" selected>/, "the player is preselected");
    screen.open({ campId: "defense" });
    assert.match(els["[data-tc-form]"].innerHTML, /<option value="p9" selected>/, "a camp alone must not drop him (the start button needs a player)");
    assert.match(els["[data-tc-form]"].innerHTML, /tc-chip on" data-tc-camp="defense"/);
    screen.open();
    assert.doesNotMatch(els["[data-tc-form]"].innerHTML, /<option value="p9" selected>/, "no argument: nobody selected, as it always was");
  } finally { screen.dispose(); }
});
