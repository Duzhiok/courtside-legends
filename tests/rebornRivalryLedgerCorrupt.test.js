// B369: B368-recorded residual — rivalry ledger bare reads. Corrupt ledger/report
// entries must not crash eligibility/meeting recording or fabricate meetings,
// rivals, wins or candidates; valid paths stay byte-identical.
import test from "node:test";
import assert from "node:assert/strict";
import {
  challengeCandidates,
  challengeRival,
  duelGoalFor,
  headToHead,
  mirrorRivalriesToAccount,
  recordRivalryMeetings,
  rivalryLedger,
  rivalryTimelineEvent,
  seasonHeadToHead,
  settleDuel,
  takeoverWindowFor,
} from "../js/reborn/rivalry.js";

const KOBE = { bref: "bryanko01", name: "科比", nameEn: "Kobe Bryant", pos: "SG", ovr: 74, team: "LAL", min: 28, pts: 14, gs: 8 };
const report = (over = {}) => ({
  gameId: "g1", year: 1997, game: 1, won: false, margin: 12, gameScore: 6,
  you: { pos: "SG", ovr: 70 }, opponents: [{ ...KOBE }], takeover: null,
  line: { min: 24, pts: 10 }, ...over,
});
const empty = () => rivalryLedger(null);

test("anchor: valid meeting still heats the watch exactly as before", () => {
  const out = recordRivalryMeetings(empty(), report({ margin: 3, gameScore: 14, won: true, opponents: [{ ...KOBE, gs: 15, pts: 22 }] }));
  assert.equal(out.formed.length, 0);
  assert.equal(out.ledger.watch.bryanko01.meetings, 1);
  assert.equal(out.ledger.watch.bryanko01.heat, 3);
});

test("recordRivalryMeetings: null opponent/rival/game entries and corrupt ledger shape do not throw or fabricate", () => {
  const ledger = { version: 1, watch: null, rivals: [null, "x", { bref: "bryanko01", games: [null, { gameId: "g0", won: true }] }, { bref: "other01" }] };
  const out = recordRivalryMeetings(ledger, report({ opponents: [null, "x", { ...KOBE }] }));
  assert.equal(out.met.length, 1, "the real rival meeting is still recorded");
  assert.equal(out.met[0].meeting.won, false);
  assert.doesNotThrow(() => recordRivalryMeetings({ rivals: "nope", watch: [] }, report()));
  assert.doesNotThrow(() => recordRivalryMeetings(null, report({ opponents: "nope" })));
  assert.doesNotThrow(() => recordRivalryMeetings(empty(), report({ opponents: [null] })));
});

test("recordRivalryMeetings: string numbers fabricate no meeting, heat, duel or rival", () => {
  // min="28" is not real minutes: no meeting for an existing rival, no watch heat.
  const ledger = { version: 1, watch: {}, rivals: [{ bref: "bryanko01", games: [] }] };
  const out = recordRivalryMeetings(ledger, report({ opponents: [{ ...KOBE, min: "28" }] }));
  assert.equal(out.met.length, 0);
  // Corrupt watch counters: meetings="2" must not concat to "21" and form a rival.
  const watched = { version: 1, watch: { bryanko01: { meetings: "2", heat: "9", lastGameId: "g0" } }, rivals: [] };
  const out2 = recordRivalryMeetings(watched, report({ margin: "3", gameScore: "14", opponents: [{ ...KOBE, gs: "15" }] }));
  assert.equal(out2.formed.length, 0, "string margin/gameScore/gs invent no close duel");
  assert.equal(out2.ledger.watch.bryanko01.meetings, 1);
  assert.equal(out2.ledger.watch.bryanko01.heat, 1);
  // line.min string: you did not really play.
  const out3 = recordRivalryMeetings(empty(), report({ line: { min: "24", pts: 10 } }));
  assert.deepEqual(out3.ledger.watch, {});
});

test("meetingRecord coercion: won/margin/pts/gs/year only from real values", () => {
  const ledger = { version: 1, watch: {}, rivals: [{ bref: "bryanko01", games: [] }] };
  const out = recordRivalryMeetings(ledger, report({
    won: "false", margin: "3", year: "1997", game: "1",
    line: { min: 24, pts: "10" }, opponents: [{ ...KOBE, pts: "14", gs: Infinity }],
  }));
  const m = out.met[0].meeting;
  assert.equal(m.won, false, '"false" is not a win');
  assert.equal(m.margin, null);
  assert.equal(m.year, null);
  assert.equal(m.game, null);
  assert.deepEqual(m.you, { pts: 0, gs: 6 });
  assert.deepEqual(m.rival, { pts: 0, gs: 0 });
});

test("challengeRival/challengeCandidates: null entries, string minutes/gs, corrupt ledger", () => {
  assert.equal(challengeRival(empty(), report({ opponents: [null, { ...KOBE, min: "28" }] }), "bryanko01").reason, "not-faced");
  assert.equal(challengeRival({ rivals: [null], watch: null }, report(), "bryanko01").rival?.bref, "bryanko01");
  assert.equal(challengeRival(empty(), report(), 42).reason, "not-faced");
  assert.deepEqual(challengeCandidates(null, report({ opponents: [null, { ...KOBE, min: "28" }] })), []);
  const cands = challengeCandidates({ rivals: [null] }, report({ opponents: [null, { ...KOBE, gs: "99" }, { ...KOBE, bref: "other01", gs: 5 }] }), "1");
  assert.deepEqual(cands.map((c) => c.bref), ["other01", "bryanko01"], "string gs sorts as 0, corrupt limit falls back");
});

test("ledger readers: headToHead/seasonHeadToHead/takeover/mirror/timeline survive corrupt entries", () => {
  const rival = { bref: "bryanko01", name: "科比", games: [null, { year: 1997, won: "false" }, { year: 1997, won: true }] };
  assert.deepEqual(headToHead(rival), { meetings: 2, wins: 1, losses: 1 });
  assert.deepEqual(seasonHeadToHead(rival, 1997), { meetings: 2, wins: 1, losses: 1 });
  assert.doesNotThrow(() => takeoverWindowFor({ rivals: [null] }, [null, { bref: "bryanko01" }]));
  assert.doesNotThrow(() => takeoverWindowFor(null, null));
  assert.doesNotThrow(() => rivalryTimelineEvent({ bref: "x01" }));
  const account = {};
  assert.doesNotThrow(() => mirrorRivalriesToAccount(account, { seed: 1, rivalries: { watch: {}, rivals: [null, { bref: "x01", games: "nope" }] } }));
});

test("duel helpers: null goal opts and string numbers fabricate no win", () => {
  assert.equal(duelGoalFor(null).kind, "expectation");
  assert.equal(settleDuel({ kind: "pts", build: "scorer" }, { you: { pts: "30" }, rival: { pts: 20 } }).won, false);
  assert.equal(settleDuel(null, null).won, false);
});
