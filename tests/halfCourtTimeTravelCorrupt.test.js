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

// B331: the trivially-safe subset of B329's recorded-unrepaired leftovers.

import {
  HALF_COURT_RULES,
  playHalfCourtGame,
  withHalfCourtArcBias,
} from "../js/modes/halfCourt3v3.js";
import {
  acceptInterviewOffer,
  createTimeTravelPrologue,
  generateReemploymentOffers,
  setPrologueRole,
  startNewStint,
} from "../js/modes/timeTravelCareer.js";
import { historicalSeason } from "../js/data/historicalSeasons.js";

const hcTeams = () => ({
  home: buildHalfCourtTeam("GSW", realTeam("GSW", 2016).players.slice(0, 3), { side: "home" }),
  away: buildHalfCourtTeam("CLE", realTeam("CLE", 2016).players.slice(0, 3), { side: "away" }),
});

test("B331 playHalfCourtGame: corrupt rules fall back to HALF_COURT_RULES, never loop or throw", () => {
  // maxPossessions stays small+valid so even the pre-fix game terminates.
  const r = playHalfCourtGame({
    ...hcTeams(), seed: "b331",
    rules: { ...HALF_COURT_RULES, target: NaN, winBy: "2", maxPossessions: 6 },
  });
  assert.equal(r.rules.target, HALF_COURT_RULES.target);
  assert.equal(r.rules.winBy, HALF_COURT_RULES.winBy);
  assert.equal(r.rules.maxPossessions, 6); // valid override kept exactly
  const nulled = playHalfCourtGame({ ...hcTeams(), seed: "b331", rules: null });
  assert.deepEqual(nulled.rules, { ...HALF_COURT_RULES });
  assert.ok(nulled.winner === "home" || nulled.winner === "away");
  // buildHalfCourtTeam shares the guard.
  const cards = realTeam("GSW", 2016).players.slice(0, 3);
  assert.equal(buildHalfCourtTeam("A", cards, { rules: null }).players.length, 3);
  assert.equal(buildHalfCourtTeam("A", cards, { rules: { teamSize: NaN } }).players.length, 3);
});

test("B331 withHalfCourtArcBias: null/function/string-three shapes never throw or coerce", () => {
  assert.equal(withHalfCourtArcBias(null), null);
  assert.equal(withHalfCourtArcBias("x"), "x");
  const fn = () => {};
  const copy = withHalfCourtArcBias({ three: 50, fn });
  assert.equal(copy.fn, fn);
  assert.equal(copy.threeTend, Math.round(50 * 0.55) + 50);
  // String three reads as the existing missing default (40), not "60"*0.55.
  assert.equal(withHalfCourtArcBias({ three: "60" }).threeTend, Math.round(40 * 0.55) + 50);
  assert.equal(withHalfCourtArcBias({ three: Infinity }).threeTend, Math.round(40 * 0.55) + 50);
});

test("B331 playHalfCourtGame: duplicate ids across sides get distinct match-copy ids", () => {
  const cards = realTeam("CHI", 1996).players.slice(0, 3);
  const home = buildHalfCourtTeam("A", cards, { side: "home" });
  const away = buildHalfCourtTeam("B", cards, { side: "home" }); // same ids, bypassing the away offset
  const r = playHalfCourtGame({ home, away, seed: "b331-dup" });
  const ids = [...r.box.home, ...r.box.away].map((l) => l.id);
  assert.equal(new Set(ids).size, 6);
  assert.deepEqual(r.box.home.map((l) => l.id), home.players.map((p) => p.id));
  assert.notEqual(r.box.home[0], r.box.away[0]);
});

test("B331 generateInterviewOffers: excluding down to <3 candidates is an empty board, not a throw", () => {
  const ids = historicalSeason(1996).teams.map((t) => t.id);
  assert.deepEqual(generateInterviewOffers(offersInput({ excludeTeamIds: ids })), []);
  assert.deepEqual(generateInterviewOffers(offersInput({ excludeTeamIds: ids.slice(2) })), []);
  assert.equal(generateInterviewOffers(offersInput({ excludeTeamIds: ids.slice(3) })).length, 3);
});

test("B331 acceptInterviewOffer: corrupt offers shape falls to the unknown-offer refusal", () => {
  const base = { year: 1996, philosophy: "analytics", seed: 1 };
  for (const offers of ["x", 42, {}, [null], [42], null, undefined]) {
    assert.throws(
      () => acceptInterviewOffer({ ...base, offers }, "whatever"),
      /unknown interview offer/,
      String(offers),
    );
  }
});

test("B331 acceptInterviewOffer: corrupt offer trust/pressure/interview never enter the save", () => {
  const prologue = createTimeTravelPrologue(offersInput());
  const offer = { ...prologue.offers[0], trust: "90", pressure: NaN, interview: "ab" };
  const root = acceptInterviewOffer({ ...prologue, offers: [offer] }, offer.id);
  assert.equal(root.story.frontOfficeTrust, 0);
  assert.equal(root.story.mediaPressure, 0);
  assert.ok(root.story.eventLog.every((e) => e.type !== "interview"));
  const offer2 = { ...prologue.offers[0], trust: Infinity, pressure: "80", interview: 42 };
  const root2 = acceptInterviewOffer({ ...prologue, offers: [offer2] }, offer2.id);
  assert.equal(root2.story.frontOfficeTrust, 0);
  assert.equal(root2.story.mediaPressure, 0);
  assert.ok(root2.story.eventLog.every((e) => e.type !== "interview"));
});

test("B331 generateReemploymentOffers: string/Infinity reputation cannot buy the full board", () => {
  const prologue = createTimeTravelPrologue(offersInput());
  const root = acceptInterviewOffer(prologue, prologue.offers[0].id);
  root.story.employment = { status: "fired" };
  const fallback = generateReemploymentOffers({
    ...root, coach: { ...root.coach, reputation: undefined },
  });
  for (const bad of ["90", Infinity, NaN]) {
    const board = generateReemploymentOffers({
      ...root, coach: { ...root.coach, reputation: bad },
    });
    assert.equal(board.length, fallback.length, String(bad));
  }
  // A real high reputation still buys the full board exactly as before.
  assert.equal(generateReemploymentOffers({
    ...root, coach: { ...root.coach, reputation: 90 },
  }).length, 3);
});

test("B331 startNewStint: null root/season/offer fall to refusal shapes, never property throws", () => {
  const prologue = createTimeTravelPrologue(offersInput());
  const root = acceptInterviewOffer(prologue, prologue.offers[0].id);
  const offer = prologue.offers[1];
  assert.throws(() => startNewStint(null, offer), /root with a career story is required/);
  assert.throws(
    () => startNewStint({ ...root, leagueCareer: { ...root.leagueCareer, season: null } }, offer),
    /no upcoming season year/,
  );
  assert.throws(() => startNewStint(root, null), /unknown historical team/);
  // Corrupt trust/pressure on an otherwise valid stint offer are cleaned too.
  const next = startNewStint(root, { ...offer, trust: "90", pressure: Infinity });
  assert.equal(next.story.frontOfficeTrust, 0);
  assert.equal(next.story.mediaPressure, 0);
});

test("B331 createTimeTravelPrologue: a failed creation does not consume the pending role", () => {
  setPrologueRole("COACH");
  try {
    assert.throws(
      () => createTimeTravelPrologue({ year: 1800, philosophy: "analytics", seed: 1 }),
      /not a supported historical season/,
    );
    assert.equal(createTimeTravelPrologue(offersInput()).role, "COACH");
    // Consumed by the successful creation: the next prologue is the classic default.
    assert.equal(createTimeTravelPrologue(offersInput()).role, "GM_COACH");
  } finally {
    setPrologueRole("GM_COACH");
  }
});
