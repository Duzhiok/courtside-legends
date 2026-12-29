/**
 * B401 follow-up P1: your word to a man over the years reaches the contract. Renewal: a price nudge, never who stays (the leaver rates are calibrated).
 * Free market: the `trust` fact reads HIS history with you (what real minutes made up for taken off), the club's for a stranger; FA_TUNING and the offer
 * scoring are untouched.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { CONTRACT_TUNING, contractStance } from "../js/career/contracts.js";
import { FA_TUNING, trustOf } from "../js/career/freeAgency.js";
import { recordWith } from "../js/career/lockerRoom.js";
import { trustValue } from "../js/modes/careerFreeAgency.js";
import { career, withFocus } from "./helpers/lockerRoomFixture.js";

const ROOM = (c) => c.season.teams.T3.players;
const settled = (bref, status, id) => ({ id: `${bref}@${id}`, bref, kind: "minutes", status, madeGame: id, madeYear: 2025 });
const history = (bref, kept, broken, forgiven = 0) => ({
  promises: [...Array.from({ length: kept }, (_, i) => settled(bref, "fulfilled", i)), ...Array.from({ length: broken }, (_, i) => settled(bref, "broken", 50 + i))],
  forgiven: forgiven ? { [bref]: forgiven } : {},
});
const stanceWith = (c, player, room) => contractStance({
  season: c.season, player, roster: ROOM(c), promises: [], recordOf: room ? (bref) => recordWith(room, bref) : null,
});
// A man with no strong character: his own price is neutral, so only your word moves it.
const NEUTRAL = withFocus("professionalism", { not: ["financial", "loyalty", "championship", "development", "roleAmbition"], base: 70 });
const club = () => career({ games: 40, left: 42, wins: 24 });

test("a stranger, or no history at all, is priced exactly as before", () => {
  const c = club();
  const plain = stanceWith(c, NEUTRAL, null);
  assert.deepEqual([plain.stays, plain.markup, plain.tags], [true, 1, []]);
  assert.deepEqual(stanceWith(c, NEUTRAL, history("someone-else", 5, 5)), plain, "another man's record is not his");
  assert.deepEqual(stanceWith(c, NEUTRAL, history(NEUTRAL.bref, 1, 1)), plain, "kept once, broken once: neither wary nor trusting");
});

test("wary: broken promises he still holds against you outnumber the kept ones, so he asks more; made up for with real minutes, he does not", () => {
  const c = club();
  const wary = stanceWith(c, NEUTRAL, history(NEUTRAL.bref, 0, 1));
  assert.deepEqual([wary.stays, wary.markup, wary.tags], [true, CONTRACT_TUNING.waryMarkup, ["wary"]]);
  const mended = stanceWith(c, NEUTRAL, history(NEUTRAL.bref, 0, 1, 1));
  assert.deepEqual([mended.markup, mended.tags], [1, []], "the recovery is what lifts it: nothing owed, nothing kept = a stranger again");
  const two = stanceWith(c, NEUTRAL, history(NEUTRAL.bref, 1, 3, 1));
  assert.deepEqual(two.tags, ["wary"], "1 kept against 2 still owed");
});

test("trusting: you kept at least two and owe him none, so he gives a small discount; one kept is not yet trust, and a debt cancels it", () => {
  const c = club();
  assert.deepEqual(stanceWith(c, NEUTRAL, history(NEUTRAL.bref, 1, 0)).tags, []);
  const trusting = stanceWith(c, NEUTRAL, history(NEUTRAL.bref, CONTRACT_TUNING.trustingKept, 0));
  assert.deepEqual([trusting.markup, trusting.tags], [CONTRACT_TUNING.trustingDiscount, ["trusting"]]);
  assert.deepEqual(stanceWith(c, NEUTRAL, history(NEUTRAL.bref, 3, 1)).tags, [], "a still-owed break: not trusting, and not wary either (3 kept beat 1 owed)");
  assert.deepEqual(stanceWith(c, NEUTRAL, history(NEUTRAL.bref, 3, 1, 1)).tags, ["trusting"], "made up for, it is trust again");
});

test("it stacks with his own character (money-minded and wary asks both) and never decides whether he stays", () => {
  const c = club();
  const money = withFocus("financial", { not: ["championship", "development", "loyalty"], extra: { personality: { ego: 100, team: 0 } } });
  const both = stanceWith(c, money, history(money.bref, 0, 2));
  assert.deepEqual(both.tags, ["financial", "wary"]);
  assert.equal(Math.round(both.markup * 1000), Math.round(CONTRACT_TUNING.financialMarkup * CONTRACT_TUNING.waryMarkup * 1000));
  const leaves = contractStance({ season: c.season, player: money, roster: ROOM(c), promises: [{ id: "x", bref: money.bref, kind: "minutes", status: "broken", madeGame: 10, madeYear: c.season.year }], recordOf: (b) => recordWith(history(money.bref, 0, 2), b) });
  assert.deepEqual([leaves.stays, leaves.markup, leaves.tags], [false, 1, []], "a man who walks has no price to nudge, and a record never makes one stay or leave");
  const early = contractStance({ season: { ...c.season, standings: { T3: { w: 1, l: 1 } } }, player: NEUTRAL, roster: ROOM(c), recordOf: () => ({ kept: 0, broken: 9, forgiven: 0 }) });
  assert.equal(early.early, true, "before the record means anything he is not judged at all");
});

test("a corrupt record reads as none", () => {
  const c = club();
  for (const bad of [null, undefined, {}, { kept: "x", broken: NaN }, { kept: -3, broken: -1, forgiven: Infinity }]) {
    const out = contractStance({ season: c.season, player: NEUTRAL, roster: ROOM(c), recordOf: () => bad });
    assert.deepEqual([out.markup, out.tags], [1, []], JSON.stringify(bad));
  }
});

// ---- free market ----
const careerWith = (lockerRoom) => ({ management: { lockerRoom } });
const room = (extra) => ({ talks: {}, answers: [], kept: 0, broken: 0, ...extra });

test("free market: a man you promised reads his own history; a stranger reads the club's, minus what was made up for", () => {
  const man = { bref: "m1" };
  const c = careerWith(room({ ...history("m1", 1, 3), kept: 6, broken: 3 }));
  assert.equal(trustValue(c, man), trustOf(1, 3), "his own: 1 kept against 3 broken");
  assert.equal(trustValue(c, { bref: "stranger" }), trustOf(6, 3), "a stranger: the club's 6 against 3");
  assert.equal(trustValue(c), trustOf(6, 3), "no man (the panel's summary): the club's");
  const mended = careerWith(room({ ...history("m1", 1, 3, 2), kept: 6, broken: 3, forgiven: { m1: 2 } }));
  assert.equal(trustValue(mended, man), trustOf(1, 1), "two of his three made up for with real minutes");
  assert.equal(trustValue(mended, { bref: "stranger" }), trustOf(6, 1), "and the club's ledger shows it too");
  assert.equal(trustValue(careerWith(undefined), man), 0.5, "no history at all is neutral");
});

test("free market: forgiving never lifts trust above a clean record, and a man who left keeps his history", () => {
  const gone = { bref: "left-last-year" }; // not on any roster now; his settled promises are still in the saved ledger
  const c = careerWith(room({ ...history(gone.bref, 2, 0), kept: 2 }));
  assert.equal(trustValue(c, gone), 1);
  const capped = careerWith(room({ ...history("m", 0, 1, 1), broken: 1, forgiven: { m: 99 } }));
  assert.equal(trustValue(capped, { bref: "m" }), trustOf(0, 0), "forgiven is capped at what was broken: back to neutral, never above it");
});

test("the free market's own rules are untouched", () => {
  assert.equal(FA_TUNING.floor, 0.5);
  assert.equal(FA_TUNING.rotationRank, 4);
  assert.equal(FA_TUNING.jitter, 0.01);
});
