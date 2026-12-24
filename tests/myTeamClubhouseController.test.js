// My Team Clubhouse controller: the card pool is built after the home screen is clickable (perf-r3), so a clubhouse drawn
// early must draw itself again when the pool lands. Real browser, cold start: tapping My Team inside that 3-5 s window
// showed five empty slots and no "Start season" button, and it never healed until the player switched tabs and back.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { installRealCards, realCards } = await import("./helpers/realGame.js");
const { overall } = await import("../js/data/players.js");
const { createMyTeamClubhouse } = await import("../js/ui/myTeamClubhouseScreen.js");

const STARS = ["curryst01", "jordami01", "jamesle01", "duncati01", "onealsh01", "bryanko01", "johnsma02", "birdla01", "olajuha01", "garneke01"];
const peak = (bref) => realCards(bref).sort((a, b) => overall(b) - overall(a))[0];
// Ids come straight from the data rows, so the account owns cards that are NOT in PLAYERS yet -- exactly the cold-start state.
const account = { id: "acc-pool", playerIds: STARS.map((b) => peak(b).id), cardMods: {}, gold: 5 };
const stubEl = () => ({ writes: 0, html: "", set innerHTML(v) { this.html = v; this.writes += 1; }, get innerHTML() { return this.html; }, addEventListener() {} });
const build = (el, whenPoolReady) => createMyTeamClubhouse({ el, getLang: () => "en", getAccount: () => account, saveLineup: () => ({ ok: true }), whenPoolReady });

test("a clubhouse drawn before the card pool exists draws itself again, exactly once, when the pool lands", async () => {
  let landed = false;
  let land;
  const pool = new Promise((resolve) => { land = resolve; });
  const el = stubEl();
  const clubhouse = build(el, () => (landed ? null : pool));

  clubhouse.open(); // the home tab is tapped inside the window...
  clubhouse.refresh(); // ...and again (language flip, account bar refresh)
  assert.equal(el.writes, 2);
  assert.doesNotMatch(el.html, /Stephen Curry/, "fixture: before the pool lands no card can be resolved");

  installRealCards(...STARS);
  landed = true;
  land();
  await pool;
  await Promise.resolve(); // let the redraw's .then run
  assert.equal(el.writes, 3, "one redraw, not two: the early paints must not each queue their own waiter");
  assert.match(el.html, /Stephen Curry/, "the redraw shows the real cards");

  clubhouse.refresh();
  assert.equal(el.writes, 4, "with the pool built a repaint waits for nothing and queues nothing");
  await Promise.resolve();
  assert.equal(el.writes, 4);
});

test("with the pool already built (every Node test: the real default wiring) a clubhouse paints once and never waits", async () => {
  installRealCards(...STARS);
  const el = stubEl();
  const clubhouse = build(el); // no injected readiness: the real isPlayersReady()/playersReady() decide
  clubhouse.open();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(el.writes, 1, "a single paint: nothing was queued");
  assert.match(el.html, /Stephen Curry/);
});
