import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { installRealCards, realCards } = await import("./helpers/realGame.js");
const { overall } = await import("../js/data/players.js");
const { autoLineup } = await import("../js/myteam/lineup.js");
const { mountHomeCourt3D, warmupFive, warmupPass, warmupSnapshot, WARMUP_PASS_MS } = await import("../js/ui/myHome/homeCourt3d.js");

const STARS = ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01", "olajuha01", "garneke01"];
installRealCards(...STARS);
const peak = (bref) => realCards(bref).sort((a, b) => overall(b) - overall(a))[0];
const acct = (extra = {}) => ({ id: "acc-h", playerIds: STARS.map((b) => peak(b).id), cardMods: {}, gold: 0, ...extra });

test("warmupFive: the real starting five — saved lineup first, else the automatic one; nothing for a guest", () => {
  const a = acct();
  const auto = warmupFive(a);
  assert.equal(auto.source, "auto");
  assert.deepEqual(auto.cards.map((c) => c.id), autoLineup(a).starterIds);
  const d = autoLineup(a);
  const picked = [...d.rosterIds].reverse().slice(0, 5);
  const saved = warmupFive(acct({ myTeamLineup: { rosterIds: d.rosterIds, starterIds: picked } }));
  assert.equal(saved.source, "saved");
  assert.deepEqual(saved.cards.map((c) => c.id), picked);
  assert.deepEqual(warmupFive(null), { cards: [], source: "none" });
  assert.deepEqual(warmupFive(acct({ playerIds: [] })).cards, []);
});

test("warmupSnapshot: one side, no opponent, no score / clock / stats (nothing that reads as a game)", () => {
  const { cards } = warmupFive(acct());
  const s = warmupSnapshot(cards, "Me");
  assert.equal(s.possession, "home");
  assert.equal(s.home.onCourt.length, 5);
  assert.deepEqual(s.away.onCourt, []);
  assert.equal("score" in s, false);
  assert.equal("clock" in s, false);
  assert.ok(s.home.onCourt.every((p) => !("stats" in p)));
});

test("warmupPass: everyone gives and gets the ball, never to himself, partners change lap to lap", () => {
  const ids = ["a", "b", "c", "d", "e"];
  const passes = Array.from({ length: 20 }, (_, i) => warmupPass(ids, i));
  assert.ok(passes.every((p) => p.passerId !== p.receiverId));
  assert.deepEqual(new Set(passes.map((p) => p.passerId)), new Set(ids));
  assert.deepEqual(new Set(passes.map((p) => p.receiverId)), new Set(ids));
  assert.notEqual(passes[0].receiverId, passes[5].receiverId);
  assert.equal(warmupPass(["solo"], 0), null);
});

test("mountHomeCourt3D: renders the five, passes on a timer, dispose stops the timer and frees the view", async () => {
  const calls = [];
  const view = { render: (s) => calls.push(["render", s.home.onCourt.length]), setBallOwner: (id) => calls.push(["owner", id]), onPass: (p) => calls.push(["pass", p.passerId, p.receiverId]), dispose: () => calls.push(["dispose"]) };
  const pending = [];
  const timers = { setTimeout: (f, ms) => (pending.push({ f, ms }), pending.length), clearTimeout: (id) => (pending[id - 1].f = null) };
  const h = await mountHomeCourt3D({}, { account: acct(), create: async () => view, timers });
  assert.deepEqual(calls[0], ["render", 5]);
  assert.equal(calls[1][0], "owner");
  assert.equal(pending[0].ms, WARMUP_PASS_MS);
  pending[0].f();
  assert.equal(calls.at(-1)[0], "pass");
  h.dispose();
  assert.equal(calls.at(-1)[0], "dispose");
  assert.equal(pending.at(-1).f, null);
});

test("mountHomeCourt3D: nothing to show, a failed load, or a screen left mid-load -> null and no leak", async () => {
  let disposed = 0;
  const view = { render() {}, setBallOwner() {}, onPass() {}, dispose: () => disposed++ };
  assert.equal(await mountHomeCourt3D({}, { account: acct({ playerIds: [] }), create: async () => view }), null);
  assert.equal(await mountHomeCourt3D({}, { account: acct(), create: async () => { throw new Error("no webgl"); } }), null);
  assert.equal(await mountHomeCourt3D({}, { account: acct(), create: async () => view, alive: () => false }), null);
  assert.equal(disposed, 1);
});
