// AS7: the Takeover has a KIND. The Star Surge (reborn/surge.js) gives the ball to the hero, which is right for a scorer and wrong for Rodman, Wallace,
// Payton or Mutombo. A kind says what a hot stretch IS for him: where his meter fills from (what he really does in this game), and what the next few
// possessions are for - and every kind reuses a lever that was already measured one move at a time (AS3 press / rim, AS4 crash / box, AS5 organize), so
// nothing here is a new number in the engine. GameSim still decides everything; `sim.js` is not touched. The stretch is a driver: before each step it
// arms the requests the single moves arm (`requestFor`), after the step it clears them. Scoring is the Surge itself, unchanged.
import { BASE_BOOST, requestFor } from "./activeSkills.js";
import { offBallQuality, recommendedOffBall } from "../engine/pnrPlan.js";

export const KINDS = Object.freeze(["scoring", "playmaking", "perimeter", "rim", "glass"]);

/**
 * The kinds a player can actually get. A kind ships when its lever was MEASURED to do something (scripts/measure/takeover-kinds.mjs, 80 games, paired by seed):
 *   perimeter  steals +1.55 +/-0.30 a game, opponent points -5.7 +/-3.1            -> ships
 *   glass      team boards +1.61 +/-1.19, margin +6.6 +/-2.7                         -> ships (a rim protector who rebounds takes this one)
 *   playmaking assists -0.56 +/-0.49, opponent points +4.5 +/-2.7: running the offence for five possessions costs fatigue and gives nothing the single move did not -> NOT yet
 *   playmaking, second cut (AS7b): organize PLUS the two best off-ball men's quality (AS5e's seam, `gameplan.pnr = { quality: true, offBall }`,
 *     armed next to the organize request): 160 paired games, two independent 80-game samples, Nash PHO 2005 - assists -0.24 +/-0.39, team points
 *     -1.51 +/-1.38, opponent points -2.10 +/-1.96, margin +0.60 +/-1.83. The lever is armed and works (the probe shows the plan on the floor
 *     for all five possessions, Johnson and Richardson spotting), but the game does not get better for it: the two samples disagree on the
 *     sign of the assists (+0.42, then -0.90) and team scoring is negative in both. The arming stays in the code, measurable and QA-drivable
 *     like rim's, but the kind stays unshipped -> NOT yet
 *   playmaking, third cut (AS7c, ships): the organize now COUNTS for how good it is (AS5d, engine/organizePlan.js) and the stretch weights it, like the other kinds'
 *     levers are multiplied. A whole game cannot show it - five possessions of at most +0.05 a make is a quarter of a point against a game's 12-point noise (two 80-game samples:
 *     assists +0.00 / +0.50 +/-0.5) - so it is measured PER POSSESSION (scripts/measure/organize-quality.mjs OZ_MULT, ~9,600 possessions a group, counted - not counted):
 *     poor / average / good passers x1 +0.001 / +0.028 / +0.085, x2 -0.009 / +0.055 / +0.149, x3 -0.027 / +0.082 / +0.151 (the zone caps flatten it), x4 -0.019 / +0.096 / +0.197 +/-0.029;
 *     x4 against the possession the engine would have played +0.059 +/-0.017 over everybody - so a good passer gains ~+0.16 a possession (about +0.8 points a stretch) and a poor one
 *     still loses. Only a man whose passing leads his scoring by SCORING_LEAD is ever a playmaker, which is the high tier. Measured on exactly that man (OZ_BEST: the best passer on the
 *     floor, five real teams, 14,400 possessions a group, counted against the possession the engine plays): x1 +0.024 +/-0.014, x4 +0.082 +/-0.014 (5.9 sigma; against not counted +0.096).
 *     A five-possession stretch is about +0.4 points: real and solid, and SMALL - a scorer's Surge is only break-even for the team, this one is positive and spreads the ball -> ships, modestly
 *   rim        blocks +0.10 +/-0.22, opponent points -0.24 +/-2.8: the engine has one lever (block chance), none that lowers paint scoring -> NOT yet
 * A player whose strongest case is a kind that has not shipped is a scorer, which is the Star Surge as it has always been (nothing regresses for him).
 */
export const SHIPPED = Object.freeze(["scoring", "playmaking", "perimeter", "glass"]);

/** A specialist has to beat his scoring by this much to be one: a scorer who also passes well is still a scorer (the Surge is the default). */
export const SCORING_LEAD = 10;

/** What a kind is called, and what a stretch of it is for (the words in the dialog and the report). */
export const KIND_WORDS = Object.freeze({
  scoring: { zh: "得分爆发", en: "Scoring Surge" },
  playmaking: { zh: "组织爆发", en: "Playmaking Surge" },
  perimeter: { zh: "外线防守爆发", en: "Perimeter Defense Surge" },
  rim: { zh: "护框爆发", en: "Rim Protection Surge" },
  glass: { zh: "篮板爆发", en: "Glass Surge" },
});

/** What his line charges the meter, per counting stat. A turnover drains in every kind, a miss only drains a scorer (a rim protector is not judged on his shots). */
export const CHARGE_BY_KIND = Object.freeze({
  scoring: Object.freeze({ pts: 1, ast: 2, stl: 3, blk: 3, reb: 0, tov: -3, miss: -0.5 }),
  playmaking: Object.freeze({ pts: 0.3, ast: 2.5, stl: 1, blk: 0, reb: 0, tov: -3, miss: -0.2 }),
  perimeter: Object.freeze({ pts: 0.2, ast: 0.5, stl: 3, blk: 1, reb: 0.3, tov: -2, miss: 0 }),
  rim: Object.freeze({ pts: 0.2, ast: 0, stl: 1, blk: 3, reb: 0.7, tov: -2, miss: 0 }),
  glass: Object.freeze({ pts: 0.3, ast: 0, stl: 0, blk: 1, reb: 1.5, tov: -2, miss: 0 }),
});

/**
 * How long a stretch lasts and whose possessions it counts: playmaking is his team's ball, the two defenses are the other side's ball, the glass is both
 * (a rebound is in every possession). It is counted in THOSE possessions only, like the Surge counts his team's.
 */
/** The single move's boost (activeSkills BASE_BOOST) is sized for ONE possession he chose; a takeover is several, and costs fatigue each, so the lever is a multiple of it. Measured, takeover-kinds.mjs. */
const MULT = { perimeter: 2, rim: 3, glass: 4 };
export const STRETCH = Object.freeze({
  playmaking: Object.freeze({ possessions: 5, side: "ours", mult: 4 }), // the weight of his counted setup (sim.organizeCounted); AS7c, below
  perimeter: Object.freeze({ possessions: 5, side: "theirs", mult: MULT.perimeter }),
  rim: Object.freeze({ possessions: 5, side: "theirs", mult: MULT.rim }),
  glass: Object.freeze({ possessions: 8, side: "both", mult: MULT.glass }),
});

/** Rebounding is the one rating nearly every big has at 90+, so on its own it would make every center a glass man. */
export const GLASS_BASELINE = 8;

const n = (v, d = 50) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** How strong his case is for each kind (0-100), from his own ratings. */
export function kindScores(card) {
  const c = card || {};
  return {
    scoring: n(c.scoring, Math.max(n(c.three), n(c.mid), n(c.paint))),
    playmaking: 0.6 * n(c.pass) + 0.25 * n(c.iq) + 0.15 * n(c.handle),
    perimeter: 0.6 * n(c.steal) + 0.4 * n(c.perimDef),
    rim: 0.65 * n(c.block) + 0.35 * n(c.interiorDef),
    glass: n(c.rebound) - GLASS_BASELINE, // every big has the glass: a rim protector who also rebounds is a rim protector, only the one who does little else is a glass man
  };
}

/** The strongest specialty among `kinds`, but a specialist has to lead his scoring by SCORING_LEAD, otherwise he is a scorer (the Surge, as it has always been). */
export function strongestKind(card, kinds = SHIPPED) {
  const s = kindScores(card);
  let best = "scoring";
  let top = s.scoring + SCORING_LEAD;
  for (const kind of kinds) {
    if (kind !== "scoring" && s[kind] > top) { best = kind; top = s[kind]; }
  }
  return best;
}

export const takeoverKindOf = (card) => strongestKind(card, SHIPPED);

const sideOf = (sim) => (sim.youSide === "home" ? sim.home : sim.away);

/**
 * The two best off-ball men on the floor for a playmaking stretch (AS7b): each with the job the engine already recommends for him
 * (`recommendedOffBall`: a floor shooter spots, anybody else cuts) and how good he is at it (`offBallQuality`, engine/pnrPlan.js).
 * The stretch gives them the plan's opt-in quality seam (AS5e's), so the ball finds the men who move best and their looks are as open
 * as their movement earns. Sorted best first; the caller takes the top two.
 */
export function offBallMates(sim, playerId) {
  const floor = sideOf(sim).onCourt || [];
  return floor
    .filter((p) => p && p.id !== playerId)
    .map((p) => ({ id: p.id, act: recommendedOffBall(p), quality: offBallQuality(p, recommendedOffBall(p)) }))
    .sort((a, b) => b.quality - a.quality)
    .slice(0, 2);
}

/**
 * Before a step: arm the requests of the live stretch, if this possession is one of its. Returns true when it armed (so `settleStretch` after the step
 * counts it). He off the floor ends the stretch (the meter hands it back, see surge.js). The fatigue is paid per armed possession, like the Surge.
 */
export function armStretch(sim, playerId) {
  const s = sim.stretch;
  if (!s || !(s.left > 0)) return false;
  const hero = sideOf(sim).onCourt?.find((p) => p.id === playerId);
  if (!hero) { sim.stretch = null; return false; }
  const ours = sim.possession === sim.youSide;
  const rule = STRETCH[s.kind]?.side;
  if ((rule === "ours" && !ours) || (rule === "theirs" && ours)) return false;
  if (s.armed) return true; // already armed for this step: arming again would charge fatigue twice and overwrite the saved state below
  hero.fatigue = Math.min(100, (Number(hero.fatigue) || 0) + (Number(s.fatigue) || 0));
  if (s.kind === "playmaking") {
    sim.requestedBallHandlerId = playerId;
    sim.requestedOrganize = playerId;
    sim.organizeCounted = STRETCH.playmaking.mult; // AS5d: a setup counts for how good it is (engine/organizePlan.js) - the lever the first cut of this kind did not have
    // AS7b: the organize alone measured nothing (assists -0.56, opponent points +4.5), so the stretch also gives the two best off-ball
    // men the plan's opt-in quality seam (AS5e): a copy of the gameplan carries `pnr: { quality: true, offBall }` with no screener, and
    // the hero runs it as a pick and roll (the engine's own focus call, like playScreenPossession) so the plan resolves. Nothing else
    // moves: no screener means no roll weight is taken from anybody, and the kick is already guaranteed by the organize request.
    const mates = offBallMates(sim, playerId);
    if (mates.length) {
      const team = sideOf(sim);
      s.saved = { hero, gameplan: team.gameplan, focusPlay: sim.focusPlay ? { ...sim.focusPlay } : null, offenseFocusId: sim.offenseFocusId, orders: hero.orders ? { ...hero.orders } : null };
      team.gameplan = { ...(team.gameplan || {}), pnr: { quality: true, offBall: Object.fromEntries(mates.map((m) => [m.id, m.act])) } };
      sim.setOffenseFocus(playerId, { action: "pnr" });
    }
  } else if (s.kind === "perimeter") sim.requestedDefense = requestFor(playerId, { move: "press", skill: null, boost: BASE_BOOST.press * STRETCH.perimeter.mult }, hero);
  else if (s.kind === "rim") sim.requestedDefense = requestFor(playerId, { move: "rim", skill: null, boost: BASE_BOOST.rim * STRETCH.rim.mult }, hero);
  else if (s.kind === "glass") {
    sim.requestedBoard = requestFor(playerId, { move: ours ? "crash" : "box", skill: null, boost: BASE_BOOST[ours ? "crash" : "box"] * STRETCH.glass.mult }, hero);
  } else return false;
  s.armed = true;
  return true;
}

/** After the step: whatever was armed is cleared (a possession that returned early must not leave it armed), and the possession is counted. */
export function settleStretch(sim) {
  const s = sim.stretch;
  if (!s?.armed) return;
  sim.requestedBallHandlerId = null;
  sim.requestedOrganize = null;
  sim.organizeCounted = 0;
  sim.requestedDefense = null;
  sim.requestedBoard = null;
  if (s.saved) {
    // AS7b: the playmaking stretch borrowed the gameplan and the focus (see armStretch): put every lever back exactly as it was,
    // in the same order as playScreenPossession (the plan, then the orders, then the focus that rebuilds the chemistry around him).
    const team = sideOf(sim);
    team.gameplan = s.saved.gameplan;
    sim.focusPlay = s.saved.focusPlay;
    if (s.saved.hero) s.saved.hero.orders = s.saved.orders || undefined;
    sim.setOffenseFocus(s.saved.offenseFocusId || null);
    s.saved = null;
  }
  s.armed = false;
  s.left -= 1;
}
