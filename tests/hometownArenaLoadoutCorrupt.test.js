import test from "node:test";
import assert from "node:assert/strict";
import { buildChallengeTeam, pickOpponentTeam } from "../js/data/hometown/hometownChallenge.js";
import { SECTIONS, buildStands, onCourt, rowGeometry } from "../js/engine/arena/arenaLayout.js";
import { levelUpBannerHtml, loadoutClick, loadoutHtml } from "../js/ui/reborn/loadoutView.js";

// B442: corrupt-input review of hometownChallenge + arenaLayout + loadoutView.
// Valid input is byte-identical; corrupt input falls back to the existing
// empty/null/no-panel shape and never fabricates a lineup, team name,
// geometry, skill label or loadout action.

const LOCATIONS = [
  { id: "US", level: "country", parentId: null, names: { zh: "美国", en: "United States" }, aliases: [] },
  { id: "US-OH", level: "region", parentId: "US", names: { zh: "俄亥俄州", en: "Ohio" }, aliases: [] },
  { id: "US-OH-AKRON", level: "city", parentId: "US-OH", names: { zh: "阿克伦", en: "Akron" }, aliases: [] },
];
const RECORDS = ["a01", "b02", "c03", "d04", "e05"].map((bref) => ({ bref, locationId: "US-OH-AKRON", relation: "BIRTHPLACE" }));
const cardFor = (bref) => ({ bref, name: bref });
const oppCards = ["a01", "b02", "c03", "d04", "e05", "f06"].map((bref, i) => ({ bref, team: "Fake Team", season: 2000, ovr: 90 - i }));
const runWith = () => ({ player: { loadout: { version: 1, equipped: ["dream_shake"], known: ["dream_shake", "teardrop"], stats: {}, xp: {}, settled: [] }, awakening: null } });
const cardWith = (skills) => ({ skills });

test("anchor: valid hometown team, opponent, stands, banner, loadout panel and click are unchanged", () => {
  const team = buildChallengeTeam({ placeText: "Akron", cardFor, records: RECORDS, locations: LOCATIONS });
  assert.equal(team.available, true);
  assert.deepEqual(team.brefs, ["a01", "b02", "c03", "d04", "e05"]);
  assert.equal(team.team.name, "Akron Legends");
  const opp = pickOpponentTeam(oppCards, { rng: () => 0, size: 5 });
  assert.equal(opp.name, "Fake Team 2000");
  assert.equal(opp.players.length, 5);
  const { steps, seats } = buildStands();
  assert.equal(steps.length, 39);
  assert.ok(seats.length > 2000);
  assert.deepEqual(rowGeometry(SECTIONS[0], 0), { d: 12.5, top: 0.4 });
  assert.equal(onCourt(0, 0), true);
  assert.equal(onCourt(20, 0), false);
  assert.match(levelUpBannerHtml({ levelUps: [{ skillId: "dream_shake", from: 1, to: 2 }], lang: "en" }), /Lv\.1 → Lv\.2/);
  assert.match(loadoutHtml({ reborn: runWith(), card: cardWith(["dream_shake", "teardrop", "glove"]), lang: "en" }), /Dream Shake/);
  const click = { target: { closest: () => ({ dataset: { loadout: "unequip", skill: "dream_shake" } }) } };
  assert.deepEqual(loadoutClick(click, runWith(), cardWith(["dream_shake", "teardrop"])).player.loadout.equipped, []);
});

test("buildChallengeTeam: corrupt opts/place/records/locations/cards never fabricate a lineup or name", () => {
  const empty = { available: false, players: [], brefs: [], filledFrom: [], team: null };
  assert.deepEqual(buildChallengeTeam(null), empty);
  assert.deepEqual(buildChallengeTeam("Akron"), empty);
  assert.deepEqual(buildChallengeTeam({ placeText: { toString: () => "Akron" }, cardFor, records: RECORDS, locations: LOCATIONS }), empty, "toString place");
  assert.deepEqual(buildChallengeTeam({ placeText: "Akron", cardFor, records: "nope", locations: LOCATIONS }), empty, "non-array records");
  assert.deepEqual(buildChallengeTeam({ placeText: "Akron", cardFor, records: RECORDS, locations: "nope" }), empty, "non-array locations");
  const messy = [null, "x", { bref: 7, locationId: "US-OH-AKRON", relation: "BIRTHPLACE" },
    { bref: "x01", locationId: "US-OH-AKRON", relation: "constructor" },
    { bref: "x02", locationId: "US-OH-AKRON", relation: "COUSIN" }, ...RECORDS];
  const team = buildChallengeTeam({ placeText: "Akron", cardFor, records: messy, locations: [null, { id: "bad" }, ...LOCATIONS] });
  assert.deepEqual(team.brefs, ["a01", "b02", "c03", "d04", "e05"], "only real records line up");
  assert.deepEqual(buildChallengeTeam({ placeText: "Akron", cardFor: () => ({ bref: "forged" }), records: RECORDS, locations: LOCATIONS }), empty, "wrong-bref cards");
  assert.deepEqual(buildChallengeTeam({ placeText: "Akron", cardFor: () => "a01", records: RECORDS, locations: LOCATIONS }), empty, "string cards");
  assert.deepEqual(buildChallengeTeam({ placeText: "Akron", cardFor: () => { throw new Error("boom"); }, records: RECORDS, locations: LOCATIONS }), empty, "throwing cardFor");
  const named = buildChallengeTeam({ placeText: "Akron", cardFor, records: RECORDS, locations: LOCATIONS, teamName: { toString: () => "Forged" } });
  assert.equal(named.team.name, "Akron Legends", "object teamName falls back, never coerces");
});

test("pickOpponentTeam: corrupt rng/size/ovr/team/season/bref never fabricate an opponent", () => {
  assert.equal(pickOpponentTeam(oppCards, null).name, "Fake Team 2000", "null opts = defaults");
  assert.equal(pickOpponentTeam(oppCards, { rng: () => NaN }), null, "NaN rng");
  assert.equal(pickOpponentTeam(oppCards, { rng: () => { throw new Error("boom"); } }), null, "throwing rng");
  assert.equal(pickOpponentTeam(oppCards, { rng: () => 0, size: "2" }).players.length, 6, "string size = default, not 2");
  assert.equal(pickOpponentTeam(oppCards, { rng: () => 0, size: 2 }).players.length, 6, "below-minimum size = default");
  assert.equal(pickOpponentTeam(oppCards, { rng: () => 0, size: -1 }).players.length, 6, "negative size = default");
  assert.equal(pickOpponentTeam(oppCards, { rng: () => 0, ovrOf: () => "99" }).players.length, 6, "string ovr reads as 0");
  assert.equal(pickOpponentTeam(oppCards, { rng: () => 0, ovrOf: () => { throw new Error("boom"); } }).players.length, 6, "throwing ovrOf isolated");
  const fakeTeam = oppCards.map((c) => ({ ...c, team: { toString: () => "Forged" } }));
  assert.equal(pickOpponentTeam(fakeTeam, { rng: () => 0 }), null, "toString team");
  const pipeTeam = oppCards.map((c) => ({ ...c, team: "A|1999" }));
  assert.equal(pickOpponentTeam(pipeTeam, { rng: () => 0 }), null, "pipe in team name");
  const fakeSeason = oppCards.map((c) => ({ ...c, season: { toString: () => "2000" } }));
  assert.equal(pickOpponentTeam(fakeSeason, { rng: () => 0 }), null, "toString season");
  const fakeBref = oppCards.map((c) => ({ ...c, bref: { toString: () => "a01" } }));
  assert.equal(pickOpponentTeam(fakeBref, { rng: () => 0 }), null, "object bref");
});

test("arenaLayout: SECTIONS entries are frozen and rowGeometry rejects corrupt geometry", () => {
  assert.ok(SECTIONS.every((s) => Object.isFrozen(s)), "section rows frozen, not just the array");
  assert.equal(rowGeometry(null, 0), null);
  assert.equal(rowGeometry({ start: "12.5" }, 0), null, "string start");
  assert.equal(rowGeometry({ start: NaN }, 0), null);
  assert.equal(rowGeometry({ start: -5 }, 0), null, "negative start");
  assert.equal(rowGeometry(SECTIONS[0], "3"), null, "string row");
  assert.equal(rowGeometry(SECTIONS[0], true), null, "bool row");
  assert.equal(rowGeometry(SECTIONS[0], -1), null, "negative row");
  assert.equal(rowGeometry(SECTIONS[0], 1.5), null, "fractional row");
  assert.equal(rowGeometry(SECTIONS[0], Infinity), null);
  const evil = { get start() { throw new Error("boom"); } };
  assert.equal(rowGeometry(evil, 0), null, "throwing getter");
});

test("buildStands/onCourt: corrupt sections are skipped bounded, corrupt points are not on court", () => {
  assert.deepEqual(buildStands(null), { steps: [], seats: [] });
  assert.deepEqual(buildStands("far"), { steps: [], seats: [] });
  const base = { id: "x", axis: "x", dir: -1, start: 12.5, rows: 2, from: -17, to: 17 };
  for (const bad of [
    { ...base, axis: "y" }, { ...base, dir: "1" }, { ...base, dir: 2 }, { ...base, rows: "2" },
    { ...base, rows: NaN }, { ...base, from: "0" }, { ...base, to: -20 }, { ...base, id: 7 }, null, "x",
  ]) assert.deepEqual(buildStands([bad]), { steps: [], seats: [] }, JSON.stringify(bad));
  assert.ok(buildStands([{ ...base, rows: 100000 }]).steps.length <= 64, "rows bounded");
  assert.ok(buildStands([{ ...base, from: -100000, to: 100000 }]).seats.length < 5000, "length bounded");
  assert.equal(onCourt("0", 0), false, "string x");
  assert.equal(onCourt(true, 0), false, "bool x");
  assert.equal(onCourt(NaN, 0), false);
  assert.equal(onCourt(20, 0, Infinity), false, "infinite margin");
  assert.equal(onCourt(20, 0, "99"), false, "string margin");
  assert.equal(onCourt(0, 0, -99), true, "negative margin = default 0");
});

test("levelUpBannerHtml: corrupt entries dropped, no injection, no prototype skill name", () => {
  assert.equal(levelUpBannerHtml(null), "");
  assert.equal(levelUpBannerHtml({ levelUps: "dream_shake" }), "");
  assert.equal(levelUpBannerHtml({ levelUps: [null, "x"] }), "");
  assert.equal(levelUpBannerHtml({ levelUps: [{ skillId: "dream_shake", from: "<img src=x>", to: 2 }] }), "", "injected from");
  assert.equal(levelUpBannerHtml({ levelUps: [{ skillId: "dream_shake", from: 1, to: 99 }] }), "", "to out of range");
  assert.equal(levelUpBannerHtml({ levelUps: [{ skillId: "dream_shake", from: 1, to: "2" }] }), "", "string to");
  assert.equal(levelUpBannerHtml({ levelUps: [{ skillId: "dream_shake", from: 3, to: 2 }] }), "", "backwards levels");
  const proto = levelUpBannerHtml({ levelUps: [{ skillId: "constructor", from: 1, to: 2 }], lang: "en" });
  assert.ok(!proto.includes("Object"), "constructor is not a skill name");
  assert.match(proto, /constructor/, "unknown id shown as itself, escaped");
  const many = levelUpBannerHtml({ levelUps: Array.from({ length: 500 }, () => ({ skillId: "dream_shake", from: 1, to: 2 })) });
  assert.ok((many.match(/data-testid="levelup"/g) || []).length <= 16, "banner bounded");
});

test("loadoutHtml: corrupt run/card never fabricates a panel or other-skill labels", () => {
  assert.equal(loadoutHtml(null), "");
  assert.equal(loadoutHtml({ reborn: null, card: cardWith(["dream_shake"]) }), "", "no run, no panel");
  assert.equal(loadoutHtml({ reborn: { player: "x" }, card: cardWith(["dream_shake"]) }), "", "non-record player");
  const html = loadoutHtml({ reborn: runWith(), card: cardWith(["dream_shake", "constructor", "__proto__", "toString", { toString: () => "glove" }]), lang: "en" });
  assert.ok(!html.includes("Object"), "prototype ids are not other skills");
  assert.ok(!html.includes("The Glove"), "toString id is not a skill");
  const many = loadoutHtml({ reborn: runWith(), card: cardWith(["dream_shake", ...Array.from({ length: 500 }, () => "glove")]), lang: "en" });
  assert.ok(many.length < 20000, "other-skills scan bounded");
});

test("loadoutClick: forged/corrupt clicks never fabricate an equip or unequip", () => {
  const card = cardWith(["dream_shake", "teardrop"]);
  const click = (dataset) => ({ target: { closest: () => ({ dataset }) } });
  assert.equal(loadoutClick(null, runWith(), card), null);
  assert.equal(loadoutClick({}, runWith(), card), null);
  assert.equal(loadoutClick(click({ loadout: "bogus", skill: "dream_shake" }), runWith(), card), null, "unknown action is not unequip");
  assert.equal(loadoutClick(click(null), runWith(), card), null, "null dataset");
  assert.equal(loadoutClick(click({ loadout: "unequip", skill: { toString: () => "dream_shake" } }), runWith(), card), null, "object skill");
  assert.equal(loadoutClick({ target: { closest: "x" } }, runWith(), card), null, "non-function closest");
  assert.equal(loadoutClick({ target: { closest: () => { throw new Error("boom"); } } }, runWith(), card), null, "throwing closest");
  assert.equal(loadoutClick(click({ loadout: "unequip", skill: "dream_shake" }), { player: [] }, card), null, "array player");
  assert.equal(loadoutClick(click({ loadout: "unequip", skill: "dream_shake" }), null, card), null, "null run");
});
