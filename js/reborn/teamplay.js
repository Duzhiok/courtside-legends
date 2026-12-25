/**
 * Player Agency PA3 (team basketball), slice 1: a teammate offers a screen, the player accepts or proposes the other
 * way to use it, GameSim runs it, and the real result settles into the relationship ledger exactly once.
 * Spec and audit: docs/implementation/PLAYER-AGENCY-PA3.md.
 *
 * Rules that hold here:
 *  - nothing is said or done that GameSim cannot back: the screener comes from the engine's own pick-and-roll planner
 *    (engine/pnrPlan.js), the only fact a teammate quotes is a real personal-foul count, and the play runs through the
 *    existing PnR levers for exactly one possession (no engine change);
 *  - no dice here except one acceptance roll on its OWN seeded stream (like PA2's gate), never GameSim's;
 *  - the RUN is the source of truth (`reborn.teamplay`, fractional strength); the account's relationship ledger gets an
 *    idempotent integer copy (`mirrorTeammatesToAccount`), the same convention as rivalries, jerseys and honours.
 * Starting numbers, not calibrated.
 */
import { clamp, hashSeed, seededStream } from "../core/seededRandom.js";
import { STATUS_ACCEPTANCE_PER_RUNG } from "./tacticalStatus.js";
import { recommendPnrPlan } from "../engine/pnrPlan.js";
import { screenerWeight } from "../engine/grade.js";
import { isFloorShooter } from "../engine/shooterType.js";
import { addRelationship, adjustRelationship, personById, recordPerson } from "../career/careerRelationships.js";
import { selfPersonId } from "./rivalry.js";

export const TEAMMATE_KIND = "teammate";
export const REL_START = 50;
/** PA3.4: nobody moves more than this with one teammate in one game. */
export const MAX_REL_PER_GAME = 3;
/** PA3.4 table (initial balancing values, not contracts). */
export const REL_DELTA = Object.freeze({ screenScored: 0.5, highLeverageScored: 1.0, turnover: -0.5 });
/**
 * The two PA3 options. They are GRADED like any other option but are never part of the baseline the old options are graded
 * against (the median, the blurred read, PA2's "is there a real opening" gap): adding teammates must not move PA1/PA2.
 */
export const TEAM_OPTIONS = Object.freeze(["screen", "screenAlt", "spot", "feed", "signature", "setscreen", "cut", "space", "organize", "crash"]);
export const withoutTeamOptions = (values) => Object.fromEntries(Object.entries(values || {}).filter(([k]) => !TEAM_OPTIONS.includes(k)));

/** No time left to run a pick and roll (the same cut-off agency.js uses for "keep reading"). */
export const MIN_CLOCK_FOR_SCREEN = 8;
/** The two ways to use a screen the engine can execute: the man rolls to the rim, or pops for the jumper. */
export const SCREEN_AFTER = Object.freeze(["roll", "pop"]);

// --------------------------------------------------------------------------------------- chemistry #11 S1 (?exp=glue)

/**
 * #11 S1 (behind `?exp=glue`, default off): the mates ledger stops being a number only acceptance reads and starts
 * shaping WHO cooperates and HOW — without raising the decision budget (the gate's max/gap are untouched; the option
 * SET a question can show is the same, only the teammate named on it changes, and a cold teammate's teammate-initiated
 * offer is sometimes withheld). Everything below is inert when `glue` is null: offers are the engine planner's own pick.
 *
 * Rules (owner rulings 2026-12-02):
 *  - a tilt only between REASONABLE basketball options: the glue pick must sit within a small band of the planner's best
 *    (a screener-weight / pass-rating / feed-margin band, widened a little for the hero's Build — a scorer is screened for
 *    more readily, a shooter is found more readily, an organizer is asked for the ball more readily);
 *  - a rejected request NEVER costs relationship (Q2): only real mistakes on an executed play count as negative evidence;
 *  - history is kept forever, off-team mates have no on-court effect, current rapport decays slowly toward 50, a reunion
 *    recovers faster (Q3); old saves get NO invented history — counts read as 0 (Q7);
 *  - the player sees stages, shared history and cooperation style — never internal weights (Q5).
 */
export const GLUE_PASS_CREDIT = 0.2; // one real assist connection (either direction) in a game: the auto-mode bond, capped by ±3/game
export const GLUE_DECAY_PER_GAME = 0.1; // off-team rapport fades this much a game, toward 50
export const REUNION_MULT = 1.5; // a returning teammate's positive evidence counts half again
export const GLUE_WITHHOLD_MAX = 0.4; // a strength-0 teammate's initiated offer is withheld at most 20% of the time
/** How close to the planner's best a glue pick may sit, by kind and by the hero's Build (the Build's preferred kind is wider). */
export const GLUE_BANDS = Object.freeze({
  screen: Object.freeze({ base: 8, scorer: 12, shooter: 10, organizer: 8, defender: 8, rebounder: 8, allround: 8 }),
  spot: Object.freeze({ base: 5, shooter: 8, scorer: 7, organizer: 5, defender: 5, rebounder: 5, allround: 5 }),
  feed: Object.freeze({ base: 5, organizer: 8, rebounder: 6, scorer: 5, shooter: 5, defender: 5, allround: 5 }),
});
export const glueBand = (kind, build) => GLUE_BANDS[kind]?.[build] ?? GLUE_BANDS[kind]?.base ?? 0;
/** Strength of one mate from a glue context (`{ strengthByPersonId }`); unknown is the 50 start, never a guess. */
export const glueStrengthOf = (glue, personId) => glue?.strengthByPersonId?.[personId] ?? REL_START;

/** The stage a strength reads as (Q5: shown, never the weight). */
export const GLUE_STAGES = Object.freeze([
  { id: "cold", min: 0, zh: "疏远", en: "Distant" },
  { id: "cool", min: 35, zh: "生疏", en: "Cool" },
  { id: "familiar", min: 50, zh: "熟悉", en: "Familiar" },
  { id: "insync", min: 60, zh: "默契", en: "In sync" },
  { id: "trusted", min: 75, zh: "老搭档", en: "Trusted partner" },
  { id: "telepathic", min: 90, zh: "心有灵犀", en: "Telepathic" },
]);
export const glueStage = (strength) => {
  const s = Number(strength ?? REL_START);
  return [...GLUE_STAGES].reverse().find((st) => s >= st.min) || GLUE_STAGES[0];
};
/** Real shared-experience counts on a mate entry; an old save has none of them, which reads as 0 (Q7: no invented history). */
export const glueCountsOf = (mate) => ({ sharedTeam: mate?.sharedTeam || 0, sharedCourt: mate?.sharedCourt || 0, coop: mate?.coop || 0 });
/** What the pair most often does together, from the kinds of successful cooperation actually settled (null: nothing yet). */
export const GLUE_STYLE = Object.freeze({
  screen: { zh: "挡拆搭档", en: "Screen partner" },
  spot: { zh: "找我搭档", en: "Spot-up partner" },
  feed: { zh: "喂球搭档", en: "Feed partner" },
  setscreen: { zh: "掩护搭档", en: "Screen-setting partner" },
  cut: { zh: "空切搭档", en: "Cutting partner" },
});
export const glueStyleOf = (mate) => {
  const kinds = mate?.kinds || {};
  let top = null;
  for (const id of Object.keys(GLUE_STYLE)) if ((kinds[id] || 0) > 0 && (!top || kinds[id] > kinds[top])) top = id;
  return top ? { id: top, ...GLUE_STYLE[top] } : null;
};

/**
 * Does this teammate-initiated offer appear? Warm mates always do; a cold mate's offer is sometimes withheld — "less
 * often", never "never". One seeded roll per decision, so the same decision always gets the same answer and GameSim's
 * dice are untouched. Only ever called for teammate-initiated kinds (screen / feed), never for the hero's own asks.
 */
export function glueOfferShown({ decisionId, kind, strength }) {
  const s = Number(strength ?? REL_START);
  if (s >= REL_START) return true;
  const p = ((REL_START - s) / 100) * GLUE_WITHHOLD_MAX;
  return seededStream(hashSeed(`glue|show|${decisionId}|${kind}`))() >= p;
}

/**
 * The glue pick among near-equal candidates: within `band` of the basketball best, the warmest mate wins (ties go to the
 * basketball best). `rows` are { player, score } with `score` the basketball weight (higher is better) and `strength` the
 * ledger strength. Pure.
 */
export function gluePickWithinBand(rows, band) {
  if (!rows?.length) return null;
  const best = rows.reduce((a, b) => (b.score > a.score ? b : a));
  const near = rows.filter((r) => r.score >= best.score - band);
  return near.reduce((a, b) => (b.strength > a.strength || (b.strength === a.strength && b.score > a.score) ? b : a));
}

const round1 = (v) => Math.round(v * 10) / 10;
const otherWay = (after) => (after === "pop" ? "roll" : "pop");

// ----------------------------------------------------------------------------------------------- the offer (PA3.1)

/** A real fact a teammate may quote: the opposing big with the most personal fouls, once he has at least three. */
/** The real men on a floor: corrupt entries (null / non-object) are dropped, never read. */
const courtOf = (team) => (Array.isArray(team?.onCourt) ? team.onCourt : []).filter((p) => p && typeof p === "object");
const rosterOf = (team) => (Array.isArray(team?.roster) ? team.roster : []).filter((p) => p && typeof p === "object");
const finiteOr = (v, dflt) => (typeof v === "number" && Number.isFinite(v) ? v : dflt);

function foulFact(opponentsOnCourt) {
  const bigs = (Array.isArray(opponentsOnCourt) ? opponentsOnCourt : []).filter((p) => p && typeof p === "object" && p.name && ["C", "PF"].includes(p.pos));
  const top = [...bigs].sort((a, b) => (b.stats?.pf || 0) - (a.stats?.pf || 0))[0];
  return top && (top.stats?.pf || 0) >= 3 ? { name: top.name, nameEn: top.nameEn || top.name, pf: top.stats.pf } : null;
}

/**
 * The screen a teammate would set for `playerId` right now, or null. Pure, reads the live sim only. The screener and what
 * he does afterwards are the engine planner's own recommendation; `alt` is the other way to use him.
 * With glue (`?exp=glue`, `{ strengthByPersonId, build, decisionId, routine }`): within a small band of the planner's best
 * screener (same pool rule as the engine — bigs when there is one), the warmer mate screens instead, and a cold mate's
 * offer is sometimes withheld on an everyday possession — never in a clutch window, where basketball wins.
 */
export function screenOffer(sim, playerId, glue = null) {
  if (!sim || !(sim.clock >= MIN_CLOCK_FOR_SCREEN)) return null;
  const you = sim.youSide === "home" ? sim.home : sim.away;
  const opp = sim.youSide === "home" ? sim.away : sim.home;
  const court = courtOf(you);
  const me = court.find((p) => p.id === playerId);
  if (!me) return null;
  const plan = recommendPnrPlan(court, me);
  let mate = court.find((p) => p.id === plan.screenerId);
  if (!mate) return null;
  let afterScreen = plan.afterScreen;
  if (glue) {
    const pool = court.filter((p) => p.id !== playerId);
    const bigs = pool.filter((p) => ["C", "PF"].includes(p.playPos || p.pos));
    const list = (bigs.length ? bigs : pool).map((p) => ({ player: p, score: screenerWeight(p), strength: glueStrengthOf(glue, p.bref || p.id) }));
    const pick = gluePickWithinBand(list, glueBand("screen", glue.build));
    if (pick?.player && pick.player.id !== mate.id) {
      mate = pick.player;
      afterScreen = isFloorShooter(mate) ? "pop" : "roll"; // the plan's after-screen was for the planner's man
    }
    if (glue.decisionId && glue.routine && !glueOfferShown({ decisionId: glue.decisionId, kind: "screen", strength: glueStrengthOf(glue, mate.bref || mate.id) })) return null;
  }
  return {
    kind: "screen",
    teammateId: mate.id,
    personId: mate.bref || mate.id,
    name: mate.name,
    nameEn: mate.nameEn || mate.name,
    pos: mate.pos,
    iq: finiteOr(mate.iq, 50),
    afterScreen: SCREEN_AFTER.includes(afterScreen) ? afterScreen : "roll",
    alt: otherWay(afterScreen),
    finish: plan.finish,
    fact: foulFact(opp?.onCourt),
  };
}

/**
 * S2: "find me" - stand on the wing and ask for the catch. The teammate asked is the man on the floor most likely to run the
 * offense (best passer); the engine decides who really has the ball. Null when there is no time or nobody to ask.
 * With glue: within a small pass-rating band of the best passer, the warmer mate is asked instead (a shooter hero asks
 * more readily). The hero's own ask is never withheld: he chooses whom to ask.
 */
export function spotOffer(sim, playerId, glue = null) {
  if (!sim || !(sim.clock >= MIN_CLOCK_FOR_SCREEN)) return null;
  const you = sim.youSide === "home" ? sim.home : sim.away;
  const court = courtOf(you);
  if (!court.some((p) => p.id === playerId)) return null;
  const mates = court.filter((p) => p.id !== playerId);
  let mate = mates.sort((a, b) => finiteOr(b.pass, 0) - finiteOr(a.pass, 0))[0];
  if (!mate) return null;
  if (glue) {
    const pick = gluePickWithinBand(mates.map((p) => ({ player: p, score: finiteOr(p.pass, 0), strength: glueStrengthOf(glue, p.bref || p.id) })), glueBand("spot", glue.build));
    if (pick?.player) mate = pick.player;
  }
  return { kind: "spot", teammateId: mate.id, personId: mate.bref || mate.id, name: mate.name, nameEn: mate.nameEn || mate.name, pos: mate.pos, iq: finiteOr(mate.iq, 50) };
}

// ------------------------------------------------------------------------------------------ the response (PA3.3)

const ROLE_INFLUENCE = Object.freeze({ dnp: 0, garbage: 10, bench: 25, rotation: 40, starter: 60 });
export const roleInfluence = (role) => ROLE_INFLUENCE[role] ?? 25;

/**
 * Will he go along with a request? The owner's sketch: autonomy 30, chemistry 50, opportunity 70, role influence 40 -> 56.5%.
 * Inputs are 0..100 except `iq` (the teammate's, 50 = neutral, worth at most ±10 points). Low autonomy is never a flat
 * refusal and high autonomy is never a flat yes: the result stays inside 5..95%. Tactical status (?exp=status) adds a
 * moderate effect on top: +2.5pp a rung, +10pp at 球队核心 — a core's requests land more often, never guaranteed.
 */
export function acceptanceChance({ autonomy = 0, chemistry = REL_START, opportunity = 50, roleInfluence: role = 25, iq = 50, status = 0 } = {}) {
  const p = 0.075 + 0.25 * (autonomy / 100) + 0.25 * (chemistry / 100) + 0.3 * (opportunity / 100) + 0.2 * (role / 100) + (iq - 50) / 500 + STATUS_ACCEPTANCE_PER_RUNG * Math.max(0, Math.min(4, status || 0));
  return Math.round(clamp(p, 0.05, 0.95) * 1000) / 1000;
}

/** One roll per decision on its own stream; the same decision id always gets the same answer. */
export function respondToRequest({ decisionId, chance }) {
  return { accepted: seededStream(hashSeed(`teamplay|${decisionId}`))() < chance, chance };
}

/** 0..100: how good the asked-for action looks next to the other options on the table (the grader's own values). */
export function requestOpportunity(values, choiceId) {
  const v = Object.entries(values || {}).filter(([k]) => k !== "setup").map(([, x]) => x);
  if (v.length < 2 || values?.[choiceId] == null) return 50;
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  return hi === lo ? 50 : Math.round(clamp(((values[choiceId] - lo) / (hi - lo)) * 100, 0, 100));
}

// ---------------------------------------------------------------------------------------- the execution (PA3.2)

/** Points the possession scored for `you` and whether any of your players turned it over. */
const teamTotals = (team) => {
  const list = Array.isArray(team?.roster) ? team.roster : Array.isArray(team?.onCourt) ? team.onCourt : [];
  return list.filter((p) => p && typeof p === "object").reduce((t, p) => t + finiteOr(p.stats?.tov, 0), 0);
};

/**
 * Run ONE possession as a pick and roll with the named screener, then put every lever back exactly as it was (same
 * pattern as season.js playChoicePossession). GameSim decides what happens; the points and a turnover are the evidence.
 *
 * Order matters (found with a real sim): `setOffenseFocus(id, { action })` is the engine's own way to give the handler
 * his action - it rebuilds his `orders` itself, so orders set by hand BEFORE it are thrown away and the engine never
 * sees "pnr". It also recomputes the lineup's chemistry around him, so the way back is the same public call.
 */
export function playScreenPossession(sim, { playerId, screenerId, afterScreen, finish = null, quality = false, offBall = null }) {
  const key = sim.youSide;
  const team = key === "home" ? sim.home : sim.away;
  const me = courtOf(team).find((p) => p.id === playerId);
  const saved = {
    auto: sim.autoOffense,
    focusPlay: sim.focusPlay ? { ...sim.focusPlay } : null,
    offenseFocusId: sim.offenseFocusId,
    orders: me?.orders ? { ...me.orders } : null,
    gameplan: team.gameplan,
  };
  const pointsBefore = sim.score[key];
  const turnoversBefore = teamTotals(team);
  sim.autoOffense = false;
  // A COPY of the gameplan carries the plan, so the original (and its own offenseFocusId) comes back untouched.
  team.gameplan = { ...(team.gameplan || {}), pnr: { screenerId, afterScreen, ...(finish ? { finish } : {}), ...(quality ? { quality: true } : {}), offBall: offBall || {} } };
  sim.setOffenseFocus(playerId, { action: "pnr" });
  sim.requestedBallHandlerId = playerId; // "the ball is mine": pickBallHandler is a weighted draw, a focus only tilts it
  sim.step();
  sim.requestedBallHandlerId = null; // step() consumes it, but a possession that returned early must not leave it armed
  sim.autoOffense = saved.auto;
  sim.focusPlay = saved.focusPlay;
  team.gameplan = saved.gameplan;
  if (me) me.orders = saved.orders || undefined;
  sim.setOffenseFocus(saved.offenseFocusId || null); // restores the focus AND the chemistry / fit computed around him
  return { points: sim.score[key] - pointsBefore, turnover: teamTotals(team) > turnoversBefore };
}

/**
 * S2: run ONE possession with the player asking for the catch (`orders.action = "spot"`: the engine lifts his weight as a
 * receiver and as a three-point shooter and lowers it as a handler), then restore his orders. It is a tilt, not a promise: the
 * evidence is what the sim recorded - his own shot / points, and which teammate's assist count rose (the passer).
 */
export function playSpotPossession(sim, { playerId }) {
  const key = sim.youSide;
  const team = key === "home" ? sim.home : sim.away;
  const roster = rosterOf(team);
  const me = roster.find((p) => p.id === playerId);
  const saved = me?.orders ? { ...me.orders } : null;
  const stat = (p, k) => finiteOr(p?.stats?.[k], 0);
  const before = { pts: sim.score[key], fga: stat(me, "fga"), fgm: stat(me, "fgm"), mine: stat(me, "pts"), tov: teamTotals(team), ast: Object.fromEntries(roster.map((p) => [p.id, stat(p, "ast")])) };
  sim.setPlayerOrders(playerId, { action: "spot" });
  sim.step();
  sim.setPlayerOrders(playerId, saved || { action: "auto" });
  const passer = roster.find((p) => p.id !== playerId && stat(p, "ast") > before.ast[p.id]);
  return {
    points: sim.score[key] - before.pts,
    shot: stat(me, "fga") > before.fga,
    made: stat(me, "fgm") > before.fgm,
    myPoints: stat(me, "pts") - before.mine,
    turnover: teamTotals(team) > before.tov,
    passer: passer ? { id: passer.id, personId: passer.bref || passer.id, name: passer.name, nameEn: passer.nameEn || passer.name, pos: passer.pos } : null,
  };
}

// ----------------------------------------------------------------------------------------- the evidence (PA3.4)

/**
 * What one executed screen is worth to the relationship, from what really happened. A miss after a good screen is 0
 * (a reasonable play whose shot did not fall); a turnover is not. `critical` = a clutch possession (high leverage).
 */
export function settleScreen({ decisionId, offer, points = 0, turnover = false, critical = false, proposed = false }) {
  const scored = points > 0;
  const delta = turnover ? REL_DELTA.turnover : scored ? (critical ? REL_DELTA.highLeverageScored : REL_DELTA.screenScored) : 0;
  return {
    id: `${decisionId}|screen|${offer.personId}`,
    kind: "screen",
    teammateId: offer.teammateId,
    personId: offer.personId,
    name: offer.name,
    nameEn: offer.nameEn,
    pos: offer.pos,
    afterScreen: proposed ? offer.alt : offer.afterScreen,
    proposed,
    points,
    turnover,
    delta,
    reason: turnover ? "turnover" : scored ? (critical ? "highLeverageScored" : "screenScored") : "missed",
  };
}

/**
 * What a "find me" request was worth, from what the sim recorded. Only a real assisted score moves chemistry (+0.5, +1.0 in a
 * clutch possession), and it moves it with the man who actually passed. Not getting the ball costs nothing: it is the common case.
 * #11 Q2: a turnover on the play he asked for is a real mistake, so with glue it counts −0.5 like a screen turnover; off, the
 * old zero stands and the default path is untouched.
 */
export function settleSpot({ decisionId, offer, run, critical = false, glue = false }) {
  const fed = run.made && run.passer;
  const who = fed ? run.passer : offer;
  const reason = fed ? "fed" : run.turnover && glue ? "turnover" : run.shot ? "shot" : "ignored";
  return {
    id: `${decisionId}|spot|${who.personId}`,
    kind: "spot",
    teammateId: fed ? run.passer.id : offer.teammateId,
    personId: who.personId,
    name: who.name,
    nameEn: who.nameEn,
    pos: who.pos,
    points: run.myPoints,
    shot: run.shot,
    made: run.made,
    turnover: !!run.turnover,
    delta: fed ? (critical ? REL_DELTA.highLeverageScored : REL_DELTA.screenScored) : run.turnover && glue ? REL_DELTA.turnover : 0,
    reason,
  };
}

/**
 * PA3.1: a teammate asked for the ball and you gave it. He asked, so there is no acceptance roll. Only a real score by him moves
 * chemistry (+0.5, +1.0 in a clutch possession); a miss or no touch costs nothing - the read was still fair.
 * #11 Q2: a turnover on the play counts −0.5 like a screen turnover, but only with glue (the run carries no turnover without it).
 */
export function settleFeed({ decisionId, offer, run, critical = false, glue = false }) {
  const reason = run.made ? "scored" : run.turnover && glue ? "turnover" : run.shot ? "missed" : "none";
  return {
    id: `${decisionId}|feed|${offer.personId}`,
    kind: "feed",
    teammateId: offer.teammateId,
    personId: offer.personId,
    name: offer.name,
    nameEn: offer.nameEn,
    pos: offer.pos,
    points: run.points,
    shot: run.shot,
    made: run.made,
    turnover: !!run.turnover,
    delta: run.made ? (critical ? REL_DELTA.highLeverageScored : REL_DELTA.screenScored) : run.turnover && glue ? REL_DELTA.turnover : 0,
    reason,
  };
}

// ---------------------------------------------------------------------------------------------- the run's ledger

/** `reborn.teamplay = { mates: { [personId]: { name, nameEn, pos, strength, lastGame } } }`; a run without it reads as empty. */
export const teamplayOf = (reborn) => (reborn?.teamplay?.mates ? reborn.teamplay : { mates: {} });
export const teammateStrength = (reborn, personId) => teamplayOf(reborn).mates[personId]?.strength ?? REL_START;

/**
 * Settle a game's evidence into the run, at most once per (game, teammate) and at most ±MAX_REL_PER_GAME per teammate.
 * Pure: returns the new `teamplay` and, for the report, one line per teammate that actually moved.
 * `reunion` (glue, #11 Q3): the personIds of teammates back after time apart — their POSITIVE evidence counts half again
 * (a reunion recovers faster); mistakes still cost the normal amount. Other fields on the stored `teamplay`
 * (e.g. glue's `lastSharedGame`) are carried through, never dropped.
 */
export function recordTeammateEvidence(reborn, gameId, items, { reunion = null } = {}) {
  const base = teamplayOf(reborn);
  const mates = { ...base.mates };
  const moved = [];
  const byMate = new Map();
  for (const item of (items || []).filter((i) => i && i.delta)) {
    if (!byMate.has(item.personId)) byMate.set(item.personId, []);
    byMate.get(item.personId).push(item);
  }
  for (const [personId, list] of byMate) {
    const before = mates[personId] || { name: list[0].name, nameEn: list[0].nameEn, pos: list[0].pos, strength: REL_START, lastGame: null };
    if (before.lastGame === gameId) continue; // this game already settled for him
    const boosted = reunion?.has(personId);
    const delta = round1(clamp(list.reduce((t, i) => t + (i.delta > 0 && boosted ? i.delta * REUNION_MULT : i.delta), 0), -MAX_REL_PER_GAME, MAX_REL_PER_GAME));
    const strength = round1(clamp(before.strength + delta, 0, 100));
    mates[personId] = { ...before, strength, lastGame: gameId };
    moved.push({ personId, name: before.name, nameEn: before.nameEn, delta: round1(strength - before.strength), strength, ...(boosted ? { reunion: true } : {}) });
  }
  return { teamplay: { ...base, mates }, moved };
}

/**
 * #11 S1 (?exp=glue): the shared game itself, recorded once per gameId. Call AFTER recordTeammateEvidence, once per game.
 * Pure: returns the new `teamplay` and one line per teammate whose strength moved here (pass credit / decay).
 *
 *  - sharedTeam / sharedCourt / coop are REAL counts (Q7): games on the same roster, games both played minutes, successful
 *    cooperations (a settled positive item, or a real assist-kind pass either way — the sim's own `pass` events, collected
 *    by the driver). An entry is only created once a mate has actually shared the court or cooperated: a deep-bench mate
 *    who never plays with the hero has no history to show, and an old save's entries read their missing counts as 0.
 *  - pass credit (+0.2, at most once per mate per game) respects the same ±3/game cap: `settled` is this game's
 *    recordTeammateEvidence `moved`, and the credit is cut to the headroom that is left.
 *  - decay (Q3): a mate NOT on tonight's roster fades GLUE_DECAY_PER_GAME toward 50. His counts stay — history is kept
 *    forever, only the current rapport fades. On-roster mates never decay.
 *  - `teamId` is the hero's team tonight; roster mates get `lastTeam` stamped, which is how the driver spots a reunion.
 */
export function recordSharedGame(teamplay, gameId, { teamId, roster = [], court = [], passLinks = {}, items = [], settled = [] } = {}) {
  const base = teamplay?.mates ? teamplay : { mates: {} };
  if (base.lastSharedGame === gameId) return { teamplay: base, moved: [] };
  // Copy every entry (and its kinds) up front: the caller's ledger is never mutated, only the returned one changes.
  const mates = Object.fromEntries(Object.entries(base.mates).map(([k, v]) => [k, { ...v, kinds: { ...(v.kinds || {}) } }]));
  const moved = [];
  const ensure = (info) => {
    if (!mates[info.personId]) {
      mates[info.personId] = { name: info.name, nameEn: info.nameEn, pos: info.pos, strength: REL_START, lastGame: null, sharedTeam: 0, sharedCourt: 0, coop: 0, kinds: {}, lastTeam: null };
    }
    return mates[info.personId];
  };
  // Shared court first: it is what creates an entry (a roster mate who never plays has no shared history yet).
  for (const info of court) {
    const m = ensure(info);
    m.sharedCourt = (m.sharedCourt || 0) + 1;
  }
  // Successful cooperation, by kind (settled positive items) and by real assist links (either direction).
  for (const item of (items || []).filter((i) => i && i.delta > 0)) {
    const m = mates[item.personId];
    if (!m) continue;
    m.coop = (m.coop || 0) + 1;
    if (item.kind) m.kinds = { ...(m.kinds || {}), [item.kind]: (m.kinds?.[item.kind] || 0) + 1 };
  }
  const settledByMate = new Map((settled || []).map((m) => [m.personId, m.delta || 0]));
  for (const [personId, link] of Object.entries(passLinks || {})) {
    if (!link || !(link.count > 0)) continue;
    const m = ensure(link);
    m.coop = (m.coop || 0) + link.count;
    const headroom = MAX_REL_PER_GAME - (settledByMate.get(personId) || 0);
    const credit = Math.min(GLUE_PASS_CREDIT, headroom);
    if (credit > 0) {
      const before = m.strength;
      m.strength = round1(clamp(before + credit, 0, 100));
      if (m.strength !== before) moved.push({ personId, name: m.name, nameEn: m.nameEn, delta: round1(m.strength - before), strength: m.strength, reason: "passLink" });
    }
  }
  // Shared team: every entry-holder on tonight's roster was on the team; stamp where he last shared it.
  const rosterIds = new Set(roster.map((r) => r.personId));
  for (const info of roster) {
    const m = mates[info.personId];
    if (!m) continue;
    m.sharedTeam = (m.sharedTeam || 0) + 1;
    m.lastTeam = teamId;
  }
  // Apart: off-roster mates fade toward 50, slowly. Counts are history and never fade.
  for (const [personId, m] of Object.entries(mates)) {
    if (rosterIds.has(personId) || m.strength === REL_START) continue;
    const before = m.strength;
    const next = before > REL_START ? Math.max(REL_START, round1(before - GLUE_DECAY_PER_GAME)) : Math.min(REL_START, round1(before + GLUE_DECAY_PER_GAME));
    if (next !== before) {
      mates[personId] = { ...m, strength: next };
      moved.push({ personId, name: m.name, nameEn: m.nameEn, delta: round1(next - before), strength: next, reason: "apart" });
    }
  }
  return { teamplay: { ...base, mates, lastSharedGame: gameId }, moved };
}

/**
 * The account's relationship ledger gets an idempotent copy of the run's teammates (integer strength, the ledger's own
 * scale). Calling it again with the same run changes nothing. Mutates `account`; the caller saves it.
 */
export function mirrorTeammatesToAccount(account, reborn) {
  const mates = Object.entries(teamplayOf(reborn).mates);
  if (!account || !mates.length) return account;
  const selfId = selfPersonId(reborn);
  if (!personById(account, selfId)) recordPerson(account, { id: selfId, kind: "player", name: "你", nameEn: "You" });
  for (const [personId, mate] of mates) {
    if (!personById(account, personId)) recordPerson(account, { id: personId, kind: "player", name: mate.name, nameEn: mate.nameEn });
    const rel = addRelationship(account, { aId: selfId, bId: personId, kind: TEAMMATE_KIND, strength: REL_START });
    const gap = Math.round(mate.strength) - rel.strength;
    if (gap) adjustRelationship(account, rel.id, gap, `PA3 ${mate.lastGame || ""}`.trim());
  }
  return account;
}
