/**
 * GM8 (first effect): a club that has EARNED "keeps its word" (js/career/teamReputation.js) is trusted a little by a man with no history of his own with it.
 * A price nudge for renewal only: never who stays, never a man with a record of his own (that record wins), never a CPU club.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { CONTRACT_TUNING, contractStance } from "../js/career/contracts.js";
import { recordWith } from "../js/career/lockerRoom.js";
import { contractBoard } from "../js/modes/careerContracts.js";
import { CONTRACT_RULE } from "../js/engine/contractTerms.js";
import { career, withFocus } from "./helpers/lockerRoomFixture.js";

const ROOM = (c) => c.season.teams.T3.players;
const settled = (bref, status, id) => ({ id: `${bref}@${id}`, bref, kind: "minutes", status, madeGame: id, madeYear: 2025 });
const book = (bref, kept, broken) => ({
  promises: [...Array.from({ length: kept }, (_, i) => settled(bref, "fulfilled", i)), ...Array.from({ length: broken }, (_, i) => settled(bref, "broken", 50 + i))],
  forgiven: {},
});
const NEUTRAL = withFocus("professionalism", { not: ["financial", "loyalty", "championship", "development", "roleAmbition"], base: 70 });
const club = () => career({ games: 40, left: 42, wins: 24 });
const stance = (c, player, { room = null, clubWord = false } = {}) => contractStance({
  season: c.season, player, roster: ROOM(c), promises: [], recordOf: room ? (bref) => recordWith(room, bref) : (bref) => recordWith({ promises: [], forgiven: {} }, bref), clubWord,
});

test("a man with no history of his own takes a small discount from a club known for keeping its word; without the name he is priced as before", () => {
  const c = club();
  const plain = stance(c, NEUTRAL);
  assert.deepEqual([plain.markup, plain.tags], [1, []]);
  const named = stance(c, NEUTRAL, { clubWord: true });
  assert.deepEqual([named.markup, named.tags], [CONTRACT_TUNING.reputedDiscount, ["reputed"]]);
  assert.ok(CONTRACT_TUNING.reputedDiscount > CONTRACT_TUNING.trustingDiscount, "the club's name is worth less than a man's own trust");
  assert.equal(stance(c, NEUTRAL, { clubWord: false, room: null }).markup, 1);
  assert.equal(contractStance({ season: c.season, player: NEUTRAL, roster: ROOM(c), promises: [], clubWord: true }).markup, CONTRACT_TUNING.reputedDiscount, "no recordOf at all: a stranger too");
});

test("his own record always wins: trusting and wary are not stacked with the name, and a man with a mixed record is not 'new'", () => {
  const c = club();
  const trusting = stance(c, NEUTRAL, { clubWord: true, room: book(NEUTRAL.bref, CONTRACT_TUNING.trustingKept, 0) });
  assert.deepEqual([trusting.markup, trusting.tags], [CONTRACT_TUNING.trustingDiscount, ["trusting"]]);
  const wary = stance(c, NEUTRAL, { clubWord: true, room: book(NEUTRAL.bref, 0, 2) });
  assert.deepEqual([wary.markup, wary.tags], [CONTRACT_TUNING.waryMarkup, ["wary"]]);
  const mixed = stance(c, NEUTRAL, { clubWord: true, room: book(NEUTRAL.bref, 1, 1) });
  assert.deepEqual([mixed.markup, mixed.tags], [1, []], "he has a history with you (kept once, broken once): neither the club's name nor his own trust applies");
});

test("it stacks with his own character like the other nudges, and never touches whether he stays", () => {
  const c = club();
  const money = withFocus("financial", { base: 70 });
  const both = stance(c, money, { clubWord: true });
  assert.ok(Math.abs(both.markup - CONTRACT_TUNING.financialMarkup * CONTRACT_TUNING.reputedDiscount) < 1e-12);
  assert.deepEqual(both.tags, ["financial", "reputed"]);
  // A man who will not stay gets no discount (there is no price for a man who leaves), and the name never changes a single decision across the roster.
  const losing = career({ games: 40, left: 42, wins: 8 });
  const titleMan = withFocus("championship", { base: 95 });
  const walks = stance(losing, titleMan);
  assert.equal(walks.stays, false, "fixture: a title-minded man on a losing club walks");
  const walksNamed = stance(losing, titleMan, { clubWord: true });
  assert.deepEqual([walksNamed.stays, walksNamed.markup, walksNamed.tags], [false, walks.markup, walks.tags], "the name does not buy a leaver, nor tag him");
  for (const player of ROOM(c)) {
    const a = stance(c, player);
    const b = stance(c, player, { clubWord: true });
    assert.equal(b.stays, a.stays, `${player.bref}: the name never moves who stays`);
    assert.deepEqual(b.reasons, a.reasons);
    assert.equal(b.years, a.years);
    if (!a.stays) assert.ok(!b.tags.includes("reputed"));
  }
});

// The panel's real path: contractBoard -> answers(career): only the user's own club, only once the locker-room book has earned the name.
const withContracts = (saved) => {
  const c = club();
  const players = ROOM(c).map((p, i) => ({ ...p, contract: { kind: "standard", signedYear: 2028, salary: 100, years: 3, yearsRemaining: i < 3 ? 1 : 2 } }));
  const season = { ...c.season, contractRule: CONTRACT_RULE, teams: { ...c.season.teams, T3: { ...c.season.teams.T3, players } } };
  return { ...c, season, management: { ...c.management, lockerRoom: saved } };
};
const tagsOf = (c) => contractBoard(c).expiring.flatMap((row) => row.stance.tags);

test("the board: the name appears only once the book has earned it, for men with no history, and the ask follows", () => {
  const fresh = contractBoard(withContracts(undefined));
  assert.ok(fresh.expiring.length >= 2 && !tagsOf(withContracts(undefined)).includes("reputed"), "a club with no book has no name");
  assert.ok(!tagsOf(withContracts({ kept: 3, broken: 0 })).includes("reputed"), "three settled promises are not yet a name");
  assert.ok(!tagsOf(withContracts({ kept: 1, broken: 3 })).includes("reputed"), "a broken word earns nothing");
  const earned = contractBoard(withContracts({ kept: 5, broken: 1 }));
  const reputed = earned.expiring.filter((row) => row.stance.tags.includes("reputed"));
  assert.ok(reputed.length >= 1);
  for (const row of reputed) {
    const before = fresh.expiring.find((x) => x.bref === row.bref);
    assert.equal(row.stance.stays, before.stance.stays);
    assert.ok(row.ask <= before.ask, `${row.bref}: the ask never rises with a good name`);
  }
  // broken-but-made-up-for counts in his favour, exactly as the reputation rule says.
  assert.ok(tagsOf(withContracts({ kept: 1, broken: 3, forgiven: { a: 3 } })).includes("reputed"));
});
