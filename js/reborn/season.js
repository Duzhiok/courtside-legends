/**
 * Player Reborn PR2 — season loop (ADR-005 §3, prep doc).
 *
 * Drives the 1996-97 season game by game: each game is a real GameSim
 * (autoOffense / autoDefense / autoRotation all on — the player does not
 * coach), built from the 1996-97 roster rows with the cloned player in his
 * team's lineup. After each game the player's line feeds the trust update
 * and the season log (aggregates only, never per-possession logs).
 *
 * Takeover seam (PR4): after every possession the driver checks whether the
 * game is in the takeover window (4th quarter / OT, last 2:00, margin <= 5,
 * your ball, you on court). If it is, it calls the `onTakeover` hook once
 * for that game; the hook returns the chosen decision
 * ({ shooterId, actionHint }) or null, and the driver submits it through
 * the M2b decision interface. The driver never invents a shot itself.
 *
 * The season is driven possession by possession (not runFast) so the
 * takeover hook can fire mid-game. One game costs a few hundred ms; the
 * view plays game by game with a button, it never bulk-sims silently.
 */
import { GameSim } from "../engine/sim.js";
import { gameScore } from "../engine/matchExplain.js";
import { styleOfSide } from "../engine/tally.js";
import { overall } from "../data/players.js";
import { effectiveExtras } from "./skillShelf.js";
import { emptyTally, foldPlaytest, noteAsk, noteSurge } from "./playtest.js";
import { createdOf, shotLogOf } from "../engine/shotLog.js";
import { seededStream, hashSeed } from "../core/seededRandom.js";
import { isWeekBoundary, GAMES_PER_WEEK } from "../career/calendar.js";
import { roleForTrust, updateTrust, ROLE_MINUTES, TRUST_START } from "./trust.js";
import { absentTonight, openingEnded, vacancyFor } from "./availability.js";
import { createDecidedTracker, isDecided, weighDecided } from "./decided.js";
import { createSurgeMeter, wantsSurge } from "./surge.js";
import { armStretch, settleStretch, takeoverKindOf } from "./takeoverKind.js";
import { defaultTargetOf, reallocateMinutes, seatStarter } from "./minutes.js";
import { tryoutBoostLeft } from "./tryoutRules.js";
import { askBoostLeft } from "./ask.js";
import { settleReview } from "./review.js";
import { AUTONOMY_START, autoAnswer, buildDecisionContext, clampAutonomy, combineGrades, gradeTakeover, signatureOption, gameCoach, coachResolver } from "./agency.js";
import { AUTO_MAX_REFUSALS, autoFires, signaturesLeft, signaturesOf } from "./signature.js";
import { equippedOf, loadoutOf } from "./loadout.js";
import { levelOf, levelsMap } from "./proficiency.js";
import { activeStudy } from "./study.js";
import { askTier, createDecisionGate, importanceOf, opportunityOf } from "./participation.js";
import { DEFENSE_COOLDOWN, MIN_DEFENSE_STAKES, buildDefenseContext, defenseExecution, defenseStakes, playGamblePossession, playMovePossession } from "./defense.js";
import { DEFENSE_MOVES, createCooldowns, defenseMovesFor, offenseMovesFor } from "./activeSkills.js";
import { crashExecution, cutExecution, organizeExecution, playCrashPossession, playCutPossession, playOrganizePossession, playSetScreenPossession, playSpacePossession, settleCut, settleSetScreen, spaceExecution } from "./offenseMoves.js";
import { REL_START, acceptanceChance, playScreenPossession, playSpotPossession, recordSharedGame, recordTeammateEvidence, requestOpportunity, respondToRequest, roleInfluence, settleFeed, settleScreen, settleSpot, teamplayOf } from "./teamplay.js";
import { assessStatus, buildOf, statusFacts, statusOf } from "./tacticalStatus.js";
import { applyGameGrowth } from "./training.js";
import { settleMilestones } from "./milestones.js";
import { activeSpecialty, earnFromGame, fragmentLedger, intensiveMultiplier, specialtyAttributes } from "./fragments.js";
import { gameEvidenceId } from "./promiseEvidence.js";
import {
  DEFAULT_TAKEOVER_WINDOW,
  duelGoalFor,
  headToHead,
  recordRivalryMeetings,
  rivalryLedger,
  rivalrySeriesTiedEvent,
  rivalryTimelineEvent,
  rivalsOnRoster,
  seasonHeadToHead,
  settleDuel,
  takeoverWindowFor,
} from "./rivalry.js";
import { jerseyState, offersForGame } from "../collectibles/jerseyExchange.js";
import { createEggWatcher } from "./enforcerEgg.js";
import { advanceLeague, leagueSchedule } from "./league.js";
import { bestFive, rosterCards, rosterRows, withoutPlayer } from "./rosters.js";
import { recordTeammateHighlights } from "./teammateHighlights.js";
import {
  buildPlayerCard,
  applyIdentityToRoster,
  maybeReveal,
} from "./identity.js";

export const REBORN_GAMES_PER_WEEK = GAMES_PER_WEEK;

export { rosterCards };

/**
 * Build a season for a reborn run: the 82-game schedule filtered to the
 * player's team's games, in day order. `games` overrides the generated
 * schedule (test hook — a short schedule keeps tests fast).
 */
export function buildSeason(reborn, _players, { games = null } = {}) {
  // The season being played: rolloverSeason moves player.seasonYear on, and a new run starts at startYear + 1 (the same value). Reading
  // startYear alone replayed the first year forever: identical game ids (every gameId-idempotent settlement skipped them) and a resume
  // count that read the finished season's log as the new season's, so the second season opened already "complete".
  const year = reborn?.player?.seasonYear ?? (Number.isFinite(reborn?.startYear) ? reborn.startYear + 1 : null);
  const teamId = reborn?.player?.teamId ?? null;
  if (games) return { year, teamId, games: Array.isArray(games) ? [...games] : [], index: 0 };
  if (year == null || !teamId) return { year, teamId, games: [], index: 0 }; // no player, no schedule to fabricate
  const schedule = leagueSchedule(reborn.seed, year).nights;      // the clubs that existed that season (an expansion team only from its first year)
  const myGames = [];
  schedule.forEach((night, day) => {
    for (const g of night) {
      if (g.homeId === teamId || g.awayId === teamId) myGames.push({ ...g, day: day + 1 });
    }
  });
  // league: this is the real schedule, so the rest of the league plays along (league.js); a test's short `games` override does not.
  return { year, teamId, games: myGames, index: 0, league: true };
}

/** Starters: best five by overall; a starter-role player is swapped in. */
function startersFor(cards, playerCard, isMyTeam, role) {
  const five = bestFive(cards);
  // B160 C3b: a hero at the starter tier takes the place of the man who plays his position, not simply the fifth best.
  return isMyTeam && role === "starter" ? seatStarter(five, cards, playerCard) : five;
}

/**
 * Takeover window (PR4): 4th quarter or OT, last 2:00, margin <= 5, your
 * possession, you on court, no decision already armed. A rivalry game
 * widens the clock/margin (RIVALRY_TAKEOVER_WINDOW): more chances, same dice.
 */
export function takeoverEligible(sim, playerId, window = DEFAULT_TAKEOVER_WINDOW) {
  if (!sim || !sim.running) return false;
  const w = window && typeof window === "object" ? window : DEFAULT_TAKEOVER_WINDOW;
  const clockLimit = Number.isFinite(w.clock) ? w.clock : DEFAULT_TAKEOVER_WINDOW.clock;
  const marginLimit = Number.isFinite(w.margin) ? w.margin : DEFAULT_TAKEOVER_WINDOW.margin;
  if (sim.quarter < 4) return false;
  if (!(sim.clock <= clockLimit)) return false;
  if (!Number.isFinite(sim.score?.home) || !Number.isFinite(sim.score?.away)) return false;
  if (Math.abs(sim.score.home - sim.score.away) > marginLimit) return false;
  if (sim.possession !== sim.youSide) return false;
  const you = sim.youSide === "home" ? sim.home : sim.away;
  if (!you?.onCourt?.some((p) => p?.id === playerId)) return false;
  if (sim.clutchDecision) return false;
  return true;
}

/** Which kind of possession each non-shot agency choice plays (anything else is "keep reading"). */
const CHOICE_KIND = { follow: "plan", setup: "audible", screen: "screen", screenAlt: "screen", spot: "spot", feed: "feed", signature: "signature", crash: "crash", setscreen: "setscreen", cut: "cut", space: "space", organize: "organize", gamble: "defense", stay: "defense", ...Object.fromEntries(Object.keys(DEFENSE_MOVES).map((id) => [id, "defense"])) }; // every basic move is a defensive possession: one source (activeSkills.js)
/** Every choice a decision can be answered with besides the two personal moves. The UI's answer check reads THIS list (one source). */
export const CHOICE_IDS = Object.freeze(["pass", ...Object.keys(CHOICE_KIND)]);
const PLAYED_KINDS = ["plan", "audible", "pass", "screen", "spot", "feed", "signature", "defense", "crash", "setscreen", "cut", "space", "organize"];

/**
 * Ask the hook for a takeover decision and submit it through the M2b
 * interface. Returns the submitted decision or null (not eligible / skipped
 * / rejected). Purely the interface call — the choice itself comes from the
 * hook (PR4 builds the options, the player picks).
 */
export async function attemptTakeover(sim, playerId, onTakeover, window = DEFAULT_TAKEOVER_WINDOW, context = null, force = false) {
  // `force`: a participation-mode ask outside the clutch window (the gate already decided it is worth asking).
  if (force ? !sim?.running || sim.clutchDecision : !takeoverEligible(sim, playerId, window)) return null;
  if (typeof onTakeover !== "function") return null;
  const decision = await onTakeover({ sim, playerId, context });
  // Player Agency: following the coach's call or reading the defense is a choice too, played through the normal offense.
  const options = Array.isArray(context?.options) ? context.options : [];
  if (context && decision?.choiceId && !options.includes(decision.choiceId)) return null;
  if (context && decision?.choiceId && !decision.shooterId) {
    const kind = Object.prototype.hasOwnProperty.call(CHOICE_KIND, decision.choiceId) ? CHOICE_KIND[decision.choiceId] : "pass";
    return { choiceId: decision.choiceId, kind, accepted: true, context };
  }
  if (!decision || !decision.shooterId || !decision.actionHint) return null;
  // The hook may carry the attempt id it already issued (the takeover UI's
  // ClutchController); otherwise issue one here. Either way, exactly one
  // id is submitted for this possession.
  const attemptId = decision.attemptId || sim.issueAttemptId();
  const res = sim.submitDecision({
    attemptId,
    kind: "clutch_shooter",
    shooterId: decision.shooterId,
    actionHint: decision.actionHint,
  });
  const agency = context ? { context, choiceId: decision.choiceId || (decision.actionHint === "three" ? "pullup" : "drive") } : {};
  if (!res.accepted) return { ...decision, ...agency, attemptId, accepted: false, reason: res.reason };
  return { ...decision, ...agency, attemptId, accepted: true };
}

/**
 * Play the one possession a non-shot agency choice covers. "follow" runs the coach's call (his focus play + the ball
 * to his man) with the autopilot off for that possession only, so it cannot be overruled mid-call; keeping reading lets the
 * offense flow ("pass"). Either way GameSim decides what happens; the points of the possession are the evidence.
 */
function playChoicePossession(sim, takeover) {
  const youKey = sim.youSide;
  const before = sim.score[youKey];
  const call = { plan: takeover.context?.coachInstruction, audible: takeover.context?.audible, feed: takeover.context?.feedOffer }[takeover.kind] || null;
  const saved = { auto: sim.autoOffense, focusPlay: sim.focusPlay ? { ...sim.focusPlay } : null, offenseFocusId: sim.offenseFocusId };
  if (call) {
    sim.autoOffense = false;
    sim.setFocusPlay(call.focusId);
    sim.setOffenseFocus(call.targetId);
  }
  sim.step();
  if (call) {
    sim.autoOffense = saved.auto;
    sim.focusPlay = saved.focusPlay;
    sim.offenseFocusId = saved.offenseFocusId;
    const you = youKey === "home" ? sim.home : sim.away;
    if (you.gameplan) you.gameplan.offenseFocusId = saved.offenseFocusId;
  }
  return sim.score[youKey] - before;
}

/**
 * PA3: a teammate's screen. Taking his offer is simply yes; asking for the OTHER way to use him is a request, and he answers it
 * with one roll on his own stream (never the sim's). A "no" costs nothing and stops nothing: the possession just plays on.
 */
function playScreenChoice(sim, t, playerId, agency) {
  const { offer, decisionId, values, playerState } = t.context;
  const proposed = t.choiceId === "screenAlt";
  t.teammate = { offer, proposed, accepted: true, chance: null };
  if (proposed) {
    const chance = acceptanceChance({
      autonomy: playerState?.autonomy ?? 0,
      chemistry: agency?.mateStrength?.[offer.personId] ?? REL_START,
      opportunity: requestOpportunity(values, "screenAlt"),
      roleInfluence: roleInfluence(agency?.role),
      status: agency?.status ?? 0,
      iq: offer.iq,
    });
    t.teammate = { offer, proposed, ...respondToRequest({ decisionId, chance }) };
    if (!t.teammate.accepted) {
      t.accepted = false; // not carried out: nothing to grade, nothing to settle
      return 0;
    }
  }
  const run = playScreenPossession(sim, { playerId, screenerId: offer.teammateId, afterScreen: proposed ? offer.alt : offer.afterScreen, finish: offer.finish });
  t.turnover = run.turnover;
  return run.points;
}

/** S2: "find me". Same rules as a request for the other screen: his answer is one roll on his own stream; a "no" stops nothing. */
function playSpotChoice(sim, t, playerId, agency) {
  const { spotOffer: offer, decisionId, values, playerState } = t.context;
  const chance = acceptanceChance({
    autonomy: playerState?.autonomy ?? 0,
    chemistry: agency?.mateStrength?.[offer.personId] ?? REL_START,
    opportunity: requestOpportunity(values, "spot"),
    roleInfluence: roleInfluence(agency?.role),
    status: agency?.status ?? 0,
    iq: offer.iq,
  });
  t.teammate = { offer, proposed: true, ...respondToRequest({ decisionId, chance }) };
  if (!t.teammate.accepted) {
    t.accepted = false;
    return 0;
  }
  t.run = playSpotPossession(sim, { playerId });
  return t.run.points;
}

/**
 * Skills M1b: ONE fired move, shared by the decision and the autopilot. The engine's seam makes him the ball handler and fires the
 * move through the same effect as a random proc. If the engine never fires it (the ball was moved on, a turnover came first) the
 * attempt is refused and NOTHING is spent; if it fires, the use is spent whether or not the shot goes in.
 */
export function fireSignatureOnce(sim, playerId, id) {
  const you = sim.youSide === "home" ? sim.home : sim.away;
  const me = you.roster.find((p) => p.id === playerId);
  const stat = (k) => me?.stats?.[k] || 0;
  const before = { fga: stat("fga"), fgm: stat("fgm"), pts: stat("pts") };
  sim.requestedBallHandlerId = playerId;
  sim.requestedSignature = { playerId, id, fired: false };
  sim.step();
  const request = sim.requestedSignature;
  sim.requestedSignature = null;
  sim.requestedBallHandlerId = null;
  if (request.fired) sim.activeSignatureUses = (sim.activeSignatureUses || 0) + 1;
  return { id, fired: request.fired, shot: stat("fga") > before.fga, made: stat("fgm") > before.fgm, points: stat("pts") - before.pts };
}

function playSignatureChoice(sim, t, playerId) {
  t.run = fireSignatureOnce(sim, playerId, t.context.signature.id);
  if (!t.run.fired) t.accepted = false; // refused by the engine: no use spent, nothing graded
  return t.run.points;
}

/**
 * PA3.1: a teammate asked for the ball and you gave it to him: the same engine play as your own call-up (`setFocusPlay` +
 * `setOffenseFocus`, restored), with his own shot read back from the sim as the evidence.
 */
function playFeedChoice(sim, t) {
  const offer = t.context.feedOffer;
  const you = sim.youSide === "home" ? sim.home : sim.away;
  const mate = you.roster.find((p) => p.id === offer.teammateId);
  const stat = (k) => mate?.stats?.[k] || 0;
  const tov = () => (you.roster || []).reduce((n, p) => n + (p.stats?.tov || 0), 0);
  const before = { fga: stat("fga"), fgm: stat("fgm"), pts: stat("pts"), tov: tov() };
  const points = playChoicePossession(sim, t);
  t.run = { shot: stat("fga") > before.fga, made: stat("fgm") > before.fgm, points: stat("pts") - before.pts, turnover: tov() > before.tov };
  t.teammate = { offer, proposed: false };
  return points;
}

/**
 * S3a: the defensive gamble. "Stay home" runs nothing (the possession plays on the team's own defense at the next step);
 * "gamble" runs ONE opposing possession with his focus all-out, then restores it. The evidence is his own steal / foul.
 */
function playDefenseChoice(sim, t, playerId, cooldowns = null) {
  if (t.choiceId === "gamble") {
    t.run = playGamblePossession(sim, { playerId });
    t.execution = defenseExecution(t.run);
  } else if (DEFENSE_MOVES[t.choiceId]) {
    // AS3: an ordinary skill he owns. Fatigue and cooldown are charged inside only if the engine says the move was really his to make.
    const move = t.context.moves.find((m) => m.move === t.choiceId);
    t.run = playMovePossession(sim, { playerId, move, cooldowns });
    t.execution = t.run.used ? defenseExecution(t.run) : 0;
  }
  return 0;
}

/** AS4: the offensive glass for ONE of his possessions. Charged (stamina, cooldown) only if a board really was taken; graded on whether HIS SIDE got it. */
function playCrashChoice(sim, t, playerId, cooldowns = null) {
  const move = t.context.moves.find((m) => m.move === "crash");
  t.run = playCrashPossession(sim, { playerId, move, cooldowns });
  t.execution = crashExecution(t.run);
  return 0;
}

/** AS5: he screens for the best ball handler on the floor. His own action (nobody to ask), played through the engine's own pick and roll; graded on the possession like a screen taken. */
function playSetScreenChoice(sim, t, playerId, cooldowns = null) {
  const offer = t.context.screenSetOffer;
  t.run = playSetScreenPossession(sim, { playerId, offer, cooldowns });
  t.teammate = { offer, proposed: false };
  t.turnover = t.run.turnover;
  return t.run.points;
}

/** AS5e: he spaces the floor for ONE possession. His own action, so it is charged; graded on the ball finding him and the possession staying clean, never on whether the shot fell. */
function playSpaceChoice(sim, t, playerId, cooldowns = null) {
  t.run = playSpacePossession(sim, { playerId, offer: t.context.spaceOffer, cooldowns });
  t.execution = spaceExecution(t.run);
  t.turnover = t.run.turnover;
  return t.run.points;
}

/** AS5: he cuts to the rim while the best ball handler runs a pick and roll. His own action (nobody to ask); graded on whether the ball found him without the team losing it. */
function playCutChoice(sim, t, playerId, cooldowns = null) {
  const offer = t.context.cutOffer;
  t.run = playCutPossession(sim, { playerId, offer, cooldowns });
  t.teammate = { offer, proposed: false };
  t.execution = cutExecution(t.run);
  t.turnover = t.run.turnover;
  return t.run.points;
}

/** AS5: he runs the offence for ONE possession. Charged (stamina, cooldown) only when the kick-out really reached him; graded on the pass going out clean, never on the teammate's shot. */
function playOrganizeChoice(sim, t, playerId, cooldowns = null) {
  t.run = playOrganizePossession(sim, { playerId, cooldowns });
  t.execution = organizeExecution(t.run);
  t.turnover = t.run.turnover;
  return t.run.points;
}

/** Play the possession a non-shot agency choice covers and record its points on the choice (the evidence it is graded on). */
function playChoice(sim, t, playerId, agency) {
  if (!PLAYED_KINDS.includes(t?.kind)) return;
  t.points = t.kind === "screen" ? playScreenChoice(sim, t, playerId, agency) : t.kind === "spot" ? playSpotChoice(sim, t, playerId, agency) : t.kind === "defense" ? playDefenseChoice(sim, t, playerId, agency?.cooldowns) : t.kind === "crash" ? playCrashChoice(sim, t, playerId, agency?.cooldowns) : t.kind === "setscreen" ? playSetScreenChoice(sim, t, playerId, agency?.cooldowns) : t.kind === "space" ? playSpaceChoice(sim, t, playerId, agency?.cooldowns) : t.kind === "cut" ? playCutChoice(sim, t, playerId, agency?.cooldowns) : t.kind === "organize" ? playOrganizeChoice(sim, t, playerId, agency?.cooldowns) : t.kind === "feed" ? playFeedChoice(sim, t) : t.kind === "signature" ? playSignatureChoice(sim, t, playerId) : playChoicePossession(sim, t);
}

/**
 * Drive one live game possession by possession; the takeover hook fires at most once.
 * `egg` is the enforcer-egg context ({ rivalBrefs, rng }) or null: when present,
 * the watcher rolls once, the first time your enforcer shares the floor
 * with a rival, and fires at most once per game (see enforcerEgg.js). The egg rolls
 * on its own seeded stream, never the sim's, so the sim's dice are identical
 * with the egg on or off.
 */
/**
 * #11 S1: read this game's real assist links WITHOUT touching the sim's `_quiet` flag. `_quiet` is a game-behaviour
 * switch, not a logging flag: it flips rotation, management cooldown, defense odds, morale events and per-tick
 * snapshots (sim.js), so collecting by flipping it changed the game itself and made glue-on games ~5x slower.
 * A quiet game emits nothing, so the links are read from the box score instead: one sim step is one possession, and
 * an assist is only ever credited on a made basket, in the same step as the basket's points. A step whose scoring is
 * unambiguous — exactly one player gained an assist and exactly one gained 2+ points — is one real link; any other
 * step (two scorers, free throws mixed in) is skipped, never guessed. Reads only: no RNG, no sim state, so the game
 * with collection is the game without it.
 */
function collectAssistLinks(sim) {
  const players = [...(sim.home?.roster || []), ...(sim.away?.roster || [])];
  const links = [];
  const before = new Map();
  const snap = () => { for (const p of players) before.set(p.id, { ast: p.stats?.ast || 0, pts: p.stats?.pts || 0 }); };
  const diff = () => {
    let assister = null;
    let scorer = null;
    let ambiguous = false;
    for (const p of players) {
      const b = before.get(p.id) || { ast: 0, pts: 0 };
      const da = (p.stats?.ast || 0) - b.ast;
      const dp = (p.stats?.pts || 0) - b.pts;
      if (da > 0) { if (assister || da !== 1) ambiguous = true; assister = p.id; }
      if (dp > 0) { if (scorer || dp < 2) ambiguous = true; scorer = p.id; }
    }
    if (!ambiguous && assister && scorer) links.push({ passerId: assister, receiverId: scorer });
  };
  const rawStep = sim.step.bind(sim);
  sim.step = () => { snap(); rawStep(); diff(); };
  return { links, restore: () => { sim.step = rawStep; } };
}

/**
 * S3a, one of their possessions: the defence question's own wiring, as a pure step. The ask-interval cooldown and the skills' own
 * cooldowns only run while he is on the floor (a possession he sat out cools nothing down), a move still cooling down is not
 * offered, and the question may only be built once the ask interval has run out. Apart from the cooldowns object it is handed
 * (the same one the game loop keeps), this touches nothing: it returns the moves the question may offer, whether the interval
 * has run out, and the new ask-interval value for the caller to keep.
 */
export function stepDefenseAsk({ defenseCooldown, cooldowns, ownedMoves, onCourt }) {
  if (defenseCooldown > 0 && onCourt) defenseCooldown -= 1;
  if (onCourt) cooldowns.tick(); // one of their possessions with him on the floor: the ordinary skills cool down
  return { defenseCooldown, moves: ownedMoves.filter((m) => cooldowns.ready(m.move)), mayAsk: onCourt && defenseCooldown === 0 };
}

/**
 * What the autopilot's answers are built on (B204 Task 5, measured over 8 archetypes x 4 settings x 720 games, scripts/measure/autopilot-style.mjs). Only Automatic mode reads it.
 *  - `extras` ON: his own moves (glass, screen, cut, space, organize) are not crowded out of his question by someone asking for the ball (the width rule is for a button list, and
 *    nobody reads this one). Measured: a big runs them 5-10x as often; trust, autonomy, points, rebounds and the margin do not move.
 *  - `defense` OFF until the owner decides: the autopilot is then asked the defense at the Full pace (Key never asks it, so an automatic defender never pressed, helped or gambled).
 *    It makes every build play the defense (steals +0.2..0.5, rim blocks +0.4 for the rim protector, the margin does not move) but it moves the trust economy of Automatic mode
 *    (+0.2..0.4 a game on average, +1.7 for the playmaker), a calibrated parameter (C5d).
 */
export const AUTO_STYLE = Object.freeze({ extras: true, defense: false });

export async function driveGame(sim, playerId, { onTakeover = null, window = DEFAULT_TAKEOVER_WINDOW, egg = null, agency = null, participation = null, surge = null, activeSkills = null, collectPasses = false, autoStyle = null } = {}) {
  // #11 S1: the assist links are read from the box score (collectAssistLinks, above) — never by flipping `_quiet`.
  // The driver is a fast sim: `_quiet` stays true exactly as it was for every Reborn game before this slice
  // (`_quiet` is a game-behaviour switch — rotation, defense odds, per-tick snapshots — not a logging flag, and a
  // fresh GameSim leaves it unset, i.e. live-game behaviour). Off, no wrapper exists at all.
  sim._quiet = true;
  const collector = collectPasses ? collectAssistLinks(sim) : null;
  sim.running = true;
  sim.paused = false;
  sim.breakReason = null;
  let takeover = null;
  const extras = [];
  // participation = { getMode } switches the participation modes on; without it the game is the classic once-per-game clutch ask.
  const gate = participation ? createDecisionGate(participation) : null;
  // Automatic mode asks nobody, but the hero still plays on: he answers the questions Key possessions would have asked (the same pacing)
  // by his own read, and those answers are graded like a click (C5d: auto play used to be skipped by the evaluation altogether).
  const autoGate = gate && agency ? createDecisionGate({ getMode: () => "key" }) : null;
  // autoStyle: see AUTO_STYLE. `driveGame` itself reads exactly what it is given (null: neither switch).
  const autoDefenseGate = autoGate && autoStyle?.defense ? createDecisionGate({ getMode: () => "full" }) : null;
  const autoDecide = agency ? ({ context }) => autoAnswer(context, agency.iq) : null;
  const youSide = () => (sim.youSide === "home" ? sim.home : sim.away);
  let eggIncident = null;
  let defenseCooldown = 0; // opposing possessions left before the defense may be asked again
  const cooldowns = createCooldowns(); // AS3: the ordinary skills' own cooldowns, in his opponent's possessions
  const ownedOffense = activeSkills ? offenseMovesFor(activeSkills.skills) : []; // AS4 / AS5: the glass and the screen he can set, the same rule
  const ownedMoves = activeSkills ? defenseMovesFor(activeSkills.skills) : []; // everyone has the basic moves; a skill is the better version
  const watcher = egg ? createEggWatcher({ sim, rivalBrefs: egg.rivalBrefs, rng: egg.rng }) : null;
  const tally = emptyTally(); // playtest bookkeeping: what was asked, taken, ignored (it feeds nothing back into the game)
  const autoSignatures = []; // moves the autopilot fired when he was not asked
  const decided = createDecidedTracker(sim, playerId); // the part of his line that came once the game was decided
  // Star Surge (experimental): `surge` = { onSurge, startLevel } switches the meter on; null (the default) means none of it exists in this game.
  const meter = surge ? createSurgeMeter(sim, playerId, { startLevel: surge.startLevel, tuning: surge.tuning, kind: surge.kind, rivalry: surge.rivalry || null }) : null;
  let guard = 0;
  while (sim.running && guard++ < 8000) {
    // Skills M1b: a possession nobody asked him about (Auto mode, a skipped question, an unanswered bubble): his move still gets
    // used when it is a clear edge. Deterministic, no dice, and the same shared budget.
    const mine = sim.possession === sim.youSide && youSide().onCourt?.some((p) => p.id === playerId);
    const option = mine && agency?.signatureMoves?.length && signaturesLeft(sim) > 0 ? signatureOption(sim, playerId, agency.signatureMoves) : null;
    if (option && autoSignatures.filter((r) => !r.fired).length < AUTO_MAX_REFUSALS && autoFires({ margin: option.margin, quarter: sim.quarter, left: signaturesLeft(sim) })) {
      autoSignatures.push({ ...fireSignatureOnce(sim, playerId, option.id), auto: true });
      continue;
    }
    decided.before();
    meter?.before();
    if (meter && meter.kind !== "scoring") armStretch(sim, playerId); // AS7: a hot stretch that is not a scorer's is driven from here, with the moves' own levers
    sim.step();
    if (meter && meter.kind !== "scoring") settleStretch(sim);
    meter?.after();
    decided.after();
    const auto = !!autoGate && gate.mode() === "auto";
    const hook = auto ? autoDecide : onTakeover;
    const pace = auto ? autoGate : gate;
    const mayAsk = !gate || auto || gate.mode() !== "auto";
    if (mayAsk && !takeover && hook && takeoverEligible(sim, playerId, window)) {
      const context = agency ? { ...buildDecisionContext(sim, playerId, { ...agency, signatureLeft: signaturesLeft(sim) }), tier: askTier({ critical: true }) } : null;
      takeover = await attemptTakeover(sim, playerId, hook, window, context);
      noteAsk(tally, context, takeover, auto);
      if (takeover && auto) takeover.auto = true; // his own call (Automatic mode): the coach's line says so
      if (takeover && isDecided(sim)) takeover.decided = true; // (a clutch ask needs a margin of 5, so this is only ever a guard)
      // B134 ①: the call costs the timeout he spent drawing it up — but only when the player actually makes a choice
      // and it is accepted. Dismissing the dialog (Esc / backdrop) or letting an L1 bubble time out unanswered costs
      // nothing: the play was never run.
      if (takeover?.accepted && context?.coachInstruction) sim.timeouts[sim.youSide] = Math.max(0, sim.timeouts[sim.youSide] - 1);
      playChoice(sim, takeover, playerId, agency);
    } else if (pace && hook && sim.running && !sim.clutchDecision && sim.possession === sim.youSide) {
      const onCourt = youSide().onCourt?.some((p) => p.id === playerId);
      const importance = importanceOf(sim);
      const critical = takeoverEligible(sim, playerId, window);
      // The hero's own answers (auto) and the player's (the other modes) both need a context; a mode that asks nobody never builds one.
      const built = onCourt && (auto || gate.mode() !== "auto") && agency
        ? buildDecisionContext(sim, playerId, { ...agency, signatureLeft: signaturesLeft(sim), decisionId: `${agency.decisionId}|r${extras.length + 1}`, routine: !critical, importance, offenseMoves: ownedOffense.filter((m) => cooldowns.ready(m.move)), wide: auto && !!autoStyle?.extras })
        : null;
      const opportunity = built ? opportunityOf(built.values) : 0;
      const context = built ? { ...built, importance, tier: askTier({ critical, conflict: !!built.coachInstruction, importance, opportunity }) } : null;
      if (context && pace.ask({ onCourt, importance, critical, conflict: !!context.coachInstruction, opportunity })) {
        const asked = await attemptTakeover(sim, playerId, hook, window, context, true);
        noteAsk(tally, context, asked, auto);
        if (asked) {
          if (auto) asked.auto = true;
          if (isDecided(sim)) asked.decided = true; // asked once the game was decided: it counts for half
          // B134 ①, same rule as the classic ask above: a dismissed ask costs no timeout.
          if (critical && asked.accepted && context.coachInstruction) sim.timeouts[sim.youSide] = Math.max(0, sim.timeouts[sim.youSide] - 1);
          playChoice(sim, asked, playerId, { ...agency, cooldowns });
          extras.push(asked);
        }
      } else if (onCourt) pace.skipped();
    } else if (pace && hook && agency && sim.running && !sim.clutchDecision && sim.possession !== sim.youSide) {
      // S3a: THEIR possession. One shared gate with the offense, so a game's total questions still obey the mode's cap.
      const onCourt = youSide().onCourt?.some((p) => p.id === playerId);
      const importance = importanceOf(sim);
      const defensePace = auto && autoDefenseGate ? autoDefenseGate : pace;
      const ask = stepDefenseAsk({ defenseCooldown, cooldowns, ownedMoves, onCourt });
      defenseCooldown = ask.defenseCooldown;
      const built = ask.mayAsk && (auto || gate.mode() !== "auto") ? buildDefenseContext(sim, playerId, { ...agency, decisionId: `${agency.decisionId}|d${extras.length + 1}`, importance, moves: ask.moves }) : null;
      const context = built ? { ...built, tier: askTier({ importance }) } : null; // a style choice is never a clutch moment: L2 when the game is close and late, else a bubble
      if (context && defenseStakes(context.values) >= MIN_DEFENSE_STAKES && defensePace.ask({ onCourt, importance, opportunity: defenseStakes(context.values) })) {
        defenseCooldown = DEFENSE_COOLDOWN;
        const asked = await attemptTakeover(sim, playerId, hook, window, context, true);
        noteAsk(tally, context, asked, auto);
        if (asked) {
          if (auto) asked.auto = true;
          if (isDecided(sim)) asked.decided = true;
          playChoice(sim, asked, playerId, { ...agency, cooldowns });
          extras.push(asked);
        }
      } else if (onCourt) defensePace.skipped();
    }
    // Star Surge: full, his team's ball, he is on the floor and it is not a lost cause. Automatic mode (and any game with nobody to ask, like a fast-forward)
    // decides by the same rule every time; otherwise the player is asked. "Not yet" keeps the meter full and asks again a few possessions later.
    if (meter && sim.running && !sim.clutchDecision && sim.possession === sim.youSide && meter.ready()) {
      const byRule = auto || !surge.onSurge;
      const context = { kind: "surge", takeover: meter.kind, options: ["surge", "hold"], tier: "L2", level: meter.level(), possessions: meter.tuning.possessions, fatigueCost: meter.tuning.fatigue, quarter: sim.quarter, clock: Math.round(Number(sim.clock) || 0), fatigue: Math.round(Number(youSide().onCourt.find((p) => p.id === playerId)?.fatigue) || 0), margin: (sim.score?.[sim.youSide] || 0) - (sim.score?.[sim.youSide === "home" ? "away" : "home"] || 0) };
      const answer = byRule ? (wantsSurge(sim) ? "surge" : "hold") : await surge.onSurge({ sim, playerId, context });
      noteSurge(tally, answer, byRule);
      if (answer === "surge") meter.activate();
      else meter.declined();
    }
    if (watcher && !eggIncident) eggIncident = watcher.maybeFire();
  }
  collector?.restore();
  return { takeover, extras, egg: eggIncident, autoSignatures, decided: decided.result(), surge: meter ? meter.result() : null, passLinks: collector ? collector.links : [], tally };
}

/**
 * Play the next game of the season. Returns { reborn, report } or null when
 * the schedule is exhausted. `reborn` is returned as a new object; the
 * input is never mutated. `trainingDone` marks that this week's training
 * was completed (PR3 wires the real value).
 */
export async function playGame(
  reborn,
  season,
  players,
  { rng = null, onTakeover = null, trainingDone = false, game: gameOverride = null, participation = null, coaches = true, garbageTime = true, positional = true, surge = null, activeSkills = false, autoStyle = null, skillTree = false, milestones = false, agencyResult = null, status = false, glue = false, rivalry: rivalryExp = false, adaptivePersonality = null, adaptiveCoverage = null, adaptiveRotation = null } = {},
) {
  // gameOverride: a playoff game (playoffs.js decides who plays whom next, so it is not in the season's list). It may carry `po`:
  // { round, series, n, titleGame } and is logged as a playoff game; `titleGame` = this game wins the championship if the player wins it.
  const game = gameOverride || season.games[season.index];
  if (!game) return null;
  const year = season.year;
  const teamId = reborn.player.teamId;
  const isHome = game.homeId === teamId;
  const oppId = isHome ? game.awayId : game.homeId;

  const baseRole = roleForTrust(reborn.player.coachTrust);
  const playerCard = buildPlayerCard(reborn.identity, players, {
    growth: reborn.player.growth,
    season: year,
    // Signature Awakening (workstream D): skills awakened through real game
    // performance ride on the card from the next game on. Skill tree (S2/S3,
    // behind `?exp=skilltree`): unlocked nodes ride the same way.
    extraSkills: effectiveExtras(reborn, { tree: skillTree }),
  });
  // C1 (B160): a teammate who really missed this stretch of the season (history's games played, not an invented injury) is not on the
  // floor tonight, in either team; when that leaves his team short-handed and the missing man is a rotation player the hero can
  // cover (availability.js: next man up), the hero is one tier up for this game. Regular season only (the window is over its schedule). Trust, not this,
  // is what keeps the role once the teammate is back.
  const myRows = rosterRows(players, teamId, year);
  const outTonight = (rows) => (gameOverride ? [] : absentTonight(reborn, season, year, rows, playerCard.id));
  const myOut = outTonight(myRows);
  const oppOut = outTonight(rosterRows(players, oppId, year));
  const open = vacancyFor(playerCard.pos, myOut, ROLE_MINUTES[baseRole]);
  // C4a: the games right after a passed tryout are played one tier up too (the same one-tier lift as an opening, never two: a recovering
  // hero needs minutes to be judged on). Trust, not this, is what keeps the role afterwards.
  // C5a: a chance the coach granted when he was asked is the same lift (one tier, judged at the real tier), and it never stacks with the others.
  const tryoutBoost = tryoutBoostLeft(reborn) > 0;
  const askBoost = askBoostLeft(reborn) > 0;
  const chance = tryoutBoost || askBoost;
  const role = roleForTrust(reborn.player.coachTrust, { vacancy: open.length > 0 || chance });
  // An opening that lifts nothing (he already holds the top role) is not one: nothing to report, nothing to flag.
  const openings = role !== baseRole ? open : [];
  playerCard.roleExpectation = role === "starter" ? "starter" : role === "rotation" ? "role" : "bench";
  playerCard.targetMinutes = ROLE_MINUTES[role];
  // Skills M1b/M1c: a move he has EQUIPPED is set to fire on purpose, so it no longer procs at random for him (the autopilot covers
  // a possession nobody asked him about). An owned move he left in the collection keeps its original random proc. Only his card
  // carries this: every other player's moves are untouched.
  const ownedMoves = signaturesOf(playerCard);
  const signatureMoves = equippedOf(reborn.player, ownedMoves);
  // Skills M2: a move he has leveled hits a little better, whether it is fired on purpose or procs at random (one engine builder).
  // Only his card carries this; with no XP the card is exactly what it was.
  const proficiency = loadoutOf(reborn.player).xp;
  const levels = levelsMap(proficiency, ownedMoves);
  if (Object.keys(levels).length) playerCard.signatureLevels = levels;
  if (signatureMoves.length) playerCard.activeSignatures = signatureMoves;

  let minutesShift = null; // what the budget moved for his team tonight (teamOf sets it; the report tells it)
  const teamOf = (code) => {
    let cards = rosterCards(players, code, year);
    if (code !== teamId) cards = withoutPlayer(cards, reborn.identity.bref);
    if (code === teamId) {
      cards = applyIdentityToRoster(cards, reborn.identity, {
        players,
        growth: reborn.player.growth,
        clone: playerCard,
      });
    }
    const out = new Set((code === teamId ? myOut : code === oppId ? oppOut : []).map((r) => r.id));
    const present = out.size ? cards.filter((c) => !out.has(c.id)) : cards;
    // B160 C3b: his minutes are real minutes. What his role asks for beyond what the roster data would give him comes out of the men
    // who play his position (and what he gives back goes to them); a man who is out tonight is not in the list, so nobody pays for him.
    if (code !== teamId || !positional) return present;
    minutesShift = reallocateMinutes(present, playerCard, playerCard.targetMinutes, defaultTargetOf(playerCard));
    return minutesShift.cards;
  };
  const homeCards = teamOf(game.homeId);
  const awayCards = teamOf(game.awayId);
  const myCards = isHome ? homeCards : awayCards;
  const myClone = myCards.find((p) => p.id === playerCard.id) || playerCard;
  const oppCards = isHome ? awayCards : homeCards;

  const homeStarters = startersFor(homeCards, myClone, isHome, role);
  const awayStarters = startersFor(awayCards, myClone, !isHome, role);
  // The tip-off lineup is the real fact behind a "start" promise.
  const started = (isHome ? homeStarters : awayStarters).includes(playerCard.id);

  const simRng = rng || seededStream(hashSeed(`${reborn.seed}|${year}|${season.index}`));
  // #11 S1: the real assist links of this game come back from driveGame (read from the box score, never from the
  // event stream — the sim stays quiet). `onEvent` is the no-op it always was when nothing listens.
  const coachFor = coachResolver(coaches);
  const sim = new GameSim({
    // Both clubs' coaches (data/coachStyle.js personalities ride on them). `coaches: false` is the old coach-less game (measurement, tests).
    home: { name: game.homeId, players: homeCards, starterIds: homeStarters, ...(coachFor ? { coach: coachFor(game.homeId, year) } : {}) },
    away: { name: game.awayId, players: awayCards, starterIds: awayStarters, ...(coachFor ? { coach: coachFor(game.awayId, year) } : {}) },
    youSide: isHome ? "home" : "away",
    injuries: false,
    speed: 3,
    // AC6 personality preferences: null derives as usual (on wherever a channel is on); false pins the
    // pre-AC6 trajectory (measurement, tests) without touching any channel flag.
    adaptivePersonality,
    // AC7 PnR coverage choice: null derives as usual (CPU coach, and your side while defence is
    // managed); false pins the pre-AC7 trajectory (measurement, tests) without touching any channel flag.
    adaptiveCoverage,
    // AC8 targeted rotation: null derives as usual (CPU coach, and your side while rotation is
    // managed); false pins the pre-AC8 trajectory (measurement, tests) without touching any channel flag.
    adaptiveRotation,
    rng: simRng,
    onEvent: () => {},
    onTick: () => {},
    onEnd: () => {},
  });
  sim.autoOffense = true;
  sim.autoDefense = true;
  sim.autoRotation = true;
  // B160 C2: the engine's garbage time (up 20+ in the 4th, starters sit) is live-games-only; Reborn's own games opt in, so a rookie gets
  // the minutes a real blowout hands out. `garbageTime: false` is the old behaviour (measurement, tests).
  sim.garbageTimeQuiet = !!garbageTime;

  // Tactical status (?exp=status): the standing tilt for this game, from the rung he carried in (his Build from
  // tonight's card). Off, nothing is armed and the game is bit-for-bit what it was.
  const statusBefore = status ? statusOf(reborn) : null;
  const statusBuild = status ? buildOf(playerCard) : null;
  if (status) sim.applyStatusTilt(playerCard.id, statusBuild, statusBefore.rung);

  // Enforcer egg: only in a rivalry game (a rival on tonight's opponent
  // roster). The egg rolls on its own seeded stream so the sim's dice
  // are untouched by the egg's existence.
  const rivalsTonight = rivalsOnRoster(rivalryLedger(reborn), oppCards);
  const eggCtx = rivalsTonight.length
    ? {
        rivalBrefs: rivalsTonight.map((r) => r.bref),
        rng: seededStream(hashSeed(`${reborn.seed}|${year}|${season.index}|enforcer-egg`)),
      }
    : null;
  const gameId = gameEvidenceId(reborn.seed, year, season.index + 1);
  const autonomyBefore = reborn.player.autonomy ?? AUTONOMY_START;
  const agencyCtx = {
    coach: gameCoach(teamId, year),
    iq: Number(playerCard.iq) || 50,
    decisionId: `${gameId}|takeover`,
    trust: reborn.player.coachTrust,
    autonomy: autonomyBefore,
    // PA3: plain data (no functions) so a teammate's answer can read how close he is to you and how much you carry.
    role,
    // Tactical status (?exp=status): the rung he carried into this game — teammates accept a core's requests
    // more readily (a moderate effect, never a guarantee). Off, this is 0 and the chance is what it was.
    status: status ? statusBefore.rung : 0,
    mateStrength: Object.fromEntries(Object.entries(teamplayOf(reborn).mates).map(([id, m]) => [id, m.strength])),
    // Chemistry #11 S1 (?exp=glue): the hero's Build (different Builds cooperate differently) rides with the same map the
    // acceptance roll reads; null when off, and the offers are the planner's own pick.
    glue: glue ? { build: buildOf(playerCard) } : null,
    signatureMoves, // Skills M1b: the offensive signature moves he owns (plain ids)
  };
  // #11 S1: a big game (a playoff game, or a rival on the other side) builds the bond faster: successful cooperation in it
  // settles at the clutch rate. Computed before the game so the settlement below can read it.
  const bigGame = !!game.po || rivalsTonight.length > 0;
  const { takeover, extras, egg: eggIncident, autoSignatures, decided, surge: surgeResult, passLinks: driveLinks, tally: playtestTally } = await driveGame(sim, playerCard.id, { onTakeover, window: takeoverWindowFor(rivalryLedger(reborn), oppCards), egg: eggCtx, agency: agencyCtx, participation, surge: surge ? { ...surge, kind: surge.kind || takeoverKindOf(playerCard), ...(rivalryExp && rivalsTonight.length ? { rivalry: { rivalIds: rivalsTonight.map((r) => oppCards.find((c) => c.bref === r.bref)?.id).filter(Boolean) } } : {}) } : null, activeSkills: activeSkills ? { skills: playerCard.skills || [] } : null, autoStyle: { ...AUTO_STYLE, ...autoStyle }, collectPasses: glue });

  const youSide = sim.youSide === "home" ? sim.home : sim.away;
  const stats = youSide.roster.find((p) => p.id === playerCard.id)?.stats || {};
  const line = {
    id: playerCard.id,
    min: Math.round((stats.min || 0) * 10) / 10,
    pts: stats.pts || 0,
    reb: stats.reb || 0,
    oreb: stats.oreb || 0,
    ast: stats.ast || 0,
    stl: stats.stl || 0,
    blk: stats.blk || 0,
    tov: stats.tov || 0,
    fgm: stats.fgm || 0,
    fga: stats.fga || 0,
    tpm: stats.tpm || 0,
    tpa: stats.tpa || 0,
    ftm: stats.ftm || 0,
    fta: stats.fta || 0,
    pf: stats.pf || 0,
    // B183 slice 9: the quarter split [Q1..Q4, OT] off the sim player (null when the counter is absent:
    // a game resumed from a save that predates it — unknown, not a fabricated no-burst).
    qpts: Array.isArray(youSide.roster.find((p) => p.id === playerCard.id)?.qpts)
      ? [...youSide.roster.find((p) => p.id === playerCard.id).qpts] : null,
    // B183 slice 10: signature-skill firings off the sim player (null when unknown: a game resumed
    // from a save that predates the counter — unknown, not a fabricated no-signature-night).
    sigMoments: Number.isInteger(youSide.roster.find((p) => p.id === playerCard.id)?.sigMoments)
      ? youSide.roster.find((p) => p.id === playerCard.id).sigMoments : null,
    // B183 slice 11: Q4/OT go-ahead baskets off the sim player (null when unknown, same rule).
    goAhead: Number.isInteger(youSide.roster.find((p) => p.id === playerCard.id)?.goAhead)
      ? youSide.roster.find((p) => p.id === playerCard.id).goAhead : null,
    // B183 slice 12: longest consecutive made FGs off the sim player (null when unknown, same rule).
    makeStreak: Number.isInteger(youSide.roster.find((p) => p.id === playerCard.id)?.makeStreak)
      ? youSide.roster.find((p) => p.id === playerCard.id).makeStreak : null,
    // Skills M1a: the engine's own shot-zone log (null when he never took a shot: nothing to count, not a fabricated zero).
    zones: shotLogOf(youSide.roster.find((p) => p.id === playerCard.id)),
    created: createdOf(youSide.roster.find((p) => p.id === playerCard.id)), // AS9: the chances his passes made for teammates (null: none)
  };
  const gs = Math.round(gameScore(stats) * 10) / 10;
  const trustBefore = reborn.player.coachTrust;
  const outcomeOf = (t) => (t?.accepted ? sim.clutchLog.find((o) => o.attemptId === t.attemptId) || null : null);
  const takeoverOutcome = outcomeOf(takeover);
  // A decision asked once the game was decided is worth half (B160 C2, weighDecided).
  const graded = combineGrades([weighDecided(gradeTakeover(takeover, takeoverOutcome), takeover), ...extras.map((t) => weighDecided(gradeTakeover(t, outcomeOf(t)), t))]);
  const decidedCount = [takeover, ...extras].filter((t) => t?.decided && gradeTakeover(t, outcomeOf(t))).length;
  // `agencyResult`: a finished agency result handed in instead of the one graded from the game (a test seam: what a hero's choices were worth is hard to produce on demand,
  // and trust, autonomy and the report are settled from it exactly as from a real one). Null (every real game) is the line below, untouched.
  const agency = agencyResult ?? (graded && decidedCount ? { ...graded, decidedCount } : graded);
  // Training pays trust once a week, on the week's last game — never once
  // per game, or a bench player could train his way to starter without
  // ever playing.
  const trainingThisWeek = trainingDone && isWeekBoundary(season.index + 1, REBORN_GAMES_PER_WEEK);
  // A tryout's extra minutes are a chance, not a higher bar: he is judged as the player the coach really has him as (an opening that
  // happens to fall in the same game keeps its own rule: judged at the tier he played).
  const judgedRole = chance && !open.length ? baseRole : role;
  const trustChange = updateTrust(trustBefore, {
    gameScore: gs,
    role: judgedRole,
    standing: baseRole,
    trainingDone: trainingThisWeek,
    minutes: line.min,
    takeover: takeoverOutcome ? { attempted: takeoverOutcome.attempted, made: takeoverOutcome.made } : null,
    agency,
    decided,
  });
  const trustAfter = trustChange.trust;
  const roleAfter = roleForTrust(trustAfter);
  const won = isHome
    ? sim.score.home > sim.score.away
    : sim.score.away > sim.score.home;
  const gameWeek = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
  // Real opponent box lines (the only evidence a rivalry is built from).
  const oppSide = sim.youSide === "home" ? sim.away : sim.home;
  const opponents = oppSide.roster
    .filter((p) => (p.stats?.min || 0) > 0)
    .map((p) => ({
      id: p.id,
      bref: p.bref,
      name: p.name,
      nameEn: p.nameEn || p.name,
      pos: p.pos,
      team: oppId,
      ovr: overall(p),
      min: Math.round((p.stats.min || 0) * 10) / 10,
      pts: p.stats.pts || 0,
      gs: Math.round(gameScore(p.stats) * 10) / 10,
    }));

  let next = structuredClone(reborn);
  next.playtest = foldPlaytest(reborn.playtest, playtestTally, { surge: !!surge, askills: !!activeSkills, skilltree: !!skillTree, milestones: !!milestones, status: !!status, glue: !!glue, rivalry: !!rivalryExp });
  next.player.coachTrust = trustAfter;
  // One of the boosted games is used up (a game he was dressed for, whatever he did in it).
  if (tryoutBoost) next.player.tryout = { ...next.player.tryout, boostLeft: tryoutBoostLeft(reborn) - 1 };
  if (askBoost) next.player.ask = { ...next.player.ask, boostLeft: askBoostLeft(reborn) - 1 };
  const autonomyAfter = clampAutonomy(autonomyBefore + (agency?.autonomyDelta || 0));
  next.player.autonomy = autonomyAfter;
  next.player.rotationRole = roleAfter;
  // PA3: what the screens you called really did (GameSim's points / turnover), settled into the run once per game and
  // teammate. A teammate who said no is reported but moves nothing.
  // #11 S1: a big game settles successful cooperation at the clutch rate (bigGame), and a turnover on a spot/feed play counts
  // with glue (Q2: real mistakes are negative evidence; a rejection never is).
  const screens = [takeover, ...extras].filter((t) => (t?.kind === "screen" || t?.kind === "spot" || t?.kind === "feed" || t?.kind === "setscreen" || t?.kind === "cut") && t.teammate);
  const mateEvidence = screens
    .filter((t) => t.accepted)
    .map((t) => (t.kind === "feed"
      ? settleFeed({ decisionId: t.context.decisionId, offer: t.teammate.offer, run: t.run, critical: bigGame || !t.context.routine, glue })
      : t.kind === "cut"
      ? settleCut({ decisionId: t.context.decisionId, offer: t.teammate.offer, run: t.run, critical: bigGame || !t.context.routine })
      : t.kind === "setscreen"
      ? settleSetScreen({ decisionId: t.context.decisionId, offer: t.teammate.offer, points: t.points || 0, turnover: !!t.turnover, critical: bigGame || !t.context.routine })
      : t.kind === "spot"
      ? settleSpot({ decisionId: t.context.decisionId, offer: t.teammate.offer, run: t.run, critical: bigGame || !t.context.routine, glue })
      : settleScreen({ decisionId: t.context.decisionId, offer: t.teammate.offer, points: t.points || 0, turnover: !!t.turnover, critical: bigGame || !t.context.routine, proposed: t.teammate.proposed })));
  // #11 S1 (glue only): teammates back after time apart — a mate whose last shared game was with another team, now on
  // tonight's roster with history behind him — recover faster (Q3). Off, this is null and the settle is what it was.
  const reunion = glue
    ? new Set(Object.entries(teamplayOf(reborn).mates).filter(([id, m]) => m.lastTeam && m.lastTeam !== teamId && (m.sharedTeam || 0) > 0 && myCards.some((c) => (c.bref || c.id) === id)).map(([id]) => id))
    : null;
  const mates = recordTeammateEvidence(reborn, gameId, mateEvidence, { reunion });
  next.teamplay = mates.teamplay;
  // #11 S1 (glue only): the shared game itself — real counts, the assist-link credit that lets Automatic mode build bonds
  // without answering a popup, and the slow fade of mates left behind. The report carries what moved and why.
  let glueReport = null;
  let teamplayMoved = mates.moved;
  if (glue) {
    const infoOf = (c) => ({ personId: c.bref || c.id, name: c.name, nameEn: c.nameEn || c.name, pos: c.pos });
    const rosterInfos = myCards.filter((c) => c.id !== playerCard.id).map(infoOf);
    const heroMin = (youSide.roster.find((p) => p.id === playerCard.id)?.stats?.min || 0);
    const courtInfos = heroMin > 0 ? youSide.roster.filter((p) => (p.stats?.min || 0) > 0 && p.id !== playerCard.id).map(infoOf) : [];
    const bySimId = new Map(myCards.map((c) => [c.id, infoOf(c)]));
    const passLinks = {};
    // driveLinks are assist links read from the box score (one link per unambiguous made basket); keep only the ones
    // that run through the hero, either direction — a mate's link to someone else is not the hero's bond.
    for (const pass of driveLinks || []) {
      const otherId = pass.passerId === playerCard.id ? pass.receiverId : pass.receiverId === playerCard.id ? pass.passerId : null;
      const other = otherId && otherId !== playerCard.id ? bySimId.get(otherId) : null;
      if (!other) continue;
      const link = passLinks[other.personId] || (passLinks[other.personId] = { ...other, count: 0 });
      link.count += 1;
    }
    const shared = recordSharedGame(mates.teamplay, gameId, { teamId, roster: rosterInfos, court: courtInfos, passLinks, items: mateEvidence, settled: mates.moved });
    next.teamplay = shared.teamplay;
    const merged = new Map();
    for (const m of [...mates.moved, ...shared.moved]) {
      const prev = merged.get(m.personId);
      if (prev) {
        prev.delta = Math.round((prev.delta + m.delta) * 10) / 10;
        prev.strength = m.strength;
        if (m.reason) prev.reason = prev.reason ? `${prev.reason}+${m.reason}` : m.reason;
        if (m.reunion) prev.reunion = true;
      } else merged.set(m.personId, { ...m });
    }
    teamplayMoved = [...merged.values()];
    glueReport = {
      bigGame,
      links: Object.entries(passLinks).map(([personId, l]) => ({ personId, name: l.name, nameEn: l.nameEn, count: l.count })),
      reunion: [...(reunion || [])].map((id) => { const m = teamplayOf(reborn).mates[id]; return { personId: id, name: m?.name, nameEn: m?.nameEn }; }),
      decayed: shared.moved.filter((m) => m.reason === "apart").map((m) => ({ personId: m.personId, name: m.name, nameEn: m.nameEn })),
    };
  }
  const gambles = [takeover, ...extras].filter((t) => t?.kind === "defense" && t.choiceId !== "stay" && t.run);
  const defense = gambles.length ? gambles.map((t) => ({ move: t.choiceId, skill: t.run.skill, used: t.run.used, steal: t.run.steal, blocked: !!t.run.blocked, rebounded: !!t.run.rebounded, boardMine: !!t.run.boardMine, foul: t.run.foul, fouls: t.run.fouls, forcedTurnover: t.run.forcedTurnover })) : null;
  // AS4 / AS5: what he asked of the offence (the glass, the screen he set): whether it reached him, and what came of it.
  const offered = [takeover, ...extras].filter((t) => (t?.kind === "crash" || t?.kind === "setscreen" || t?.kind === "cut" || t?.kind === "space" || t?.kind === "organize") && t.run);
  const offense = offered.length ? offered.map((t) => ({ move: t.choiceId, skill: t.run.skill ?? null, used: !!t.run.used, boardMine: !!t.run.boardMine, rebounded: !!t.run.rebounded, points: t.run.points ?? 0, turnover: !!t.run.turnover, touched: !!t.run.touched, quality: t.run.quality ?? null, name: t.teammate?.offer?.name, nameEn: t.teammate?.offer?.nameEn })) : null;
  // Skills M1b: every move fired this game (his own choices and the autopilot's), for the post-game line. A refused attempt is
  // listed as such and spent nothing.
  const signatureRuns = [...[takeover, ...extras].filter((t) => t?.kind === "signature" && t.run).map((t) => ({ ...t.run, auto: false })), ...autoSignatures];
  const signature = signatureRuns.length || signatureMoves.length
    ? { used: sim.activeSignatureUses || 0, left: signaturesLeft(sim), runs: signatureRuns, levels: Object.fromEntries(signatureMoves.map((id) => [id, levelOf(proficiency[id])])) }
    : null;
  const teamplay = screens.length || teamplayMoved.length
    ? {
        items: [
          ...mateEvidence,
          ...screens.filter((t) => !t.accepted).map((t) => ({ kind: t.kind, rejected: true, proposed: true, personId: t.teammate.offer.personId, teammateId: t.teammate.offer.teammateId, name: t.teammate.offer.name, nameEn: t.teammate.offer.nameEn, chance: t.teammate.chance })),
        ],
        moved: teamplayMoved,
      }
    : null;
  next.identity = maybeReveal(next.identity, trustAfter);
  // The trust-40 reveal flips here (if it flips at all) — the report
  // carries it so the view can stage the reveal moment.
  const revealedNow = !reborn.identity.revealed && next.identity.revealed;
  next.player.seasonLog.push({
    year,
    game: season.index + 1,
    gameId,
    started,
    opp: oppId,
    home: isHome,
    min: line.min,
    pts: line.pts,
    reb: line.reb,
    ast: line.ast,
    // C5: the rest of the line (a start review is judged on it), and whether this game closed a trained week (the coach reads the training
    // record from it). A log from before has none of them: unknown, not zero.
    stl: line.stl, blk: line.blk, tov: line.tov, pf: line.pf, fgm: line.fgm, fga: line.fga,
    // B183 slice 9: the quarter split (~19 bytes a row), so the hero's derived highlight can prove a
    // fourth-quarter burst; a log from before has none of it: unknown, not zero.
    ...(Array.isArray(line.qpts) ? { qpts: line.qpts } : {}),
    // B183 slice 10: the signature count (~15 bytes a row), so the hero's derived highlight can prove
    // a signature night; a log from before has none of it: unknown, not zero.
    ...(Number.isInteger(line.sigMoments) ? { sigMoments: line.sigMoments } : {}),
    // B183 slice 11: the go-ahead count (~13 bytes a row), so the hero's derived highlight can prove
    // a late go-ahead basket; a log from before has none of it: unknown, not zero.
    ...(Number.isInteger(line.goAhead) ? { goAhead: line.goAhead } : {}),
    // B183 slice 12: the takeover streak (~15 bytes a row), so the hero's derived highlight can
    // prove a takeover stretch; a log from before has none of it: unknown, not zero.
    ...(Number.isInteger(line.makeStreak) ? { makeStreak: line.makeStreak } : {}),
    ...(trainingThisWeek ? { trained: true } : {}),
    // C3: what the coach saw (the line he judged, the trust it left, the minutes he was aiming for). A log from before has none of them.
    gs,
    trust: trustAfter,
    tgt: ROLE_MINUTES[role],
    takeovers: takeoverOutcome ? 1 : 0,
    role: roleAfter,
    ...(openings.length ? { open: true } : {}),
    won,
    ...(game.po ? { po: { round: game.po.round, series: game.po.series, n: game.po.n } } : {}),
    // The final score (league standings and tie-breaks read it); a log from before this was kept still counts W-L.
    ptsFor: isHome ? sim.score.home : sim.score.away,
    ptsAgainst: isHome ? sim.score.away : sim.score.home,
  });
  // B183 slice 6: teammates' last five games (DNP/absent included), recorded at this same settlement point —
  // the one every Reborn path reaches (live, instant/bulk via playSeason, playoffs via playPlayoffGame's
  // gameOverride, whose pseudo-season index continues the year's count, so gameId stays unique and a
  // re-settled game dedupes). Teammates have no persistent card (rebuilt per game), so rows live keyed by
  // person in the run's own state; the hero is not recorded here (slice 1 derives his from seasonLog).
  // The full roster, not just tonight's dressed men: a teammate out tonight was absent from the box and
  // still gets his DNP row. Information only — nothing here feeds trust, growth, form or the market.
  const dressedById = new Map(myCards.map((c) => [c.id, c]));
  const fullRoster = rosterCards(players, teamId, year)
    .filter((c) => c.bref !== reborn.identity.bref)
    .map((c) => dressedById.get(c.id) || c);
  next.teammateHighlights = recordTeammateHighlights(next.teammateHighlights, {
    cards: fullRoster,
    roster: youSide.roster,
    gameId,
    opp: oppId,
    won,
    heroId: playerCard.id,
  });
  // Milestones (#13, ?exp=milestones): settle right after the game, from the log — the report carries what fired tonight, never a
  // season review. Off, this block does not exist: the state and the report are bit-for-bit what they were.
  let freshMilestones = [];
  if (milestones) {
    const before = new Set((reborn.milestones || []).map((m) => m.id));
    next = settleMilestones(next);
    freshMilestones = (next.milestones || []).filter((m) => !before.has(m.id));
  }
  // Tactical status (#8, ?exp=status): earned after the game, from the rolling window in the log (the entry above
  // is already in it). Status never touches minutes, the role, or the contract — it only records the rung, and
  // the report carries what moved tonight. Off, the state and the report are bit-for-bit what they were.
  let freshStatus = null;
  if (status) {
    freshStatus = assessStatus(statusFacts(next, { card: playerCard }), statusBefore);
    const { changed: _changed, score: _score, games: _games, rate: _rate, role: _r, cap: _c, ...record } = freshStatus;
    next.player.tacticalStatus = record;
  }
  // C5b: a start review closes on its own last game (this game's ask-chance already counted down above; a pass sets the starter trial after it).
  const reviewOutcome = settleReview(next);
  // PR3: the game's XP converts into attribute gains under the current
  // training focus (awardGrowth + ceilings; the ledger is the only store).
  const growthOut = applyGameGrowth(next, {
    year,
    cards: myCards,
    rows: players,
    lines: [{ id: playerCard.id, name: playerCard.name, min: line.min, score: gs, practice: trainingThisWeek }],
    xpMultiplier: intensiveMultiplier(reborn, gameWeek),
    week: gameWeek,
  });
  next.player.growth = growthOut.growth;
  season.index += 1;
  // The rest of the league plays this day's games (and, after the player's last game, whatever is left of the schedule).
  if (season.league) advanceLeague(next, players, { year, throughDay: season.index >= season.games.length ? Infinity : game.day });

  const reportCore = {
    gameId,
    year,
    game: season.index,
    won,
    margin: Math.abs(sim.score.home - sim.score.away),
    line: { ...line, score: gs },
    gameScore: gs,
    // B160 C2: what he did once the game was decided (4th quarter, 20+ either way); absent when he was not on the floor for any of it.
    ...(decided ? { decided } : {}),
    ...(surgeResult ? { surge: surgeResult } : {}), // Star Surge: only a game played with the experiment on has one
    you: { pos: playerCard.pos, ovr: overall(myClone) },
    opponents,
    takeover: takeoverOutcome ? { attempted: takeoverOutcome.attempted, made: takeoverOutcome.made } : null,
    // The real evidence a championship keepsake needs: this game clinched the title (jerseyEligibility reads it, nothing else sets it).
    ...(game.po?.titleGame && won ? { isChampionship: true } : {}),
  };
  const rivalry = recordRivalryMeetings(rivalryLedger(reborn), reportCore);
  next.rivalries = rivalry.ledger;
  // Jersey exchange (J3): a rival who really played tonight and has earned enough respect may offer a jersey. Evidence is the
  // same report + rivalry ledger; deterministic ids make a replayed game add nothing. No gameplay effect.
  const jerseys = offersForGame(jerseyState(reborn), { report: reportCore, ledger: rivalry.ledger, rivalry });
  if (jerseys.state.offers.length || jerseys.state.collection.length) next.jerseys = jerseys.state;
  // Rivals on tonight's roster who did not make it a meeting, and why (never silent).
  const metBrefs = new Set(rivalry.met.map((m) => m.rival.bref));
  const missed = rivalsOnRoster(rivalryLedger(reborn), oppCards)
    .filter((r) => !metBrefs.has(r.bref))
    .map((r) => ({ bref: r.bref, name: r.name, nameEn: r.nameEn, why: line.min <= 0 ? "you-dnp" : "he-dnp" }));
  // #6 S1/S3 (?exp=rivalry): tonight's matchup goal, settled from the report's own numbers (pts/gs only), and the season
  // series it leaves. Off, the goal is null, no duel is recorded, and the report is bit-for-bit what it was.
  const duelGoal = rivalryExp ? duelGoalFor({ build: buildOf(playerCard), role }) : null;
  const duels = rivalry
    ? rivalry.met.map(({ rival, meeting }) => ({ ...settleDuel(duelGoal, meeting), season: seasonHeadToHead(rival, year) }))
    : [];
  // Career fragments (decision 4): paid by this game's evidence only, once per gameId.
  const fragmentBuild = buildOf(playerCard); // B233: the standout bar is the Build's own
  const fragments = earnFromGame(fragmentLedger(reborn), { gameId, min: line.min, gameScore: gs, role, build: fragmentBuild, rivalryWon: won && rivalry.met.length > 0, duelWon: rivalryExp && duels.some((d) => d.won) });
  next.player.fragments = fragments.ledger;
  if (rivalry.formed.length) {
    next.timeline = { ...(next.timeline || {}), events: [...(next.timeline?.events || []), ...rivalry.formed.map(rivalryTimelineEvent)] };
  }
  // #6 S3: a meeting that ties this season's series gets a timeline line. A replayed game records no meeting, so it ties nothing twice.
  const tiedEvents = rivalryExp
    ? rivalry.met.map(({ rival, meeting }, i) => {
        const s = duels[i]?.season;
        return s && s.wins > 0 && s.wins === s.losses ? rivalrySeriesTiedEvent(rival, s, meeting) : null;
      }).filter(Boolean)
    : [];
  if (tiedEvents.length) {
    next.timeline = { ...(next.timeline || {}), events: [...(next.timeline?.events || []), ...tiedEvents] };
  }

  return {
    reborn: next,
    report: {
      ...reportCore,
      day: game.day,
      ...(game.po ? { po: { ...game.po } } : {}),
      opp: oppId,
      home: isHome,
      score: { ...sim.score },
      team: styleOfSide(sim, sim.youSide), // what his team actually ran tonight, counted by the engine (pace, offence, doubles sent), and whose coach ran it (B212: the coach's name, like the shared result page)
      trustBefore,
      trustAfter,
      trustDelta: trustChange.delta,
      trustParts: trustChange.parts,
      roleBefore: role,
      roleAfter,
      // C1: the tier he was lifted for tonight, and who was really out (null when nobody was: most games).
      vacancy: openings.length
        ? { baseRole, role, by: openings.map((r) => ({ name: r.name, pos: r.pos, mpg: r.mpg, gp: r.gp })) }
        : null,
      // C1: the game after a run of openings says whether the coach kept him up (his trust decides, never the loan itself).
      vacancyEnded: openings.length ? null : openingEnded(reborn.player.seasonLog, baseRole, roleForTrust(TRUST_START)),
      // C3b: the minutes his role asked for, against what the roster data gives him, and which teammates at his position paid or were paid.
      tryoutBoost: tryoutBoost ? { role, baseRole, left: tryoutBoostLeft(reborn) - 1 } : null, // played one tier up after a passed tryout
      askBoost: askBoost ? { role, baseRole, left: askBoostLeft(reborn) - 1 } : null, // ... or after the coach granted an ask
      review: reviewOutcome, // the start review that closed with this game: { status, result } or null
      ...(freshMilestones.length ? { milestones: freshMilestones } : {}), // what fired tonight (only with ?exp=milestones)
      ...(freshStatus ? { status: { rung: freshStatus.rung, build: freshStatus.build, changed: freshStatus.changed, score: freshStatus.score, games: freshStatus.games } } : {}), // the rung after tonight (only with ?exp=status)
      minutes: minutesShift ? { target: minutesShift.asked, baseline: defaultTargetOf(playerCard), delta: minutesShift.delta, moved: minutesShift.moved, shortfall: minutesShift.shortfall, moves: minutesShift.moves.map(({ name, from, to }) => ({ name, from, to })) } : null,
      revealedNow,
      growth: growthOut.entries,
      intensive: intensiveMultiplier(reborn, gameWeek) > 1,
      specialty: activeSpecialty(reborn, gameWeek),
      specialtyAttrs: specialtyAttributes(reborn, gameWeek), // B234: what that week's levels were aimed at (an aimed week has no skill family to read it from)
      study: activeStudy(reborn, gameWeek),
      fragments: { earned: fragments.earned, reasons: fragments.reasons, balance: fragments.ledger.balance, build: fragmentBuild },
      takeover: takeoverOutcome
        ? {
            option: takeover.actionHint,
            shooterId: takeoverOutcome.shooterId,
            attempted: takeoverOutcome.attempted,
            made: takeoverOutcome.made,
            points: takeoverOutcome.points,
            zone: takeoverOutcome.zone,
            reason: takeoverOutcome.reason,
          }
        : null,
      agency: agency ? { ...agency, trustApplied: Math.round(agency.trustDelta), autonomyBefore, autonomyAfter } : null,
      teamplay,
      ...(glueReport ? { glue: glueReport } : {}), // #11 S1: only a game played with ?exp=glue has one
      defense,
      offense,
      signature,
      weekBoundary: isWeekBoundary(season.index, REBORN_GAMES_PER_WEEK),
      enforcerEgg: eggIncident || null,
      jersey: { offers: jerseys.created.map((o) => ({ id: o.id, fromBref: o.fromBref, fromName: o.fromName, fromNameEn: o.fromNameEn, reasons: o.reasons, respect: o.respect })) },
      rivalry: {
        formed: rivalry.formed.map((r) => ({ bref: r.bref, name: r.name, nameEn: r.nameEn, origin: r.origin, reason: r.reason })),
        met: rivalry.met.map(({ rival, meeting }, i) => ({ bref: rival.bref, name: rival.name, nameEn: rival.nameEn, ...meeting, ...headToHead(rival), ...(rivalryExp ? { duel: { kind: duels[i].kind, build: duels[i].build, ...(duels[i].expected != null ? { expected: duels[i].expected } : {}), won: duels[i].won, tied: duels[i].tied }, season: duels[i].season } : {}) })),
        missed,
      },
    },
  };
}

/** Play the rest of the season, one game at a time. Returns the final state + summary. */
export async function playSeason(reborn, season, players, opts = {}) {
  let current = reborn;
  const reports = [];
  while (season.index < season.games.length) {
    const out = await playGame(current, season, players, opts);
    if (!out) break;
    current = out.reborn;
    reports.push(out.report);
    opts.onGame?.(out.report);
  }
  const log = current.player.seasonLog;
  return {
    reborn: current,
    reports,
    summary: {
      year: season.year,
      games: reports.length,
      wins: reports.filter((r) => r.won).length,
      pts: log.reduce((n, e) => n + (e.pts || 0), 0),
      takeovers: log.reduce((n, e) => n + (e.takeovers || 0), 0),
      finalTrust: current.player.coachTrust,
      finalRole: current.player.rotationRole,
    },
  };
}
