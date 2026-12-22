// Academy AC5-B' slice 2: the partner drill in the UI layer. Pure builders only (no DOM): the Training Center's slot cell and form, the facility
// panel, the page's tap actions and the 3D residents. Each pins that the drill is shown for what it is (a pair, no XP, real price and time),
// and that none of the places that read the session list breaks or lies when a drill is in it.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const drill = await import("../js/data/academyDrill.js");
const { slotsHtml, drillFormHtml } = await import("../js/ui/trainingView.js");
const { facilityDetail, facilityHtml } = await import("../js/ui/academyFacility.js");
const { actionFor, areaLine } = await import("../js/ui/academyView.js");
const act = await import("../js/engine/academy3d/academyActivities.js");
const { areaOf, facilityAt, tourStops } = await import("../js/engine/academy3d/academyCamera.js");
const camp = await import("../js/data/trainingCamp.js");

const HOUR = 3600 * 1000;
const T0 = Date.UTC(2026, 11, 21, 12, 0);
const card = (id, over = {}) => ({
  id, bref: id, season: 2000, name: `Name ${id}`, team: "DEN", pos: "SF", age: 27, heightCm: 201, ovr2k: 72, ratingSource: "anchor", skills: [],
  speed: 70, strength: 65, stamina: 70, block: 60, three: 70, mid: 62, paint: 62, pass: 65, iq: 65, rebound: 55, defense: 60, steal: 55,
  scoring: 65, clutch: 60, intangibles: { winningImpact: 70, ceiling: 60, systemAdapt: 60, composure: 55, chemistryMagnet: 55 }, ...over,
});
const POOL = Array.from({ length: 6 }, (_, i) => card(`c${i}`));
const account = (equipment = []) => ({ id: "acc-ui", playerIds: POOL.map((p) => p.id), cardMods: {}, gold: 5000, academy: { equipment } });
const ctx = (now, lang = "zh") => ({ now, pool: POOL, lang });
const start = (acc, a, b, d, now = T0) => drill.startDrill(acc, { aCardId: a, bCardId: b, durationId: d }, { now, pool: POOL, save: () => {} });
const CJK = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/;

test("1. the Training Center shows ONE cell for a drill (two names, its bond, 'no XP'), takes two slots, and never crashes on campId null", () => {
  const acc = account();
  start(acc, "c0", "c1", "fullDay");
  const h = slotsHtml(acc, ctx(T0 + 3 * HOUR));
  assert.equal((h.match(/data-session=/g) || []).length, 1, "a pair is one cell");
  assert.match(h, /Name c0 \+ Name c1/);
  assert.match(h, /搭档练习/);
  assert.match(h, /只增进关系，没有经验/);
  assert.match(h, /data-tc-drill-cancel="dr-1-c0-c1"/);
  assert.doesNotMatch(h, /data-tc-cancel|data-tc-claim=|undefined|null/);
  assert.equal((h.match(/tc-slot empty/g) || []).length, 0, "2 base slots, both held by the pair");
});

test("2. cancel shows the real refund of both halves; a finished drill shows one Claim button for the pair", () => {
  const acc = account();
  start(acc, "c0", "c1", "fullDay");
  assert.match(slotsHtml(acc, ctx(T0 + 1 * HOUR)), /退 ¤60/, "under 5% in: both halves refunded in full");
  const done = slotsHtml(acc, ctx(T0 + 24 * HOUR));
  assert.match(done, /data-tc-drill-claim="dr-1-c0-c1"/);
  assert.equal((done.match(/data-tc-drill-claim/g) || []).length, 1);
  assert.doesNotMatch(done, /data-tc-drill-cancel/);
});

test("3. a drill next to a solo session and a free slot: each drawn once, the right number of empty cells", () => {
  const acc = account(["bay1", "bay2"]); // 4 slots
  start(acc, "c0", "c1", "fullDay");
  camp.startTraining(acc, { playerId: "c2", campId: "shooting", attr: "three", durationId: "warmup" }, { now: T0, pool: POOL, save: () => {} });
  const h = slotsHtml(acc, ctx(T0));
  assert.equal((h.match(/data-session=/g) || []).length, 2);
  assert.equal((h.match(/tc-slot empty/g) || []).length, 1, "4 slots - 3 held = 1 free");
});

test("4. the form: real price for both, the bond preview from the same curve the claim uses, a reason when it can't start, no XP promised", () => {
  const acc = account();
  const empty = drillFormHtml(acc, { a: "", b: "", durationId: "fullDay" }, ctx(T0));
  assert.match(empty, /data-tc-drill-start disabled/);
  assert.match(empty, /选两名不同的球员/);
  assert.doesNotMatch(empty, /关系约/, "no bond preview without two players");
  assert.doesNotMatch(empty, /class="tc-why"/, "the first hint is not drawn as an error");
  const ready = drillFormHtml(acc, { a: "c0", b: "c1", durationId: "fullDay" }, ctx(T0));
  assert.doesNotMatch(ready, /data-tc-drill-start disabled/);
  assert.match(ready, /¤60 两人合计/);
  assert.match(ready, /关系约 \+4/, "one unit from 20: 20 -> 24");
  assert.match(ready, /点头之交 20/);
  const same = drillFormHtml(acc, { a: "c0", b: "c0", durationId: "fullDay" }, ctx(T0));
  assert.match(same, /data-tc-drill-start disabled/);
  assert.match(same, /两名不同/);
  assert.match(same, /class="tc-why"/, "a real refusal is");
  const poor = account();
  poor.gold = 10;
  assert.match(drillFormHtml(poor, { a: "c0", b: "c1", durationId: "elite" }, ctx(T0)), /金币不足/);
  assert.match(drillFormHtml(acc, { a: "c0", b: "c1", durationId: "fullDay" }, ctx(T0, "en")), /Start partner drill/);
});

test("5. busy cards are not offered, and the partner of a card is not offered to itself", () => {
  const acc = account();
  start(acc, "c0", "c1", "fullDay");
  const h = drillFormHtml(acc, { a: "c2", b: "", durationId: "fullDay" }, ctx(T0));
  assert.match(h, /value="c0" disabled/);
  assert.match(h, /value="c1" disabled/);
  assert.match(h, /value="c2" selected/);
  assert.doesNotMatch(h, /value="c3" disabled/);
  assert.match(h, /value="c2" disabled/, "in B's list, A's own card is off");
});

test("6. the facility panel: a drill pair is one row in the drill area and the claim spot, claimed as a pair, with no camp, XP or reward invented", () => {
  const acc = account();
  start(acc, "c0", "c1", "fullDay");
  const run = facilityDetail(acc, "drill", { now: T0 + 3 * HOUR, pool: POOL, lang: "zh" });
  assert.equal(run.rows.length, 1);
  assert.equal(run.rows[0].drill, true);
  const h = facilityHtml(run, "zh");
  assert.match(h, /搭档练习/);
  assert.match(h, /Name c0 \+ Name c1/);
  assert.match(h, /点头之交 20/);
  assert.match(h, /只增进他们的关系，没有经验/);
  assert.doesNotMatch(h, /undefined|null|\+\d+ 经验/);
  assert.match(h, /需要两个空闲训练位/, "both base slots are held by this pair: no second drill");
  const done = facilityHtml(facilityDetail(acc, "ready", { now: T0 + 24 * HOUR, pool: POOL, lang: "zh" }), "zh");
  assert.match(done, /data-fac-claim-drill="dr-1-c0-c1"/);
  assert.equal((done.match(/data-fac-claim/g) || []).length, 1, "one claim for the pair, not one per half");
  assert.doesNotMatch(done, /data-fac-claim="/);
  const camps = facilityDetail(acc, "shooting", { now: T0, pool: POOL, lang: "zh" });
  assert.equal(camps.rows.length, 0, "a drill belongs to no camp");
});

test("7. an idle account's drill panel offers to schedule one when two slots are free, and says what a drill is", () => {
  const h = facilityHtml(facilityDetail(account(), "drill", { now: T0, pool: POOL, lang: "zh" }), "zh");
  assert.match(h, /data-fac-drill="start"/);
  assert.match(h, /只增进关系，不加经验/);
  assert.match(facilityHtml(facilityDetail(account(), "drill", { now: T0, pool: POOL, lang: "en" }), "en"), /Schedule a partner drill/);
});

test("8. page actions: tapping a drill facility looks at the drill form; a finished drill resident claims the PAIR; a running one just looks", () => {
  assert.deepEqual(actionFor({ kind: "facility", area: "drill" }), { type: "look", target: "drill" });
  assert.deepEqual(actionFor({ kind: "resident", resident: { activity: "ready", sessionId: "tr-1-c0", pairId: "dr-1-c0-c1" } }), { type: "claimDrill", pairId: "dr-1-c0-c1" });
  assert.deepEqual(actionFor({ kind: "resident", resident: { activity: "ready", sessionId: "tr-9-c4" } }), { type: "claim", sessionId: "tr-9-c4" }, "a solo session is untouched");
  assert.deepEqual(actionFor({ kind: "resident", resident: { activity: "drill", pairId: "p" } }), { type: "look", target: "slots" });
});

test("9. the 3D base: drill residents are 'drill' (not a camp), stand in the drill area as facing pairs, and the line under them is true", async () => {
  const { loadSampleRoster } = await import("./helpers/sampleRoster.js");
  const roster = await loadSampleRoster(); // residentsFromAccount reads the real card pool, so this one uses real cards
  const people = new Set();
  const four = roster.filter((c) => c.bref && !people.has(c.bref) && people.add(c.bref)).slice(0, 4).map((c) => c.id);
  const acc = { id: "acc-3d", playerIds: four, cardMods: {}, gold: 5000, academy: { equipment: ["bay1", "bay2"] } };
  const go = (x, y) => drill.startDrill(acc, { aCardId: x, bCardId: y, durationId: "fullDay" }, { now: T0, pool: roster, save: () => {} });
  go(four[0], four[1]);
  go(four[2], four[3]);
  const res = act.residentsFromAccount(acc, T0 + HOUR);
  assert.equal(res.length, 4);
  assert.ok(res.every((r) => r.activity === "drill" && r.pairId && r.camp === undefined));
  assert.ok(res.every((r) => act.lookKey(r) === "drill" && areaOf(r) === "drill"));
  const laid = act.layoutResidents(res);
  for (let i = 0; i < 4; i += 2) assert.ok(Math.abs(laid[i].spot.yaw - laid[i + 1].spot.yaw) > 3, "the two of a pair face opposite ways");
  assert.ok(laid.every((l) => facilityAt(l.spot.x, l.spot.z) === "drill"));
  assert.match(act.activityLine(res[0], T0 + HOUR, "zh"), /^搭档练习 · 剩 /);
  assert.match(act.activityLine(res[0], T0 + HOUR, "en"), /^Partner drill · .* left$/);
  assert.ok(tourStops(res).includes("drill"));
  assert.match(areaLine("drill", res, "zh"), /2 对正在一起练/);
  assert.match(areaLine("drill", [], "en"), /nobody now/i);
  const done = act.residentsFromAccount(acc, T0 + 24 * HOUR);
  assert.ok(done.every((r) => r.activity === "ready" && r.pairId), "finished: celebrating at the claim spot, claimable as a pair");
});

test("10. English never carries Chinese or full-width punctuation: slot cell, form and every facility panel, with a drill running and idle", () => {
  const idle = account(["pace1"]);
  const busy = account(["pace1"]);
  start(busy, "c0", "c1", "fullDay");
  for (const acc of [idle, busy]) {
    assert.doesNotMatch(slotsHtml(acc, ctx(T0 + 3 * HOUR, "en")), CJK);
    assert.doesNotMatch(drillFormHtml(acc, { a: "c2", b: "c3", durationId: "fullDay" }, ctx(T0, "en")), CJK);
    for (const area of [null, "dorm", "ready", "shooting", "drill", "film", "recovery"]) {
      assert.doesNotMatch(facilityHtml(facilityDetail(acc, area, { now: T0 + 3 * HOUR, pool: POOL, lang: "en" }), "en"), CJK, String(area));
    }
  }
  assert.doesNotMatch(areaLine("drill", [], "en"), CJK);
});
