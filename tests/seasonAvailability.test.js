// The My Team season hub says who is out and who starts on heavy legs (ui/seasonAvailabilityView.js), only in a season that carries them.
import test from "node:test";
import assert from "node:assert/strict";
import { availability, availabilityHtml, HEAVY_LEGS_AT } from "../js/ui/seasonAvailabilityView.js";

const card = (id, extra = {}) => ({ id, name: id, age: 27, ...extra });
const season = (players, extra = {}) => ({
  userTeamId: "ME", phase: "regular", dayIndex: 12, schedule: Array.from({ length: 60 }, () => []),
  myTeam: { rules: { injuries: true } }, teams: { ME: { players } }, ...extra,
});
const heavyLoad = { load: 95, day: 11 }; // heavy minutes yesterday

test("a season that does not carry injuries says nothing, even with an injured card in it", () => {
  const st = season([card("a", { injuredGames: 3 })], { myTeam: { rules: { injuries: false } } });
  assert.deepEqual(availability(st), { injured: [], heavy: [] });
  assert.equal(availabilityHtml(st), "");
  assert.equal(availabilityHtml(season([card("a", { injuredGames: 3 })], { myTeam: undefined })), "");
  assert.equal(availabilityHtml(season([card("a", { injuredGames: 3 })], { phase: "awards" })), "", "nothing to pick between games after the season");
});

test("the injured are listed longest first with their games left; a healthy rested squad says nothing", () => {
  const st = season([card("short", { injuredGames: 1 }), card("long", { injuredGames: 9 }), card("fine")]);
  assert.deepEqual(availability(st).injured.map((p) => [p.id, p.games]), [["long", 9], ["short", 1]]);
  const html = availabilityHtml(st);
  assert.match(html, /avail-out/);
  assert.ok(html.indexOf("long") < html.indexOf("short"));
  assert.equal(availabilityHtml(season([card("fine"), card("rested", { workload: { load: 30, day: 10 } })])), "", "a normal rhythm is not a warning");
});

test("a man on a back-to-back after heavy minutes is flagged, an injured one is not double-listed, and the order is most tired first", () => {
  const st = season([
    card("tired", { workload: heavyLoad }),
    card("worse", { workload: { load: 160, day: 11 } }),
    card("hurt", { workload: heavyLoad, injuredGames: 2 }),
    card("fresh", { workload: { load: 95, day: 3 } }), // played heavy, but nine days ago
  ]);
  const { injured, heavy } = availability(st);
  assert.deepEqual(heavy.map((p) => p.id), ["worse", "tired"]);
  assert.ok(heavy.every((p) => p.fatigue >= HEAVY_LEGS_AT));
  assert.deepEqual(injured.map((p) => p.id), ["hurt"], "out is out: no legs line for him");
  assert.match(availabilityHtml(st), /avail-heavy/);
});

test("names are escaped", () => {
  const html = availabilityHtml(season([card("<img src=x onerror=1>", { name: "<img src=x onerror=1>", injuredGames: 2 })]));
  assert.ok(!html.includes("<img"), html);
});
