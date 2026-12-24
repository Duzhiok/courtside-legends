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
