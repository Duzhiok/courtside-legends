// AS7: the Takeover has a KIND. The Star Surge (reborn/surge.js) gives the ball to the hero, which is right for a scorer and wrong for Rodman, Wallace,
// Payton or Mutombo. A kind says what a hot stretch IS for him: where his meter fills from (what he really does in this game), and what the next few
// possessions are for - and every kind reuses a lever that was already measured one move at a time (AS3 press / rim, AS4 crash / box, AS5 organize), so
// nothing here is a new number in the engine. GameSim still decides everything; `sim.js` is not touched. The stretch is a driver: before each step it
// arms the requests the single moves arm (`requestFor`), after the step it clears them. Scoring is the Surge itself, unchanged.
import { BASE_BOOST, requestFor } from "./activeSkills.js";

export const KINDS = Object.freeze(["scoring", "playmaking", "perimeter", "rim", "glass"]);

/**
 * The kinds a player can actually get. A kind ships when its lever was MEASURED to do something (scripts/measure/takeover-kinds.mjs, 80 games, paired by seed):
 *   perimeter  steals +1.55 +/-0.30 a game, opponent points -5.7 +/-3.1            -> ships
 *   glass      team boards +1.61 +/-1.19, margin +6.6 +/-2.7                         -> ships (a rim protector who rebounds takes this one)
 *   playmaking assists -0.56 +/-0.49, opponent points +4.5 +/-2.7: running the offence for five possessions costs fatigue and gives nothing the single move did not -> NOT yet
 *   rim        blocks +0.10 +/-0.22, opponent points -0.24 +/-2.8: the engine has one lever (block chance), none that lowers paint scoring -> NOT yet
 * A player whose strongest case is a kind that has not shipped is a scorer, which is the Star Surge as it has always been (nothing regresses for him).
 */
export const SHIPPED = Object.freeze(["scoring", "perimeter", "glass"]);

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
  playmaking: Object.freeze({ possessions: 5, side: "ours", mult: 1 }),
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
  hero.fatigue = Math.min(100, (Number(hero.fatigue) || 0) + (Number(s.fatigue) || 0));
  if (s.kind === "playmaking") {
    sim.requestedBallHandlerId = playerId;
    sim.requestedOrganize = playerId;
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
  sim.requestedDefense = null;
  sim.requestedBoard = null;
  s.armed = false;
  s.left -= 1;
}
