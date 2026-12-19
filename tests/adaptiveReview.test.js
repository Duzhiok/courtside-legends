// Coach Personality 3.0 AC9 (B240): suggestions / postgame review from
// recorded facts only. The builder is pure and deterministic, every line
// carries the recorded fact it came from, thin/empty games say so plainly,
// manual and two-human boundaries are stated truthfully, and no line makes
// a causal claim about the result.
import test from "node:test";
import assert from "node:assert/strict";
import { adaptiveReviewFactsOf, buildAdaptiveReview } from "../js/engine/adaptiveReview.js";
import { GameSim } from "../js/engine/sim.js";
import { realTeam } from "./helpers/realGame.js";

const lcg = (seed) => { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
const play = (seed, managed = false) => {
  const sim = new GameSim({ home: realTeam("SEA", 2008), away: realTeam("BOS", 2008), youSide: "home", rng: lcg(seed), injuries: false });
  if (managed) { sim.autoOffense = true; sim.autoDefense = true; sim.autoRotation = true; }
  sim.runFast();
  return sim;
};

const tally = (over = {}) => ({
  poss: 100, adaptivePoss: 0, crossMatchPoss: 0, crossTargetPicks: 0, crossHonoured: 0,
  crossMatchChanges: 0, planTacticChanges: 0, planTacticSuppressed: 0,
  coveragePoss: {}, coverageChanges: 0, targetedSubs: 0, targetedSubKinds: {}, doubles: 0, ...over,
});
const facts = (over = {}) => ({
  side: "home", score: { mine: 101, theirs: 98 },
  control: { usage: true, defense: true, tactics: true, coverage: true, rotation: true },
  oppControl: { usage: true, defense: true, tactics: true, coverage: true, rotation: true },
  mine: tally(), theirs: tally(),
  state: { heldChannels: [], usageShifted: 0, coverageHeld: null, style: null },
  oppState: { heldChannels: [], usageShifted: 0, coverageHeld: null, style: null },
  topPts: { mine: 24, theirs: 22 }, coach: null, oppCoach: null, ...over,
});
const richFacts = () => facts({
  mine: tally({
    adaptivePoss: 96, crossMatchPoss: 38, crossTargetPicks: 14, crossHonoured: 14, crossMatchChanges: 3,
    planTacticChanges: 2, planTacticSuppressed: 1, coveragePoss: { blitz: 9, drop: 12 }, coverageChanges: 2,
    targetedSubs: 2, targetedSubKinds: { defense: 1, shooting: 1 },
  }),
  theirs: tally({
    poss: 98, adaptivePoss: 90, crossMatchPoss: 30, planTacticChanges: 1,
    coveragePoss: { blitz: 14, drop: 20 }, targetedSubs: 2, targetedSubKinds: { defense: 2 },
  }),
  state: { heldChannels: ["perimeter"], usageShifted: 3, coverageHeld: "drop", style: null },
  oppState: { heldChannels: [], usageShifted: 0, coverageHeld: null, style: { speed: "fast", magnitude: "big", cross: "eager", stickiness: "restless" } },
  topPts: { mine: 28, theirs: 31 },
});

const CAUSAL = /because|led to|thanks to|won the game|lost the game|decided the game|赢下|输掉|导致|因为|多亏|决定了胜负/;
const allText = (r) => [...r.lines, ...r.suggestions].map((l) => l.text).join("\n");

test("AC9 builder: every line is traceable to a recorded fact, in both languages", () => {
  for (const lang of ["zh", "en"]) {
    const r = buildAdaptiveReview(richFacts(), lang);
    assert.equal(r.thin, false);
    const kinds = r.lines.map((l) => l.kind);
    for (const k of ["boundary", "usage", "crossMatch", "coverage", "tactics", "rotation", "opponent", "production"]) {
      assert.ok(kinds.includes(k), `${lang} missing ${k}: ${kinds}`);
    }
    for (const entry of [...r.lines, ...r.suggestions]) {
      assert.ok(entry.fact && typeof entry.fact === "object", `${entry.kind} carries its fact`);
      assert.ok(entry.text.length > 0 && !/undefined|NaN|\[object/.test(entry.text), entry.text);
    }
    // The recorded numbers appear in the text they justify.
    const cross = r.lines.find((l) => l.kind === "crossMatch");
    assert.equal(cross.fact.crossMatchPoss, 38);
    assert.ok(cross.text.includes("38/98"), cross.text);
    const usage = r.lines.find((l) => l.kind === "usage");
    assert.ok(usage.text.includes("96/100"), usage.text);
    // Suggestions gated on the opponent's recorded counts.
    const sugg = r.suggestions.map((s) => s.kind);
    assert.ok(sugg.includes("vsCrossMatch") && sugg.includes("vsBlitz") && sugg.includes("vsDrop") && sugg.includes("vsTargetedSub"), sugg.join());
  }
});

test("AC9 builder: no causal win/loss wording, and English carries no Chinese", () => {
  for (const fixture of [richFacts(), facts(), facts({ mine: tally({ poss: 12 }), theirs: tally({ poss: 11 }) })]) {
    for (const lang of ["zh", "en"]) {
      const text = allText(buildAdaptiveReview(fixture, lang));
      assert.ok(!CAUSAL.test(text), `${lang}: ${text}`);
      if (lang === "en") assert.ok(!/[㐀-鿿]/.test(text), text);
    }
  }
});

test("AC9 builder: empty and thin games say so plainly instead of inventing a narrative", () => {
  const empty = buildAdaptiveReview(facts(), "en");
  assert.equal(empty.thin, true);
  assert.equal(empty.recorded, 0);
  assert.ok(empty.lines.some((l) => l.kind === "thin" && /No auto-adjustment was recorded/.test(l.text)));
  assert.equal(empty.suggestions.length, 0, "no recorded fact, no suggestion");
  assert.ok(!empty.lines.some((l) => ["usage", "crossMatch", "coverage", "rotation"].includes(l.kind)));

  const thin = buildAdaptiveReview(facts({ mine: tally({ poss: 12, crossMatchPoss: 3 }), theirs: tally({ poss: 11 }) }), "zh");
  assert.equal(thin.thin, true);
  assert.ok(thin.lines.some((l) => l.kind === "thin" && l.text.includes("12")));
  assert.equal(buildAdaptiveReview(null, "zh"), null);
  assert.equal(buildAdaptiveReview({}, "en"), null);
});

test("AC9 builder: manual and two-human boundaries are stated truthfully", () => {
  const manual = buildAdaptiveReview(facts({
    control: { usage: false, defense: false, tactics: false, coverage: false, rotation: false },
    theirs: tally({ adaptivePoss: 90, crossMatchPoss: 26, targetedSubs: 2 }),
  }), "en");
  assert.ok(/coached manually/.test(manual.lines[0].text) && /never auto-adjusted/.test(manual.lines[0].text), manual.lines[0].text);
  assert.ok(manual.lines.some((l) => l.kind === "opponent"), "the CPU coach's adjustments are the content");
  assert.ok(!manual.lines.some((l) => l.kind === "usage"), "a manual side gets no usage line");

  const online = buildAdaptiveReview(facts({
    control: { usage: false, defense: false, tactics: false, coverage: false, rotation: false },
    oppControl: { usage: false, defense: false, tactics: false, coverage: false, rotation: false },
  }), "zh");
  assert.ok(/两边都没有启用自动调整/.test(online.lines[0].text), online.lines[0].text);
  assert.equal(online.suggestions.length, 0);
});

test("AC9 builder: deterministic and does not mutate its facts", () => {
  const f = richFacts();
  const before = JSON.stringify(f);
  const a = buildAdaptiveReview(f, "zh");
  const b = buildAdaptiveReview(f, "zh");
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(f), before);
});

test("AC9 facts: a finished real game records both sides; reading them draws no dice", () => {
  const sim = play(7);
  const f = adaptiveReviewFactsOf(sim, "home");
  assert.ok(f.mine.poss > 60 && f.theirs.poss > 60);
  assert.equal(f.mine.poss, sim.tally.home.poss);
  assert.equal(f.control.usage, false, "manual designated side");
  assert.equal(f.oppControl.usage, true, "CPU coach may adapt");
  assert.ok(f.topPts.theirs > 0);
  const r = buildAdaptiveReview(f, "en");
  assert.ok(r.lines.some((l) => l.kind === "boundary" && /manually/.test(l.text)));
  assert.ok(!/[㐀-鿿]/.test(allText(r)), allText(r));
  // Detached copy: later tally changes do not rewrite a kept snapshot.
  sim.tally.home.poss += 50;
  assert.notEqual(f.mine.poss, sim.tally.home.poss);
  // Same seed, same score whether or not the review was read.
  const a = play(11), b = play(11);
  buildAdaptiveReview(adaptiveReviewFactsOf(b, "away"), "zh");
  assert.equal(JSON.stringify(a.score), JSON.stringify(b.score));
});

test("AC9 facts: a managed side reports its own channels; partial/absent tally speaks for nobody", () => {
  const sim = play(7, true);
  const f = adaptiveReviewFactsOf(sim, "home");
  assert.deepEqual(f.control, { usage: true, defense: true, tactics: true, coverage: true, rotation: true });
  const r = buildAdaptiveReview(f, "zh");
  assert.ok(r.lines.some((l) => l.kind === "usage"), r.lines.map((l) => l.kind).join());
  assert.equal(adaptiveReviewFactsOf(null, "home"), null);
  assert.equal(adaptiveReviewFactsOf({}, "home"), null);
  assert.equal(adaptiveReviewFactsOf({ tally: { home: { poss: 90 }, away: { poss: 88 } }, tallyPartial: true }, "home"), null);
  assert.equal(adaptiveReviewFactsOf({ tally: { home: { poss: 0 }, away: { poss: 0 } } }, "home"), null);
});
