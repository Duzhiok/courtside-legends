import test from "node:test";
import assert from "node:assert/strict";
import { realCards } from "./helpers/realGame.js";
import { COACHES, TACTICS } from "../js/data/coaches.js";
import { lineupFit } from "../js/engine/chemistry.js";
import { coachSystemFit, playerSystemFit } from "../js/coaching/coachSystemFit.js";
import { coachProfile, selectableSystems, defaultSystem } from "../js/coaching/coachTacticalProfile.js";

// B291: B290 recorded findings ②③④⑤ — coachSystemFit/coachProfile threw (or
// mis-scored) on non-array players/preferred/needs from corrupted saves/input:
// players.filter on a string, preferred.includes substring false-matches
// ("goatkeeper".includes("goat")), coachProfile splitting a string preferred
// into characters / throwing on a number, selectableSystems passing a string
// roster into rosterTacticUnlocks, and NaN systemAdapt yielding a NaN fit.
// Non-array input is treated as empty; valid input is byte-identical.

const pick = (b, y) => realCards(b).find((c) => c.season === y) || realCards(b).at(-1);
const FIVE = [pick("doncilu01", 2024), pick("hardati02", 2019), pick("dragigo01", 2013), pick("millspa01", 2013), pick("mutomdi01", 1998)];
const kerr = COACHES.find((c) => c.id === "kerr-2016-gsw");

test("coachSystemFit treats non-array players as an empty lineup", () => {
  for (const players of ["kerr-2016-gsw", 42, { length: 2 }, null, undefined]) {
    const r = coachSystemFit(kerr, TACTICS.balanced, players);
    assert.equal(r.score, 0, JSON.stringify(players));
    assert.deepEqual(r.parts, []);
  }
});

test("coachSystemFit treats non-array preferred/needs as empty, no substring hits", () => {
  const goat = { ...FIVE[0], archetype: "goat" };
  for (const preferred of [42, "goatkeeper", { length: 1 }]) {
    const r = coachSystemFit({ ...kerr, preferred }, { id: "balanced", needs: 42 }, [goat]);
    assert.equal(r.parts.find((p) => p.key === "preferred").detail, 0, JSON.stringify(preferred));
    assert.equal(r.parts.find((p) => p.key === "needs").detail, 0);
    assert.ok(Number.isFinite(r.score));
  }
  const r = coachSystemFit(kerr, { id: "balanced", needs: "goatkeeper" }, [goat]);
  assert.equal(r.parts.find((p) => p.key === "needs").detail, 0, "needs string must not substring-match");
});

test("coachSystemFit valid input is unchanged (score is lineupFit, parts count hits)", () => {
  const tactic = TACTICS.five_out || TACTICS.balanced;
  const r = coachSystemFit(kerr, tactic, FIVE);
  assert.equal(r.score, Math.max(0, Math.min(100, Math.round(lineupFit(FIVE, kerr, tactic)))));
  assert.equal(r.parts.find((p) => p.key === "preferred").detail,
    FIVE.filter((p) => kerr.preferred.includes(p.archetype)).length);
  assert.equal(r.parts.find((p) => p.key === "needs").detail,
    FIVE.filter((p) => (tactic.needs || []).includes(p.archetype)).length);
});

test("coachProfile treats non-array preferred as empty", () => {
  assert.deepEqual(coachProfile({ ...kerr, preferred: "goat" }).preferredArchetypes, []);
  assert.deepEqual(coachProfile({ ...kerr, preferred: 42 }).preferredArchetypes, []);
  assert.deepEqual(coachProfile(kerr).preferredArchetypes, [...kerr.preferred]);
});

test("selectableSystems/defaultSystem treat a non-array roster as empty", () => {
  for (const players of ["abc", 42, { length: 3 }]) {
    const sys = selectableSystems(kerr, players);
    assert.ok(sys.some((s) => s.id === "balanced"), JSON.stringify(players));
    assert.equal(typeof defaultSystem(kerr, players), "string");
  }
  assert.ok(selectableSystems(kerr, FIVE).some((s) => s.id === "balanced"));
});

test("playerSystemFit never returns NaN for a corrupted systemAdapt", () => {
  const p = { ...FIVE[0], intangibles: { systemAdapt: NaN } };
  assert.ok(Number.isFinite(playerSystemFit(p, kerr, TACTICS.balanced)));
  assert.ok(Number.isFinite(playerSystemFit(FIVE[0], kerr, TACTICS.balanced)));
});
