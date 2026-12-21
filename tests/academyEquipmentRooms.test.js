// Academy D4 slice 2: the film room and the recovery suite are tappable facilities. Each is a piece of equipment, not a camp: the panel shows
// installed / not installed with the catalog's own price and prerequisite, never a session, a slot or a made-up effect.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const rules = await import("../js/data/trainingRules.js");
const { AREAS, FACILITY_ZONES, TOUR_ORDER, facilityAt, tourStops, viewFor } = await import("../js/engine/academy3d/academyCamera.js");
const { SPOTS } = await import("../js/engine/academy3d/academyActivities.js");
const { STATION_SPOTS } = await import("../js/engine/academy3d/equipmentProps.js");
const { facilityDetail, facilityHtml } = await import("../js/ui/academyFacility.js");
const { actionFor, areaLine } = await import("../js/ui/academyView.js");

const account = (owned) => ({ id: "a", playerIds: [], cardMods: {}, gold: 5000, ...(owned ? { academy: { equipment: owned } } : {}) });
const html = (acc, area, lang = "zh") => facilityHtml(facilityDetail(acc, area, { now: 0, pool: [], lang }), lang);

test("1. the zones sit on the real props: the film desk and the recovery table open their own facility", () => {
  const film = STATION_SPOTS.pace1;
  const rec = STATION_SPOTS.pace2;
  assert.equal(facilityAt(film.x, film.z), "film");
  assert.equal(facilityAt(film.x - 0.7, film.z), "film", "the desk's left edge");
  assert.equal(facilityAt(film.x + 0.7, film.z), "film", "the desk's right edge");
  assert.equal(facilityAt(rec.x, rec.z), "recovery");
  assert.equal(facilityAt(rec.x - 1.0, rec.z), "recovery", "the table's left end");
  assert.equal(facilityAt(rec.x + 1.0, rec.z), "recovery", "the table's right end");
});

test("2. the two zones never steal a person's tap: every resident spot still opens its own facility", () => {
  for (const [look, spots] of Object.entries(SPOTS)) {
    const want = ["idle", "sleep", "rest", "free"].includes(look) ? "dorm" : look;
    for (const sp of spots) assert.equal(facilityAt(sp.x, sp.z), want, `${look} (${sp.x}, ${sp.z})`);
  }
  assert.ok(FACILITY_ZONES.findIndex((z) => z.area === "film") < FACILITY_ZONES.findIndex((z) => z.area === "shooting"), "small zones first");
});

test("3. both have a camera view that fits, are not tour stops, and a tour of people never visits them", () => {
  for (const k of ["film", "recovery"]) {
    assert.ok(AREAS[k]);
    assert.ok(viewFor(k, 16 / 9).halfH > 0);
    assert.ok(!TOUR_ORDER.includes(k));
  }
  assert.deepEqual(tourStops([{ activity: "idle" }]).filter((k) => k === "film" || k === "recovery"), []);
});

test("4. nothing installed: the film room says so with the catalog's real price, and offers the shop; no session, slot or effect number", () => {
  const h = html(account(), "film");
  assert.match(h, /录像分析室/);
  assert.match(h, /还没有安装/);
  assert.match(h, new RegExp(`¤${rules.EQUIPMENT.pace1.price}`));
  assert.match(h, /训练时间 −10%/);
  assert.match(h, /data-fac-equipment/);
  assert.doesNotMatch(h, /训练位 \d|全基地训练位|data-fac-claim|data-fac-camp/);
  assert.match(html(account(), "film", "en"), /Not installed yet · Film room: Sessions 10% shorter · ¤600/);
});

test("5. the recovery suite needs the film room first: no buy button, the missing requirement is named; with it, the button is back", () => {
  const without = html(account(), "recovery");
  assert.match(without, /需要先建好「录像分析室」/);
  assert.doesNotMatch(without, /data-fac-equipment/);
  assert.match(html(account(), "recovery", "en"), /Needs the Film room first/);
  const withFilm = html(account(["pace1"]), "recovery");
  assert.match(withFilm, /data-fac-equipment/);
  assert.match(withFilm, new RegExp(`¤${rules.EQUIPMENT.pace2.price}`));
});

test("6. installed: 'installed' with the real effect, base-wide, and no shop button (a bought item is never offered again)", () => {
  const h = html(account(["pace1", "pace2"]), "recovery");
  assert.match(h, /data-fac-item="owned"/);
  assert.match(h, /已安装 · 训练时间再 −10%/);
  assert.doesNotMatch(h, /data-fac-equipment|还没有安装/);
  assert.match(html(account(["pace1"]), "film", "en"), /Installed · Sessions 10% shorter \(every camp in the base\)/);
  assert.doesNotMatch(html(account(["pace1"]), "film"), /data-fac-equipment/);
  assert.match(html(account(["pace1"]), "recovery"), /还没有安装/, "owning the film room does not install the suite");
});

test("7. the page: a tap opens the Training Center's equipment shop (look), says one true line, and an old save with no academy field works", () => {
  for (const area of ["film", "recovery"]) {
    assert.deepEqual(actionFor({ kind: "facility", area }), { type: "look", target: "equipment" });
    assert.ok(areaLine(area, [], "zh").length > 8 && areaLine(area, [], "en").length > 8);
    assert.doesNotMatch(areaLine(area, [], "en"), /[\u4e00-\u9fff]/);
  }
  assert.doesNotThrow(() => html({ id: "old", playerIds: [], gold: 0 }, "film"));
});

test("8. English panels never carry Chinese characters or full-width punctuation (every facility, every equipment state)", () => {
  const states = [account(), account(["pace1"]), account(["pace1", "pace2"]), account(["bay1", "bay2"])];
  for (const acc of states) {
    for (const area of [null, "dorm", "ready", "shooting", "playmaking", "defense", "inside", "film", "recovery"]) {
      assert.doesNotMatch(html(acc, area, "en"), /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/, `${area}`);
    }
  }
});
