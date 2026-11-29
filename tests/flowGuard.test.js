import test from "node:test";
import assert from "node:assert/strict";
import { createFlowGuard } from "../js/data/flowGuard.js";

const live = { career: { kind: "career" }, simPaused: false };

test("an ordinary live flow keeps exactly the old unload behaviour", () => {
  const g = createFlowGuard();
  assert.equal(g.unloadAction({ flowId: "f1", ...live }), "career", "a challenge flow autosaves its career");
  assert.equal(g.unloadAction({ flowId: "f1", career: null, simPaused: true }), "progress", "a paused game saves its progress");
  assert.equal(g.unloadAction({ flowId: "f1", career: null, simPaused: false }), null, "nothing live, nothing to save");
});

test("a flow whose save was cleared on purpose is NOT written back: the finished game must not return under Continue", () => {
  const g = createFlowGuard();
  g.retire("f1"); // the finished-challenge button did archive + clearSave
  assert.equal(g.unloadAction({ flowId: "f1", ...live }), null, "state.career is still set, but the flow is over");
  assert.equal(g.unloadAction({ flowId: "f1", career: null, simPaused: true }), null, "a paused game of a quit cup is not re-saved either");
});

test("only THAT flow is retired: a new flow (new id) saves as normal", () => {
  const g = createFlowGuard();
  g.retire("f1");
  assert.equal(g.unloadAction({ flowId: "f2", ...live }), "career");
  assert.equal(g.unloadAction({ flowId: "f2", career: null, simPaused: true }), "progress");
  assert.equal(g.isRetired("f2"), false);
});

test("a rematch in the same flow (Duel loops game -> result -> rematch) saves on unload again once a game is live", () => {
  const g = createFlowGuard();
  g.retire("duel-1"); // game 1 ended, its slot was cleared
  assert.equal(g.unloadAction({ flowId: "duel-1", career: null, simPaused: true }), null, "between games: nothing to save");
  g.revive(); // game 2 starts
  assert.equal(g.unloadAction({ flowId: "duel-1", career: null, simPaused: true }), "progress", "the rematch is protected on unload again");
});

test("a flow with no id (an old save that was resumed) is never retired: it keeps the old behaviour", () => {
  const g = createFlowGuard();
  g.retire(null);
  g.retire(undefined);
  assert.equal(g.isRetired(null), false);
  assert.equal(g.isRetired(undefined), false);
  assert.equal(g.unloadAction({ flowId: null, ...live }), "career");
  g.retire("f1");
  assert.equal(g.unloadAction({ flowId: null, ...live }), "career", "a null id never matches a retired one");
});

test("a long career saves into its own root, so a retired session flow never silences it", () => {
  const g = createFlowGuard();
  g.retire("f1");
  assert.equal(g.unloadAction({ flowId: "f1", leagueCareer: { id: 1 }, career: null, simPaused: true }), "progress");
});

test("retiring replaces the previous flow: only the latest cleared flow is remembered", () => {
  const g = createFlowGuard();
  g.retire("f1");
  g.retire("f2");
  assert.equal(g.isRetired("f1"), false);
  assert.equal(g.isRetired("f2"), true);
});
