// B449: fallback corrupt-input review of saveNames.js + courtSlots.js +
// avatarAge.js. saveNames: toSafeDisplayName String()-coerced corrupt values
// into fabricated names (true -> "true", ["A","B"] -> "A,B", a toString
// object -> its text, Symbol -> "Symbol(x)"), a throwing toString escaped,
// and a corrupt maxLength broke the cap the save guard relies on (Infinity
// kept 80 chars, -2 sliced from the end, "3" coerced); validateSeasonNames
// let throwing getters/Proxies escape as raw errors instead of the refusal
// shape, a Symbol message threw TypeError, inherited customNames/labels
// markup and a function-shaped season slipped past unchecked. courtSlots:
// throwing posOf/strength escaped, posOf was re-asked for leftovers (an
// inconsistent callback could move a card), the same card object filled two
// slots, falsy/null entries were "placed" then overwritten, and a throwing
// Proxy starters list escaped. avatarAge was already guarded (anchor only).
// Corrupt input now falls back to the existing empty/refusal shape; valid
// input is byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import { isSafeDisplayName, toSafeDisplayName, validateSeasonNames } from "../js/data/saveNames.js";
import { COURT_SLOTS, SLOT_ORDER, assignCourtSlots } from "../js/myteam/courtSlots.js";
import { AGE, agedHex, grayFraction, sanitizeAge } from "../js/data/avatarAge.js";

const throwing = (key, rest = {}) => Object.defineProperty({ ...rest }, key, { enumerable: true, get() { throw new Error("boom"); } });

test("anchor: valid names, slots and ages are unchanged", () => {
  assert.equal(toSafeDisplayName("<b>Zhi</b> & co", 56), "bZhi/b & co");
  assert.equal(toSafeDisplayName("  湖人  "), "湖人");
  assert.equal(toSafeDisplayName("x".repeat(80), 56).length, 56);
  assert.equal(isSafeDisplayName("迈克尔·乔丹"), true);
  assert.doesNotThrow(() => validateSeasonNames({
    teams: { LAL: { name: "湖人", players: [{ name: "科比" }], coach: { name: "禅师", style: "三角进攻" } } },
    customNames: { LAL: "湖人" }, league: { labels: { LAL: "湖人" } }, freeAgents: [{ name: "自由球员" }],
  }));
  const five = ["PG", "SG", "SF", "PF", "C"].map((pos) => ({ pos }));
  const placed = assignCourtSlots(five, (c) => c.pos);
  for (const c of five) assert.equal(placed[c.pos], c);
  const weak = { pos: "PG", id: "weak" };
  const strong = { pos: "PG", id: "strong" };
  const p2 = assignCourtSlots([weak, strong], (c) => c.pos, (c) => (c.id === "strong" ? 10 : 1));
  assert.equal(p2.PG, strong);
  assert.equal(p2.SG, weak, "loser takes the nearest free spot");
  assert.ok(Object.isFrozen(SLOT_ORDER) && Object.isFrozen(COURT_SLOTS) && Object.isFrozen(COURT_SLOTS.PG));
  assert.equal(sanitizeAge(41.6), 42);
  assert.equal(sanitizeAge(28), null);
  assert.equal(grayFraction(34), 0);
  assert.equal(agedHex("#1b1b1b", 20), "#1b1b1b");
  assert.match(agedHex("#1B1B1B", 60), /^#[0-9a-f]{6}$/);
  assert.ok(Object.isFrozen(AGE));
});

test("toSafeDisplayName: coercion never fabricates a name, throwing toString is isolated", () => {
  for (const bad of [true, false, 42, ["A", "B"], { toString: () => "<b>X" }, Symbol("x"), 10n, null, undefined]) {
    assert.equal(toSafeDisplayName(bad), "", String(typeof bad));
  }
  assert.equal(toSafeDisplayName({ toString() { throw new Error("boom"); } }), "");
  assert.equal(toSafeDisplayName(new String("湖人")), "", "String object is not a real string name");
});

test("toSafeDisplayName: corrupt maxLength cannot break the 60-char save cap", () => {
  assert.equal(toSafeDisplayName("x".repeat(80), Infinity).length, 60);
  assert.equal(toSafeDisplayName("x".repeat(80), 100).length, 60, "cap never exceeds the guard");
  assert.equal(toSafeDisplayName("abcdef", -2), "");
  assert.equal(toSafeDisplayName("abcdef", NaN), "abcdef", "NaN length falls back to the default cap");
  assert.equal(toSafeDisplayName("abcdef", "3"), "abcdef", "string length does not coerce");
  assert.equal(toSafeDisplayName("abcdef", true), "abcdef");
  assert.equal(toSafeDisplayName("abcdef", 2.9), "ab");
  const cut = toSafeDisplayName("a\u{1F600}b", 2);
  assert.equal(cut, "a", "truncation never leaves a lone surrogate");
  assert.ok(isSafeDisplayName(toSafeDisplayName("x".repeat(80), Infinity)));
});

test("validateSeasonNames: throwing getters/Proxies refuse with the refusal shape, not raw errors", () => {
  assert.throws(() => validateSeasonNames(throwing("teams")), /^Error: invalid season names$/);
  assert.throws(() => validateSeasonNames({ teams: { A: { name: "ok", players: [throwing("name")] } } }), /invalid season names/);
  assert.throws(() => validateSeasonNames({ teams: new Proxy({}, { ownKeys() { throw new Error("boom"); } }) }), /invalid season names/);
  assert.throws(() => validateSeasonNames({ customNames: throwing("A") }), /invalid season names/);
  assert.throws(() => validateSeasonNames({ league: throwing("labels") }), /invalid season names/);
  // A corrupt message falls back to the default instead of throwing TypeError.
  assert.throws(() => validateSeasonNames({ teams: { A: { name: "<x>" } } }, Symbol("m")), /invalid season names/);
  assert.throws(() => validateSeasonNames({ teams: { A: { name: "<x>" } } }, 42), /invalid season names/);
});

test("validateSeasonNames: inherited markup and function-shaped seasons are checked", () => {
  assert.throws(() => validateSeasonNames({ customNames: Object.create({ A: "<x>" }) }), /invalid season names/);
  assert.throws(() => validateSeasonNames({ league: { labels: Object.create({ A: "<x>" }) } }), /invalid season names/);
  assert.throws(() => validateSeasonNames(Object.assign(() => {}, { teams: { A: { name: "<x>" } } })), /invalid season names/);
  assert.doesNotThrow(() => validateSeasonNames(null));
  assert.doesNotThrow(() => validateSeasonNames("season"));
  assert.doesNotThrow(() => validateSeasonNames({ teams: { A: { name: undefined, players: [null, {}] } } }));
});

test("assignCourtSlots: throwing posOf/strength degrade per-card instead of escaping", () => {
  const a = { id: "a" };
  const b = { id: "b" };
  const placed = assignCourtSlots([a, b], (c) => { if (c === a) throw new Error("boom"); return "SG"; },
    (c) => { if (c === b) throw new Error("boom"); return 5; });
  assert.equal(placed.SG, b);
  assert.ok(Object.values(placed).includes(a), "throwing posOf card still lands as a leftover");
  assert.deepEqual(assignCourtSlots(new Proxy([], { get() { throw new Error("boom"); } }), () => "PG"),
    { PG: null, SG: null, SF: null, PF: null, C: null });
});

test("assignCourtSlots: posOf/strength are asked once per card", () => {
  const calls = new Map();
  const cards = [{ id: 1 }, { id: 2 }, { id: 3 }];
  // Inconsistent callback: first answer PG for everyone, then SG. The card
  // must be placed by its first (only) answer, nearest to PG.
  const placed = assignCourtSlots(cards, (c) => {
    const n = (calls.get(c.id) || 0) + 1;
    calls.set(c.id, n);
    return n === 1 ? "PG" : "C";
  });
  assert.deepEqual([...calls.values()], [1, 1, 1]);
  assert.equal(placed.PG, cards[0]);
  assert.equal(placed.SG, cards[1], "leftover uses the cached PG, not a re-asked C");
  assert.equal(placed.SF, cards[2]);
});

test("assignCourtSlots: duplicate and non-card entries never fabricate occupants", () => {
  const dup = { pos: "PG", id: "dup" };
  const placed = assignCourtSlots([dup, dup, null, undefined, 0, "", false, "PG"], (c) => c?.pos);
  assert.deepEqual(Object.values(placed).filter(Boolean), [dup], "same card fills one slot, junk fills none");
  assert.equal(placed.PG, dup);
});

test("avatarAge: coercion never fabricates an age (already guarded, pinned)", () => {
  for (const bad of [true, "60", [60], { valueOf: () => 60 }, Symbol("a"), 10n, Infinity, NaN]) {
    assert.equal(sanitizeAge(bad), null, String(typeof bad));
    assert.equal(grayFraction(bad), 0, String(typeof bad));
  }
  assert.equal(sanitizeAge(200), 65);
  assert.equal(sanitizeAge(-5), 18);
  assert.equal(grayFraction(1e9), grayFraction(65), "grey fraction caps at the max age");
  assert.equal(agedHex("#1b1b1b", 60, "junk"), agedHex("#1b1b1b", 60), "corrupt target falls back to the default grey");
  assert.equal(agedHex("#1b1b1b", "60"), "#1b1b1b", "string age does not grey");
});
