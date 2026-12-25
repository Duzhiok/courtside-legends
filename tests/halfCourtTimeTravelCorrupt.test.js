/**
 * B329: fallback code-review rotation over js/modes/halfCourt3v3.js and
 * js/modes/timeTravelCareer.js. Pure corrupt-input guards: prototype keys,
 * string-number poisoning, non-array shapes fall back to existing defaults,
 * empty, or refusal shapes; valid inputs stay byte-identical. Nothing
 * fabricates players, scores, winners, gold, or results.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { realTeam } from "./helpers/realGame.js";
import {
  buildHalfCourtTeam,
  countedFreeThrows,
  halfCourtTeamTotals,
  playLines,
} from "../js/modes/halfCourt3v3.js";
import {
  futureKnowledgeEffects,
  generateInterviewOffers,
  resolveFutureKnowledgeChoice,
} from "../js/modes/timeTravelCareer.js";

const rootWith = (story = {}) => ({
  story: {
    pendingDecision: "future-knowledge-intro",
    futureKnowledge: 3,
    frontOfficeTrust: 50,
    mediaPressure: 20,
    timelineDivergence: 5,
    flags: {},
    eventLog: [],
    ...story,
  },
});
const offersInput = (extra = {}) => ({
  year: 1996, philosophy: "analytics", seed: 1, ...extra,
});

test("anchor: valid knowledge choice, offers, and half-court helpers are unchanged", () => {
  assert.deepEqual(futureKnowledgeEffects("keep-quiet"),
    { knowledge: 0, trust: -2, mediaPressure: 0, divergence: 0 });
  const resolved = resolveFutureKnowledgeChoice(rootWith(), "share-draft-sleeper");
  assert.equal(resolved.story.futureKnowledge, 2);
  assert.equal(resolved.story.frontOfficeTrust, 58);
  assert.equal(resolved.story.mediaPressure, 20);
  assert.equal(resolved.story.timelineDivergence, 11);
  assert.equal(resolved.story.flags.futureKnowledgeIntroResolved, true);
  assert.equal(resolved.story.eventLog.length, 1);
  const board = generateInterviewOffers(offersInput({ excludeTeamIds: ["CHI"] }));
  assert.equal(board.length, 3);
  assert.ok(board.every((o) => o.teamId !== "CHI"));
  assert.deepEqual(
    countedFreeThrows([
      { meta: { ft: { shooterId: "a", made: true } } },
      { meta: { ft: { shooterId: "a", made: false } } },
      { meta: { ft: { shooterId: "a", made: true } } },
    ]),
    [{ shooterId: "a", attempts: 2, made: 1, rolled: 3 }],
  );
  assert.equal(halfCourtTeamTotals([{ pts: 5, reb: 2 }, { pts: 3 }]).pts, 8);
});

test("knowledge choices: prototype keys are unknown, never a fabricated resolution", () => {
  for (const id of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.equal(futureKnowledgeEffects(id), null, id);
    assert.throws(
      () => resolveFutureKnowledgeChoice(rootWith(), id),
      /unknown future knowledge choice/,
      id,
    );
  }
});

test("resolveFutureKnowledgeChoice: corrupt numerics/flags/eventLog fall back, never concatenate", () => {
  const resolved = resolveFutureKnowledgeChoice(rootWith({
    futureKnowledge: "3",
    frontOfficeTrust: "50",
    mediaPressure: "20",
    timelineDivergence: "5",
    flags: "ab",
    eventLog: "xy",
  }), "keep-quiet");
  assert.equal(resolved.story.futureKnowledge, 0);
  assert.equal(resolved.story.frontOfficeTrust, 0);
  assert.equal(resolved.story.mediaPressure, 0);
  assert.equal(resolved.story.timelineDivergence, 0);
  assert.deepEqual(resolved.story.flags, { futureKnowledgeIntroResolved: true });
  assert.equal(resolved.story.eventLog.length, 1);
  assert.equal(resolved.story.eventLog[0].type, "future-knowledge-intro");
  // NaN/Infinity knowledge reads as the existing missing default (0), so a
  // knowledge-spending choice is refused instead of poisoning the save.
  assert.throws(
    () => resolveFutureKnowledgeChoice(rootWith({ futureKnowledge: NaN }), "share-draft-sleeper"),
    /insufficient future knowledge/,
  );
  const quiet = resolveFutureKnowledgeChoice(
    rootWith({ futureKnowledge: Infinity, frontOfficeTrust: NaN, mediaPressure: Infinity }),
    "keep-quiet",
  );
  assert.equal(quiet.story.futureKnowledge, 0);
  assert.equal(quiet.story.frontOfficeTrust, 0);
  assert.equal(quiet.story.mediaPressure, 0);
});

test("generateInterviewOffers: corrupt excludeTeamIds excludes nothing and never throws", () => {
  const plain = generateInterviewOffers(offersInput());
  for (const bad of ["CHI", 42, { CHI: true }, true]) {
    assert.deepEqual(generateInterviewOffers(offersInput({ excludeTeamIds: bad })), plain);
  }
  // A Set is still honored exactly as before.
  const viaSet = generateInterviewOffers(offersInput({ excludeTeamIds: new Set(["CHI"]) }));
  assert.ok(viaSet.every((o) => o.teamId !== "CHI"));
});

test("countedFreeThrows: non-array events and non-object ft fabricate no trips", () => {
  for (const bad of [null, undefined, "ab", 42, {}]) {
    assert.deepEqual(countedFreeThrows(bad), []);
  }
  assert.deepEqual(countedFreeThrows([
    { meta: { ft: "x" } },
    { meta: { ft: 1 } },
    null,
    { meta: null },
  ]), []);
});

test("playLines: non-array events, non-function nameOf, corrupt sub-meta", () => {
  for (const bad of [null, undefined, "ab", 42]) {
    assert.deepEqual(playLines(bad, () => "A", "en"), []);
  }
  const lines = playLines(
    [{ meta: { shot: { pts: 3, made: true, shooterId: "a" } } }],
    null,
    "en",
  );
  assert.equal(lines.length, 1);
  assert.match(lines[0].text, /^\? hits from beyond the arc/);
  assert.deepEqual(playLines([
    { meta: { shot: "x" } },
    { meta: { block: 1 } },
    { meta: { turnover: "x" } },
    { meta: { reb: true } },
    { meta: { foul: "x" } },
  ], () => "A", "en"), []);
});

test("halfCourtTeamTotals: corrupt lines/values read as zero, never concatenate", () => {
  const zero = halfCourtTeamTotals([]);
  for (const bad of [null, undefined, "ab", 42]) {
    assert.deepEqual(halfCourtTeamTotals(bad), zero);
  }
  const totals = halfCourtTeamTotals([
    null,
    "x",
    { pts: "5", reb: Infinity, ast: 2, tov: NaN },
    { pts: 4 },
  ]);
  assert.equal(totals.pts, 4);
  assert.equal(totals.reb, 0);
  assert.equal(totals.ast, 2);
  assert.equal(totals.tov, 0);
});

test("buildHalfCourtTeam: prototype side reads as the home offset, not an inherited value", () => {
  const cards = realTeam("GSW", 2016).players.slice(0, 3);
  const home = buildHalfCourtTeam("A", cards, { side: "home" });
  for (const side of ["constructor", "__proto__", "toString"]) {
    const team = buildHalfCourtTeam("A", cards, { side });
    assert.deepEqual(team.players.map((p) => p.id), home.players.map((p) => p.id), side);
  }
});
