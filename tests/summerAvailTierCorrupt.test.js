// B452: corrupt-input guards for summerBoostView / seasonAvailabilityView /
// leagueTierPicker. Corrupt input degrades to each module's existing
// empty/default rendering; valid input is byte-identical.
import assert from "node:assert/strict";
import test from "node:test";
import { summerOfferHtml } from "../js/ui/reborn/summerBoostView.js";
import { availability, availabilityHtml } from "../js/ui/seasonAvailabilityView.js";
import { leagueTierPickerHtml, tierName } from "../js/ui/leagueTierPicker.js";

const boom = () => { throw new Error("boom"); };
const offer = (over = {}) => summerOfferHtml({ price: 8, bought: false, blocker: null, gain: null, ...over }, "en");
const card = (id, extra = {}) => ({ id, name: id, age: 27, ...extra });
const season = (players, extra = {}) => ({
  userTeamId: "ME", phase: "regular", dayIndex: 12, schedule: Array.from({ length: 60 }, () => []),
  myTeam: { rules: { injuries: true } }, teams: { ME: { players } }, ...extra,
});
const heavyLoad = { load: 95, day: 11 };

test("anchor: valid offer, availability and tier picker are unchanged", () => {
  assert.match(offer({ gain: { points: 2 } }), /Preview: 2 more growth points\./);
  assert.match(offer(), /Buy \(−8\)/);
  const st = season([card("long", { injuredGames: 9 }), card("tired", { workload: heavyLoad })]);
  assert.deepEqual(availability(st).injured.map((p) => [p.id, p.games]), [["long", 9]]);
  assert.deepEqual(availability(st).heavy.map((p) => p.id), ["tired"]);
  assert.equal(tierName("legends", "en"), "Legends League");
  assert.equal((leagueTierPickerHtml("zh", "legends").match(/aria-checked="true"/g) || []).length, 1);
});

test("summerOfferHtml: fractional or unsafe-integer price/gain fabricate no fragments or points", () => {
  for (const price of [1.5, 0.5, 1e21, Number.MAX_SAFE_INTEGER + 1]) assert.equal(offer({ price }), "", `price=${price}`);
  for (const points of [2.5, 1e21, Number.MAX_SAFE_INTEGER + 1]) {
    const html = offer({ gain: { points } });
    assert.match(html, /Buy \(−8\)/);
    assert.doesNotMatch(html, /Preview:/);
  }
});

test("availability: corrupt season shapes return the empty shape, never throw", () => {
  const empty = { injured: [], heavy: [] };
  for (const st of [null, undefined, "x", 42, [], Symbol("s")]) assert.deepEqual(availability(st), empty);
  assert.deepEqual(availability(new Proxy({}, { get: boom })), empty);
  assert.deepEqual(availability({ myTeam: { rules: { injuries: true } }, get phase() { boom(); } }), empty);
  assert.deepEqual(availability(season([card("a", { injuredGames: 2 })], { teams: "x" })), empty);
  assert.deepEqual(availability(season([card("a", { injuredGames: 2 })], { teams: [] })), empty);
  assert.deepEqual(availability(season("abc")), empty);
  assert.deepEqual(availability(season({ 0: card("a", { injuredGames: 2 }), length: 1 })), empty);
  assert.deepEqual(availability(season([card("a", { injuredGames: 2 })], { userTeamId: ["ME"] })), empty);
  assert.deepEqual(availability(season([card("a", { injuredGames: 2 })], { userTeamId: { toString: () => "ME" } })), empty);
  // An inherited team is not the user's team record.
  const inherited = season([], { teams: Object.create({ ME: { players: [card("a", { injuredGames: 2 })] } }) });
  assert.deepEqual(availability(inherited), empty);
});

test("availability: corrupt players are isolated; only real names and positive-integer absences list", () => {
  const st = season([
    null, "x", 42, [],
    card("str", { injuredGames: "3" }),
    card("bool", { injuredGames: true }),
    card("frac", { injuredGames: 2.5 }),
    card("inf", { injuredGames: Infinity }),
    card("huge", { injuredGames: 1e21 }),
    { id: "noname", name: 42, age: 27, injuredGames: 2 },
    { id: "evil", name: { toString: () => "Evil" }, age: 27, injuredGames: 2 },
    { id: "thrower", age: 27, injuredGames: 2, get name() { boom(); } },
    { id: "thrower2", name: "thrower2", age: 27, get injuredGames() { boom(); } },
    card("real", { injuredGames: 2 }),
    card("real", { injuredGames: 5 }), // duplicate id lists once
  ]);
  assert.deepEqual(availability(st).injured.map((p) => [p.id, p.games]), [["real", 2]]);
  assert.doesNotMatch(availabilityHtml(st), /Evil|Infinity|2\.5/);
});

test("availability: corrupt day/schedule drops only the heavy-legs read, injured still list", () => {
  const hurt = card("hurt", { injuredGames: 2 });
  const tired = card("tired", { workload: heavyLoad });
  for (const extra of [{ dayIndex: "12" }, { dayIndex: NaN }, { dayIndex: 1.5 }, { dayIndex: -1 }, { dayIndex: Infinity }]) {
    const got = availability(season([hurt, tired], extra));
    assert.deepEqual(got.injured.map((p) => p.id), ["hurt"], JSON.stringify(extra));
    assert.deepEqual(got.heavy, [], JSON.stringify(extra));
  }
  const playoffs = availability(season([hurt, tired], { phase: "playoffs", schedule: undefined }));
  assert.deepEqual(playoffs.injured.map((p) => p.id), ["hurt"]);
  assert.deepEqual(playoffs.heavy, []);
  assert.deepEqual(availability(season([tired], { phase: "playoffs", schedule: "x" })).heavy, []);
});

test("availability: corrupt workload/age/skills fabricate no heavy legs", () => {
  for (const p of [
    card("a", { workload: { load: "999", day: 11 } }),
    card("a", { workload: { load: Infinity, day: 11 } }),
    card("a", { workload: { load: 95, day: "11" } }),
    card("a", { workload: "heavy" }),
    card("a", { age: "99", workload: { load: 80, day: 11 } }),
    card("a", { skills: "iron_lungs", workload: heavyLoad, stamina: "99" }),
  ]) {
    const got = availability(season([p]));
    assert.ok(got.heavy.every((h) => h.fatigue < 14), JSON.stringify(got));
  }
  // String load / string day must not list at all; string age must not add the old-age multiplier.
  assert.deepEqual(availability(season([card("a", { workload: { load: "999", day: 11 } })])).heavy, []);
  assert.deepEqual(availability(season([card("a", { workload: { load: 95, day: "11" } })])).heavy, []);
  const young = availability(season([card("a", { workload: { load: 80, day: 11 } })])).heavy;
  const stringAge = availability(season([card("a", { age: "99", workload: { load: 80, day: 11 } })])).heavy;
  assert.deepEqual(stringAge, young);
});

test("availability: player scan is capped", () => {
  const many = Array.from({ length: 5000 }, (_, i) => card(`p${i}`, { injuredGames: 1 }));
  assert.ok(availability(season(many)).injured.length <= 1000);
});

test("leagueTierPicker: prototype/coercible ids and corrupt selected fabricate no tier (anchor)", () => {
  for (const id of ["constructor", "__proto__", "toString", ["legends"], { toString: () => "legends" }, Symbol("s")])
    assert.equal(tierName(id, "en"), "");
  for (const sel of ["constructor", ["legends"], { toString: () => "legends" }, Symbol("s"), true])
    assert.equal((leagueTierPickerHtml("en", sel).match(/aria-checked="true"/g) || []).length, 0);
});
