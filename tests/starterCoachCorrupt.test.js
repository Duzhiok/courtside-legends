import test from "node:test";
import assert from "node:assert/strict";
import { COACHES, isStarterCoach } from "../js/data/coaches.js";
import { ensureStarterCoach } from "../js/coaching/starterCoach.js";

// B290: corrupted coach ownership used to block the starter-coach grant forever.
// hasAnyCoach only checked truthiness/length, so coachIds: "kerr-2016-gsw" (string),
// [null], ["no-such-coach"], or an unknown coachId all counted as "has a coach"
// while resolveCoach(coachId) returned null — the team-intelligence panel stayed
// blank and no starter coach was ever granted. Only a coach id that resolves to a
// real coach card counts as owning one; existing entries are preserved, not deleted.

const known = (id) => COACHES.some((c) => c.id === id);

test("corrupted coachIds entries do not block the starter grant", () => {
  for (const coachIds of [[null], [123], ["no-such-coach"], { length: 2 }]) {
    const a = { id: "acct-corrupt", coachIds, coachId: null };
    const { granted } = ensureStarterCoach(a);
    assert.ok(granted && known(granted) && isStarterCoach(COACHES.find((c) => c.id === granted)), JSON.stringify(coachIds));
    assert.equal(a.coachId, granted);
    assert.ok(Array.isArray(a.coachIds) && a.coachIds.includes(granted));
  }
});

test("existing entries are preserved when the starter coach is granted", () => {
  const a = { id: "acct-corrupt", coachIds: ["no-such-coach", null], coachId: null };
  const { granted } = ensureStarterCoach(a);
  assert.ok(granted && known(granted));
  assert.ok(a.coachIds.includes("no-such-coach") && a.coachIds.includes(null), "no silent deletion of stored entries");
  assert.equal(a.coachIds.at(-1), granted);
  const b = { id: "acct-corrupt", coachIds: "kerr-2016-gsw", coachId: null };
  const r = ensureStarterCoach(b);
  assert.ok(r.granted && known(r.granted));
  assert.ok(Array.isArray(b.coachIds) && b.coachIds.includes("kerr-2016-gsw"), "string-typed ownership is kept, not dropped");
  assert.equal(b.coachId, r.granted);
});

test("an unknown coachId alone does not block the starter grant", () => {
  const a = { id: "acct-corrupt", coachIds: [], coachId: "no-such-coach" };
  const { granted } = ensureStarterCoach(a);
  assert.ok(granted && known(granted));
  assert.equal(a.coachId, granted);
  assert.deepEqual(a.coachIds, [granted]);
});

test("a resolvable coach still blocks the grant and is left untouched", () => {
  const owner = { id: "x", coachIds: ["kerr-2016-gsw"], coachId: "kerr-2016-gsw" };
  assert.equal(ensureStarterCoach(owner).granted, null);
  assert.deepEqual(owner, { id: "x", coachIds: ["kerr-2016-gsw"], coachId: "kerr-2016-gsw" });
  const listedOnly = { id: "x", coachIds: ["no-such-coach", "kerr-2016-gsw"], coachId: null };
  assert.equal(ensureStarterCoach(listedOnly).granted, null);
  const activeOnly = { id: "x", coachIds: [], coachId: "kerr-2016-gsw" };
  assert.equal(ensureStarterCoach(activeOnly).granted, null);
  assert.deepEqual(activeOnly.coachIds, []);
});

test("non-object accounts are ignored instead of throwing", () => {
  assert.deepEqual(ensureStarterCoach("acct"), { account: "acct", granted: null });
  assert.deepEqual(ensureStarterCoach(null), { account: null, granted: null });
});

// B294 (B290 findings 1+6): owning a resolvable coach while coachId is null/unknown
// left resolveCoach(coachId) null and the panel blank forever (gacha only appends to
// coachIds). Onboarding keeps its pick in memory (state.onboard.coachId) and writes
// coachIds+coachId together at finalize, so healing coachId to an owned coach cannot
// override a pending pick. A save() failure (quota) also used to propagate through
// the panel render and crash it; the in-memory grant/heal stands and re-applies on
// next load, so it must not throw.

test("owned resolvable coach heals a null/unknown coachId without granting", () => {
  for (const coachId of [null, "no-such-coach", undefined]) {
    const a = { id: "x", coachIds: ["no-such-coach", "kerr-2016-gsw"], coachId };
    let saves = 0;
    assert.equal(ensureStarterCoach(a, () => saves++).granted, null);
    assert.equal(a.coachId, "kerr-2016-gsw", String(coachId));
    assert.deepEqual(a.coachIds, ["no-such-coach", "kerr-2016-gsw"], "ownership entries preserved");
    assert.equal(saves, 1, "heal is persisted");
  }
});

test("a valid coachId is untouched and never re-saved", () => {
  const a = { id: "x", coachIds: ["kerr-2016-gsw"], coachId: "kerr-2016-gsw" };
  let saves = 0;
  assert.equal(ensureStarterCoach(a, () => saves++).granted, null);
  assert.equal(saves, 0);
  assert.deepEqual(a, { id: "x", coachIds: ["kerr-2016-gsw"], coachId: "kerr-2016-gsw" });
});

test("a throwing save does not crash the grant or the heal", () => {
  const boom = () => { throw new Error("quota"); };
  const fresh = { id: "acct-corrupt", coachIds: [], coachId: null };
  const { granted } = ensureStarterCoach(fresh, boom);
  assert.ok(granted && known(granted));
  assert.equal(fresh.coachId, granted);
  const owner = { id: "x", coachIds: ["kerr-2016-gsw"], coachId: null };
  assert.equal(ensureStarterCoach(owner, boom).granted, null);
  assert.equal(owner.coachId, "kerr-2016-gsw");
});
