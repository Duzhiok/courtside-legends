/**
 * Coach Personality 2.0: the data. One profile per coach id, six dimensions on 0-100 where 50 is neutral (= what the engine did before profiles).
 *
 *   coreLoad          how much the best two players are leaned on (their minute targets)
 *   depth             how many men share the minutes (starters 3-5 sit more, the rotation bench plays more)
 *   fatigueTolerance  how tired a man may get before he is subbed (the auto-sub thresholds)
 *   foulCaution       high = sits a man in early foul trouble; at 50 or below only the sixth foul sits him
 *   rookieTrust       the minutes of the young and unproven (age <= 22)
 *   garbageMargin     high = clears the starters at a smaller lead (rests them early); low = plays them on
 *   tempoLean         (a seventh, derived, not in DIMENSIONS) high = slows the game late only with a big lead; low = pushes the pace in a late chase only when well behind.
 *                     The repo has no real pace data per coach, so it is INFERRED from his own special tactics' pace multipliers (tempoLeanOf): a pace-and-space coach leans fast,
 *                     a grind coach slow, a mixed one near neutral. It reads the same TACTICS table the engine does, so the two cannot disagree.
 *
 * Measured values and design values are kept apart. For a named coach `measured` is what roster.json says about his own team-season against that
 * league (scripts/measure/coach-real-rotation.mjs); `design` is `fromMeasured(measured)` plus an explicit `style` offset where the brief asks for a
 * stronger, more readable personality than the history shows (and says so in `note`). Dimensions with no data in the repo are `inferred` and say so.
 * Nothing is invented as history: an `inferred` value is a design choice, labelled.
 */

export const DIMENSIONS = Object.freeze(["coreLoad", "depth", "fatigueTolerance", "foulCaution", "rookieTrust", "garbageMargin"]);
export const NEUTRAL = Object.freeze({ coreLoad: 50, depth: 50, fatigueTolerance: 50, foulCaution: 50, rookieTrust: 50, garbageMargin: 50, tempoLean: 50, defenseAggression: 50 });

import { TACTICS } from "./coaches.js";

const clamp100 = (v) => Math.max(0, Math.min(100, Math.round(v)));

/** 0-100 (50 = neutral) from the mean pace multiplier of the coach's own special tactics: pace 1.15 (pace-and-space) = 99, 0.88 (grind) = 10; none = 50. */
export function tempoLeanOf(coach) {
  const paces = (coach?.specialTactics || []).map((id) => TACTICS[id]?.pace).filter(Number.isFinite);
  return paces.length ? clamp100(50 + 330 * (paces.reduce((a, b) => a + b, 0) / paces.length - 1)) : 50;
}

/** The measured part of a profile: how far a real team-season sat from its league. 2.5 more minutes for the first star = +35 on the dial. */
export function fromMeasured(m) {
  return {
    coreLoad: clamp100(50 + 14 * (m.top1Mpg - m.leagueTop1Mpg)),
    depth: clamp100(50 + 12 * (m.deepMen - m.leagueDeepMen)),
  };
}

const named = (id, measured, { style = {}, inferred, note }) => ({ id, source: "roster.json", measured, style, inferred, note });
const template = (id, kind, inferred) => ({ id, source: "template", template: kind, inferred });

const m = (season, team, top1Mpg, leagueTop1Mpg, deepMen, leagueDeepMen) => ({ season, team, top1Mpg, leagueTop1Mpg, deepMen, leagueDeepMen });

/** Raw entries: what was measured or inferred, and what was chosen. */
export const COACH_STYLE_SOURCES = Object.freeze([
  named("thibs-2011-chi", m(2011, "CHI", 39.1, 36.6, 9, 9.8), { style: { depth: -10 }, inferred: { defenseAggression: 75, fatigueTolerance: 85, foulCaution: 40, rookieTrust: 25, garbageMargin: 30 }, note: "Short rotation, the star plays on; measured +2.5 min for the first star. Depth lowered by style (a short-rotation reputation); the rest is inferred." }),
  named("pop-2003-sas", m(2003, "SAS", 39.3, 39.0, 9, 9.4), { style: { depth: 20 }, inferred: { fatigueTolerance: 35, foulCaution: 65, rookieTrust: 55, garbageMargin: 70 }, note: "Team rotation, rested stars. The data shows only about 0.4 men fewer than the league; depth is raised by style for the reputation." }),
  named("dantonio-2018-hou", m(2018, "HOU", 35.4, 33.9, 9, 10.0), { style: { depth: -10 }, inferred: { defenseAggression: 40, fatigueTolerance: 65, foulCaution: 45, rookieTrust: 40, garbageMargin: 45 }, note: "Star-led short rotation; 50% of his shots were threes (league 34%), which is a later slice (shot mix), not a dial here." }),
  named("kerr-2016-gsw", m(2016, "GSW", 34.7, 34.8, 9, 9.8), { style: { depth: 15 }, inferred: { fatigueTolerance: 45, foulCaution: 55, rookieTrust: 60, garbageMargin: 60 }, note: "Flexible lineups; stars not leaned on (measured -0.1). Depth raised by style." }),
  named("phil-1996-chi", m(1996, "CHI", 37.7, 38.1, 8, 8.9), { inferred: { fatigueTolerance: 55, foulCaution: 50, rookieTrust: 35, garbageMargin: 50 }, note: "System execution; measured near the league." }),
  named("phil-2000-lal", m(2000, "LAL", 40.0, 37.9, 9, 9.3), { inferred: { fatigueTolerance: 55, foulCaution: 50, rookieTrust: 35, garbageMargin: 50 }, note: "Two stars carried; measured +2.1 min for the first." }),
  named("doc-2008-bos", m(2008, "BOS", 35.9, 37.5, 8, 9.1), { inferred: { defenseAggression: 65, fatigueTolerance: 45, foulCaution: 50, rookieTrust: 35, garbageMargin: 55 }, note: "Big three shared; measured -1.6 min for the first star." }),
  named("spo-2020-mia", m(2020, "MIA", 33.8, 34.0, 9, 10.1), { inferred: { fatigueTolerance: 55, foulCaution: 55, rookieTrust: 60, garbageMargin: 55 }, note: "Culture and development; measured near the league." }),
  named("nurse-2019-tor", m(2019, "TOR", 34.0, 33.8, 8, 10.3), { inferred: { fatigueTolerance: 50, foulCaution: 50, rookieTrust: 50, garbageMargin: 50 }, note: "Flexible schemes; measured near the league on the first star, short on depth." }),
  named("malone-2023-den", m(2023, "DEN", 33.7, 34.9, 9, 10.4), { inferred: { fatigueTolerance: 50, foulCaution: 50, rookieTrust: 40, garbageMargin: 50 }, note: "Hub offense around one star, who was not leaned on harder than the league (measured -1.2)." }),
  named("bud-2021-mil", m(2021, "MIL", 33.4, 34.4, 8, 10.8), { inferred: { defenseAggression: 35, fatigueTolerance: 50, foulCaution: 50, rookieTrust: 40, garbageMargin: 50 }, note: "Simple and efficient; a tight rotation measured." }),
  // The nine generic coaches keep their ability and autonomy; these are personalities for them, inferred from their style line.
  template("rookie-hc-2024", "developer", { coreLoad: 35, depth: 65, fatigueTolerance: 45, foulCaution: 45, rookieTrust: 85, garbageMargin: 60 }),
  template("gleague-hc-2019", "developer", { coreLoad: 30, depth: 70, fatigueTolerance: 40, foulCaution: 50, rookieTrust: 90, garbageMargin: 65 }),
  template("college-hc-2015", "disciplinarian", { defenseAggression: 60, coreLoad: 60, depth: 40, fatigueTolerance: 60, foulCaution: 55, rookieTrust: 35, garbageMargin: 40 }),
  template("asst-promoted-2021", "steward", { coreLoad: 50, depth: 55, fatigueTolerance: 50, foulCaution: 55, rookieTrust: 55, garbageMargin: 50 }),
  template("euro-hc-2017", "ball-movement", { coreLoad: 35, depth: 70, fatigueTolerance: 40, foulCaution: 50, rookieTrust: 50, garbageMargin: 60 }),
  template("scout-hc-2012", "talent-eye", { coreLoad: 45, depth: 55, fatigueTolerance: 50, foulCaution: 45, rookieTrust: 75, garbageMargin: 55 }),
  template("video-hc-2018", "analyst", { coreLoad: 40, depth: 60, fatigueTolerance: 35, foulCaution: 65, rookieTrust: 50, garbageMargin: 60 }),
  template("player-coach-2006", "veteran", { coreLoad: 65, depth: 40, fatigueTolerance: 60, foulCaution: 45, rookieTrust: 30, garbageMargin: 40 }),
  template("overseas-hc-2020", "physical", { defenseAggression: 70, coreLoad: 55, depth: 35, fatigueTolerance: 70, foulCaution: 35, rookieTrust: 40, garbageMargin: 35 }),
]);

/** The six design values of one source entry. */
export function designOf(entry) {
  const measured = entry.measured ? fromMeasured(entry.measured) : {};
  const out = { ...NEUTRAL };
  for (const d of DIMENSIONS) {
    const base = measured[d] ?? entry.inferred?.[d];
    out[d] = clamp100((base ?? NEUTRAL[d]) + (entry.style?.[d] || 0));
  }
  out.defenseAggression = clamp100(entry.inferred?.defenseAggression ?? NEUTRAL.defenseAggression); // inferred (a design choice from his style line), never measured: the repo has no defence-scheme data per coach
  return out;
}

/**
 * Reborn's four seeded coach archetypes (reborn/agency.js) are the coaches of every club with no real coach on record (170 of 174 team-seasons sampled),
 * so they carry a personality too: the same six dials, all `inferred`, one per archetype.
 */
export const ARCHETYPE_STYLES = Object.freeze({
  disciplinarian: { defenseAggression: 60, coreLoad: 60, depth: 40, fatigueTolerance: 60, foulCaution: 55, rookieTrust: 30, garbageMargin: 40 },
  open: { defenseAggression: 40, coreLoad: 40, depth: 65, fatigueTolerance: 45, foulCaution: 45, rookieTrust: 70, garbageMargin: 60 },
  tactician: { coreLoad: 50, depth: 55, fatigueTolerance: 45, foulCaution: 65, rookieTrust: 50, garbageMargin: 55 },
  stubborn: { defenseAggression: 55, coreLoad: 65, depth: 35, fatigueTolerance: 65, foulCaution: 40, rookieTrust: 35, garbageMargin: 35 },
});

/** The entries by coach id. Exported so a measurement script can register an ablated copy of a coach (some dials on, the rest neutral) under a new id; nothing in the game writes to it. */
export const STYLE_ENTRIES = new Map(COACH_STYLE_SOURCES.map((e) => [e.id, e]));
const BY_ID = STYLE_ENTRIES;

/** Provenance of one dimension: "measured" (roster.json, plus any style offset), "style" or "inferred". */
export function provenance(id, dimension) {
  const e = BY_ID.get(id);
  if (!e) return null;
  if (e.measured && (dimension === "coreLoad" || dimension === "depth")) return e.style?.[dimension] ? "measured+style" : "measured";
  return "inferred";
}

/**
 * The profile of a coach (by id), or null for a coach without one: null means "neutral" everywhere, exactly the engine's old behaviour.
 * An all-neutral profile is returned as null too, so the engine's fast path is one check.
 */
export function coachStyleFor(coach) {
  const entry = coach?.id ? BY_ID.get(coach.id) : null;
  const base = entry ? designOf(entry) : ARCHETYPE_STYLES[coach?.archetype];
  if (!base) return null;
  const design = { ...base, tempoLean: entry?.tempoLean ?? tempoLeanOf(coach) }; // `entry.tempoLean` pins it (measurement ablations); no shipped entry sets it
  return [...DIMENSIONS, "tempoLean", "defenseAggression"].every((d) => design[d] === NEUTRAL[d]) ? null : design;
}
