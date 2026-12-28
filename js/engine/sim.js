import { TACTICS, coachTactics, composeStaff, isQualityPasser } from "../data/coaches.js";
import { coachStyleFor } from "../data/coachStyle.js";
import { bumpRate, chasePushDeficit, doubleThresholds, fatigueShift, foulLimit, garbageMargin, leadSlowMargin, perfFloorShift, shapeMinutes } from "./coachBehavior.js";
import { shotAppetite } from "./shotAppetite.js";
import { isFloorShooter, isMidHandler, kickOutDamp } from "./shooterType.js";
import { runningFit, scaleTempoCosts, chasePaceMult } from "./paceFit.js";
import { coverageOf, coverageCtx, screenKeep, coverageOpen, coverageMake, bigMismatchMult, blockMult } from "./defenseCoverage.js";
import { organizeSetupMake } from "./organizePlan.js";
import { resolvePnrPlay, pnrKickMult, pnrShotMult, pnrKickChanceBonus, pnrOffBallMake, pnrOpenBonus, pnrScreenMake } from "./pnrPlan.js";
import { rand as rnd, withRng } from "../core/rng.js";
import { getLang, skillNameL } from "../i18n.js";
import { overall } from "../data/players.js";
import { completeProspectCard } from "../data/prospectCard.js";
import { lineupFit, personalityOnPlay, teamChemistry } from "./chemistry.js";
import { AUTOPILOT_SWAPPABLE_GROUPS, chooseTactic, neutralTacticChoice } from "./tacticChoice.js";
import { buildSamePosMatchups } from "./matchups.js";
import { ADAPTATION_DISCIPLINE, ADAPTIVE_USAGE, TARGETED_ROTATION, adaptivePreferences, adaptiveUsageMultiplier, analyzeLineupMatchups, crossChangeAllowed, planCrossMatch, planPnrCoverage, planTargetedRotation, rampMultiplier, tacticSwitchAllowed, usageEvidence } from "./adaptiveCoaching.js";
import { classifyClutchRole, deliveryOf } from "./clutchRole.js";
import { normalizeTimeoutTier, timeoutTierLabel, timeoutTierParams } from "./timeoutTiers.js";
import { applyLineupPositionEffects, inGameInjuryChance, systemFitScore } from "../data/intangibles.js";
import {
  activeDuoIds,
  isJokerJamalTwoMan,
  skillBlockBonus,
  skillChargeChance,
  skillDefCaptainOpenPenalty,
  skillDefenderTovBonus,
  hasEliteStaminaSkill,
  skillFatigueMult,
  skillFoulRisk,
  skillKickMult,
  skillMakeBonus,
  skillOnBallWrapPressure,
  skillOpennessDelta,
  skillPassWeight,
  skillStealBonus,
  skillStealFeedLabel,
  skillReboundMult,
  skillTechChance,
  skillPassCareTov,
  skillTunnelVisionTov,
  skillDuoKickTargetMult,
  skillBlockResist,
  skillKickOpenBonus,
  skillHotSwingMult,
  skillHotEffectMult,
  applySkillAttributeBoosts,
  trySignatureBlock,
  trySignatureOffense,
  fireSignature,
  trySignatureSteal,
  signatureFeedFlavor,
  paintFinishFeedLabel,
} from "../data/skills.js";
import {
  aggressionLevel,
  shotGateLevel,
  ensurePlayerOrders,
  ensureRoles,
  fitMinuteBudget,
  FOCUS_PLAYS,
  getTempoDef,
  isAllOutDefense,
  isHustleOffense,
  normalizeTempo,
  ORDER_ACTION,
  roleMinutesMoraleDelta,
  shotOpenThreshold,
  usageForBallAction,
} from "./gameplan.js";
import { inferPlayerRole } from "../data/playerMinutes.js";
import {
  confidenceLabel,
  formConfidence,
  formKickPassMult,
  formKickTargetMult,
  formMakeBonus,
  formShotBoldMult,
  formSpacingBonus,
  formTactical,
  formUsageMult,
  tacticalLabel,
} from "./form.js";
import {
  ensureGrade,
  gradeAssist,
  gradeBlock,
  gradeDreb,
  gradeFoul,
  gradeFtMake,
  gradeFtMiss,
  gradeGoodContest,
  gradeHockeyAssist,
  gradeLetter,
  gradeMake,
  gradeMiss,
  gradeOreb,
  gradeScreen,
  gradeScoredOn,
  gradeSteal,
  gradeTov,
  gradeTone,
  pickScreener,
} from "./grade.js";
import { clamp } from "../core/seededRandom.js";
import { tallyShot, tallySignature } from "./shotLog.js";
import { compatibleFirst, nearestToSlot, positionGap, reseatLineup } from "./lineupSlots.js";

/** Garbage time: a gap of 20 in the 4th quarter or later; for Reborn's games (the opt-in) it ends once the gap is back to 14 or less. */
export const GARBAGE_MARGIN = 20;
export const GARBAGE_EXIT_MARGIN = 14;

const QUARTER_SEC = 12 * 60;

// "自动轮换" rotation autopilot: pure fatigue management, no tactical opinions.
export const ROTATION_FATIGUE_OUT = 70; // sub out once fatigue reaches this
export const ROTATION_FATIGUE_IN = 0; // a resting STARTER returns the instant they hit this (fully recovered)
/** 托管助手叫暂停时，永远给玩家留下的暂停数（直播时）。7 个暂停里助手最多只能用 3 个，
 *  否则它会在上半场把暂停花光，玩家下半场想自己叫暂停就没有了。快速模拟里没有玩家，不保留。 */
export const ASSISTANT_TIMEOUT_RESERVE = 4;
/**
 * M2b-1 clutch-decision tuning. Read ONLY on the player-decision path; the late-game script keeps its own
 * 0.78 hand-off gate and x4.5 / x1.8 kick weights, so ordinary games are untouched. Exported (mutable) so a
 * paired-seed calibration probe can sweep it; the values below are the calibrated defaults.
 */
// Decision path only. Delivery is role-aware (js/engine/clutchRole.js): on-ball roles get the hand-off gate, off-ball
// roles get a kick-out instead of the ball. Nothing here changes ordinary play or the late-game script.
export const CLUTCH_DECISION_TUNING = { onBallHandoff: 0.78, kickWeight: 4.5, specialistTakesIt: true };
export function assistantMayCallTimeout(remaining, quiet = false) {
  return remaining > (quiet ? 0 : ASSISTANT_TIMEOUT_RESERVE);
}

/**
 * Possession-based NBA sim with full box-score stats.
 * Open look ≠ automatic make. Coach actions apply temporary modifiers.
 */
export class GameSim {
  /**
   * `rng` (optional, () => [0,1)) makes the whole game reproducible: every public entry point listed
   * in SEEDED_ENTRY_POINTS runs with it as the dice source. Omit it and the engine rolls Math.random
   * exactly as before.
   */
  constructor(opts) {
    this.rng = typeof opts?.rng === "function" ? opts.rng : null;
    withRng(this.rng, () => this._init(opts));
  }

  _init({
    home,
    away,
    youSide = "home",
    onEvent,
    onTick,
    onEnd,
    injuries = false,
    speed = 1,
    lang = null,
    adaptiveCoaching = null,
    adaptiveDefense = null,
    adaptiveTactics = null,
    adaptiveDiscipline = null,
    adaptivePersonality = null,
    adaptiveCoverage = null,
    adaptiveRotation = null,
  }) {
    /** Feed/UI language for THIS game (T7): "en" or "zh"; defaults to the app language. */
    this.lang = lang === "en" || lang === "zh" ? lang : getLang();
    this.home = wrapTeam(home, "home");
    this.away = wrapTeam(away, "away");
    // wrapTeam() only reads starterIds to decide the INITIAL onCourt five — it doesn't carry the
    // field onto the wrapped team. 自动轮换's "主力恢复满立即换回" needs to know who the
    // starters actually are for the whole game, so capture it here (fallback: however
    // wrapTeam ended up filling onCourt, if the caller never set starterIds).
    this.home.starterIds = home.starterIds?.length >= 5 ? [...home.starterIds] : this.home.onCourt.map((p) => p.id);
    this.away.starterIds = away.starterIds?.length >= 5 ? [...away.starterIds] : this.away.onCourt.map((p) => p.id);
    assignFeedDisplayNames(this.home, this.away, this.lang);
    this.youSide = youSide;
    this.onEvent = onEvent || (() => {});
    this.onTick = onTick || (() => {});
    this.onEnd = onEnd || (() => {});
    /** Enable in-game injury events (晋级 / 淘汰赛). */
    this.injuriesEnabled = !!injuries;

    this.quarter = 1;
    this.clock = QUARTER_SEC;
    /** Cumulative game seconds elapsed (all quarters) — drives bench fatigue recovery. */
    this.elapsedSec = 0;
    this.score = { home: 0, away: 0 };
    this.possession = rnd() < 0.5 ? "home" : "away";
    // Odd periods open with the tip winner, even periods with the other team.
    // A save from before this field existed keeps the old rule (odd periods = home).
    this.tipWinner = this.possession;
    this.running = false;
    this.paused = false;
    /** null | 'timeout' | 'quarter' | 'half' | 'manual' — why the clock is stopped */
    this.breakReason = null;
    this._pendingQuarterStart = false;
    this.speed = clamp(Number(speed) || 1, 1, 3);
    this._timer = null;
    this._lastPossessionSec = 14;
    this.timeouts = { home: 7, away: 7 };
    /** Your defensive focus: { scheme: 'focus'|'double'|'bump'|null, targetId, defenderId? } */
    this.defensePlan = { scheme: null, targetId: null, defenderId: null };
    /** What each side actually did, counted as it happened (no randomness, no log): offensive possessions, the offence tactic each one ran, and the defence scheme asked for on the opponent's. */
    this.tally = { home: { poss: 0, tactics: {}, schemes: {}, doubles: 0, adaptivePoss: 0, crossMatchPoss: 0, crossTargetPicks: 0, crossHonoured: 0, planTacticChanges: 0, crossMatchChanges: 0, planTacticSuppressed: 0, coveragePoss: {}, coverageChanges: 0, targetedSubs: 0, targetedSubKinds: {} }, away: { poss: 0, tactics: {}, schemes: {}, doubles: 0, adaptivePoss: 0, crossMatchPoss: 0, crossTargetPicks: 0, crossHonoured: 0, planTacticChanges: 0, crossMatchChanges: 0, planTacticSuppressed: 0, coveragePoss: {}, coverageChanges: 0, targetedSubs: 0, targetedSubKinds: {} } };
    /** Scoring run momentum: { side, points, possessions } */
    this.momentum = { side: null, points: 0, streak: 0 };
    /** Timeout possession focus: { id, ttl, label } */
    this.focusPlay = null;
    /** Primary offensive option player id (persists until cleared). */
    this.offenseFocusId = null;
    this.callLeadId = null; // a critical-moment call named this player to lead the possession: the late-game script must not retake it
    /** PA3: set by a player's request for ONE possession only (see step()); transient, never saved. */
    this.requestedBallHandlerId = null;
    this.requestedOrganize = null; // AS5: the player's id when he is running the offence this possession (one step, see the kick-out below)
    this.organizeUsed = null;
    this.organizeCounted = 0; // AS5d: his setup counts for how good it is (organizePlan.js), times this (1 = the move, a takeover stretch more); 0 = not counted. Set with requestedOrganize, never saved
    /** Skills M1b: `{ playerId, id, fired }` fires one of the player's signature moves in ONE possession (default null = nothing changes). */
    this.requestedSignature = null;
    // AS3: a defensive move the player asked for, { playerId, id, stealBoost?, blockBoost? } (the numbers come from the caller, like sim.surge). Consumed by the one
    // possession it was set for; `defenseUsed` is set ONLY when the engine really applied it (he was the defender, and for a block the shot was in the paint),
    // so the caller charges the price for a move that happened and not for one that was never his to make. Transient: never saved.
    this.requestedDefense = null;
    this.defenseUsed = null;
    /** Skills M1b: how many of the shared per-game signature uses are spent. Saved with the game: pauses, subs, OT and a reload cannot refund it. */
    this.activeSignatureUses = 0;
    // Star Surge (Reborn, experimental): { playerId, left, makeBoost, fatigue } while a star has taken the game over, else null. See the possession
    // start. `_surgeLive` is the player whose possession THIS one is (set and cleared there, never saved).
    this.surge = null;
    // Tactical status (Reborn, experimental ?exp=status): { playerId, build, rung } while the hero carries a standing
    // status, else null. Set by the driver for one game (applyStatusTilt); the tilt itself lives on his roster copy
    // (p.statusTilt, read by the two weighted draws) and this field is what managedOffensePlan reads to hold his focus.
    this.statusTilt = null;
    this._surgeLive = null;
    /** M2b-1 clutch decision: armed by submitDecision(), consumed by your next offensive possession. */
    this.clutchDecision = null;
    /** Structured outcomes of every consumed clutch decision (also sent as a `coach` event's meta). */
    this.clutchLog = [];
    this._clutchAttemptSeq = 0;
    this._clutchAttemptId = null;
    this._clutchTouched = false;
    this._clutchTrace = null;
    /** FIFA-style smart manager for your side — three independent switches. */
    this.autoOffense = false; // auto-adjust offensive playbook/focus
    this.autoDefense = false; // auto-adjust defensive scheme/matchup
    this.autoRotation = false; // "自动轮换": leaves tactics alone, only manages fatigue subs
    this.timeoutTier = "balanced"; // B27: auto-timeout strategy tier (conservative / balanced / aggressive)
    // AC2 control ownership. null = derive from who coaches the side (CPU side on;
    // your side only with autoOffense). false = off everywhere (measurement arm).
    // { home, away } = explicit per-side control, used by two-human online play
    // (both false) and by coach-run fast sims (both true).
    this.adaptiveCoaching = adaptiveCoaching === false
      ? false
      : adaptiveCoaching && typeof adaptiveCoaching === "object"
        ? { home: !!adaptiveCoaching.home, away: !!adaptiveCoaching.away }
        : null;
    this.adaptivePlans = { home: null, away: null };
    // AC3 control ownership, parallel to AC2 with the defence switch: a separate
    // flag (same derivation) so manual defence and manual offence stay separate
    // choices, and the cross-match measurement can toggle defence alone.
    // null = derive (CPU side on; your side only with autoDefense), false = off
    // everywhere, { home, away } = explicit (online both false, fast sims both true).
    this.adaptiveDefense = adaptiveDefense === false
      ? false
      : adaptiveDefense && typeof adaptiveDefense === "object"
        ? { home: !!adaptiveDefense.home, away: !!adaptiveDefense.away }
        : null;
    // Per-side defence plans (AC3), recomputed from the floor each possession
    // for a side whose coach may adapt; null for a manual side, whose plan
    // stays exactly the designated side's defensePlan / no plan for the CPU.
    this.defensePlans = { home: null, away: null };
    // AC4 control ownership, parallel to AC2/AC3 with the offence switch: may
    // this side's coach pick its standing system / focus play / ball focus
    // against the opponent and the score (offensePlanFor)? A parallel flag
    // rather than reusing adaptiveCoaching because the managed plan predates
    // the flags and is gated by autoOffense alone — reusing AC2's flag would
    // either kill the assistant in adaptive-off arms or need a special case —
    // and the measurement must toggle tactic choice alone. null = derive
    // (CPU side on; your side only with autoOffense), false = off everywhere,
    // { home, away } = explicit (online both false, fast sims both true).
    this.adaptiveTactics = adaptiveTactics === false
      ? false
      : adaptiveTactics && typeof adaptiveTactics === "object"
        ? { home: !!adaptiveTactics.home, away: !!adaptiveTactics.away }
        : null;
    // AC4: each coach-run side gets one full opponent-aware plan at the first
    // dead ball (tip-off), then breaks/timeouts + light checks. Saved with
    // the game so a resume does not re-plan; an older save counts as planned.
    this._tacticsPlanned = { home: false, away: false };
    // AC5 control ownership: adaptation discipline (evidence thresholds,
    // cooldowns, bounded ramp) pacing the AC2/AC3/AC4 channels. A parallel
    // flag rather than reusing a channel flag because discipline spans all
    // three channels, which have separate switches, and the measurement
    // must toggle pacing alone (discipline off = pre-AC5 trajectory). It
    // never enables a channel: each channel's own flag still decides who
    // may adapt, so a manual side is never rewritten and two-human online
    // (all channels off) is untouched even before its explicit false here.
    // null = discipline on wherever a channel is on, false = off
    // everywhere, { home, away } = explicit (online both false, fast sims
    // both true).
    this.adaptiveDiscipline = adaptiveDiscipline === false
      ? false
      : adaptiveDiscipline && typeof adaptiveDiscipline === "object"
        ? { home: !!adaptiveDiscipline.home, away: !!adaptiveDiscipline.away }
        : null;
    // AC5 per-side pacing state, saved inside the existing sim save object
    // (no new storage key); an older save re-derives it from the current
    // plan on the next possession, so resuming never jumps a plan.
    this.adaptation = { home: freshAdaptation(), away: freshAdaptation() };
    // AC6 control ownership: adaptive personality preferences derived from
    // the coach's Personality 2.0 profile, scaling the AC2 usage shift, AC3
    // cross-match thresholds, AC4 tactic stickiness and AC5 pacing inside
    // their existing bounds. A parallel flag rather than reusing a channel
    // flag because preferences span all four channels and the measurement
    // must toggle personality alone (off = pre-AC6 trajectory). It never
    // enables a channel: each channel's own flag still decides who may
    // adapt, so a manual side is never rewritten and two-human online is
    // untouched (it also passes both false explicitly); season fast sims,
    // half-court 3v3 and hometown challenge pass both true. A coach with
    // no profile derives the neutral preferences = the AC2-AC5 baseline.
    // null = preferences on wherever a channel is on, false = off
    // everywhere, { home, away } = explicit.
    this.adaptivePersonality = adaptivePersonality === false
      ? false
      : adaptivePersonality && typeof adaptivePersonality === "object"
        ? { home: !!adaptivePersonality.home, away: !!adaptivePersonality.away }
        : null;
    // AC7 control ownership: PnR coverage choice (switch/drop/hedge/blitz)
    // by a coach-run defence against the opponent's PnR threat. A parallel
    // flag rather than reusing adaptiveDefense because the measurement must
    // toggle coverage alone; it never enables a channel by itself — the
    // coverage rides the AC3 per-side defence plan, so with adaptiveDefense
    // off (or a manual side) no coverage is chosen and the tactic's own
    // switch/drop modifiers are the whole story, exactly as pre-AC7. null =
    // derive like adaptiveDefense (CPU coach may choose; your side only
    // while autoDefense), false = off everywhere (no dice drawn — coverage
    // choice is deterministic), { home, away } = explicit (online both
    // false, fast sims both true). A standing tactic coverage
    // (switch_all/zone_drop), a named scheme (focus/double/bump) and a
    // manual defFocus lock on either PnR defender all win over the choice.
    this.adaptiveCoverage = adaptiveCoverage === false
      ? false
      : adaptiveCoverage && typeof adaptiveCoverage === "object"
        ? { home: !!adaptiveCoverage.home, away: !!adaptiveCoverage.away }
        : null;
    // AC8 control ownership: targeted rotation — a coach-run rotation may
    // spend one bounded substitution on a real matchup need (a bench
    // defender for the threat who is beating his man, a shooter against a
    // drop) instead of only following fatigue/minutes. A parallel flag
    // rather than reusing a channel flag because rotation is its own
    // switch: null = derive like the others with the rotation switch (CPU
    // coach may; your side only while autoRotation is on, so a manual
    // rotation is never rewritten), false = off everywhere (no dice drawn
    // — the planner is deterministic and the check cadence is a possession
    // count), { home, away } = explicit (online both false, fast sims both
    // true). The fatigue/foul/garbage-time/minute-shaping brain keeps
    // ownership of every other substitution; AC8 only adds, bounded by
    // evidence, cooldown and a per-game cap, and never yanks a protected
    // man (Reborn hero, tactical-status core, manual orders/locks, the
    // named focus, a core minute load).
    this.adaptiveRotation = adaptiveRotation === false
      ? false
      : adaptiveRotation && typeof adaptiveRotation === "object"
        ? { home: !!adaptiveRotation.home, away: !!adaptiveRotation.away }
        : null;
    this._manageCd = 0;
    this._manageLastTo = -999;
    // Apply your side's pre-game matchup gameplan only
    const youSrc = youSide === "home" ? home : away;
    if (youSrc.gameplan?.matchup) {
      this.defensePlan = {
        scheme: youSrc.gameplan.matchup.scheme || "focus",
        targetId: youSrc.gameplan.matchup.targetId || null,
        defenderId: youSrc.gameplan.matchup.defenderId || null,
        assignments: { ...(youSrc.gameplan.matchup.assignments || {}) },
      };
    }
    if (youSrc.gameplan?.matchupAssignments && !this.defensePlan.assignments) {
      this.defensePlan.assignments = { ...youSrc.gameplan.matchupAssignments };
    } else if (youSrc.gameplan?.matchupAssignments) {
      this.defensePlan.assignments = {
        ...youSrc.gameplan.matchupAssignments,
        ...(this.defensePlan.assignments || {}),
      };
    }
    if (youSrc.gameplan?.offenseFocusId) this.offenseFocusId = youSrc.gameplan.offenseFocusId;
  }

  /** Any of the three autopilot switches on? */
  isAutopilotOn() {
    return this.autoOffense || this.autoDefense || this.autoRotation;
  }

  /**
   * AC2: may this side's coach redistribute usage by matchup? The CPU side's coach
   * always may; your side only while offence is managed. An explicit per-side
   * config wins over that derivation (two-human online sets both false, so a
   * remote human's manual offence is never quietly re-weighted).
   */
  adaptiveOffenseEnabled(side) {
    if (this.adaptiveCoaching === false) return false;
    if (this.adaptiveCoaching) return !!this.adaptiveCoaching[side];
    return side !== this.youSide || !!this.autoOffense;
  }

  /**
   * AC5: is adaptation pacing on for this side? Discipline never enables a
   * channel by itself — AC2/AC3/AC4 flags still decide who may adapt — it
   * only paces movement inside a channel that is already on, so the
   * derivation is on-unless-explicitly-off and a manual side stays manual.
   */
  adaptiveDisciplineEnabled(side) {
    if (this.adaptiveDiscipline === false) return false;
    if (this.adaptiveDiscipline) return !!this.adaptiveDiscipline[side];
    return true;
  }

  /**
   * AC6: are this side's adaptive preferences personality-shaped? Like
   * discipline, preferences never enable a channel by themselves — the
   * AC2/AC3/AC4 flags (and the managed assistant's autoOffense gate) still
   * decide who may adapt — they only scale movement inside a channel that
   * is already on, so the derivation is on-unless-explicitly-off and a
   * manual side stays manual.
   */
  adaptivePersonalityEnabled(side) {
    if (this.adaptivePersonality === false) return false;
    if (this.adaptivePersonality) return !!this.adaptivePersonality[side];
    return true;
  }

  /** AC6 preferences for a side from its coach's 2.0 profile (null when preferences are off for the side). */
  adaptivePreferencesFor(side) {
    if (!this.adaptivePersonalityEnabled(side)) return null;
    return adaptivePreferences(this.sideByKey(side)?.profile || null);
  }

  /**
   * Recompute one side's matchup/usage plan from the five actually on the floor.
   * Manual standing orders, a named offence focus, the Reborn hero and a
   * tactical-status core are protected at multiplier 1: adaptive coaching moves
   * the other touches around them, it does not countermand a human/hero choice.
   *
   * AC5: the computed plan is the target. With discipline on, the applied
   * multipliers are the pregame snapshot until the evidence threshold, then
   * ramp toward the target in bounded steps (`advance` marks a real
   * possession; a read-only refresh for display never moves the state).
   * Discipline off applies the target exactly as pre-AC5, drawing no dice.
   */
  refreshAdaptivePlan(off, def, { advance = false } = {}) {
    const side = off === this.home ? "home" : "away";
    if (!this.adaptiveOffenseEnabled(side) || !off?.onCourt?.length || !def?.onCourt?.length) {
      off._adaptivePlan = null;
      this.adaptivePlans[side] = null;
      return null;
    }
    const focusId = off === this.you() ? this.offenseFocusId || off.gameplan?.offenseFocusId : off.gameplan?.offenseFocusId;
    const protectedIds = new Set(off.onCourt
      .filter((p) => p.ordersManual || p.rebornClone || p.statusTilt || p.id === focusId)
      .map((p) => p.id));
    const prefs = this.adaptivePreferencesFor(side);
    const plan = analyzeLineupMatchups(off.onCourt, def.onCourt, { protectedIds, usageScale: prefs?.usageScale ?? 1 });
    if (prefs) plan.personality = prefs.style;
    if (this.adaptiveDisciplineEnabled(side)) this.applyUsageDiscipline(plan, side, advance, prefs);
    off._adaptivePlan = plan;
    this.adaptivePlans[side] = plan;
    return plan;
  }

  /**
   * AC5 usage pacing, in place on the freshly computed target plan: rows keep
   * `targetMultiplier`, `usageMultiplier` becomes what is actually applied.
   * The first plan a side computes is its pregame snapshot and stands at full
   * strength; movement past it waits for the evidence threshold, then each
   * applied multiplier moves at most one ramp step per own possession. A
   * protected man snaps to 1 immediately (protection is a hard rule, not an
   * adjustment), and the ability gate caps the applied value just as it caps
   * the target, so a mid-game order change cannot be ramped around.
   */
  applyUsageDiscipline(plan, side, advance, prefs = null) {
    const state = this.adaptation[side];
    const d = prefs?.discipline || ADAPTATION_DISCIPLINE; // AC6: this coach's pacing constants
    const deficit = this.score[side === "home" ? "away" : "home"] - this.score[side];
    const evidence = usageEvidence(this.tally[side]?.poss || 0, deficit);
    const unlocked = evidence >= d.usageEvidencePoss;
    if (!state.usageBase && advance) {
      state.usageBase = { ...plan.multipliers };
      state.usageApplied = { ...plan.multipliers };
    }
    for (const row of plan.rows) {
      const target = row.usageMultiplier;
      row.targetMultiplier = target;
      let applied;
      if (row.protected) applied = 1;
      else if (!state.usageBase) applied = target; // pregame plan, not yet adopted into state
      else if (!unlocked) applied = state.usageBase[row.attackerId] ?? target; // entrant in the pregame period: personnel, full plan
      else {
        const start = state.usageApplied[row.attackerId] ?? (1 + (target - 1) * d.entrantShare);
        applied = advance ? rampMultiplier(start, target, d.usageRampStep) : start;
      }
      const gatedCap = 1 + ADAPTIVE_USAGE.maxPositiveShift * row.abilityGate;
      applied = Math.min(Math.max(applied, ADAPTIVE_USAGE.minMultiplier), Math.min(ADAPTIVE_USAGE.maxMultiplier, gatedCap));
      row.usageMultiplier = applied;
      plan.multipliers[row.attackerId] = applied;
      if (advance) state.usageApplied[row.attackerId] = applied;
    }
    plan.discipline = { evidence, unlocked };
    return plan;
  }

  /** The current AC1/AC2 plan for a side, refreshed from the floor (null when that side is manual). */
  adaptivePlanFor(side = this.youSide) {
    const off = side === "away" ? this.away : this.home;
    const def = side === "away" ? this.home : this.away;
    return this.refreshAdaptivePlan(off, def);
  }

  /**
   * AC3: may this side's coach plan its defence adaptively (per-side table +
   * bounded cross-match)? Mirrors adaptiveOffenseEnabled with the defence
   * switch: the CPU coach always may; your side only while defence is managed.
   * An explicit per-side config wins (two-human online sets both false, so a
   * remote human's manual defence is never quietly rewritten).
   */
  adaptiveDefenseEnabled(side) {
    if (this.adaptiveDefense === false) return false;
    if (this.adaptiveDefense) return !!this.adaptiveDefense[side];
    return side !== this.youSide || !!this.autoDefense;
  }

  /**
   * AC7: may this side's coach choose a PnR coverage? Mirrors
   * adaptiveDefenseEnabled (defence switch): the CPU coach always may; your
   * side only while defence is managed. The choice rides the AC3 per-side
   * plan, so this flag alone never enables defence planning — a manual side
   * (or adaptiveDefense off) gets no chosen coverage whatever this says.
   */
  adaptiveCoverageEnabled(side) {
    if (this.adaptiveCoverage === false) return false;
    if (this.adaptiveCoverage) return !!this.adaptiveCoverage[side];
    return side !== this.youSide || !!this.autoDefense;
  }

  /**
   * AC8: may this side's coach spend a substitution on a matchup need?
   * Mirrors the other channels with the rotation switch: the CPU coach
   * always may; your side only while rotation is managed, so a manual
   * rotation is never rewritten. An explicit per-side config wins
   * (two-human online sets both false, fast sims both true).
   */
  adaptiveRotationEnabled(side) {
    if (this.adaptiveRotation === false) return false;
    if (this.adaptiveRotation) return !!this.adaptiveRotation[side];
    return side !== this.youSide || !!this.autoRotation;
  }

  /**
   * AC8 hold: the man a targeted swap sat down is not auto-restored by the
   * fatigue/minutes brain (rested-starter return, needy put-back, freshest
   * bench pick) while the answer is still on the floor answering a threat
   * who is still out there — otherwise the rotation brain would undo the
   * matchup swap a possession later. The hold is bounded in possessions;
   * a human substitution is never blocked by it, and with no targeted swap
   * made this is always false, so the old rotation paths are untouched.
   */
  targetedHoldBlocks(team, playerId) {
    const hold = this.adaptation?.[team?.side]?.rotationHold;
    if (!hold || hold.outId !== playerId) return false;
    const totalPoss = (this.tally.home.poss || 0) + (this.tally.away.poss || 0);
    if (totalPoss >= hold.untilPoss) return false;
    if (!team.onCourt.some((p) => p.id === hold.inId)) return false;
    if (hold.threatId) {
      const opp = team === this.home ? this.away : this.home;
      if (!opp.onCourt.some((p) => p.id === hold.threatId)) return false;
    }
    return true;
  }

  /**
   * AC8 targeted rotation, checked on a deterministic possession cadence
   * (no dice: flag-off and manual sides draw nothing and play the old
   * game). The fatigue/foul/garbage-time/minute brain has already run
   * this possession; this only adds one bounded matchup substitution per
   * side when the pure planner finds a clear net gain, paced AC5-style:
   * evidence sample and production gate for a defensive answer (the
   * threat has produced, or the sample/deficit is itself the evidence),
   * a cooldown between swaps, and a per-game cap. Discipline off skips
   * the evidence/cooldown pacing, never the cap. Garbage time and a
   * close game's last two minutes belong to the existing brains and the
   * closing lineup, not to a matchup swap.
   */
  maybeAdaptiveRotation() {
    if (this.paused) return;
    const totalPoss = (this.tally.home.poss || 0) + (this.tally.away.poss || 0);
    for (const side of ["home", "away"]) {
      if (!this.adaptiveRotationEnabled(side)) continue;
      if ((totalPoss + (side === "away" ? 2 : 0)) % TARGETED_ROTATION.checkEveryPoss !== 0) continue;
      const team = this.sideByKey(side);
      const oppSide = side === "home" ? "away" : "home";
      const opp = this.sideByKey(oppSide);
      if (!team?.onCourt?.length || !team.bench?.length || !opp?.onCourt?.length) continue;
      const state = this.adaptation[side];
      if ((state.rotationCount || 0) >= TARGETED_ROTATION.maxSwapsPerGame) continue;
      const disciplineOn = this.adaptiveDisciplineEnabled(side);
      if (disciplineOn && totalPoss < (state.rotationCooldownUntil || 0)) continue;
      if (this.isGarbageTime(team)) continue;
      if (this.quarter >= 4 && this.clock <= 120 && Math.abs(this.score.home - this.score.away) <= 6) continue;

      const prefs = this.adaptivePreferencesFor(side);
      const discipline = prefs?.discipline || ADAPTATION_DISCIPLINE;
      const focusId = team === this.you() ? this.offenseFocusId || team.gameplan?.offenseFocusId : team.gameplan?.offenseFocusId;
      const protectedIds = new Set(team.onCourt
        .filter((p) => p.ordersManual || p.rebornClone || p.statusTilt || p.id === focusId
          || (this.surge?.left > 0 && p.id === this.surge.playerId))
        .map((p) => p.id));
      // A human's saved matchup table (defence manual) names its defenders;
      // managed rotation does not yank a man out of a matchup a human set.
      if (team === this.you() && !this.autoDefense) {
        if (this.defensePlan?.defenderId) protectedIds.add(this.defensePlan.defenderId);
        for (const id of Object.values(this.defensePlan?.assignments || {})) protectedIds.add(id);
      }
      const limit = foulLimit(team.profile, this.quarter);
      const pool = team.bench.filter((p) => availableBody(p)
        && (limit == null || (p.stats.pf || 0) < limit)
        && !this.targetedHoldBlocks(team, p.id));
      if (!pool.length) continue;
      // The shooting answer needs a real drop signal: their standing
      // zone/drop system, or the coverage their coach chose (AC7).
      const oppCoverage = coverageOf(opp.tactic) === "drop" || this.defensePlans[oppSide]?.pnrCoverage === "drop"
        ? "drop" : null;
      const plan = planTargetedRotation(team.onCourt, pool, opp.onCourt, { protectedIds, oppCoverage, prefs });
      if (!plan) continue;
      if (disciplineOn) {
        const deficit = this.score[oppSide] - this.score[side];
        if (plan.kind === "defense") {
          const threatPts = opp.onCourt.find((p) => p.id === plan.threatId)?.stats?.pts || 0;
          const allowed = crossChangeAllowed({
            defPoss: this.tally[oppSide].poss || 0, cooldownUntil: 0, deficit,
            newThreatPoints: [threatPts], discipline,
          });
          if (!allowed) continue;
        } else if ((this.tally[side].poss || 0) < discipline.crossEvidenceDefPoss) {
          continue; // the drop signal plus an evidence sample, not tip-off noise
        }
      }
      const incoming = team.bench.find((p) => p.id === plan.inId);
      const outgoing = team.onCourt.find((p) => p.id === plan.outId);
      const threat = plan.threatId ? opp.onCourt.find((p) => p.id === plan.threatId) : null;
      if (!incoming || !outgoing || !this.substitute(plan.outId, plan.inId, side)) continue;
      state.rotationCount = (state.rotationCount || 0) + 1;
      state.rotationCooldownUntil = totalPoss + TARGETED_ROTATION.cooldownPoss;
      state.rotationHold = {
        outId: plan.outId, inId: plan.inId, threatId: plan.threatId,
        untilPoss: totalPoss + TARGETED_ROTATION.holdPoss,
      };
      const tally = this.tally[side];
      tally.targetedSubs = (tally.targetedSubs || 0) + 1;
      tally.targetedSubKinds = tally.targetedSubKinds || {};
      tally.targetedSubKinds[plan.kind] = (tally.targetedSubKinds[plan.kind] || 0) + 1;
      const tag = team === this.you() ? "" : `【${team.name}】`;
      this.emit("coach", plan.kind === "defense"
        ? this.S(`${tag}定向换人：${incoming.name} 上场对位 ${threat?.name || ""}，${outgoing.name} 先坐一会儿`,
          `${tag}Targeted sub: ${incoming.name} in to guard ${threat?.name || "their threat"}, ${outgoing.name} sits for now`)
        : this.S(`${tag}定向换人：对方沉退护框，${incoming.name} 上场拉开空间，${outgoing.name} 先坐一会儿`,
          `${tag}Targeted sub: they are dropping to the rim, ${incoming.name} in for spacing, ${outgoing.name} sits for now`),
      { targetedSub: { ...plan, side } });
    }
  }

  /**
   * AC7 coverage pacing, AC5's rules applied to the coverage channel: the
   * first coverage a side computes is its pregame plan and stands; changing
   * it needs the same evidence threshold and cooldown as a cross-match set
   * change (both are defensive-plan changes, and AC6 personality scales the
   * same constants), and adopting a set coverage mid-game needs the PnR
   * handler to have produced — dropping to none needs no production gate.
   * Personnel is not thrash: a held coverage whose handler/screener threat
   * has left the floor replans immediately. Read-only refreshes show the
   * held coverage without adopting or changing anything. Deterministic, no
   * dice: discipline off applies the target exactly, coverage off never
   * reaches here.
   */
  applyCoverageDiscipline(target, def, off, side, { advance, prefs = null }) {
    const discipline = prefs?.discipline || ADAPTATION_DISCIPLINE;
    const state = this.adaptation[side];
    const offSide = side === "home" ? "away" : "home";
    const defPoss = this.tally[offSide]?.poss || 0;
    const deficit = this.score[offSide] - this.score[side];
    const held = state.coverageHeld;
    if (!held) {
      if (advance) {
        state.coverageHeld = { ...target };
        state.coverageCooldownUntil = defPoss + discipline.crossCooldownDefPoss;
      }
      return target;
    }
    const offIds = new Set(off.onCourt.map((p) => p.id));
    if (!offIds.has(held.handlerId) || !offIds.has(held.screenerId)) {
      if (advance) {
        state.coverageHeld = { ...target };
        state.coverageCooldownUntil = defPoss + discipline.crossCooldownDefPoss;
      }
      return target;
    }
    if (held.coverage === target.coverage && held.handlerId === target.handlerId && held.screenerId === target.screenerId) {
      if (advance) state.coverageHeld = { ...target };
      return target;
    }
    const handlerPts = target.coverage
      ? [off.onCourt.find((p) => p.id === target.handlerId)?.stats?.pts || 0]
      : [];
    if (advance && crossChangeAllowed({ defPoss, cooldownUntil: state.coverageCooldownUntil, deficit, newThreatPoints: handlerPts, discipline })) {
      state.coverageHeld = { ...target };
      state.coverageCooldownUntil = defPoss + discipline.crossCooldownDefPoss;
      const tally = this.tally[side];
      tally.coverageChanges = (tally.coverageChanges || 0) + 1;
      return target;
    }
    return held;
  }

  /**
   * AC3: this side's defence plan for the five actually on the floor.
   *
   * A manual side keeps the pre-AC3 behaviour exactly: the designated side's
   * own defensePlan (saved table, scheme, focus defender — all human-set), or
   * no plan at all for a CPU side whose coach may not adapt. No dice are drawn
   * either way, so adaptive-off reproduces the old game.
   *
   * A coach-run side gets a per-side table (same-position first) with bounded
   * cross-matches from planCrossMatch, recomputed every possession so
   * substitutions, fatigue and fouls are already in it. Explicit human choices
   * win over the planner: while defence is manual the saved assignment table
   * is locked pair by pair, a named focus defender/target pair is locked, and
   * a defender carrying a manual defFocus order is never moved. The scheme
   * (focus/double/bump) is never touched here — that stays the human's or
   * managedDefense's call, and the double-team cost model is unchanged.
   */
  refreshDefensePlan(def, off, { advance = false } = {}) {
    const side = def === this.home ? "home" : "away";
    if (!this.adaptiveDefenseEnabled(side) || !def?.onCourt?.length || !off?.onCourt?.length) {
      this.defensePlans[side] = null;
      return def === this.you() ? this.defensePlan : null;
    }
    const base = def === this.you()
      ? this.defensePlan || { scheme: null, targetId: null, defenderId: null }
      : { scheme: null, targetId: null, defenderId: null };
    const lockedAssignments = {};
    // The table is the human's while defence is manual; under autoDefense the
    // coach owns it (refreshDefenseAssignments already rebuilds it), so only
    // the named focus pair stays locked there.
    if (def === this.you() && !this.autoDefense) Object.assign(lockedAssignments, base.assignments || {});
    if (base.defenderId && base.targetId) lockedAssignments[base.targetId] = base.defenderId;
    const lockedDefenderIds = new Set(def.onCourt
      .filter((p) => p.ordersManual && p.orders?.defFocus && p.orders.defFocus !== "auto")
      .map((p) => p.id));
    const prefs = this.adaptivePreferencesFor(side);
    const planned = planCrossMatch(off.onCourt, def.onCourt, { lockedAssignments, lockedDefenderIds, crossPrefs: prefs?.cross || null });
    // AC5: the planner's set is the target; the held set is what is applied.
    // Discipline off applies the target exactly as pre-AC5.
    const applied = this.adaptiveDisciplineEnabled(side)
      ? this.applyCrossDiscipline(planned, def, off, side, { advance, lockedAssignments, lockedDefenderIds, prefs })
      : planned;
    const plan = {
      ...base,
      assignments: applied.assignments,
      crossMatch: Object.fromEntries(applied.crossMatches.map((c) => [c.attackerId, c.defenderId])),
      crossMatches: applied.crossMatches,
    };
    // AC7: the coach's PnR coverage for this floor, on the plan so the shot
    // model reads it beside the scheme. Null unless coverage is on for this
    // side AND nothing human/system-chosen already answers the PnR: a
    // standing switch_all/zone_drop tactic coverage stands, a named scheme
    // (focus/double/bump) stands, and planPnrCoverage itself returns none
    // when either PnR defender carries a manual defFocus lock.
    plan.pnrCoverage = null;
    plan.pnrCoveragePlan = null;
    if (this.adaptiveCoverageEnabled(side) && !base.scheme && !coverageOf(def.tactic)) {
      const target = planPnrCoverage(off.onCourt, def.onCourt, { assignments: applied.assignments, lockedDefenderIds, prefs });
      const held = this.adaptiveDisciplineEnabled(side)
        ? this.applyCoverageDiscipline(target, def, off, side, { advance, prefs })
        : target;
      plan.pnrCoverage = held.coverage || null;
      plan.pnrCoveragePlan = held;
    }
    this.defensePlans[side] = plan;
    // Under autoDefense the coach-owned table on defensePlan stays truthful for
    // the board/save; scheme and focus fields are not touched. While defence
    // is manual the merged plan is transient and defensePlan is never written.
    if (def === this.you() && this.autoDefense) {
      this.defensePlan = { ...(this.defensePlan || {}), assignments: applied.assignments };
    }
    return plan;
  }

  /**
   * AC5 cross-match pacing: the planner recomputes its ideal set every
   * possession, but the applied set is held. The first set a side computes
   * is its pregame plan and stands; changing it needs the evidence
   * threshold, the cooldown since the last change, and — for a threat who
   * would gain a cross-match he does not already hold — production evidence
   * (see crossChangeAllowed). A held pair whose man leaves the floor or
   * whom a human lock now covers drops immediately: personnel and human
   * choices are not thrash. Held records keep their adoption-time channel
   * and edges, so the surface reports why the coach moved, not a re-priced
   * justification. Read-only refreshes (`advance` false) show the held set
   * without adopting or changing anything.
   */
  applyCrossDiscipline(planned, def, off, side, { advance, lockedAssignments, lockedDefenderIds, prefs = null }) {
    const discipline = prefs?.discipline || ADAPTATION_DISCIPLINE; // AC6: this coach's pacing constants
    const state = this.adaptation[side];
    const offSide = side === "home" ? "away" : "home";
    const defPoss = this.tally[offSide]?.poss || 0;
    const deficit = this.score[offSide] - this.score[side];
    const offIds = new Set(off.onCourt.map((p) => p.id));
    const defIds = new Set(def.onCourt.map((p) => p.id));
    const held = (state.crossHeld || []).filter((c) =>
      offIds.has(c.attackerId) && defIds.has(c.defenderId)
      && !lockedDefenderIds.has(c.defenderId)
      && (!lockedAssignments[c.attackerId] || lockedAssignments[c.attackerId] === c.defenderId));
    const keyOf = (list) => list.map((c) => `${c.attackerId}>${c.defenderId}`).sort().join("|");
    if (state.crossHeld === null) {
      // Pregame plan stands as computed; adoption (and its cooldown) happens
      // on the first real possession, not on a display refresh.
      if (advance) {
        state.crossHeld = planned.crossMatches.map((c) => ({ ...c }));
        state.crossCooldownUntil = defPoss + discipline.crossCooldownDefPoss;
      }
      return planned;
    }
    if (keyOf(held) === keyOf(planned.crossMatches)) {
      if (advance) state.crossHeld = held;
      return { assignments: planned.assignments, crossMatches: held };
    }
    const heldAttackers = new Set(held.map((c) => c.attackerId));
    const newThreatPoints = planned.crossMatches
      .filter((c) => !heldAttackers.has(c.attackerId))
      .map((c) => off.onCourt.find((p) => p.id === c.attackerId)?.stats?.pts || 0);
    if (advance && crossChangeAllowed({ defPoss, cooldownUntil: state.crossCooldownUntil, deficit, newThreatPoints, discipline })) {
      state.crossHeld = planned.crossMatches.map((c) => ({ ...c }));
      state.crossCooldownUntil = defPoss + discipline.crossCooldownDefPoss;
      const tally = this.tally[side];
      tally.crossMatchChanges = (tally.crossMatchChanges || 0) + 1;
      return planned;
    }
    // Hold: rebuild the table from the planner's baseline plus the held
    // swaps. A swap whose displaced man is now human-locked cannot be
    // honoured and drops; the rest of the held set stands.
    const assignments = { ...planned.baselineAssignments };
    const appliedHeld = [];
    for (const c of held) {
      const displacedId = Object.keys(assignments).find((aId) => assignments[aId] === c.defenderId);
      if (!displacedId || displacedId === c.attackerId) {
        if (assignments[c.attackerId] === c.defenderId) appliedHeld.push(c);
        continue;
      }
      if (lockedAssignments[displacedId]) continue;
      assignments[displacedId] = assignments[c.attackerId];
      assignments[c.attackerId] = c.defenderId;
      appliedHeld.push(c);
    }
    if (advance) state.crossHeld = appliedHeld;
    return { assignments, crossMatches: appliedHeld };
  }

  /** AC5 pacing state for a side, read-only copy for display/tests (null when discipline is off for the side). */
  adaptationStateFor(side = this.youSide) {
    if (!this.adaptiveDisciplineEnabled(side)) return null;
    const state = this.adaptation[side];
    const deficit = this.score[side === "home" ? "away" : "home"] - this.score[side];
    return {
      evidence: usageEvidence(this.tally[side]?.poss || 0, deficit),
      usageBase: state.usageBase ? { ...state.usageBase } : null,
      usageApplied: { ...state.usageApplied },
      crossHeld: state.crossHeld ? state.crossHeld.map((c) => ({ ...c })) : null,
      crossCooldownUntil: state.crossCooldownUntil,
      tacticCooldownUntil: state.tacticCooldownUntil,
      coverageHeld: state.coverageHeld ? { ...state.coverageHeld } : null,
      coverageCooldownUntil: state.coverageCooldownUntil,
      rotationCount: state.rotationCount || 0,
      rotationCooldownUntil: state.rotationCooldownUntil || 0,
      rotationHold: state.rotationHold ? { ...state.rotationHold } : null,
      personality: this.adaptivePreferencesFor(side)?.style || null, // AC6 style labels, for AC9/display
    };
  }

  /** The current AC3 defence plan for a side, refreshed from the floor (manual side: its own plan / null). */
  defensePlanFor(side = this.youSide) {
    const def = side === "away" ? this.away : this.home;
    const off = side === "away" ? this.home : this.away;
    return this.refreshDefensePlan(def, off);
  }

  /**
   * AC4: may this side's coach choose its standing system against the
   * opponent and the score? Mirrors adaptiveOffenseEnabled: the CPU coach
   * always may; your side only while offence is managed. An explicit
   * per-side config wins (two-human online sets both false, so neither
   * human's system is ever rewritten).
   */
  adaptiveTacticsEnabled(side) {
    if (this.adaptiveTactics === false) return false;
    if (this.adaptiveTactics) return !!this.adaptiveTactics[side];
    return side !== this.youSide || !!this.autoOffense;
  }

  /**
   * AC4 cadence for a coach-run side the managed assistant does not already
   * own (the CPU side, or either side of a coach-run fast sim): one full
   * opponent-aware plan at the first dead ball, then the same light check
   * the assistant gets (12% of possessions, and the light plan itself only
   * nudges when the score or a jumbo opponent demands it), with full plans
   * at quarter breaks and CPU timeouts. Stickiness in chooseTactic keeps
   * the standing system from flipping every check. A side that may not
   * adapt draws no dice here, so adaptive-off reproduces the old game.
   */
  maybeAdaptiveTactics() {
    if (this.paused) return;
    for (const side of ["home", "away"]) {
      if (!this.adaptiveTacticsEnabled(side)) continue;
      if (side === this.youSide && this.autoOffense) continue; // the assistant owns this side already
      const team = this.sideByKey(side);
      if (!team?.onCourt?.length) continue;
      if (!this._tacticsPlanned[side]) {
        this._tacticsPlanned[side] = true;
        this.offensePlanFor(team, { light: false });
      } else if (rnd() < 0.12) {
        this.offensePlanFor(team, { light: true });
      }
    }
  }

  /** Full AC4 plan at a dead ball (quarter break / CPU timeout) for every coach-run side the assistant does not own. */
  adaptiveTacticsBreak(onlySide = null) {
    for (const side of ["home", "away"]) {
      if (onlySide && side !== onlySide) continue;
      if (!this.adaptiveTacticsEnabled(side)) continue;
      if (side === this.youSide && this.autoOffense) continue;
      const team = this.sideByKey(side);
      if (!team?.onCourt?.length) continue;
      this._tacticsPlanned[side] = true;
      this.offensePlanFor(team, { light: false });
    }
  }

  /**
   * Snapshot mutable sim state for localStorage (no timers / callbacks).
   * Restore via GameSim.fromSave(...).
   */
  exportState() {
    const clone = (x) => JSON.parse(JSON.stringify(x));
    return {
      home: clone(this.home),
      away: clone(this.away),
      youSide: this.youSide,
      injuriesEnabled: !!this.injuriesEnabled,
      quarter: this.quarter,
      clock: this.clock,
      elapsedSec: this.elapsedSec || 0,
      score: { ...this.score },
      possession: this.possession,
      tipWinner: this.tipWinner === "away" ? "away" : "home",
      paused: true,
      breakReason: this.breakReason || "manual",
      _pendingQuarterStart: !!this._pendingQuarterStart,
      activeSignatureUses: this.activeSignatureUses || 0,
      surge: this.surge ? { ...this.surge } : null,
      statusTilt: this.statusTilt ? { ...this.statusTilt } : null,
      speed: this.speed,
      timeouts: { ...this.timeouts },
      defensePlan: this.defensePlan
        ? {
            ...this.defensePlan,
            assignments: { ...(this.defensePlan.assignments || {}) },
          }
        : { scheme: null, targetId: null, defenderId: null, assignments: {} },
      momentum: this.momentum ? { ...this.momentum } : { side: null, points: 0, streak: 0 },
      focusPlay: this.focusPlay ? { ...this.focusPlay } : null,
      offenseFocusId: this.offenseFocusId || null,
      callLeadId: this.callLeadId || null,
      autoOffense: !!this.autoOffense,
      autoDefense: !!this.autoDefense,
      autoRotation: !!this.autoRotation,
      adaptiveCoaching: this.adaptiveCoaching === false ? false : this.adaptiveCoaching ? { ...this.adaptiveCoaching } : null,
      adaptiveDefense: this.adaptiveDefense === false ? false : this.adaptiveDefense ? { ...this.adaptiveDefense } : null,
      adaptiveTactics: this.adaptiveTactics === false ? false : this.adaptiveTactics ? { ...this.adaptiveTactics } : null,
      adaptiveDiscipline: this.adaptiveDiscipline === false ? false : this.adaptiveDiscipline ? { ...this.adaptiveDiscipline } : null,
      adaptivePersonality: this.adaptivePersonality === false ? false : this.adaptivePersonality ? { ...this.adaptivePersonality } : null,
      adaptiveCoverage: this.adaptiveCoverage === false ? false : this.adaptiveCoverage ? { ...this.adaptiveCoverage } : null,
      adaptiveRotation: this.adaptiveRotation === false ? false : this.adaptiveRotation ? { ...this.adaptiveRotation } : null,
      adaptation: clone(this.adaptation),
      tacticsPlanned: { ...this._tacticsPlanned },
      timeoutTier: this.timeoutTier || "balanced",
      _manageCd: this._manageCd || 0,
      _manageLastTo: this._manageLastTo ?? -999,
      eventSeq: this._eventSeq || 0,
      tally: clone(this.tally), // B212: what each side has run so far (counts only), so a resumed game's report is whole
    };
  }

  /** Rebuild a GameSim from exportState() output. */
  static fromSave(data, { onEvent, onTick, onEnd } = {}) {
    if (!data?.home || !data?.away) throw new Error("invalid sim save");
    const stub = {
      name: data.home.name || (getLang() === "en" ? "Home" : "主队"),
      players: (data.home.roster || []).map((p) => ({ ...p, stats: undefined })),
      coach: data.home.coach,
      assistant: data.home.assistant,
    };
    const stubAway = {
      name: data.away.name || (getLang() === "en" ? "Away" : "客队"),
      players: (data.away.roster || []).map((p) => ({ ...p, stats: undefined })),
      coach: data.away.coach,
      assistant: data.away.assistant,
    };
    const sim = new GameSim({
      home: stub,
      away: stubAway,
      youSide: data.youSide || "home",
      injuries: !!data.injuriesEnabled,
      speed: data.speed || 1,
      onEvent,
      onTick,
      onEnd,
    });
    // Overwrite wrapped teams with the exact mid-game state. JSON clone splits
    // each player into a roster copy and an on-court copy; play writes the
    // on-court one, and the box score reads the roster. Link them back.
    sim.home = data.home;
    sim.away = data.away;
    // B183 slices 10-12: a save written before the signature-moment / go-ahead / takeover-streak
    // counters existed has none, and there is no sum-check to catch a short count the way qpts has —
    // so a missing/corrupt count becomes the unknown sentinel (null) and stays unknown for the rest
    // of the game, never a fabricated zero or a partial count. The streak's running length rides
    // with its longest: either one missing/corrupt makes the whole streak unknown (a resumed run
    // counted from zero would understate the longest).
    for (const side of [sim.home, sim.away]) for (const p of side.roster || []) {
      if (!Number.isInteger(p.sigMoments) || p.sigMoments < 0) p.sigMoments = null;
      if (!Number.isInteger(p.goAhead) || p.goAhead < 0) p.goAhead = null;
      if (!Number.isInteger(p.makeStreak) || p.makeStreak < 0
        || !Number.isInteger(p._makeStreakNow) || p._makeStreakNow < 0) {
        p.makeStreak = null;
        p._makeStreakNow = 0;
      }
    }
    relinkCourtToRoster(sim.home);
    relinkCourtToRoster(sim.away);
    assignFeedDisplayNames(sim.home, sim.away, sim.lang);
    sim.quarter = data.quarter || 1;
    sim.clock = data.clock ?? QUARTER_SEC;
    sim.elapsedSec = data.elapsedSec || 0;
    sim.score = data.score || { home: 0, away: 0 };
    sim.possession = data.possession || "home";
    sim.tipWinner = data.tipWinner === "away" ? "away" : "home";
    sim.running = false;
    sim.paused = true;
    sim.breakReason = data.breakReason || "manual";
    sim._pendingQuarterStart = !!data._pendingQuarterStart;
    sim.activeSignatureUses = Number.isFinite(data.activeSignatureUses) ? data.activeSignatureUses : 0; // an older save has none: a fresh budget
    sim.surge = data.surge && Number.isFinite(data.surge.left) ? { ...data.surge } : null; // an older save has none
    sim.statusTilt = data.statusTilt?.playerId ? { ...data.statusTilt } : null; // an older save has none
    sim.speed = clamp(Number(data.speed) || 1, 1, 3);
    sim.timeouts = data.timeouts || { home: 7, away: 7 };
    sim.defensePlan = data.defensePlan || { scheme: null, targetId: null };
    sim.momentum = data.momentum || { side: null, points: 0, streak: 0 };
    sim.focusPlay = data.focusPlay || null;
    sim.offenseFocusId = data.offenseFocusId || null;
    sim.callLeadId = data.callLeadId || null;
    // Legacy single-toggle saves (before offense/defense/rotation were split): carry the old
    // "on" forward as all three so an in-flight save doesn't silently lose its autopilot.
    if (data.autoOffense != null || data.autoDefense != null || data.autoRotation != null) {
      sim.autoOffense = !!data.autoOffense;
      sim.autoDefense = !!data.autoDefense;
      sim.autoRotation = !!data.autoRotation;
    } else {
      sim.autoOffense = !!data.managed;
      sim.autoDefense = !!data.managed;
      sim.autoRotation = !!data.managed;
    }
    sim.adaptiveCoaching = data.adaptiveCoaching === false
      ? false
      : data.adaptiveCoaching && typeof data.adaptiveCoaching === "object"
        ? { home: !!data.adaptiveCoaching.home, away: !!data.adaptiveCoaching.away }
        : null;
    sim.adaptivePlans = { home: null, away: null };
    // An older save has no adaptiveDefense: null re-derives from who coaches each side.
    sim.adaptiveDefense = data.adaptiveDefense === false
      ? false
      : data.adaptiveDefense && typeof data.adaptiveDefense === "object"
        ? { home: !!data.adaptiveDefense.home, away: !!data.adaptiveDefense.away }
        : null;
    sim.defensePlans = { home: null, away: null };
    // An older save has no adaptiveTactics: null re-derives from who coaches
    // each side, and the tip-off plan counts as already made so resuming an
    // old game does not rewrite a system mid-game.
    sim.adaptiveTactics = data.adaptiveTactics === false
      ? false
      : data.adaptiveTactics && typeof data.adaptiveTactics === "object"
        ? { home: !!data.adaptiveTactics.home, away: !!data.adaptiveTactics.away }
        : null;
    sim._tacticsPlanned = data.tacticsPlanned && typeof data.tacticsPlanned === "object"
      ? { home: !!data.tacticsPlanned.home, away: !!data.tacticsPlanned.away }
      : { home: true, away: true };
    // AC5: an older save has no discipline flag/state — the flag re-derives
    // (on wherever a channel is on) and the pacing state re-derives from
    // the current plan on the next possession, so resuming an old game
    // adopts the plan as it stands instead of jumping it.
    sim.adaptiveDiscipline = data.adaptiveDiscipline === false
      ? false
      : data.adaptiveDiscipline && typeof data.adaptiveDiscipline === "object"
        ? { home: !!data.adaptiveDiscipline.home, away: !!data.adaptiveDiscipline.away }
        : null;
    sim.adaptation = { home: restoreAdaptation(data.adaptation?.home), away: restoreAdaptation(data.adaptation?.away) };
    // AC6: an older save has no personality flag — null re-derives (on
    // wherever a channel is on); the preferences themselves re-derive from
    // the coach's profile, so nothing else needs storing.
    sim.adaptivePersonality = data.adaptivePersonality === false
      ? false
      : data.adaptivePersonality && typeof data.adaptivePersonality === "object"
        ? { home: !!data.adaptivePersonality.home, away: !!data.adaptivePersonality.away }
        : null;
    // AC7: an older save has no coverage flag — null re-derives like
    // adaptiveDefense; the held coverage rides the adaptation state below.
    sim.adaptiveCoverage = data.adaptiveCoverage === false
      ? false
      : data.adaptiveCoverage && typeof data.adaptiveCoverage === "object"
        ? { home: !!data.adaptiveCoverage.home, away: !!data.adaptiveCoverage.away }
        : null;
    // AC8: an older save has no rotation flag — null re-derives like the
    // others (CPU coach may, manual rotation stays manual); the swap count,
    // cooldown and hold ride the adaptation state.
    sim.adaptiveRotation = data.adaptiveRotation === false
      ? false
      : data.adaptiveRotation && typeof data.adaptiveRotation === "object"
        ? { home: !!data.adaptiveRotation.home, away: !!data.adaptiveRotation.away }
        : null;
    // B27: old saves carry no tier — normalizeTimeoutTier falls back to balanced.
    sim.timeoutTier = normalizeTimeoutTier(data.timeoutTier);
    sim._manageCd = data._manageCd || 0;
    sim._manageLastTo = data._manageLastTo ?? -999;
    sim._eventSeq = data.eventSeq || 0; // older saves have none: event ids restart at 0, which is all they ever had
    // B212: an older save has no tally. The new sim's tally starts at zero, so it would only ever count the second half: flag it, and no report speaks for it.
    const okSide = (t) => t && Number.isFinite(t.poss) && t.poss >= 0 && t.tactics && typeof t.tactics === "object";
    if (okSide(data.tally?.home) && okSide(data.tally?.away)) sim.tally = JSON.parse(JSON.stringify(data.tally));
    else sim.tallyPartial = true;
    sim.injuriesEnabled = !!data.injuriesEnabled;
    sim._timer = null;
    sim._quiet = false;
    return sim;
  }

  /**
   * 指定持球发起人 + 可选持球打法（死球）。必须在场上。
   * @param {string|null} playerId
   * @param {{ action?: string }} [opts]
   */
  setOffenseFocus(playerId, opts = {}) {
    // Online play: opts.sideKey addresses the other side. Default (no sideKey)
    // keeps the exact single-player behavior: the sim-level field is you-only,
    // while each side's gameplan carries its own focus for resolvePossession.
    const t = opts.sideKey ? this.sideByKey(opts.sideKey) : this.you();
    const isYou = t === this.you();
    if (!playerId) {
      if (isYou) {
        this.offenseFocusId = null;
        this.callLeadId = null;
      }
      if (t.gameplan) t.gameplan.offenseFocusId = null;
      this.emit("coach", isYou
        ? this.S("取消指定持球人——球权按本能分配", "Ball-handler cleared — possessions run on instinct")
        : this.S(`${t.name}取消指定持球人——球权按本能分配`, `${t.name} ball-handler cleared — possessions run on instinct`));
      t.chem = teamChemistry(t.onCourt, { primaryId: null });
      t.fit = lineupFit(t.onCourt, t.coach, t.tactic, { primaryId: null });
      return false;
    }
    const p = t.onCourt.find((x) => x.id === playerId);
    if (!p) {
      this.emit("coach", this.S("持球人必须是当前场上球员", "The ball-handler must be on the court"));
      return false;
    }
    if (isYou) {
      this.offenseFocusId = p.id;
      this.callLeadId = opts.call ? p.id : null; // only a critical call leads; any other pick is the coach's own
    }
    if (!t.gameplan) t.gameplan = {};
    t.gameplan.offenseFocusId = p.id;
    ensurePlayerOrders([p]);
    const action = opts.action || null;
    if (action && action !== "auto") {
      p.orders.action = action;
      const u = usageForBallAction(action);
      if (u && (p.orders.usage === "auto" || opts.forceUsage)) p.orders.usage = u;
    }
    const styleDef = ORDER_ACTION.find((a) => a.id === (p.orders?.action || ""));
    const styleName = styleDef ? this.S(styleDef.name, styleDef.nameEn || styleDef.name) : null;
    this.emit("coach", isYou
      ? this.S(`持球发起：${p.name}${styleName ? ` · ${styleName}` : ""}`, `Initiator: ${p.name}${styleName ? ` · ${styleName}` : ""}`)
      : this.S(`${t.name}持球发起：${p.name}${styleName ? ` · ${styleName}` : ""}`, `${t.name} initiator: ${p.name}${styleName ? ` · ${styleName}` : ""}`));
    t.chem = teamChemistry(t.onCourt, { primaryId: p.id });
    t.fit = lineupFit(t.onCourt, t.coach, t.tactic, { primaryId: p.id });
    return true;
  }

  /**
   * Tactical status (?exp=status, Reborn): arm this game's standing tilt for the hero. The tilt lives on his
   * roster copy (`p.statusTilt`, read by pickBallHandler / kickToTeammate) and on the sim (managedOffensePlan
   * holds his focus). The orders are the per-Build duties a rung buys, set through the public orders seam —
   * all of them reuse levers the engine already measures (usage score, pnr / spot actions, defFocus onball,
   * crash / putback boards). Rung 0-1 buys nothing yet. A hero on the bench still gets his orders and his
   * tilt; the focus is picked up when he checks in. Never called outside Reborn, and never with the
   * experiment off — the default game has no statusTilt anywhere.
   */
  applyStatusTilt(playerId, build, rung) {
    const you = this.you();
    const me = you?.roster?.find((p) => p.id === playerId);
    this.statusTilt = { playerId, build, rung: Math.max(0, Math.min(4, Math.round(rung || 0))) };
    if (!me) return false;
    me.statusTilt = { build, rung: this.statusTilt.rung };
    if (this.statusTilt.rung < 2) return true;
    // The core's orders become his Build's duties; below the core the weight tilt below is the whole effect.
    // Focus first (ball Builds at 战术核心 and above hold it; the auto-offense re-pick is suppressed for him in
    // managedOffensePlan). A defender / rebounder never holds the ball-focus: his status is not the ball.
    if (this.statusTilt.rung >= 3 && ["scorer", "organizer", "shooter", "allround"].includes(build)) {
      this.setOffenseFocus(playerId);
    }
    if (build === "scorer" && this.statusTilt.rung >= 4) this.setPlayerOrders(playerId, { usage: "score" });
    else if (build === "organizer" && this.statusTilt.rung >= 3) this.setPlayerOrders(playerId, { action: "pnr", ...(this.statusTilt.rung >= 4 ? { usage: "organize" } : {}) });
    else if (build === "shooter" && this.statusTilt.rung >= 3) this.setPlayerOrders(playerId, { action: "spot" });
    else if (build === "defender") this.setPlayerOrders(playerId, { defFocus: this.statusTilt.rung >= 3 ? "onball" : "deny" });
    else if (build === "rebounder") this.setPlayerOrders(playerId, { action: "crash", attack: "putback" });
    return true;
  }

  /**
   * Everything a ONE-POSSESSION coach override (a critical-moment call) can change, as plain JSON: who starts the offense, the
   * on-court players' action / usage orders, the possession focus and the defense plan. Pure read, no event.
   */
  coachSnapshot() {
    const t = this.you();
    // Pure read: ensurePlayerOrders() would re-derive the recommended orders and overwrite what a call just set.
    return {
      offenseFocusId: this.offenseFocusId ?? null,
      gpFocusId: t.gameplan?.offenseFocusId ?? null,
      orders: Object.fromEntries(t.onCourt.filter((p) => p.orders).map((p) => [p.id, { action: p.orders.action, usage: p.orders.usage }])),
      focusPlay: this.focusPlay ? { ...this.focusPlay } : null,
      defensePlan: JSON.parse(JSON.stringify(this.defensePlan || { scheme: null, targetId: null, defenderId: null })),
    };
  }

  /**
   * Take a one-possession override back out: put `before` back, per part (`offense` | `focusPlay` | `defense`), but ONLY where the
   * live value is still what the override set (`after`). If the coach has since changed that part on purpose, it stays theirs.
   * Substitutions are never touched. Returns true if anything was restored.
   */
  restoreCoachState(before, after, parts) {
    this.callLeadId = null; // the possession is over, whatever else happens below
    if (!before || !after || !Array.isArray(parts)) return false;
    const t = this.you();
    const plan = this.defensePlan || {};
    const same = (a, b) => a?.scheme === b?.scheme && a?.targetId === b?.targetId && a?.defenderId === b?.defenderId;
    let restored = false;
    if (parts.includes("offense") && (this.offenseFocusId ?? null) === after.offenseFocusId) {
      this.offenseFocusId = before.offenseFocusId;
      if (t.gameplan) t.gameplan.offenseFocusId = before.gpFocusId;
      for (const [id, now] of Object.entries(after.orders || {})) {
        const p = t.roster.find((x) => x.id === id);
        const was = before.orders?.[id];
        if (p?.orders && was && p.orders.action === now.action && p.orders.usage === now.usage) {
          p.orders.action = was.action;
          p.orders.usage = was.usage;
        }
      }
      restored = true;
    }
    if (parts.includes("focusPlay") && (this.focusPlay?.id ?? null) === (after.focusPlay?.id ?? null)) {
      this.focusPlay = before.focusPlay ? { ...before.focusPlay } : null;
      restored = true;
    }
    if (parts.includes("defense") && same(plan, after.defensePlan)) {
      this.defensePlan = JSON.parse(JSON.stringify(before.defensePlan));
      restored = true;
    }
    if (restored) {
      this.refreshMeters();
      this.emit("coach", this.S("关键回合结束，恢复原有战术", "Critical moment over — back to your system"));
    }
    return restored;
  }

  /** Update one player's coach orders (usage / attack / action / hunt / def). */
  setPlayerOrders(playerId, patch = {}) {
    const t = this.you();
    const p = t.roster.find((x) => x.id === playerId);
    if (!p) return false;
    ensurePlayerOrders([p]);
    p.orders = { ...p.orders, ...patch };
    const ballOpts = this.ballOpts(t);
    t.chem = teamChemistry(t.onCourt, ballOpts);
    t.fit = lineupFit(t.onCourt, t.coach, t.tactic, ballOpts);
    const bits = Object.entries(patch)
      .map(([k, v]) => `${k}:${v}`)
      .join(" ");
    this.emit("coach", this.S(`指令 ${p.name}：${bits || "已更新"}`, `Instructions ${p.name}: ${bits || "updated"}`));
    this.refreshMeters();
    return true;
  }

  /** 指定持球人 id（仅我方；对手暂无教练指定）. */
  ballOpts(t) {
    // Per-side focus: you reads the sim-level field first, the other side
    // reads its own gameplan. A side without a focus still yields null, so
    // single-player CPU behavior is unchanged.
    const id = t === this.you() ? this.offenseFocusId || t.gameplan?.offenseFocusId : t.gameplan?.offenseFocusId || null;
    return { primaryId: id || null };
  }

  you() {
    return this.youSide === "home" ? this.home : this.away;
  }

  opp() {
    return this.youSide === "home" ? this.away : this.home;
  }

  sideByKey(side) {
    return side === "away" ? this.away : this.home;
  }

  start() {
    this.running = true;
    this.paused = false;
    this._loop();
  }

  setPaused(v, reason = null) {
    const wasPaused = this.paused;
    this.paused = !!v;
    if (!this.paused) {
      if (wasPaused && this._pendingQuarterStart) {
        this._pendingQuarterStart = false;
        this.emit(
          "coach",
          this.S(`第 ${this.quarter > 4 ? "加时" : this.quarter} 节开始`, `${this.quarter > 4 ? "Overtime" : `Q${this.quarter}`} begins`)
        );
      }
      this.breakReason = null;
      // Always re-arm the loop on resume — even if a prior step threw
      // or start() never completed after a UI error.
      this.running = true;
      this._loop();
    } else {
      if (reason) this.breakReason = reason;
      clearTimeout(this._timer);
      this._timer = null;
      // 托管只自动处理节间/中场；玩家或对方叫的暂停必须停住，否则关不了托管也喊不停
      const autoBreak =
        this.isAutopilotOn() && !this._quiet && (reason === "quarter" || reason === "half");
      if (autoBreak) {
        try {
          this.runManagedBreak(reason);
        } catch (err) {
          console.error("[managed] break", err);
        }
        this.paused = false;
        this.breakReason = null;
        if (this._pendingQuarterStart) {
          this._pendingQuarterStart = false;
          this.emit(
            "coach",
            this.S(`第 ${this.quarter > 4 ? "加时" : this.quarter} 节开始`, `${this.quarter > 4 ? "Overtime" : `Q${this.quarter}`} begins`)
          );
        }
        this.running = true;
        if (!this._quiet) {
          try {
            this.onTick(this.snapshot());
          } catch (_) {
            /* ignore */
          }
        }
        this._loop();
        return;
      }
      // Let UI lock/unlock coach actions immediately
      if (!this._quiet) {
        try {
          this.onTick(this.snapshot());
        } catch (_) {
          /* ignore */
        }
      }
    }
  }

  /** Copy for each autopilot switch, keyed by the state field it controls. */
  static AUTOPILOT_LABELS = {
    autoOffense: {
      name: "进攻托管",
      on: "进攻托管已开启——会按比赛情况微调进攻战术/焦点。你仍可随时叫暂停接手。",
      off: "进攻托管已关闭——进攻战术改回由你指挥。",
      onEn: "Auto-Offense ON — it will fine-tune offensive systems/focus to the game. Call timeout anytime to take over.",
      offEn: "Auto-Offense OFF — offensive systems are yours to command again.",
    },
    autoDefense: {
      name: "防守托管",
      on: "防守托管已开启——会按对方核心自动调整盯防/包夹。你仍可随时叫暂停接手。",
      off: "防守托管已关闭——盯防改回由你指挥。",
      onEn: "Auto-Defense ON — it will adjust shadow/double plans to their core. Call timeout anytime to take over.",
      offEn: "Auto-Defense OFF — matchups are yours to command again.",
    },
    autoRotation: {
      name: "自动轮换",
      on: "自动轮换已开启——不改战术，按疲劳自动换人，也会按对位需求做有界定向换人（上对位防守人/射手）：累了换下，主力体力恢复满后立即换回。",
      off: "自动轮换已关闭——换人改回由你亲自操作。",
      onEn: "Auto Rotation ON — tactics untouched; fatigue subs plus bounded matchup-targeted subs (a defender for their threat, a shooter against a drop): tired players sit, starters return the moment they are full.",
      offEn: "Auto Rotation OFF — substitutions are yours to make again.",
    },
  };

  /** Shared toggle body for the three autopilot switches below. */
  _setAutopilot(key, on) {
    const next = !!on;
    this[key] = next;
    if (key === "autoRotation") this._manageCd = 0;
    // 开启防守托管时立即重建对位表，不等下一次 managedDefense() 的随机 tick
    // （20%~35% 概率），否则刚开托管那几回合还是沿用开关前的旧对位。
    if (key === "autoDefense" && next) this.refreshDefenseAssignments();
    const copy = GameSim.AUTOPILOT_LABELS[key];
    this.emit("coach", this.lang === "en" ? (next ? copy.onEn : copy.offEn) : next ? copy.on : copy.off);
    // 开启且正停在节间/中场 → 助手代劳后继续；玩家暂停不自动跳过
    if (
      next &&
      this.paused &&
      (this.breakReason === "quarter" || this.breakReason === "half")
    ) {
      try {
        this.runManagedBreak(this.breakReason);
      } catch (_) {
        /* ignore */
      }
      this.setPaused(false);
    }
    if (!this._quiet) {
      try {
        this.onTick(this.snapshot());
      } catch (_) {
        /* ignore */
      }
    }
    return this.isAutopilotOn();
  }

  /** Toggle auto-adjusting your offensive playbook/focus. */
  setAutoOffense(on) {
    return this._setAutopilot("autoOffense", on);
  }

  /** Toggle auto-adjusting your defensive scheme/matchup. */
  setAutoDefense(on) {
    return this._setAutopilot("autoDefense", on);
  }

  /** Toggle "自动轮换": fatigue-only auto subs, tactics untouched. */
  setAutoRotation(on) {
    return this._setAutopilot("autoRotation", on);
  }

  /**
   * B27: pick the auto-timeout strategy tier. Unknown values fall back to
   * balanced. Silent when the tier doesn't change (game start re-applies the
   * saved tier); a real switch announces itself on the coach feed.
   */
  setTimeoutTier(tier) {
    const next = normalizeTimeoutTier(tier);
    if (this.timeoutTier === next) return this.timeoutTier;
    this.timeoutTier = next;
    this.emit("coach", this.S(`暂停策略：${timeoutTierLabel(next, "zh")}`, `Timeout strategy: ${timeoutTierLabel(next, "en")}`));
    return this.timeoutTier;
  }

  setSpeed(n) {
    const prev = this.speed;
    this.speed = clamp(Number(n) || 1, 1, 3);
    // Re-arm the pending possession timer so a speed change applies now, not after the 1–3.6 s wait
    // that was scheduled at the old speed. Wall-clock only: the possession outcome is unaffected.
    if (this.speed !== prev && this._timer && this.running && !this.paused) {
      const elapsed = Date.now() - (this._timerSetAt || Date.now());
      const remaining = Math.max(0, this.possessionDelay() - elapsed);
      clearTimeout(this._timer);
      this._timerSetAt = Date.now() - elapsed;
      this._timer = setTimeout(() => this._loop(), remaining);
    }
  }

  /** 1x ≈ watchable real pace; 3x ≈ legacy fastest. */
  possessionDelay() {
    const used = this._lastPossessionSec || 14;
    if (this.speed >= 3) return 85; // previous max fast
    if (this.speed === 2) return 300;
    // Real-ish: wall time tracks game-clock burn (~0.12–0.16s wall per game-sec)
    return clamp(Math.round(used * 150), 1100, 3600);
  }

  stop() {
    this.running = false;
    this.paused = false;
    clearTimeout(this._timer);
    this._timer = null;
  }

  _loop() {
    clearTimeout(this._timer);
    this._timer = null;
    if (!this.running || this.paused) return;
    try {
      this.step();
    } catch (err) {
      console.error("[sim] step failed", err);
      try {
        this.emit("coach", this.S("回合结算异常，已跳过并继续", "Possession glitch — skipped, play on"));
      } catch (_) {
        /* ignore */
      }
      // Advance clock slightly so a hard-fail possession cannot soft-lock tip-off
      this._burnIdle(8);
    }
    if (!this.running || this.paused) return;
    const delay = this.possessionDelay();
    this._timerSetAt = Date.now();
    this._timer = setTimeout(() => this._loop(), delay);
  }

  step() {
    // Overtime is a full 5:00 period. nextQuarter ends the game when that clock expires and the score differs,
    // and starts another overtime when it is still tied. Ending here on the first lead skipped the rest of the period.
    if (this.clock <= 0) {
      this.nextQuarter();
      if (!this._quiet) this.onTick(this.snapshot());
      return;
    }

    this.decayMods();
    this.refreshMeters();
    this.resolvePossession();
    if (!this._quiet) this.onTick(this.snapshot());
  }

  nextQuarter() {
    if (this.clutchDecision) this._settleClutch(this.clutchDecision, { reason: "no_possession" });
    if (this.quarter >= 4 && this.score.home !== this.score.away) {
      this.finish();
      return;
    }
    const leaving = this.quarter;
    this.quarter += 1;
    this.clock = this.quarter > 4 ? 5 * 60 : QUARTER_SEC;
    const opener = this.tipWinner === "away" ? "away" : "home";
    this.possession = this.quarter % 2 === 1 ? opener : flip(opener);
    const isHalf = leaving === 2; // Q2 → Q3 中场休息
    for (const side of [this.home, this.away]) {
      recoverFatigue(side, isHalf ? "half" : "quarter");
      this.forceOutInjured(side);
      this.forceOutFouled(side);
      for (const p of side.roster) p._foulSat = false;   // a foul sit (protectFouls) lasts one quarter
      // CPU / instant-sim: rotate both sides between periods
      if (this._quiet || side !== this.you()) {
        this.cpuAutoSub(side, { aggressive: isHalf });
        if (this._quiet) this.autoRotateByMinutes(side, isHalf);
      }
    }
    // AC4: a quarter break is a dead ball — each coach-run side re-plans its
    // system against the five it now faces (the managed side re-plans on
    // resume through runManagedBreak, as before).
    this.adaptiveTacticsBreak();
    if (this._quiet) {
      if (isHalf) this.emit("coach", this.S("中场休息——恢复 35 点疲劳", "Halftime — 35 fatigue restored"));
      this.emit("coach", this.S(`第 ${this.quarter > 4 ? "加时" : this.quarter} 节开始`, `${this.quarter > 4 ? "Overtime" : `Q${this.quarter}`} begins`));
      return;
    }
    // Real game: stop the clock so both sides can adjust (like NBA intermission)
    this._pendingQuarterStart = true;
    // Role / minutes morale check
    this.applyRoleMorale(leaving);
    // Auto rotation by target minutes (both sides)
    for (const side of [this.home, this.away]) this.autoRotateByMinutes(side, isHalf);

    if (isHalf) {
      this.emit("coach", this.S("中场休息——恢复 35 点疲劳。可调整战术、沟通、换人与站位", "Halftime — 35 fatigue restored. Adjust tactics, talk, subs and positioning"));
      this.setPaused(true, "half");
    } else {
      this.emit(
        "coach",
        this.S(`第${leaving}节结束，节间休息——恢复 15 点疲劳。可调整战术、沟通、换人与站位`, `End of Q${leaving} — quarter break, 15 fatigue restored. Adjust tactics, talk, subs and positioning`)
      );
      this.setPaused(true, "quarter");
    }
  }

  /**
   * One possession. Wrapper for the clutch decision (M2b-1): when you have an armed decision and the ball
   * is yours, the pick is exposed to the core as `off.temp.clutchPick` for exactly this possession and the
   * outcome is read back from the box-score deltas -- no separate shooting model, no new dice.
   */
  resolvePossession() {
    const off = this.possession === "home" ? this.home : this.away;
    const decision = this.clutchDecision;
    if (!decision || off !== this.you()) return this._resolvePossession();
    const shooter = off.onCourt?.find((p) => p.id === decision.shooterId);
    if (!shooter) {
      this._settleClutch(decision, { reason: "not_on_court" });
      return this._resolvePossession();
    }
    const def = off === this.home ? this.away : this.home;
    const sum = (team, key) => team.roster.reduce((n, p) => n + (p.stats[key] || 0), 0);
    const sideKey = off === this.home ? "home" : "away";
    const before = {
      score: this.score[sideKey], fgaById: new Map(off.roster.map((p) => [p.id, p.stats.fga || 0])),
      fga: shooter.stats.fga, fgm: shooter.stats.fgm, tpa: shooter.stats.tpa, pts: shooter.stats.pts,
      teamFga: sum(off, "fga"), teamTov: sum(off, "tov"), defPf: sum(def, "pf"),
    };
    if (!off.temp) off.temp = {};
    const role = classifyClutchRole(shooter, aggressionLevel(shooter));
    off.temp.clutchPick = { shooterId: shooter.id, needThree: decision.actionHint === "three", role, mode: deliveryOf(role) };
    this._clutchTouched = false;
    this._clutchTrace = null;
    try {
      this._resolvePossession();
    } finally {
      delete off.temp.clutchPick;
    }
    if (!this._clutchTouched) return; // possession eaten by a tactical foul before the ball was played: stay armed
    const attempted = shooter.stats.fga > before.fga;
    const trace = this._clutchTrace || {};
    let reason = null;
    if (!attempted) {
      if (sum(off, "tov") > before.teamTov) reason = "turnover";
      else if (sum(def, "pf") > before.defPf) reason = "foul";
      else if (!trace.handedOff && !trace.received) reason = "not_handed_off"; // the ball never reached him
      else reason = trace.doubled ? "doubled" : "kicked_out"; // he had it and the possession moved on (re-pass / drive-kick)
    }
    this._settleClutch(decision, {
      handedOff: !!trace.handedOff || !!trace.received || attempted, // had the ball: at the gate, by a feed, or shot
      attempted,
      zone: attempted ? (shooter.stats.tpa > before.tpa ? "three" : "two") : null,
      made: shooter.stats.fgm > before.fgm,
      actualShooterId: attempted
        ? shooter.id
        : off.roster.find((p) => (p.stats.fga || 0) > (before.fgaById.get(p.id) || 0))?.id ?? null,
      teamPoints: this.score[sideKey] - before.score,
      points: shooter.stats.pts - before.pts,
      reason,
      role,
      delivery: deliveryOf(role),
    });
  }

  _resolvePossession() {
    // Injured bodies cannot stay on the floor if a healthy bench exists
    this.forceOutInjured(this.home);
    this.forceOutInjured(this.away);
    this.forceOutFouled(this.home);
    this.forceOutFouled(this.away);
    // Opponent coach AI (timeouts pause the game so you can also adjust)
    this.maybeCpuManage();
    // Your smart manager (FIFA-style) — may sub / timeout / tweak schemes
    this.maybeManagedCoach();
    // AC4: the other coach picks his system against you (B190 asymmetry closed)
    this.maybeAdaptiveTactics();
    // AC8: a coach-run rotation may answer a matchup need with one bounded
    // targeted substitution, after the fatigue/foul brain above has run.
    this.maybeAdaptiveRotation();
    // Instant-sim: enforce minute budgets every few possessions (not only at quarter breaks)
    if (this._quiet) {
      this._rotCd = (this._rotCd || 0) - 1;
      if (this._rotCd <= 0) {
        const late = this.quarter >= 4;
        this.autoRotateByMinutes(this.home, late);
        this.autoRotateByMinutes(this.away, late);
        this._rotCd = late ? 2 : 4;
      }
    }
    if (this.paused) return;

    const off = this.possession === "home" ? this.home : this.away;
    const def = this.possession === "home" ? this.away : this.home;
    if (!off.onCourt?.length || !def.onCourt?.length) {
      this.emit("coach", this.S("场上人数不足，跳过回合", "Not enough players on court — possession skipped"));
      this._burnIdle(10);
      this.possession = flip(this.possession);
      return;
    }
    // 终场：落后方抢攻 / 需要三分；领先方持球时落后方战术犯规抢时间
    if (applyLateGameScripts(this, off, def)) return;
    updateComeback(this, off, def);
    this._clutchTouched = true;

    // Read-point precedence (M2b-1): player decision > late-game script > default gameplan. The script keeps
    // rewriting off.temp.lateChase every tick; only "who shoots / three or not" is overridden here.
    const script = off.temp?.lateChase || null;
    const pick = off.temp?.clutchPick || null;
    // A critical call that only NAMES the lead (iso / pnr / read / slow) beats the script on who leads and on the forced three-hunt,
    // but forces nothing: the script's pace stays, the shot is still the sim's.
    const calledLead = !pick && off === this.you() && !!this.callLeadId;
    const chase = pick
      ? { ...(script || { paceBoost: false, deficit: 0 }), shooterId: pick.shooterId, needThree: pick.needThree }
      : calledLead && script
        ? { ...script, shooterId: null, needThree: false }
        : script;
    const forced = !!(pick || chase?.needThree);
    // AC4: each side's focus play — yours on the sim, the other coach's on his gameplan.
    let focus = off === this.you() ? this.focusPlay : (off.gameplan?.focusPlay || null);
    if (pick && !pick.needThree && focus?.id === "pace_three") focus = null; // "attack": no three-hunt focus
    let offenseFocusId = off === this.you() ? this.offenseFocusId : (off.gameplan?.offenseFocusId || null);
    const handlerFocusId = offenseFocusId; // who the team normally runs the offense through
    if (chase?.shooterId) {
      offenseFocusId = chase.shooterId;
      if (chase.needThree) {
        focus = { id: "pace_three", label: this.S("终场抢攻三分", "Late-Game Three Hunt"), ttl: 99 };
      }
    }
    // AC3: each side defends with its own plan. A manual side returns exactly
    // the pre-AC3 plan (designated side's defensePlan, CPU null); a coach-run
    // side gets its per-side table + bounded cross-matches for this floor.
    const plan = this.refreshDefensePlan(def, off, { advance: true });
    const offTally = this.tally[off === this.home ? "home" : "away"];
    const defTally = this.tally[off === this.home ? "away" : "home"];
    if (plan?.crossMatches?.length) defTally.crossMatchPoss = (defTally.crossMatchPoss || 0) + 1;
    if (plan?.pnrCoverage) {
      defTally.coveragePoss = defTally.coveragePoss || {};
      defTally.coveragePoss[plan.pnrCoverage] = (defTally.coveragePoss[plan.pnrCoverage] || 0) + 1;
    }
    const tacticId = off.tactic?.id || "balanced";
    offTally.poss += 1;
    offTally.tactics[tacticId] = (offTally.tactics[tacticId] || 0) + 1;
    // AC1/AC2: analyse the five on the floor now (subs, fatigue and fouls included).
    // This draws no dice; pickBallHandler/kickToTeammate only multiply existing weights.
    if (this.refreshAdaptivePlan(off, def, { advance: true })) offTally.adaptivePoss = (offTally.adaptivePoss || 0) + 1;
    if (plan?.scheme) defTally.schemes[plan.scheme] = (defTally.schemes[plan.scheme] || 0) + 1;
    // 冲板二次：进攻篮板后优先给抢板人补篮
    let putbackId = null;
    if (off.temp?.crashPutbackId && (off.temp.crashPutbackTtl || 0) > 0) {
      const crashMan = off.onCourt.find((p) => p.id === off.temp.crashPutbackId);
      if (crashMan) {
        putbackId = crashMan.id;
        off.temp.crashPutbackTtl = 0;
        off.temp.crashPutbackId = null;
      }
    }
    // Role-aware delivery: only on-ball roles are promoted to ball handler; catch-and-shoot / post picks are fed instead.
    const onBallPick = !pick || pick.mode === "on_ball";
    const handlerFocus = onBallPick ? offenseFocusId : handlerFocusId;
    let baller = putbackId
      ? off.onCourt.find((p) => p.id === putbackId) || pickBallHandler(off, focus, handlerFocus)
      : pickBallHandler(off, focus, handlerFocus);
    // Player Agency PA3: the player's own request names who runs THIS possession (consumed here, so it can never leak into
    // the next one). The draw above has already happened, so the dice are used exactly as before; unset (the default,
    // and every game that is not a Reborn request) changes nothing. A put-back stays a put-back.
    if (off === this.you() && this.requestedBallHandlerId) {
      const requested = putbackId ? null : off.onCourt.find((p) => p.id === this.requestedBallHandlerId);
      if (requested) baller = requested;
      this.requestedBallHandlerId = null;
    }
    // Star Surge: while it lasts the ball is the star's on every one of this side's possessions (the draw above has already happened, so the dice are
    // used exactly as before; with no surge nothing here runs). It costs him: each possession adds fatigue, which the engine already turns into worse
    // play and a tired sub. A put-back stays a put-back. If he has gone to the bench the surge is over, not paused.
    this._surgeLive = null;
    if (off === this.you() && this.surge) {
      const star = this.surge.left > 0 ? off.onCourt.find((p) => p.id === this.surge.playerId) : null;
      if (!star) this.surge = null;
      else {
        this.surge.left -= 1;
        if (!putbackId) {
          baller = star;
          this._surgeLive = star.id;
          star.fatigue = Math.min(100, (star.fatigue || 0) + this.surge.fatigue);
        }
      }
    }
    const surgeHold = !!baller && this._surgeLive === baller.id; // the pass-first reflexes below must not take the ball off him
    // Skills M1b: he chose to fire a move he owns, so HE shoots it. Neither "pass first" reflex (the organizer's kick below, the
    // low-appetite re-pass further down) may take the ball away. Both conditions test `!wantsSig` BEFORE they roll, so a game with no
    // request draws exactly the dice it always did. (Measured: without this ~80% of fired moves were refused, the ball already passed on.)
    const chosenSig = this.requestedSignature;
    const wantsSig = !!(chosenSig && off === this.you() && baller && chosenSig.playerId === baller.id && (baller.skills || []).includes(chosenSig.id));
    let kickedOut = false;
    let organizerId = null;
    let setupBy = null; // AS5d: the man whose counted setup the kick-out is
    // 终场需要三分：高概率直接把球给最稳射手
    if (!putbackId && forced && chase?.shooterId) {
      const sh = off.onCourt.find((p) => p.id === chase.shooterId);
      if (sh && rnd() < (!pick ? 0.78 : onBallPick ? CLUTCH_DECISION_TUNING.onBallHandoff : 0)) {
        if (baller && baller.id !== sh.id && (baller.pass || 50) >= 55) {
          organizerId = baller.id;
          kickedOut = true;
        }
        // B53: every ball-change is a structured pass event (silent "pass" type —
        // pushFeed skips it, the court draws the arc from meta.pass). Only when
        // the ball actually changes hands; the shooter already holding it is no pass.
        if (baller && baller.id !== sh.id) {
          this.emit("pass", "", { pass: { passerId: baller.id, receiverId: sh.id, kind: "handoff" } });
        }
        baller = sh;
      }
    }
    const initAction = baller?.orders?.action || "auto";
    // Roles the coach named for the pick and roll (null = automatic: nothing below changes). See engine/pnrPlan.js.
    const pnrPlay = initAction === "pnr" ? resolvePnrPlay(off.gameplan?.pnr, off.onCourt, baller) : null;
    const pnrKick = pnrKickChanceBonus(pnrPlay);
    const ghostScheme = pnrPlay?.spacing ? "drive_kick" : null; // a ghost nulls the scheme unless its man is a real threat (engine/pnrPlan.js `spacing`)
    const ballAgg = aggressionLevel(baller);
    // AC7 blitz: both defenders jump the PnR handler — priced by the exact
    // double-team mechanics below (kick appetite, lone-wolf, open/make and
    // the leak to everyone else), never a free version. A slip/ghost is not
    // a screen and cannot be blitzed.
    const blitzed = !!baller && plan?.pnrCoverage === "blitz" && initAction === "pnr" && pnrPlay?.realScreen !== false;
    const doubled =
      !!baller && ((plan?.scheme === "double" && plan?.targetId === baller.id) || blitzed);
    if (doubled) defTally.doubles += 1;
    // 挡拆 / 突破分球 / 组织：常分给弱侧射手或顺下点
    // 低攻击欲 / 专注防守：即使不是组织者也会优先先传导
    // 冲板二次补篮：不先分球
    const preKickBaller = baller;
    let schemeKick =
      !putbackId &&
      !(forced && baller?.id === chase?.shooterId) &&
      baller &&
      (baller.orders?.usage === "organize" ||
        initAction === "drive_kick" ||
        initAction === "pnr" ||
        ballAgg <= 0.35 ||
        (forced && baller.id !== chase?.shooterId));
    // A clutch set play for an off-ball pick: the handler runs the called action, so his own habits (ball-hog
    // damping, lone wolf) do not veto the pass to the picked shooter. Still the same kick-out roll and weights.
    const calledPlay = !!pick && !onBallPick && !!baller && baller.id !== pick.shooterId;
    let kickChance = clamp(0.3 + (baller?.pass || 50) * 0.004, 0.28, 0.65);
    if (forced && baller && baller.id !== chase?.shooterId) {
      kickChance = clamp(kickChance + 0.35, 0.55, 0.92);
    }
    if (initAction === "drive_kick") kickChance = clamp(kickChance + 0.14, 0.35, 0.78);
    if (initAction === "pnr") {
      if (pnrKick.screen) kickChance = clamp(kickChance + 0.1, 0.32, 0.72); // a slip or a ghost screen is no screen: no bonus
      if (pnrKick.extra) kickChance = clamp(kickChance + pnrKick.extra, 0.32, 0.8); // fake the drive, then kick
    }
    if (ballAgg <= 0.35) kickChance = clamp(kickChance + 0.22 + (0.35 - ballAgg) * 0.9, 0.48, 0.94);
    else if (ballAgg >= 0.85 && !calledPlay) kickChance = clamp(kickChance * 0.55, 0.12, 0.45);
    // 独狼：少传球；被包夹时几乎不看队友
    if (!calledPlay) kickChance *= skillKickMult(baller, { doubled });
    // Passers in form + hot scorers on floor → more willing to feed
    if (baller) {
      kickChance *= formKickPassMult(baller);
      const hotScorer = (off.onCourt || []).some(
        (p) => p.id !== baller.id && formConfidence(p) >= 64 && formTactical(p) >= 60
      );
      if (hotScorer) kickChance = clamp(kickChance + 0.08, 0.28, 0.82);
      // 弹跳型内线 + 好传球手：更常分球打空间（空接/短滚/弱侧）
      const springyMate = (off.onCourt || []).find(
        (p) => p.id !== baller.id && isSpringySpacer(p)
      );
      if (springyMate && isQualityPasser(baller)) {
        kickChance = clamp(kickChance + 0.1 + springAthleteScore(springyMate) * 0.0012, 0.32, 0.86);
        schemeKick = true;
      }
    }
    // AS5: "I run the offence this possession" (sim.requestedOrganize = the player's id, set by js/reborn/offenseMoves.js). If he is the one with the ball the kick-out happens - the pass-first
    // path the engine already has, with everything it carries (the receiver's open look, the organizer's skills). With no request this is the old condition word for word, so the default path
    // draws the same random numbers. `organizeUsed` says it reached him (he had the ball and did not use his own signature move).
    kickChance = organizeKickCap(baller, kickChance);
    const organizeAsk = !!baller && this.requestedOrganize === baller.id;
    if ((schemeKick || organizeAsk) && !wantsSig && !surgeHold && (organizeAsk || rnd() < kickChance)) {
      const organizer = baller;
      const kicked = kickToTeammate(off, baller, offenseFocusId, pnrPlay?.ghost ? ghostScheme : initAction, pnrPlay);
      if (kicked) {
        organizerId = organizer.id;
        if (organizeAsk) this.organizeUsed = { playerId: organizer.id, receiverId: kicked.id };
        if (organizeAsk && this.organizeCounted) setupBy = organizer;
        if (ballAgg <= 0.35) {
          this.emit("coach", this.S(`${organizer.name} 攻击欲低，先传导给 ${kicked.name}`, `${organizer.name} has low shot appetite — swings it to ${kicked.name}`));
        }
        // B53: the kick itself is the pass event; the low-appetite text above stays text-only.
        this.emit("pass", "", { pass: { passerId: organizer.id, receiverId: kicked.id, kind: "kick" } });
        baller = kicked;
        kickedOut = true;
      }
    } else if (doubled && baller && (baller.skills || []).includes("lone_wolf") && rnd() < 0.35) {
      this.emit("coach", this.S(`${baller.name}「独狼」硬解包夹，没分给空位队友`, `${baller.name} (Lone Wolf) forces it into the double-team, ignoring the open man`));
    }
    if (pick) this._clutchTrace = { handedOff: preKickBaller?.id === pick.shooterId, received: baller?.id === pick.shooterId, doubled };
    // Strong side = ball side; weak side = help/kick-out side (2K spacing)
    const weakSide = kickedOut ? rnd() < 0.72 : rnd() < 0.28;
    const scheme = pnrPlay?.ghost
      ? ghostScheme // nobody sets a screen: none of the pick-and-roll weights or credit (a ghost whose man spaces the floor runs as a drive-and-kick)
      : initAction === "pnr" || initAction === "drive_kick"
        ? initAction
        : kickedOut && baller?.orders?.usage === "organize"
          ? "drive_kick"
          : null;
    const sideCtx = {
      weakSide,
      kickedOut,
      scheme,
      pnr: pnrPlay,
      organizerId,
      setupBy,
      putback: !!putbackId,
      lateChase: !!script,
      lateChaseNeedThree: !!chase?.needThree,
      // Pace three-tier: the tempo dial rides along so chooseShot reads it
      // (player side only — CPU has no tempo, B4 is its pace brain).
      tempoId: off === this.you() ? (off.gameplan?.tempo || "normal") : null,
    };
    // Shout focus: burn one possession of "execute the tactic" attention
    for (const p of off.onCourt) {
      if ((p.tempTacticFocus || 0) > 0) p.tempTacticFocus -= 1;
    }
    let defender = this._defenderFor(def, baller, plan);
    if (!baller || !defender) {
      this._burnIdle(8);
      this.possession = flip(this.possession);
      return;
    }
    if (putbackId) {
      this.emit("coach", this.S(`${baller.name} 二次进攻补篮机会`, `${baller.name} has a putback chance on the second effort`));
    }

    let pace = off.tactic.pace * (1 + (off.temp.pace || 0)) * (off._realPace ??= realPaceFactor(off.roster));
    if (off.temp.comeback?.paceMult) pace *= off.temp.comeback.paceMult; // B4: a team chasing a big deficit (if its lineup can run)
    // 你方持久节奏拨档（领先降速 / 落后提速）
    const tempo = off === this.you() ? getTempoDef(off.gameplan?.tempo) : null;
    if (tempo?.paceMult && tempo.paceMult !== 1) pace *= tempo.paceMult;
    // 回合重点：提速三分 / 拖慢节奏
    if (focus?.id === "pace_three") pace *= 1.22;
    else if (focus?.id === "slow_pace") pace *= 0.68;
    // 终场落后：强制抢攻（短回合）
    if (chase?.paceBoost) pace *= chase.paceMult ?? 1.38; // B26: graded by deficit / clock / lineup; the post-foul script has no paceMult and keeps 1.38
    let usedHi = chase?.paceBoost ? 11 : focus?.id === "slow_pace" ? 28 : 24;
    let usedLo = chase?.paceBoost ? 4 : focus?.id === "slow_pace" ? 12 : 6;
    if (!chase?.paceBoost && tempo && focus?.id !== "slow_pace" && focus?.id !== "pace_three") {
      usedLo = tempo.usedLo ?? usedLo;
      usedHi = tempo.usedHi ?? usedHi;
    } else if (!chase?.paceBoost && tempo) {
      // 与回合重点并存时略拉一把上下限
      usedLo = Math.round((usedLo + (tempo.usedLo ?? usedLo)) / 2);
      usedHi = Math.round((usedHi + (tempo.usedHi ?? usedHi)) / 2);
    }
    const used = clamp(rand(8, 20) / Math.max(0.45, pace), usedLo, usedHi);
    this._lastPossessionSec = used;
    this.clock = Math.max(0, this.clock - used);
    this.elapsedSec = (this.elapsedSec || 0) + used;
    addMinutes(off, def, used);
    // Bench rests in real time while the clock runs — not when you spam subs
    tickBenchRecovery(this.home, used);
    tickBenchRecovery(this.away, used);
    if (this.injuriesEnabled) this.maybeInGameInjury(off, baller);

    const hunt = offenseHuntLevel(off.coach, baller, off);
    const defPress = defensePressLevel(def.coach);
    const offShare = lineupOffenseShare(off.onCourt);
    const fatOpts = (extra = {}) => ({
      hunt,
      defPress,
      offShare,
      organizerId: sideCtx.organizerId || null,
      scheme: sideCtx.scheme || null,
      // 降速时无球/纯传球几乎不耗；提速时折返略累一点
      tempoId: off === this.you() ? off.gameplan?.tempo || "normal" : "normal",
      slowFocus: focus?.id === "slow_pace",
      pushFocus: focus?.id === "pace_three",
      ...extra,
    });

    // Hothead tech — can fire before the play develops (Cousins / Metta)
    if (maybeTechnicalFoul(this, off, def, baller, defender)) return;

    // 对位缠绕：开打即榨持球人体能（死亡缠绕最狠）；偶发战报让防守技可见
    const wrapPress = skillOnBallWrapPressure(baller, defender);
    if (wrapPress.label) {
      this.emit(
        "coach",
        this.S(`${defender.name}「${wrapPress.label}」贴死 ${baller.name}——体能被大量消耗`, `${defender.name} "${this.nL(wrapPress.label)}" glues to ${baller.name} — burning his stamina`)
      );
    }

    // Charge / offensive foul drawn by Battier-type
    const chargeP = skillChargeChance(defender) * (1 + defPress * 0.4);
    if (chargeP > 0 && rnd() < chargeP) {
      baller.stats.tov += 1;
      baller.stats.pf += 1;
      gradeTov(baller);
      gradeFoul(baller);
      gradeGoodContest(defender, { open: 0.2 });
      this.emit("miss", this.S(`${defender.name} 造进攻犯规！${baller.name} 撞人`, `${defender.name} draws the charge! ${baller.name} barrels in`), { actorId: defender.id, foul: { foulerId: baller.id, victimId: defender.id, kind: "charge" }, turnover: { actorId: baller.id, kind: "charge", forcedById: defender.id } });
      applyPossessionFatigue(off, def, baller, defender, fatOpts({ wasted: true }));
      notePushMiss(off, this.you()); // T4: a push possession ending in a turnover leaves transition defense late
      this.possession = flip(this.possession);
      return;
    }

    // Steal / turnover package — high D press forces more turnovers; high hunt by weak handlers also TOVs
    const defOrder = defender.orders?.defFocus;
    const sigStl = trySignatureSteal(defender);
    const pressing = this.requestedDefense?.id === "press" && this.requestedDefense.playerId === defender.id && this.requestedDefense.stealBoost ? this.requestedDefense : null;
    if (pressing) this.defenseUsed = { id: pressing.id, playerId: defender.id };
    if (sigStl) {
      noteSignatureMoment(defender); // B183 slice 10: a real firing, counted (recording only)
      this.emit("coach", `${defender.name} 「${sigStl.name}」！`, {
        skill: { id: sigStl.id, playerId: defender.id, isOffense: false },
      });
    }
    const ballerGas = 1 - fatiguePerfMult(baller);
    const defGas = 1 - fatiguePerfMult(defender);
    const stlChance =
      STEAL_BASE +
      (defender.steal || 50) * 0.00055 +
      (100 - baller.pass) * 0.0005 +
      ballerGas * 0.05 -
      defGas * 0.028 -
      off.chem * 0.00025 +
      (def.tactic.defense - 1) * 0.03 +
      defPress * 0.028 +
      (defOrder === "deny" || defOrder === "onball" || defOrder === "smart" ? 0.018 : 0) +
      (defOrder === "allout" || isAllOutDefense(defender) ? 0.028 : 0) +
      skillStealBonus(defender, def.onCourt) +
      (sigStl?.stealBoost || 0) +
      (pressing?.stealBoost || 0);
    if (rnd() < stlChance) {
      baller.stats.tov += 1;
      defender.stats.stl += 1;
      gradeTov(baller);
      gradeSteal(defender);
      const stlSkill = sigStl?.name || skillStealFeedLabel(defender);
      this.emit(
        "miss",
        stlSkill
          ? this.S(`${defender.name}「${stlSkill}」抢断 ${baller.name}！`, `${defender.name} "${this.nL(stlSkill)}" strips ${baller.name}!`)
          : this.S(`${defender.name} 抢断 ${baller.name}！`, `${defender.name} steals it from ${baller.name}!`),
        { actorId: defender.id, turnover: { actorId: baller.id, kind: "steal", forcedById: defender.id } }
      );
      applyPossessionFatigue(off, def, baller, defender, fatOpts({ wasted: true }));
      notePushMiss(off, this.you()); // T4: a push possession ending in a turnover leaves transition defense late
      this.possession = flip(this.possession);
      return;
    }

    // 低攻击欲不会「被迫乱砍」——宁可传球也不会被球队抓机会拖下水
    const forcedHunt =
      hunt >= 0.5 && playerOffenseSkill(baller) < 74 && aggressionLevel(baller) >= 0.45;
    const stillDoubled = (plan?.scheme === "double" && plan?.targetId === baller.id)
      || (plan?.pnrCoverage === "blitz" && sideCtx.scheme === "pnr" && !sideCtx.kickedOut);
    const wrapTov = skillDefenderTovBonus(defender);
    // Big handling the ball himself: a center/power forward who dribbles the
    // possession up (no kick-out, not a putback) pays a dribbling tax that
    // scales with how bad a passer he is. Skilled passing bigs barely pay;
    // catch-and-finish bigs (kickedOut) don't pay at all — that isn't dribbling.
    // (Note: sideCtx.organizerId is only set when the ball is given up, so a
    // self-handled possession is identified by kickedOut/putback being false,
    // not by organizerId === baller.id.)
    const bigHandler =
      ["C", "PF"].includes(baller.playPos || baller.pos) && !sideCtx?.kickedOut && !sideCtx?.putback;
    // R84: prefer the dedicated 控球 (ball-handling) rating over the broader passing rating
    // for the literal "can he dribble it up without coughing it up" tax -- falls back to
    // `pass` for old save snapshots that predate `handle`.
    const bigHandlerTov = bigHandler ? (100 - (baller.handle ?? baller.pass)) * 0.0004 : 0;
    const tempoTov = off === this.you() ? scaleTempoCosts(getTempoDef(off.gameplan?.tempo), runningFit(off.onCourt))?.tovMult ?? 1 : 1;
    const habitTov = turnoverHabit(baller);
    const tovChance = Math.max(
      0.012,
      (UNFORCED_TOV_BASE +
        (100 - baller.pass) * 0.0009 +
        (1 - fatiguePerfMult(baller)) * 0.06 -
        off.chem * 0.0003 -
        ((baller.intangibles?.composure || 50) - 50) * 0.00035 +
        (forcedHunt ? hunt * 0.035 : 0) +
        skillTunnelVisionTov(baller, { doubled: stillDoubled, open: 0.4 }) +
        skillPassCareTov(baller) +
        bigHandlerTov +
        wrapTov) *
        tempoTov *
        habitTov
    );
    if (rnd() < tovChance) {
      // A whistle on the loose ball kills the play: it is a personal foul, not a turnover,
      // and this engine has no bonus, so the offense inbounds instead of shooting two.
      if (rnd() < 0.12) {
        defender.stats.pf += 1;
        gradeFoul(defender);
        this.possession = off.side;
        this.emit("miss", this.S(`${defender.name} 抢松动球时犯规，${baller.name} 仍持球`, `${defender.name} fouls on the loose ball; ${baller.name} keeps it`), { actorId: defender.id, foul: { foulerId: defender.id, victimId: baller.id, kind: "loose" } });
        applyPossessionFatigue(off, def, baller, defender, fatOpts({ wasted: forcedHunt }));
        return;
      }
      baller.stats.tov += 1;
      gradeTov(baller);
      const wrapForced =
        wrapTov >= 0.05 && rnd() < 0.55
          ? this.S(`——被 ${defender.name}「死亡缠绕」逼出`, ` — forced by ${defender.name}'s "Death Grip"`)
          : wrapTov > 0 && wrapPress.label && rnd() < 0.4
            ? this.S(`——被 ${defender.name}「${wrapPress.label}」压出`, ` — pressured out by ${defender.name}'s "${this.nL(wrapPress.label)}"`)
            : "";
      this.emit(
        "miss",
        forcedHunt
          ? this.S(`${baller.name} 强行抓机会失误${wrapForced}`, `${baller.name} forces the issue and turns it over${wrapForced}`)
          : this.S(`${baller.name} 失误${wrapForced}`, `${baller.name} turnover${wrapForced}`),
        { actorId: baller.id, turnover: { actorId: baller.id, kind: forcedHunt ? "forced" : "unforced", forcedById: defender.id } }
      );
      applyPossessionFatigue(off, def, baller, defender, fatOpts({ wasted: forcedHunt }));
      notePushMiss(off, this.you()); // T4: a push possession ending in a turnover leaves transition defense late
      this.possession = flip(this.possession);
      return;
    }

    // Shot + optional signature move (random proc — not every touch)
    // Pace three-tier (T4): the defense just pushed and missed — transition defense
    // is late, so this possession's looks are a touch more open. One use per
    // possession; the re-passed shot below reuses the same bonus.
    const transitionOpenBonus = takePushMissBonus(def);
    let shot = chooseShot(baller, off, focus, sideCtx);
    let open = calcOpenness(baller, defender, off, def, plan, sideCtx, shot);
    if (transitionOpenBonus) open = clamp(open + transitionOpenBonus, 0.08, 0.92);
    const tempoDef = off === this.you() ? scaleTempoCosts(getTempoDef(off.gameplan?.tempo), runningFit(off.onCourt)) : null;
    if (tempoDef?.openBonus) open = clamp(open + tempoDef.openBonus, 0.08, 0.92);

    // 低攻击欲：机会不够好就再传导一次，而不是自主强投
    const aggNow = shotGateLevel(baller);
    // Pace three-tier (P3/C2): push loosens the gate, grind tightens it (player side only).
    const openNeed = shotOpenThreshold(baller, off === this.you() ? off.gameplan?.tempo : null);
    // A called catch-and-shoot play for a SPECIALIST: his standing low-appetite order does not turn the called shot into a re-pass.
    const calledSpecialist = CLUTCH_DECISION_TUNING.specialistTakesIt && pick?.role === "catch_shoot" && baller.id === pick.shooterId;
    // M2b-1: a called on-ball creator still reads the defence. Under real pressure (the look is below his own shot
    // threshold, or he is doubled) he may hit the open man with the SAME pass appetite as any other possession
    // (kickChance: passing, ball-hog damping, lone wolf, form) -- playmakers pass more, gunners less. Pick path only,
    // so ordinary possessions roll nothing extra.
    const pressuredPick =
      !!pick && onBallPick && baller.id === pick.shooterId && aggNow > 0.4 && (open < openNeed || doubled) && rnd() < kickChance;
    if (((aggNow <= 0.4 && open < openNeed) || pressuredPick) && !calledSpecialist && !(wantsSig && baller.id === chosenSig.playerId) && !surgeHold) {
      const passer = baller;
      const kicked2 = kickToTeammate(off, baller, offenseFocusId, sideCtx.scheme || (sideCtx.pnr?.ghost ? null : initAction), sideCtx.pnr);
      if (kicked2 && kicked2.id !== baller.id) {
        if (pick && passer.id === pick.shooterId && this._clutchTrace) this._clutchTrace.repassed = true;
        if (!sideCtx.organizerId) sideCtx.organizerId = passer.id;
        sideCtx.kickedOut = true;
        if (!sideCtx.scheme) sideCtx.scheme = "drive_kick";
        if (pressuredPick) {
          this.emit("coach", this.S(`${passer.name} 被逼得太紧，传给空位的 ${kicked2.name}`, `${passer.name} is smothered — finds ${kicked2.name} open`), { pass: { passerId: passer.id, receiverId: kicked2.id, kind: "repass" } });
        } else this.emit(
          "coach",
          this.S(`${passer.name}${aggNow <= 0.12 ? " 专注防守" : " 欲望低"}，机会一般先传给 ${kicked2.name}`, `${passer.name}${aggNow <= 0.12 ? " is defence-first" : " has low appetite"} — the look is not great, swings it to ${kicked2.name}`),
          { pass: { passerId: passer.id, receiverId: kicked2.id, kind: "repass" } }
        );
        baller = kicked2;
        defender = this._defenderFor(def, baller, plan);
        if (!defender) {
          this.possession = flip(this.possession);
          return;
        }
        shot = chooseShot(baller, off, focus, sideCtx);
        open = calcOpenness(baller, defender, off, def, plan, sideCtx, shot);
        if (transitionOpenBonus) open = clamp(open + transitionOpenBonus, 0.08, 0.92);
        if (tempoDef?.openBonus) open = clamp(open + tempoDef.openBonus, 0.08, 0.92);
      }
    }

    // AS9: the man whose kick-out / hand-off / pick-and-roll pass this shot came from - he is credited with the CHANCE, made or missed (shotLog.created)
    const creator = sideCtx.kickedOut && sideCtx.organizerId && sideCtx.organizerId !== baller.id ? (off.onCourt || []).find((p) => p.id === sideCtx.organizerId) || null : null;
    let sigOff = null;
    baller._sigMakeBoost = 0;
    baller._sigLabel = null;
    // 脑后长眼：组织者分球后，接球人更空（被包夹时传背后队友更空）
    if (sideCtx.kickedOut && sideCtx.organizerId && sideCtx.organizerId !== baller.id) {
      const organizer = (off.onCourt || []).find((p) => p.id === sideCtx.organizerId);
      const kick = skillKickOpenBonus(organizer, { doubled });
      if (kick.bonus) {
        open = clamp(open + kick.bonus, 0.08, 0.95);
        // B53: narration only — the pass arc already fired at the actual
        // handoff/kick above, so no meta.pass here (it would redraw the same arc).
        if (rnd() < 0.35) this.emit("coach", this.S(`${organizer.name} ${kick.label}，${baller.name} 空位接球`, `${organizer.name} ${this.nL(kick.label)} — ${baller.name} catches it wide open`));
      }
    }
    // 低欲望几乎不主动发动招牌绝技；空接窗（被传球手喂到）例外
    const lobWindow =
      sideCtx?.kickedOut &&
      ((baller.skills || []).includes("lob_finisher") ||
        (baller.skills || []).includes("spring_board"));
    const fromPasser = !!(
      sideCtx?.organizerId &&
      (off.onCourt || []).some((x) => x.id === sideCtx.organizerId && isQualityPasser(x))
    );
    const sigOk =
      shotGateLevel(baller) >= 0.35 ||
      open >= shotOpenThreshold(baller) ||
      (lobWindow && fromPasser);
    // Skills M1b: a move the player fired on purpose goes first, with no roll. It only counts as fired when that man really
    // has the ball and the shot happens; otherwise (the ball moved on, a turnover) `fired` stays false and nothing is spent.
    const firedOnPurpose = wantsSig && baller.id === chosenSig.playerId ? fireSignature(baller, chosenSig.id) : null;
    if (firedOnPurpose) chosenSig.fired = true;
    sigOff = firedOnPurpose || (sigOk
      ? trySignatureOffense(baller, defender, {
          quarter: this.quarter,
          scoreDiff: this.score[off.side] - this.score[def.side],
          kickedOut: !!sideCtx?.kickedOut,
          scheme: sideCtx?.scheme || null,
          fromPasser,
          zone: shot.zone,
        })
      : null);
    if (sigOff) {
      noteSignatureMoment(baller); // B183 slice 10: random proc and player-fired move share this path; both are real firings
      tallySignature(baller, sigOff.id);
      shot = sigOff.shot;
      open = clamp(open + (sigOff.openBoost || 0), 0.08, 0.95);
      baller._sigMakeBoost = sigOff.makeBoost || 0;
      const flav = signatureFeedFlavor(sigOff.id, this.lang);
      baller._sigLabel = flav || this.nL(sigOff.label);
      this.emit(
        "coach",
        flav
          ? this.S(`${baller.name} 发动「${sigOff.name}」——${flav}！`, `${baller.name} unleashes "${this.nL(sigOff.name)}" — ${flav}!`)
          : this.S(`${baller.name} 发动「${sigOff.name}」！`, `${baller.name} unleashes "${this.nL(sigOff.name)}"!`),
        { skill: { id: sigOff.id, playerId: baller.id, isOffense: true } }
      );
    }

    // Block attempt — size/position matter (PG almost never rejects Howard at the rim)
    // AS3: a rim request makes him the man who meets a paint shot (a help-side rotation), whoever was guarding the ball. Fatigue still lands on the man who was.
    const rimAsk = this.requestedDefense?.id === "rim" && this.requestedDefense.blockBoost && shot.zone === "paint" ? this.requestedDefense : null;
    const blocker = (rimAsk && def.onCourt.find((p) => p.id === rimAsk.playerId)) || defender;
    const rimming = rimAsk && blocker.id === rimAsk.playerId ? rimAsk : null;
    if (rimming) this.defenseUsed = { id: rimming.id, playerId: blocker.id };
    const sigBlk = trySignatureBlock(blocker, shot);
    if (sigBlk) {
      noteSignatureMoment(blocker); // B183 slice 10: a real firing, counted (recording only)
      this.emit("coach", this.S(`${blocker.name} 「${sigBlk.name}」！`, `${blocker.name} — "${this.nL(sigBlk.name)}"!`), {
        skill: { id: sigBlk.id, playerId: blocker.id, isOffense: false },
      });
    }
    // 上帝附体必进：不会被盖；单脚抛射 / 答案等出手更难被盖
    const blkChance = sigOff?.guaranteed
      ? 0
      : calcBlockChance(baller, blocker, shot, open, {
          defPress,
          skillBonus: skillBlockBonus(blocker, shot, def.onCourt),
          sigBoost: (sigBlk?.blockBoost || 0) + (rimming?.blockBoost || 0),
          packPaint: def.tactic?.packPaint,
          coverageMult: blockMult(coverageOf(def.tactic) || plan?.pnrCoverage || null, coverageCtx(sideCtx), shot.zone),
        }) * skillBlockResist(baller);
    if (rnd() < blkChance) {
      noteMakeStreak(baller, false); // B183 slice 12: a blocked shot is a missed attempt; the streak ends
      baller.stats.fga += 1;
      if (shot.pts === 3) baller.stats.tpa += 1;
      tallyShot(baller, shot.zone, { made: false, selfCreated: !sideCtx.kickedOut, creator });
      blocker.stats.blk += 1;
      gradeBlock(blocker);
      gradeMiss(baller, { pts: shot.pts, open });
      this.emit(
        "miss",
        sigBlk
          ? this.S(`${blocker.name} 「${sigBlk.name}」盖帽 ${baller.name}！`, `${blocker.name} "${this.nL(sigBlk.name)}" BLOCKS ${baller.name}!`)
          : this.S(`${blocker.name} 盖帽 ${baller.name}！`, `${blocker.name} blocks ${baller.name}!`),
        // Display-only: lets the feed show the blocker's avatar and side. No effect on the sim.
        { actorId: blocker.id, block: { blockedName: baller.name, side: def.side } }
      );
      sparkTeamFromHighlight(def, "block", blocker, (t, msg) => this.emit(t, msg), this.lang);
      // 被帽方略受挫
      off.morale = clamp((off.morale || 50) - 1.5, 0, 100);
      if (baller) baller.mood = clamp((baller.mood ?? 50) - 3, 15, 95);
      applyPossessionFatigue(off, def, baller, defender, fatOpts({ wasted: forcedHunt, zone: shot.zone }));
      // often stays live → rebound
      resolveRebound(off, def, this, true);
      return;
    }

    baller._bumpCold = false;
    let makeP = calcMakeProb(baller, shot, open, off, def, defender, plan, this.momentum, {
      quarter: this.quarter,
      scoreDiff: this.score[off.side] - this.score[def.side],
      sigMakeBoost: baller._sigMakeBoost || 0,
      surgeBoost: surgeHold ? this.surge?.makeBoost || 0 : 0,
      scheme: sideCtx.scheme,
      kickedOut: sideCtx.kickedOut,
      offBallBoost: sideCtx.pnr?.quality ? pnrOffBallMake(sideCtx.pnr, baller, defender, { kickedOut: !!sideCtx.kickedOut }) : 0, // opt-in, an off-ball man's quality (engine/pnrPlan.js)
      setupBoost: this._setupMake(sideCtx, baller, defender), // AS5d: the quality of a setup he ran on purpose (organizePlan.js); 0 for every other shot
      // a screen whose quality is counted (opt-in, Reborn's set-a-screen): the handler is who the screen was for, whoever shoots gets the space it made. 0 for every other game.
      screenBoost: sideCtx.pnr?.quality ? pnrScreenMake(sideCtx.pnr, (off.onCourt || []).find((x) => x.id === sideCtx.pnr.handlerId) || baller, defender, { kickedOut: !!sideCtx.kickedOut }) : 0,
      cov: coverageCtx(sideCtx),
      onCourt: off.onCourt,
      tempoMakeBonus: tempoDef?.makeBonus || 0,
      primaryId: off === this.you() ? this.offenseFocusId : off.gameplan?.offenseFocusId || null,
    });
    // 低欲望被迫出手（传不出去 / 仍不够空）时准心打折——不鼓励硬投
    if (shotGateLevel(baller) <= 0.35 && open < shotOpenThreshold(baller)) {
      makeP *= 0.82;
    }
    // 上帝附体：无论防守如何，那一球必进
    if (sigOff?.guaranteed) makeP = 1;
    const made = rnd() < makeP;
    let label = baller._sigLabel || null;
    if (!label && shot.zone === "paint") {
      label = paintFinishFeedLabel(baller, { lang: this.lang,
        open,
        kickedOut: !!sideCtx?.kickedOut,
        scheme: sideCtx?.scheme || null,
      });
    }
    if (!label) label = shotLabel(shot, open, this.lang);
    if (baller._bumpCold) {
      label = this.lang === "en" ? `Bumped Off · ${label}` : `下盘顶飞·${label}`;
      this.emit("coach", this.S(`${defender.name} 用下盘顶开 ${baller.name}，投篮准心大乱！`, `${defender.name} bumps ${baller.name} off his base — his aim is wrecked!`));
      baller._bumpCold = false;
    }
    // 在清掉招牌标记前判定是否灌篮高光（全队士气）
    const dunkHighlight = isDunkFinish(label, baller);
    baller._sigMakeBoost = 0;
    baller._sigLabel = null;

    // Shooting foul (non-and-one path when miss, and-one when make)
    const foulHunt = baller.orders?.attack === "foul_hunt" || baller.orders?.action === "pnr";
    const foulChance =
      (0.08 +
        (shot.zone === "paint" ? 0.06 : 0) -
        open * 0.04 +
        (foulHunt ? 0.07 : 0) +
        (baller.orders?.attack === "foul_hunt" ? 0.05 : 0)) *
        FOUL_RATE_SCALE *
        foulDrawHabit(baller) +
      skillFoulRisk(defender);
    const fouled = rnd() < foulChance;

    if (made) {
      const pts = shot.pts;
      const diffBefore = this.score[off.side] - this.score[def.side];
      this.score[off.side] += pts;
      baller.stats.pts += pts;
      noteQuarterPoints(baller, this.quarter, pts);
      noteGoAhead(baller, this.quarter, diffBefore, pts); // B183 slice 11: recording only
      noteMakeStreak(baller, true); // B183 slice 12: recording only
      baller.stats.fgm += 1;
      baller.stats.fga += 1;
      tallyShot(baller, shot.zone, { made: true, selfCreated: !sideCtx.kickedOut, sigId: sigOff?.id || null, creator });
      if (shot.pts === 3) {
        baller.stats.tpm += 1;
        baller.stats.tpa += 1;
      }
      registerShotFeel(baller, true);
      applyPlusMinus(off, def, pts);
      gradeMake(baller, { pts, open });
      gradeScoredOn(defender, { open, pts });
      // The dunk event is emitted after the assist is known (below) so the assisting pass can come first; nothing in between draws random numbers.
      let emitDunk = null;
      if (dunkHighlight) {
        sparkTeamFromHighlight(off, "dunk", baller, (t, msg) => this.emit(t, msg), this.lang);
        def.morale = clamp((def.morale || 50) - 1.2, 0, 100);
        if (defender) defender.mood = clamp((defender.mood ?? 50) - 2, 15, 95);
        emitDunk = () => this.emit("dunk", `${baller.name} · ${label || this.S("暴扣", "Dunk")}`, {
          player: {
            id: baller.id,
            name: baller.name,
            bref: baller.bref,
            nbaId: baller.nbaId,
            photo: baller.photo,
            photoCareerDefault: baller.photoCareerDefault,
            season: baller.season,
            team: baller.team,
            skills: baller.skills || [],
            scoring: baller.scoring,
            paint: baller.paint,
            hiddenTier: baller.hiddenTier,
          },
          label: label || this.S("暴扣", "Dunk"),
        });
      }
      let primaryAst = null;
      // Assist rate: 0.55 + chem made 74% of all baskets assisted (direct plus the indirect ones below) against 62% real, and 29.1 assists per team-game
      // against 24.3. 0.45 gives 24.7 (scripts/measure/reb-ast-pairing.mjs, same teams, paired seeds).
      if (rnd() < 0.45 + off.chem * 0.002) {
        primaryAst = pickPasser(off, baller);
        if (primaryAst) {
          primaryAst.stats.ast += 1;
          gradeAssist(primaryAst);
        }
      }
      // B76: the assist is the sim's own record of who passed to the scorer and it is decided independently of any earlier kick-out, so about half of
      // all baskets had no pass in front of them in the event stream (3D then had the ball appear in the scorer's hands). Emit it before the dunk /
      // score event -- but not when a kick-out already put the ball in his hands this possession; that pass is in the stream already.
      if (primaryAst && !sideCtx.kickedOut) {
        this.emit("pass", "", { pass: { passerId: primaryAst.id, receiverId: baller.id, kind: "assist" } });
      }
      if (emitDunk) emitDunk();
      // 间接助攻：挡拆/分球发起人不是最后一传也不是得分人
      if (sideCtx.kickedOut && sideCtx.organizerId) {
        const org = off.onCourt.find((x) => x.id === sideCtx.organizerId);
        if (org && org.id !== baller.id && (!primaryAst || org.id !== primaryAst.id)) {
          gradeHockeyAssist(org);
        }
      }
      // 挡拆掩护加分
      if (sideCtx.scheme === "pnr" && (!sideCtx.pnr || sideCtx.pnr.realScreen)) {
        const handler = sideCtx.organizerId
          ? off.onCourt.find((x) => x.id === sideCtx.organizerId)
          : baller;
        const screener = sideCtx.pnr?.screener || pickScreener(off.onCourt, handler, baller);
        if (screener) gradeScreen(screener);
      }
      this.noteMomentum(off.side, pts);
      if (this.focusPlay && off === this.you()) {
        this.focusPlay.ttl -= 1;
        if (this.focusPlay.ttl <= 0) {
          this.emit("coach", this.S(`回合重点「${this.focusLabel(this.focusPlay)}」结束`, `Possession focus "${this.focusLabel(this.focusPlay)}" ends`));
          this.focusPlay = null;
        }
      } else if (off !== this.you() && off.gameplan?.focusPlay) {
        off.gameplan.focusPlay.ttl -= 1;
        if (off.gameplan.focusPlay.ttl <= 0) {
          this.emit("coach", this.S(`${off.name}回合重点「${this.focusLabel(off.gameplan.focusPlay)}」结束`, `${off.name} possession focus "${this.focusLabel(off.gameplan.focusPlay)}" ends`));
          off.gameplan.focusPlay = null;
        }
      }
      const huntTag = forcedHunt ? this.S(" · 弱侧抓机会", " · weak-side hunt") : offShare >= 0.6 && hunt >= 0.55 ? this.S(" · 群狼抓机会", " · pack hunt") : "";
      const astTag = primaryAst ? (this.lang === "en" ? ` · ${primaryAst.name} AST` : ` · ${primaryAst.name} 助攻`) : "";
      const duoIds = activeDuoIds(off.onCourt);
      let duoTag = "";
      if (duoIds.includes("lob_city") && shot.zone === "paint") duoTag = this.S(" · 空接之城", " · Lob City");
      else if (duoIds.includes("splash_bros") && shot.zone === "three") duoTag = this.S(" · 水花连携", " · Splash Bros");
      else if (duoIds.includes("pick_roll_twins")) duoTag = this.S(" · 挡拆默契", " · PnR Chemistry");
      else if (isJokerJamalTwoMan(baller, primaryAst, off.onCourt)) duoTag = this.S(" · 二人转", " · Two-Man Game");
      if (baller._duoProc) baller._duoProc = null;
      // Skill trigger on a make: the passer flashing dime_dropper, or the
      // pick-and-roll running through a pnr_master. One pop per make;
      // dime takes precedence when both apply.
      let scoreSkill = null;
      if (primaryAst && (primaryAst.skills || []).includes("dime_dropper")) {
        scoreSkill = { id: "dime_dropper", playerId: primaryAst.id, isOffense: true };
      } else if (sideCtx.scheme === "pnr") {
        const handler = sideCtx.organizerId
          ? off.onCourt.find((x) => x.id === sideCtx.organizerId)
          : baller;
        if ((handler?.skills || []).includes("pnr_master")) {
          scoreSkill = { id: "pnr_master", playerId: handler.id, isOffense: true };
        }
      }
      const story = matchupFeedStory(baller, defender, shot, open, label, { made: true, lang: this.lang });
      this.emit(
        "score",
        this.S(`${story}！（${pct(makeP)} · ${hotLabel(baller.hot)}${huntTag}）${astTag}${duoTag} ${this.score.home}-${this.score.away}`, `${story}! (${pct(makeP)} · ${hotLabel(baller.hot, this.lang)}${huntTag})${astTag}${duoTag} ${this.score.home}-${this.score.away}`),
        // Shot meta drives the court arc; skill meta pulses the trigger's
        // token. Feed text unchanged.
        { shot: { shooterId: baller.id, made: true, pts: shot.pts }, ...(scoreSkill ? { skill: scoreSkill } : {}) }
      );
      if (fouled) {
        defender.stats.pf += 1;
        gradeFoul(defender);
        this.emit("coach", this.S(`${defender.name} 打手犯规，加罚`, `${defender.name} fouls on the shot — and-one coming`), { foul: { foulerId: defender.id, victimId: baller.id, kind: "and_one" } });
        applyPossessionFatigue(
          off,
          def,
          baller,
          defender,
          fatOpts({ wasted: false, assisterId: primaryAst?.id || null, zone: shot.zone })
        );
        shootFts(baller, off, this, 1);
        return;
      }
      applyPossessionFatigue(
        off,
        def,
        baller,
        defender,
        fatOpts({ wasted: false, assisterId: primaryAst?.id || null, zone: shot.zone })
      );
      this.possession = flip(this.possession);
    } else {
      // A missed shot that draws a shooting foul is not a field-goal attempt (rulebook, and the real data this is compared with): the shooter goes to the
      // line. It used to be counted, which put about 8 phantom attempts per team-game into FGA and 3PA and dragged FG% / 3P% down by the same amount.
      if (!fouled) {
        noteMakeStreak(baller, false); // B183 slice 12: a missed attempt ends the streak (a fouled miss is no attempt)
        baller.stats.fga += 1;
        if (shot.pts === 3) baller.stats.tpa += 1;
        tallyShot(baller, shot.zone, { made: false, selfCreated: !sideCtx.kickedOut, creator });
      }
      registerShotFeel(baller, false);
      gradeMiss(baller, { pts: shot.pts, open });
      gradeGoodContest(defender, { open });
      if (fouled) {
        defender.stats.pf += 1;
        gradeFoul(defender);
        const foulStory = matchupFeedStory(baller, defender, shot, open, label, { made: false, fouled: true, lang: this.lang });
        this.emit("miss", this.lang === "en" ? `${foulStory} (${pct(makeP)})` : `${foulStory}（${pct(makeP)}）`, { foul: { foulerId: defender.id, victimId: baller.id, kind: "shooting" } });
        applyPossessionFatigue(off, def, baller, defender, fatOpts({ wasted: forcedHunt, zone: shot.zone }));
        shootFts(baller, off, this, shot.pts === 3 ? 3 : 2);
        return;
      }
      const missStory = matchupFeedStory(baller, defender, shot, open, label, { made: false, lang: this.lang });
      this.emit(
        "miss",
        forcedHunt
          ? this.S(`${missStory}（${pct(makeP)}）—— 抓机会过猛`, `${missStory} (${pct(makeP)}) — hunting the shot too hard`)
          : this.S(`${missStory}（${pct(makeP)} · ${hotLabel(baller.hot)}）—— 空位也会打铁`, `${missStory} (${pct(makeP)} · ${hotLabel(baller.hot, this.lang)}) — even open looks clang`),
        { shot: { shooterId: baller.id, made: false, pts: shot.pts } }
      );
      applyPossessionFatigue(off, def, baller, defender, fatOpts({ wasted: forcedHunt, zone: shot.zone }));
      resolveRebound(off, def, this, false);
    }
  }

  /** Coach defensive scheme vs a specific opponent on the floor. */
  setDefenseScheme(scheme, targetId, defenderId = null) {
    const you = this.you();
    const opp = you.side === "home" ? this.away : this.home;
    const target = opp.onCourt.find((p) => p.id === targetId);
    const prevAssign = { ...(this.defensePlan?.assignments || {}) };
    if (!scheme || !target) {
      this.defensePlan = { scheme: null, targetId: null, defenderId: null, assignments: prevAssign };
      this.emit("coach", this.S("取消重点策略（个人对位表仍保留）", "Focus plan cleared (individual matchups kept)"));
      return;
    }
    const names = this.lang === "en" ? { focus: "Shadow", double: "Double-Team", bump: "Deny the Post" } : { focus: "钉死他", double: "逼他出球", bump: "顶他下盘" };
    let defId = defenderId || null;
    if (defId && !you.onCourt.some((p) => p.id === defId)) defId = null;
    if (scheme === "bump") {
      const bumper =
        (defId && you.onCourt.find((p) => p.id === defId)) ||
        you.onCourt.find(isSturdy) ||
        you.onCourt[0];
      if (!isLanky(target) && (target.strength || 50) >= 65) {
        this.emit("coach", this.S(`${target.name} 下盘不弱，顶防收益有限——仍布置「顶他下盘」`, `${target.name} has a strong base — post denial gains little, but the plan stands`));
      } else if (!bumper || !isSturdy(bumper)) {
        this.emit("coach", this.S(`场上缺少壮硕内线，顶防奇效较弱`, `No bruising big on the floor — post denial will be weaker`));
      }
      if (!defId && bumper) defId = bumper.id;
    }
    if (defId) prevAssign[target.id] = defId;
    this.defensePlan = {
      scheme,
      targetId: target.id,
      defenderId: defId,
      assignments: prevAssign,
    };
    const defName = defId ? you.onCourt.find((p) => p.id === defId)?.name : null;
    this.emit(
      "coach",
      defName
        ? this.S(`防守策略：${defName} 对 ${target.name}「${names[scheme] || scheme}」`, `Defensive plan: ${defName} on ${target.name} — "${names[scheme] || scheme}"`)
        : this.S(`防守策略：对 ${target.name}「${names[scheme] || scheme}」`, `Defensive plan: "${names[scheme] || scheme}" on ${target.name}`)
    );
  }

  /** 指定「谁防谁」（可多人各自对位；不影响对一个人的重点策略本身） */
  setMatchupAssignment(targetId, defenderId) {
    const you = this.you();
    const opp = you.side === "home" ? this.away : this.home;
    const target = opp.onCourt.find((p) => p.id === targetId) || opp.roster?.find((p) => p.id === targetId);
    if (!target) return false;
    const assignments = { ...(this.defensePlan?.assignments || {}) };
    if (!defenderId) {
      delete assignments[targetId];
      this.defensePlan = { ...(this.defensePlan || {}), assignments };
      this.emit("coach", this.S(`取消对 ${target.name} 的指定对位`, `Assigned matchup on ${target.name} cleared`));
      return true;
    }
    const defender = you.onCourt.find((p) => p.id === defenderId);
    if (!defender) return false;
    assignments[targetId] = defenderId;
    this.defensePlan = { ...(this.defensePlan || {}), assignments };
    if (this.defensePlan.targetId === targetId) this.defensePlan.defenderId = defenderId;
    this.emit("coach", this.S(`对位：${defender.name} 防 ${target.name}`, `Matchup: ${defender.name} guards ${target.name}`));
    return true;
  }

  clearDefenseScheme() {
    this.setDefenseScheme(null, null);
  }

  /**
   * @param {string} [sideKey] home|away — defaults to player side
   * @param {{ pause?: boolean }} [opts] default: always pause so both sides can adjust
   */
  callTimeout(sideKey, opts = {}) {
    const t = sideKey ? this.sideByKey(sideKey) : this.you();
    const isYou = t === this.you();
    // Real NBA: either side's timeout is a dead ball — both coaches can adjust
    const pause = opts.pause != null ? opts.pause : !this._quiet;
    if (this.timeouts[t.side] <= 0) {
      if (isYou) this.emit("coach", this.S("没有暂停了", "No timeouts left"));
      return false;
    }
    this.timeouts[t.side] -= 1;
    t.morale = clamp(t.morale + 8, 0, 100);
    recoverFatigue(t, "timeout");
    // Dead ball: opposite side also rests (and may adjust)
    const other = t === this.home ? this.away : this.home;
    recoverFatigue(other, "timeout");
    other.morale = clamp(other.morale + 3, 0, 100);
    t.temp.offense = (t.temp.offense || 0) + 0.04;
    t.temp.defense = (t.temp.defense || 0) + 0.04;
    t.temp.ttl = 8;
    const who = isYou ? this.S("我方", "We") : t.name;
    // Break opponent scoring run (2K-style timeout momentum kill)
    const broken = this.breakMomentum(t.side);
    this.emit(
      "coach",
      isYou
        ? this.S(`我方叫暂停！可调整战术、沟通与换人（剩 ${this.timeouts[t.side]}）；体力仅略回一点${
            broken ? " · 打断对方高潮" : ""
          }`, `Timeout — ours! Adjust tactics, talk and subs (${this.timeouts[t.side]} left); stamina recovers only slightly${
            broken ? " · their run is broken" : ""
          }`)
        : this.S(`${who}叫暂停！你也可以趁机调整（对方剩 ${this.timeouts[t.side]}）；体力仅略回一点${
            broken ? " · 势头被掐断" : ""
          }`, `${who} call timeout! You may adjust too (they have ${this.timeouts[t.side]} left); stamina recovers only slightly${
            broken ? " · momentum cut" : ""
          }`)
    );
    if (pause) this.setPaused(true, "timeout");
    return true;
  }

  /** Record made basket into momentum streak. */
  noteMomentum(side, pts) {
    if (this.momentum.side === side) {
      this.momentum.points += pts;
      this.momentum.streak += 1;
    } else {
      this.momentum = { side, points: pts, streak: 1 };
    }
  }

  /** Calling timeout by `callerSide` cools the other team's run. */
  breakMomentum(callerSide) {
    const m = this.momentum;
    if (!m.side || m.side === callerSide || m.points < 6) return false;
    const hotSide = this.sideByKey(m.side);
    for (const p of hotSide.onCourt) {
      p.hot = Math.max(-2, (p.hot || 0) - 2);
      p.mood = clamp((p.mood ?? 50) - 4, 15, 95);
    }
    hotSide.temp.offense = (hotSide.temp.offense || 0) - 0.05;
    hotSide.temp.ttl = Math.max(hotSide.temp.ttl || 0, 5);
    this.momentum = { side: null, points: 0, streak: 0 };
    return true;
  }

  /** Hand out the attempt id the next clutch decision must carry (ClutchController calls this). Only the latest is honored. */
  issueAttemptId() {
    this._clutchAttemptSeq += 1;
    this._clutchAttemptId = `clutch-${this._clutchAttemptSeq}`;
    return this._clutchAttemptId;
  }

  /**
   * M2b-1 clutch decision: "this player takes your next possession", as an intent -- never a guaranteed shot or make.
   * @param {{attemptId:string, kind:"clutch_shooter", shooterId:string, actionHint:"three"|"attack"}} d
   * @returns {{accepted:boolean, reason:string|null}} reason: invalid | stale_attempt | game_over | already_armed | not_on_court
   */
  submitDecision(d) {
    const reject = (reason) => ({ accepted: false, reason });
    if (!d || d.kind !== "clutch_shooter" || !["three", "attack"].includes(d.actionHint) || !d.shooterId) {
      return reject("invalid");
    }
    if (d.attemptId !== this._clutchAttemptId) return reject("stale_attempt");
    if (!this.running) return reject("game_over");
    // One pending decision at a time: the first accepted call wins and is never silently replaced. No state change,
    // no dice. (Checked after stale_attempt so an old request is reported as stale, not as a duplicate.)
    if (this.clutchDecision) return reject("already_armed");
    const shooter = this.you().onCourt?.find((p) => p.id === d.shooterId);
    if (!shooter) return reject("not_on_court");
    this.clutchDecision = { attemptId: d.attemptId, shooterId: shooter.id, shooterName: shooter.name, actionHint: d.actionHint, quarter: this.quarter, clock: this.clock };
    this._clutchAttemptId = null; // one decision per issued id
    this.emit("coach", this.S(`绝杀决策：球交给 ${shooter.name}`, `Clutch call: ball to ${shooter.name}`));
    return { accepted: true, reason: null };
  }

  /** Close a decision and publish its structured outcome (UI / Reborn read `clutchLog` or the event meta). */
  _settleClutch(decision, partial) {
    const outcome = {
      attemptId: decision.attemptId, shooterId: decision.shooterId, actionHint: decision.actionHint,
      handedOff: false, attempted: false, zone: null, made: false, points: 0, actualShooterId: null, teamPoints: 0,
      honored: false, reason: null,
      ...partial,
    };
    outcome.honored = outcome.attempted;
    this.clutchDecision = null;
    this.clutchLog.push(outcome);
    this.emit("coach", this.S(`绝杀结果：${decision.shooterName}${outcome.attempted ? (outcome.made ? " 命中" : " 出手未中") : " 没能出手"}`, `Clutch result: ${decision.shooterName}${outcome.attempted ? (outcome.made ? " scored" : " missed") : " never got the shot"}`), { clutchOutcome: outcome });
    return outcome;
  }

  /** Set short-term offensive focus (dead-ball only, enforced by UI). */
  setFocusPlay(focusId) {
    const def = FOCUS_PLAYS.find((f) => f.id === focusId);
    if (!def) {
      this.focusPlay = null;
      this.emit("coach", this.S("已取消回合重点", "Possession focus cleared"));
      return false;
    }
    this.focusPlay = { id: def.id, label: this.S(def.name, def.nameEn || def.name), ttl: 6 };
    this.emit("coach", this.S(`回合重点：${def.name}（约 ${this.focusPlay.ttl} 个进攻回合）`, `Possession focus: ${def.nameEn || def.name} (~${this.focusPlay.ttl} offensive possessions)`));
    return true;
  }

  /** 持久比赛节奏：降速成功率 / 正常 / 提速抢回合（暂停/节间改）。 */
  setTempo(tempoId) {
    const t = this.you();
    if (!t.gameplan) t.gameplan = {};
    const id = normalizeTempo(tempoId);
    t.gameplan.tempo = id;
    const def = getTempoDef(id);
    this.emit("coach", this.S(`比赛节奏：${def.name}——${def.desc}`, `Game pace: ${def.nameEn || def.name} — ${def.descEn || def.desc}`));
    return true;
  }

  youTempo() {
    return getTempoDef(this.you()?.gameplan?.tempo);
  }

  /** Apply a saved 5-man lineup pack by player ids. */
  applyLineupPack(ids) {
    const t = this.you();
    if (!ids?.length) return false;
    const want = ids.slice(0, 5).map((id) => t.roster.find((p) => p.id === id)).filter(Boolean);
    if (want.length < 5) {
      this.emit("coach", this.S("阵容包人数不足或不在名单", "Package is short-handed or off the roster"));
      return false;
    }
    const onIds = new Set(want.map((p) => p.id));
    t.onCourt = want;
    t.bench = t.roster.filter((p) => !onIds.has(p.id));
    t.chem = teamChemistry(t.onCourt, this.ballOpts(t));
    t.fit = lineupFit(t.onCourt, t.coach, t.tactic, this.ballOpts(t));
    this.emit("coach", this.S(`切换阵容包：${want.map((p) => p.name).join(" / ")} · 适配 ${t.fit}`, `Lineup package in: ${want.map((p) => p.name).join(" / ")} · fit ${t.fit}`));
    this.refreshMeters();
    return true;
  }

  applyRoleMorale(quarterJustEnded) {
    for (const side of [this.home, this.away]) {
      const reports = roleMinutesMoraleDelta(side.onCourt, side.bench, quarterJustEnded, this.lang);
      let teamDelta = 0;
      for (const r of reports) {
        r.player.mood = clamp((r.player.mood ?? 50) + r.delta, 15, 95);
        teamDelta += r.delta * 0.35;
        if (!this._quiet && Math.abs(r.delta) >= 4 && side === this.you()) {
          this.emit("coach", r.reason);
        }
      }
      side.morale = clamp(side.morale + teamDelta * 0.15, 0, 100);
    }
  }

  /** Sub players who blew past target minutes when fresher bench exists. */
  /**
   * Live-game garbage time: 4th quarter (or OT) and up by 20+.
   * Live only — quick sims keep their existing rotation behavior, so
   * season-sim outputs don't move. While it holds for a team, the mass
   * sub below sits the starters and the put-back / rested-return /
   * fresh-pick paths refuse to bring them back.
   */
  isGarbageTime(team) {
    // `garbageTimeQuiet`: one caller (Reborn's own games) opts a quiet sim in; every other quiet sim keeps its old rotation.
    if (!team || (this._quiet && !this.garbageTimeQuiet) || this.quarter < 4) return false;
    if (!this.garbageTimeQuiet) {
      // A live game: only the LEADING side's starters sit, exactly as it always was.
      const oppSide = team.side === "home" ? "away" : "home";
      return (this.score?.[team.side] || 0) - (this.score?.[oppSide] || 0) >= garbageMargin(team.profile, GARBAGE_MARGIN);
    }
    // Reborn's own games (the opt-in): a decided game is decided for BOTH benches, so the trailing side clears its starters too, and
    // it is a STATE with a way out: on at a 20-point gap, off only once the gap is back to 14 or less (not flapping around 20), at
    // which point the rested starters come back through the ordinary paths below (they refuse only while this holds).
    const gap = Math.abs((this.score?.home || 0) - (this.score?.away || 0));
    // One state per margin: the neutral margin is the one shared state it always was; a coach with his own margin has his own.
    const margin = garbageMargin(team.profile, GARBAGE_MARGIN);
    const exit = margin - (GARBAGE_MARGIN - GARBAGE_EXIT_MARGIN);
    this._decidedBy = this._decidedBy || {};
    this._decidedBy[margin] = gap >= margin || (this._decidedBy[margin] === true && gap > exit);
    this._decidedOn = this._decidedBy[margin];
    return this._decidedOn;
  }

  /**
   * Edge-triggered garbage-time mass sub: every on-court starter sits
   * for the least-played healthy non-starter. Fires once per episode —
   * if the user manually puts a starter back in mid-episode, autopilot
   * leaves him there (manual override wins); a new episode (lead dipped
   * under 20 and back up) fires again.
   */
  garbageTimeSubs(team) {
    if (!team?.onCourt?.length || !team.bench?.length) return;
    this._garbageApplied = this._garbageApplied || {};
    if (!this.isGarbageTime(team)) {
      this._garbageApplied[team.side] = false;
      return;
    }
    if (this._garbageApplied[team.side]) return;
    const starterIds = new Set(team.starterIds || []);
    const label = team.side === "home" ? "主队" : "客队";
    const labelEn = team.side === "home" ? "Home" : "Away";
    let swapped = 0;
    for (const starter of [...team.onCourt].filter((p) => starterIds.has(p.id))) {
      const fresh = [...team.bench]
        .filter((p) => availableBody(p) && !starterIds.has(p.id))
        .sort((a, b) => compatibleFirst(starter)(a, b) || (a.stats.min || 0) - (b.stats.min || 0))[0];
      if (!fresh) continue;
      if (this.substitute(starter.id, fresh.id, team.side)) swapped++;
    }
    if (swapped) {
      this.emit(
        "coach",
        this.S(
          `垃圾时间：${label}已领先 ${garbageMargin(team.profile, GARBAGE_MARGIN)} 分以上，主力下场休息，替补接管比赛`,
          `Garbage time: ${labelEn} up ${garbageMargin(team.profile, GARBAGE_MARGIN)}+, starters sit — bench takes over`
        )
      );
    }
    this._garbageApplied[team.side] = true;
  }

  autoRotateByMinutes(team, aggressive = false) {
    if (!team?.onCourt?.length) return;
    // Progress through regulation (0→1). Stars may run slightly ahead of pace early.
    const qProg =
      (Math.min(4, this.quarter) - 1) / 4 +
      (1 - Math.min(1, this.clock / (this.quarter > 4 ? 300 : 720))) / 4;
    const qFrac = Math.min(1, Math.max(0.15, qProg));
    const ot = this.quarter > 4;
    for (let guard = 0; guard < 3; guard++) {
      const tired = [...team.onCourt].sort((a, b) => {
        const ta = a.targetMinutes ?? 28;
        const tb = b.targetMinutes ?? 28;
        // Most over its own minute budget first: each man's minutes over HIS target (the denominators were once swapped, which picked the biggest target)
        return b.stats.min / Math.max(8, tb) - a.stats.min / Math.max(8, ta);
      })[0];
      if (!tired) break;
      const target = tired.targetMinutes ?? 28;
      // Hard stop so iron lungs don't play 48; soft pace spreads minutes
      const hardCap = ot ? target + 10 : target + (aggressive ? 2 : 3);
      const paced = target * Math.min(1.05, qFrac + 0.14);
      const overPace = tired.stats.min - paced;
      const overHard = tired.stats.min - hardCap;
      const need = aggressive ? 2.5 : 4;
      const mustSit = overHard >= 0;
      if (!mustSit && overPace < need && (tired.fatigue || 0) < (aggressive ? 58 : 72) + fatigueShift(team.profile)) break;
      const fresh = [...team.bench]
        .filter((p) => availableBody(p) && !this.targetedHoldBlocks(team, p.id))
        .filter((p) => (p.stats.min || 0) < (p.targetMinutes ?? 22) + 1)
        .sort((a, b) => {
          // A man who fits the slot first; then whoever still has the most minutes left on their budget
          const leftA = (a.targetMinutes ?? 22) - (a.stats.min || 0);
          const leftB = (b.targetMinutes ?? 22) - (b.stats.min || 0);
          return compatibleFirst(tired)(a, b) || leftB - leftA || overall(b) - overall(a);
        })[0];
      if (!fresh) break;
      if (
        !mustSit &&
        (fresh.targetMinutes ?? 22) - (fresh.stats.min || 0) < 4 &&
        overall(fresh) < overall(tired) - 6
      ) {
        break;
      }
      this.substitute(tired.id, fresh.id, team.side);
    }
    // Late game: put alphas back if they still have budget and a low-budget body is on the floor
    // (never during garbage time — the starters just sat down for a reason)
    if (!this.isGarbageTime(team) && (this.quarter >= 3 || aggressive)) {
      const needy = [...team.bench]
        .filter((p) => availableBody(p) && !this.targetedHoldBlocks(team, p.id))
        .filter((p) => (p.stats.min || 0) + 3 < (p.targetMinutes ?? 22))
        .sort(
          (a, b) =>
            (b.targetMinutes ?? 22) - (b.stats.min || 0) - ((a.targetMinutes ?? 22) - (a.stats.min || 0)) ||
            overall(b) - overall(a)
        )[0];
      if (needy) {
        const expendable = [...team.onCourt]
          .filter((p) => (p.stats.min || 0) >= (p.targetMinutes ?? 22) - 1 || (p.targetMinutes ?? 22) <= 18)
          .sort(
            (a, b) =>
              (a.targetMinutes ?? 22) - (a.stats.min || 0) - ((b.targetMinutes ?? 22) - (b.stats.min || 0)) ||
              overall(a) - overall(b)
          )[0];
        if (
          expendable &&
          expendable.id !== needy.id &&
          ((needy.targetMinutes ?? 22) - (needy.stats.min || 0) >
            (expendable.targetMinutes ?? 22) - (expendable.stats.min || 0) + 4)
        ) {
          this.substitute(expendable.id, needy.id, team.side);
        }
      }
    }
  }

  /** CPU fatigue management + clutch timeouts. */
  maybeCpuManage() {
    if (this.paused) return;
    const cpu = this.opp();
    if (!cpu?.onCourt?.length) return;
    // 垃圾时间不等节流：领先一到 20 分，下个回合就换替补
    this.garbageTimeSubs(cpu);
    // throttle: ~1 check / few possessions
    if (rnd() > 0.22) return;

    const you = this.you();
    const deficit = this.score[you.side] - this.score[cpu.side];
    const avgFat = avg(cpu.onCourt.map((p) => p.fatigue || 0));
    const late = this.quarter >= 4 || (this.quarter === 3 && this.clock < 180);
    const clutch = this.quarter >= 4 && this.clock < 120 && Math.abs(deficit) <= 6;

    if (this.timeouts[cpu.side] > 0) {
      let wantTo = false;
      const runAgainst =
        this.momentum.side === you.side && this.momentum.points >= 8;
      if (runAgainst) wantTo = rnd() < 0.65;
      else if (deficit >= 10 && avgFat >= 48) wantTo = rnd() < 0.55;
      else if (deficit >= 6 && avgFat >= 55) wantTo = rnd() < 0.4;
      else if (clutch && deficit > 0) wantTo = rnd() < 0.35;
      else if (late && avgFat >= 62) wantTo = rnd() < 0.25;
      if (wantTo && this.callTimeout(cpu.side)) {
        this.cpuAutoSub(cpu, { aggressive: true });
        this.adaptiveTacticsBreak(cpu.side); // AC4: he called it to adjust — let him adjust the system too
        return;
      }
    }
    // Live ball: CPU may still rotate without stopping play
    this.cpuAutoSub(cpu, { aggressive: deficit >= 8 || avgFat >= 60 });
    // Instant full-game / unmanaged quiet: light auto-coach your side
    if (this._quiet && !this.isAutopilotOn()) {
      const youSide = this.you();
      if (youSide?.onCourt?.length) {
        const youFat = avg(youSide.onCourt.map((p) => p.fatigue || 0));
        this.cpuAutoSub(youSide, {
          aggressive: youFat >= 58 || this.quarter >= 3 || deficit <= -8,
        });
      }
    }
  }

  /**
   * FIFA-style smart manager for your sideline.
   * Live: fatigue subs, timeout when cold/blown, basic D/O tweaks.
   * Quiet (快速模拟): same logic without pause spam.
   */
  maybeManagedCoach() {
    if (!this.isAutopilotOn() || this.paused) return;
    const you = this.you();
    if (!you?.onCourt?.length) return;

    this._manageCd = (this._manageCd || 0) - 1;
    if (this._manageCd <= 0) {
      // 轮换只归 autoRotation 管：这样单独开它（“自动轮换”）不会顺带动进攻/防守改战术
      if (this.autoRotation) this.autoSubsByFatigue();
      if (this.autoRotation) this.garbageTimeSubs(you);
      this._manageCd = this._quiet ? 1 : 2;
    }

    if (this.autoDefense && rnd() < (this._quiet ? 0.35 : 0.2)) this.managedDefense();
    if (this.autoOffense && rnd() < 0.12) this.managedOffensePlan({ light: true });

    // Occasional shout when flat
    if (!this._quiet && (you.morale || 50) < 42 && rnd() < 0.12) {
      this.shout();
    }

    if (!assistantMayCallTimeout(this.timeouts[you.side], this._quiet)) return;
    // B27: trigger sensitivity comes from the tier table — no hardcoded numbers here.
    const p = timeoutTierParams(this.timeoutTier);
    const opp = this.opp();
    const deficit = this.score[opp.side] - this.score[you.side];
    const avgFat = avg(you.onCourt.map((p) => p.fatigue || 0));
    const runAgainst = this.momentum.side === opp.side && this.momentum.points >= p.momentum;
    const cold = avg(you.onCourt.map((p) => p.hot || 0)) <= -1.1;
    const late = this.quarter >= 4 || (this.quarter === 3 && this.clock < 200);
    const elapsed = this.elapsedSec || 0;
    if (elapsed - (this._manageLastTo || -999) < p.cooldownSec) return;

    let why = "";
    let wantTo = false;
    if (runAgainst) {
      wantTo = rnd() < p.momentumProb;
      why = this.S("打断对方高潮", "break their run");
    } else if (deficit >= p.deficit && this.quarter >= 2) {
      wantTo = rnd() < p.deficitProb;
      why = this.S("分差拉开，重整阵脚", "gap widening — reset");
    } else if (cold && deficit >= 3) {
      wantTo = rnd() < p.coldProb;
      why = this.S("手感冰凉，叫停调整", "ice cold — stop and adjust");
    } else if (avgFat >= p.fatigue && this.timeouts[you.side] >= 2) {
      wantTo = rnd() < p.fatigueProb;
      why = this.S("全员过劳，喘口气", "everyone gassed — catch a breath");
    } else if (p.lateEnabled && late && deficit >= 4 && deficit <= 14) {
      wantTo = rnd() < p.lateProb;
      why = this.S("关键分追分布置", "key-possession chase setup");
    }
    if (!wantTo) return;
    if (!this.callTimeout(you.side, { pause: false })) return;
    this._manageLastTo = elapsed;
    this.emit("coach", this.S(`托管助手叫暂停：${why}`, `Assistant calls timeout: ${why}`));
    this.runManagedBreak("timeout");
  }

  /** Dead-ball / instant package: whatever autopilot switches are on, nothing more. */
  runManagedBreak(reason = "timeout") {
    const you = this.you();
    const opp = this.opp();
    const deficit = this.score[opp.side] - this.score[you.side];
    const protecting = deficit <= -4;
    const aggressive = !protecting && (reason === "half" || reason === "timeout" || deficit >= 6);
    const did = [];
    if (this.autoRotation) {
      this.autoSubsByFatigue();
      this.garbageTimeSubs(you);
      // 领先时节间别按分钟硬轮转把核换下去；追分/中场再轮
      if (aggressive && !protecting) this.autoRotateByMinutes(you, true);
      did.push(this.S("轮换", "rotation"));
    }
    if (this.autoDefense) {
      this.managedDefense();
      did.push(this.S("盯防", "matchups"));
    }
    if (this.autoOffense) {
      this.managedOffensePlan({ light: false });
      did.push(this.S("基本战术", "base tactics"));
    }
    if (did.length && (you.morale || 50) < 55 && reason !== "quarter") {
      // Soft huddle buff without full talk UI
      you.morale = clamp((you.morale || 50) + 4, 0, 100);
      for (const p of you.onCourt) p.mood = clamp((p.mood ?? 50) + 2, 15, 95);
    }
    if (did.length) {
      this.emit(
        "coach",
        this.S(`托管助手已调整：${did.join(" / ")}（${
          reason === "half" ? "中场" : reason === "quarter" ? "节间" : "暂停"
        }）`, `Assistant adjusted: ${did.join(" / ")} (${
          reason === "half" ? "halftime" : reason === "quarter" ? "quarter break" : "timeout"
        })`)
      );
    }
    this.refreshMeters();
  }

  /**
   * "自动轮换": never touches tactics, only fatigue.
   *  - the instant a benched STARTER's fatigue is fully recovered, they return —
   *    even if nobody else is especially tired yet. A rested primary always wins.
   *  - otherwise, whoever on court is gassed (>= ROTATION_FATIGUE_OUT) comes off for
   *    the freshest same-ish-position bench option.
   *  One swap per call — this runs on a short pulse, so multiple overdue swaps just
   *  happen a beat apart instead of all at once mid-possession.
   */
  autoSubsByFatigue() {
    const you = this.you();
    if (!you?.onCourt?.length || !you.bench?.length) return;
    if (this.protectFouls(you)) return;
    const healthyBench = you.bench.filter((p) => availableBody(p));
    if (!healthyBench.length) return;

    const starterIds = new Set(you.starterIds || []);
    // 垃圾时间不把休息好的主力换回来（下面体力换人分支仍可替补换替补）
    const rested = this.isGarbageTime(you)
      ? null
      : healthyBench
          .filter((p) => starterIds.has(p.id) && (p.fatigue || 0) <= ROTATION_FATIGUE_IN && !this.targetedHoldBlocks(you, p.id))
          .sort((a, b) => (a.fatigue || 0) - (b.fatigue || 0))[0];
    if (rested) {
      const outgoing = [...you.onCourt].sort(
        (a, b) => compatibleFirst(rested)(a, b) || (b.fatigue || 0) - (a.fatigue || 0)
      )[0];
      if (outgoing && this.substitute(outgoing.id, rested.id, you.side)) {
        this.emit("coach", this.S(`${rested.name} 体力已完全恢复，立即换回场上`, `${rested.name} is fully rested — straight back in`));
        return;
      }
    }

    const tired = [...you.onCourt]
      .filter((p) => (p.fatigue || 0) >= ROTATION_FATIGUE_OUT + fatigueShift(you.profile))
      .sort((a, b) => (b.fatigue || 0) - (a.fatigue || 0))[0];
    if (!tired) return;
    const fresh = [...healthyBench].sort((a, b) => nearestToSlot(tired)(a, b) || (a.fatigue || 0) - (b.fatigue || 0))[0];
    if (!fresh || (fresh.fatigue || 0) >= (tired.fatigue || 0)) return;
    if (this.substitute(tired.id, fresh.id, you.side)) {
      this.emit("coach", this.S(`${tired.name} 体力透支，${fresh.name} 换上保存体力`, `${tired.name} is spent — ${fresh.name} in to save his legs`));
    }
  }

  /**
   * Rebuild the full man-to-man table from scratch (same-position-first,
   * adjacent-position fallback -- same algorithm the pre-game setup screen
   * uses) for whoever is actually on the floor right now. Autopilot owns
   * this table while it's on, so it deliberately does NOT treat the old
   * table as "saved/manual" input: a stale assignment left over from a
   * fatigue sub (substitute() just carries the old slot over 1:1, with no
   * positional sanity check) would otherwise get rubber-stamped as "the
   * user's choice" forever. Only called while autoDefense is on; manual
   * mode keeps the old carry-over behavior untouched.
   */
  refreshDefenseAssignments() {
    const you = this.you();
    const opp = this.opp();
    if (!you?.onCourt?.length || !opp?.onCourt?.length) return;
    const assignments = buildSamePosMatchups(you.onCourt, opp.onCourt, {});
    this.defensePlan = { ...(this.defensePlan || {}), assignments };
  }

  /** Put a body on the opponent's hottest threat. */
  managedDefense() {
    const opp = this.opp();
    const you = this.you();
    if (!opp?.onCourt?.length) return;
    if (this.autoDefense) this.refreshDefenseAssignments();
    const deficit = this.score[opp.side] - this.score[you.side];
    const { scheme: advised, threat } = suggestDefenseScheme(opp.onCourt, deficit, doubleThresholds(you.profile));
    if (!threat) return;
    // 托管在建议上加一道随机门：顶他下盘只有 40% 概率真执行，其余回落钉死他
    const scheme = advised === "bump" && rnd() >= bumpRate(you.profile) ? "focus" : advised;
    if (this.defensePlan?.targetId === threat.id && this.defensePlan?.scheme === scheme) return;
    this.setDefenseScheme(scheme, threat.id);
  }

  /** The managed assistant's plan for your side (autoOffense). AC4 generalised the body per side; this entry point is unchanged. */
  managedOffensePlan({ light = false } = {}) {
    this.offensePlanFor(this.you(), { light, managed: true });
  }

  /**
   * One side's offence plan: standing system from the coach's own pool via
   * chooseTactic (situation list, his taste, whether these five can run it,
   * the opposing five's weak spots, stickiness), a short focus play, and
   * the ball focus. light=true: only nudge when the score situation demands.
   *
   * AC4: this used to coach only the designated side (the B190 asymmetry —
   * maybeCpuManage did CPU timeouts/subs and nothing else). The situation
   * branches generalise cleanly, so the CPU coach now runs the same plan
   * against your five. Three levers stay designated-side only, by design:
   * tempo (documented player-only; B4 comeback pace is the CPU's pace
   * brain), the philosophy dials (the assistant rewriting your coach's
   * buffs — a CPU coach's buffs are his identity), and the tactical-status
   * hero hold (a Reborn designated-side feature). A manual side never
   * reaches here: callers gate on autoOffense / adaptiveTacticsEnabled.
   */
  offensePlanFor(team, { light = false, managed = false } = {}) {
    const you = team;
    const opp = team === this.home ? this.away : this.home;
    const isYou = team === this.you();
    // The designated-side-only levers below (tempo, philosophy dials) belong
    // to the managed assistant, not to AC4: an explicit both-true fast sim
    // must coach both sides with the same plan, not hand your side extra
    // levers the CPU coach does not get.
    const isManaged = isYou && managed;
    if (!you?.onCourt?.length) return;
    const deficit = this.score[opp.side] - this.score[you.side];
    const late = this.quarter >= 4 || (this.quarter === 3 && this.clock < 200);
    // 对面多塔检测：场上 3+ 个“非射手内线”（与 paintCrowdPenalty 的“超过 2 个”
    // 才拥挤对齐）。必须在 light 早退之前算——对面一次换人摆出多塔，下一 tick
    // 就要回应，而不是等到节间/暂停的全量调用。playPos 为准：轮换后实际站位
    // 以 playPos 为准，不是卡面 pos。
    const oppJumbo =
      (opp?.onCourt || []).filter(
        (p) => ["C", "PF"].includes(p.playPos || p.pos) && !isFloorShooter(p)
      ).length >= 3;
    if (light && Math.abs(deficit) < 6 && !late && !oppJumbo) return;

    const avail = coachTactics(you.coach || { specialTactics: ["balanced"] });
    const ids = new Set(avail.map((t) => t.id));
    // The situation lists the systems that suit it, best first; tacticChoice.js picks among them with the coach's own taste, whether these five can run
    // it, the opponent's weak spots and a little stickiness (A5 a). The pool is still the coach's own tactics plus balanced.
    const fitOf = (id) => lineupFit(you.onCourt, you.coach, TACTICS[id] || TACTICS.balanced, this.ballOpts(you));
    // AC6: this coach's stickiness with his standing system (null prefs =
    // the pre-AC6 STAY_BONUS). A manual side never reaches this plan.
    const prefs = this.adaptivePreferencesFor(you.side);
    const pick = (...cands) => chooseTactic(cands, { pool: ids, coach: you.coach, five: you.onCourt, oppFive: opp?.onCourt, current: you.tactic?.id, fitOf, stayBonus: prefs?.tacticStayBonus });

    const shooters = you.onCourt.filter((p) => (p.three || 50) >= 72).length;
    const bigs = you.onCourt.filter((p) => ["C", "PF"].includes(p.playPos || p.pos)).length;

    let want = "balanced";
    let focus = null;
    let off = 8;
    let def = 8;
    let morale = 8;
    let stam = 2;

    // 终场落后分差不大：一定要抢攻；需要三分时布置 pace_three 并把球给最稳射手
    const clutchChase =
      this.quarter >= 4 && // a real endgame only (late also covers late Q3, which re-plans but must not chase)
      deficit >= 1 &&
      deficit <= 9 &&
      (this.clock <= 150 || (deficit <= 6 && this.clock <= 200));
    const needThree =
      clutchChase &&
      ((deficit === 3 && this.clock <= 90) ||
        (deficit >= 4 && deficit <= 6 && this.clock <= 48) ||
        (deficit >= 1 && deficit <= 3 && this.clock <= 18));

    if (clutchChase) {
      want = pick("pace_space", "smallball", "five_out", "transition", "corner", "motion", "pnr_spam", "iso_heavy", "balanced");
      focus = needThree || shooters >= 1 ? "pace_three" : "iso_star";
      off = 14;
      def = 6;
      stam = -2;
      morale = 12;
      // Pace three-tier (§8 decision 1 = B, user 2026-11-26): the managed side also
      // pushes tempo when chasing late — mirror of the lead branch's auto-grind below.
      // GameSim starts gameplan as null, so create it (setTempo does the same);
      // without this neither auto-push nor auto-grind ever fires in a fresh auto game.
      // Designated side only: tempo is a player lever, B4 is the CPU's pace brain.
      if (isManaged) {
        if (!you.gameplan) you.gameplan = {};
        // A slow coach does not push for a one-possession deficit (chasePushDeficit: 1 for everyone else, so nothing changes for them).
        if (deficit >= chasePushDeficit(you.profile) && (!you.gameplan.tempo || you.gameplan.tempo === "normal" || you.gameplan.tempo === "grind")) {
          you.gameplan.tempo = you._autoTempo = "push";
        }
      }
    } else if (deficit >= 10 && late) {
      want = pick("pace_space", "smallball", "iso_heavy", "five_out", "transition", "corner", "pnr_spam", "balanced");
      focus = "iso_star";
      off = 14;
      def = 6;
      stam = -2;
      morale = 10;
    } else if (deficit >= 6) {
      want = pick("iso_heavy", "motion", "pnr_spam", "smallball", "pace_space", "transition", "corner", "paint_attack", "balanced");
      focus = shooters >= 2 ? "pace_three" : "hunt_mismatch";
      off = 12;
      def = 7;
      stam = 0;
    } else if (deficit <= -8) {
      // 领先保胜：降速磨时间，别把进攻倾向砍太狠（否则只防不进被追）
      want = pick("grind", "princeton", "triangle", "post_up", "paint_attack", "twin_towers", "flex", "balanced");
      focus = late || deficit <= -10 ? "slow_pace" : null;
      off = 7;
      def = 13;
      stam = 4;
      if (isManaged) {
        if (!you.gameplan) you.gameplan = {};
        // A fast coach waits for a bigger lead before he slows the game (leadSlowMargin: 8 for everyone else).
        if (-deficit >= leadSlowMargin(you.profile) && (!you.gameplan.tempo || you.gameplan.tempo === "normal")) {
          you.gameplan.tempo = you._autoTempo = "grind";
        }
      }
    } else if (deficit <= -4) {
      want = pick("grind", "triangle", "princeton", "motion", "flex", "post_up", "paint_attack", "balanced");
      focus = null;
      off = 8;
      def = 11;
      stam = 3;
    } else if (oppJumbo) {
      // 惩罚多塔：禁区拥挤惩罚让所有非三分出手吃亏，错位加成只给外线——所以
      // 拉开投三分，别磨禁区。必须压过下面的 bigs >= 2 分支，否则己方也是双塔
      // 时托管会自己往人堆里 post_up。比分分支（追分/保胜）在前：分差局面优先，
      // 那些分支本身也偏向 pace_three / 空间战术。节奏 push 不在这里动：tempo 是
      // 粘性的、无归还规则，push 自身还有效率代价，属 wash 权衡而非明确惩罚。
      want = pick("pace_space", "smallball", "five_out", "corner", "motion", "pnr_spam", "balanced");
      focus = shooters >= 2 ? "pace_three" : "hunt_mismatch";
      off = 12;
      def = 7;
      stam = 0;
    } else {
      // Neutral score: the list follows the five (shooters space, bigs go
      // inside); shared with the scout panel via tacticChoice.js.
      want = neutralTacticChoice({ pool: ids, coach: you.coach, five: you.onCourt, oppFive: opp?.onCourt, current: you.tactic?.id, fitOf, stayBonus: prefs?.tacticStayBonus });
      if (shooters < 3 && bigs >= 2 && !light && rnd() < 0.35) focus = "post_up";
    }

    // A coach with a personality returns to his own pace once the moment that pushed or slowed it has passed (a fast coach who slowed on a big lead speeds up when it is
    // gone). Only a tempo the autopilot itself set is taken back: one the human chose stays his. A coach without a profile keeps the engine's old sticky tempo.
    const holding = clutchChase || (deficit <= -8 && -deficit >= leadSlowMargin(you.profile));
    if (isManaged && you.profile && !holding && you._autoTempo && you.gameplan?.tempo === you._autoTempo) {
      delete you.gameplan.tempo;
      you._autoTempo = null;
    }

    // Pace focus plays are tempo by another name (slow_pace burns clock,
    // pace_three speeds the game): they stay with the managed assistant, the
    // designated side's lever. A CPU/fast-sim coach protecting a lead or
    // chasing gets the system and a non-pace focus instead — otherwise both
    // coaches managing pace shrinks the whole game (AC4 measurement:
    // possessions -9.8 both-coaches, league scoring -6.5% in statRegression).
    // B4 comeback pace remains the CPU's late-game pace brain.
    if (!isManaged && focus === "pace_three") focus = "hunt_mismatch";
    else if (!isManaged && focus === "slow_pace") focus = null;

    // B34, per side: only swap when the CURRENT tactic is an offensive system. A defence / rebounding / stance / team-state
    // tactic (zone_drop, switch_all, pack_paint, grind, crash_boards, second_chance, morale_boost, freestyle)
    // is the player's call: leave it alone — including a CPU coach whose signature system is one of those.
    // Play focus, ball focus and the coaching dials below still adjust.
    const cur = you.tactic;
    // AC5: a light check may only switch the standing system past the
    // evidence threshold and outside the cooldown since the last
    // plan-driven switch — AC4's cadence (first dead ball, breaks,
    // timeouts full; 12% light) stays the only cadence, discipline just
    // stops light checks thrashing the system possession to possession.
    // Full dead-ball plans are never blocked; any plan-driven switch
    // resets the cooldown. Focus and ball focus below still adjust.
    const discipline = this.adaptiveDisciplineEnabled(you.side) ? this.adaptation[you.side] : null;
    const pacing = prefs?.discipline || ADAPTATION_DISCIPLINE; // AC6: this coach's pacing constants
    const ownPoss = this.tally[you.side]?.poss || 0;
    let wantSystem = want;
    if (discipline && light && cur?.id !== want && cur && AUTOPILOT_SWAPPABLE_GROUPS.has(cur.group)
      && !tacticSwitchAllowed({ poss: ownPoss, cooldownUntil: discipline.tacticCooldownUntil, deficit, discipline: pacing })) {
      wantSystem = cur.id;
      const sideTally = this.tally[you.side];
      if (sideTally) sideTally.planTacticSuppressed = (sideTally.planTacticSuppressed || 0) + 1;
    }
    if (cur?.id !== wantSystem && (!cur || AUTOPILOT_SWAPPABLE_GROUPS.has(cur.group))) {
      this.setTactic(wantSystem, you.side);
      const sideTally = this.tally[you.side];
      if (sideTally) sideTally.planTacticChanges = (sideTally.planTacticChanges || 0) + 1;
      if (discipline) discipline.tacticCooldownUntil = ownPoss + pacing.tacticCooldownPoss;
    }
    if (focus) {
      if (isYou) {
        if (!this.focusPlay || this.focusPlay.id !== focus) this.setFocusPlay(focus);
      } else if (you.gameplan?.focusPlay?.id !== focus) {
        // The other side's focus play rides its existing gameplan object
        // (saved with the team, no new storage key); resolution reads it
        // per side and burns its ttl the same way.
        const def = FOCUS_PLAYS.find((f) => f.id === focus);
        if (def) {
          if (!you.gameplan) you.gameplan = {};
          you.gameplan.focusPlay = { id: def.id, label: this.S(def.name, def.nameEn || def.name), ttl: 6 };
          this.emit("coach", this.S(`${you.name}回合重点：${def.name}（约 6 个进攻回合）`, `${you.name} possession focus: ${def.nameEn || def.name} (~6 offensive possessions)`));
        }
      }
    }

    const threeAce = needThree || clutchChase ? bestThreeShooter(you.onCourt) : null;
    const star = [...you.onCourt].sort(
      (a, b) =>
        formTactical(b) * 0.5 +
        formConfidence(b) * 0.35 +
        (b.scoring || 0) * 0.4 +
        (b.hot || 0) * 4 -
        (formTactical(a) * 0.5 + formConfidence(a) * 0.35 + (a.scoring || 0) * 0.4 + (a.hot || 0) * 4)
    )[0];
    const focusMan = threeAce || star;
    // Tactical status (?exp=status): at 战术核心 and above the hero's focus is the standing plan, not a suggestion
    // the auto-offense re-picks away (S0: the hold survived only 2/80 games). It still yields when the team needs
    // a three and he is not the best shooter on the floor. A defender / rebounder never holds the ball-focus.
    const st = this.statusTilt;
    const statusLocked = isYou && !!st && st.rung >= 3 && ["scorer", "organizer", "shooter", "allround"].includes(st.build)
      && you.onCourt.some((p) => p.id === st.playerId);
    if (statusLocked && !(needThree && threeAce && threeAce.id !== st.playerId)) {
      if (this.offenseFocusId !== st.playerId) this.setOffenseFocus(st.playerId);
    } else if (focusMan && (needThree || clutchChase || deficit >= 4 || formConfidence(focusMan) >= 68)) {
      // 领先时保留持球发起人（别清空核），只在追分/关键时强行指定
      const curFocusId = isYou ? this.offenseFocusId : you.gameplan?.offenseFocusId;
      if (curFocusId !== focusMan.id) this.setOffenseFocus(focusMan.id, isYou ? {} : { sideKey: you.side });
    }

    if (isManaged && !light) {
      const b = you.coach?.buffs || {};
      const changed =
        Number(b.offense) !== off ||
        Number(b.defense) !== def ||
        Number(b.morale) !== morale ||
        Number(b.stamina) !== stam;
      if (changed) {
        this.applyPhilosophy({
          styleName: this.S("托管助手", "Assistant"),
          offense: off,
          defense: def,
          morale,
          stamina: stam,
        });
      }
    }
  }

  /** Swap gassed starters for fresher / better bench pieces. */
  cpuAutoSub(team, { aggressive = false, protectLead = false } = {}) {
    if (!team?.onCourt?.length || !team.bench?.length) return;
    if (this.protectFouls(team)) return;
    const bench = team.bench.filter((p) => availableBody(p) && !this.targetedHoldBlocks(team, p.id));
    if (!bench.length) return;
    // 垃圾时间：候选只能是替补，休息好的主力也不能被换回来
    const pool = this.isGarbageTime(team)
      ? bench.filter((p) => !(team.starterIds || []).includes(p.id))
      : bench;
    if (!pool.length) return;
    const tired = [...team.onCourt].sort(
      (a, b) =>
        fatiguePerfMult(a) - fatiguePerfMult(b) || (b.fatigue || 0) - (a.fatigue || 0)
    )[0];
    if (!tired) return;
    // 领先保核：疲劳阈值抬高，避免半场就换下球星
    const thresh = (protectLead ? 78 : aggressive ? 52 : 62) + fatigueShift(team.profile);
    const perfFloor = (protectLead ? 0.86 : aggressive ? 0.94 : 0.9) + perfFloorShift(team.profile);
    const gassed =
      (tired.fatigue || 0) >= thresh || fatiguePerfMult(tired) <= perfFloor;
    if (!gassed) return;
    const fresh = [...pool].sort(
      (a, b) => (a.fatigue || 0) - (b.fatigue || 0) || overall(b) - overall(a)
    )[0];
    if (!fresh) return;
    const ovrGap = protectLead ? 6 : 10;
    const fatNeed = protectLead ? 18 : 12;
    if ((fresh.fatigue || 0) > (tired.fatigue || 0) - fatNeed && overall(fresh) < overall(tired) - ovrGap) {
      return;
    }
    // Prefer same-ish position
    // Closest position to the slot he gives up first (a same-position man is gap 0), then the most rested, then the better.
    const samePos =
      [...pool].sort(
        (a, b) => nearestToSlot(tired)(a, b) || (a.fatigue || 0) - (b.fatigue || 0) || overall(b) - overall(a)
      )[0] || fresh;
    // 领先时：替补明显更弱就别换
    if (protectLead && overall(samePos) < overall(tired) - 5) return;
    this.substitute(tired.id, samePos.id, team.side);
  }

  /**
   * Pull any injured players off the floor onto the bench when a healthy body exists.
   * Returns how many were forced out.
   */
  /**
   * Clock that runs off without a played possession (skipped / failed possession). It used to come off the clock only, so
   * those seconds never reached elapsedSec or anyone's minutes and team minutes summed to less than 5 x the game length.
   */
  /** Who guards this ball handler. A "press" request (AS3) names the man: he picks the ball handler up. Otherwise the usual weighted pick, with the same dice as before. */
  /** AS5d: the make probability a counted setup adds to the shot it made; written on `organizeUsed.boost` so the move (and its tests) can see it really reached the shot. */
  _setupMake(sideCtx, baller, defender) {
    if (!sideCtx.setupBy) return 0;
    const boost = organizeSetupMake(sideCtx.setupBy, baller, defender) * (Number(this.organizeCounted) || 1);
    if (this.organizeUsed) this.organizeUsed.boost = boost;
    return boost;
  }

  _defenderFor(def, baller, plan) {
    const ask = this.requestedDefense;
    const asked = ask?.id === "press" ? def.onCourt.find((p) => p.id === ask.playerId) : null;
    const chosen = asked || pickDefender(def, baller, plan);
    // AC3 honour accounting: a planned cross-match primary either is the man
    // who picks the ball up or he is not (a press request can still overrule).
    const plannedId = plan?.crossMatch?.[baller?.id];
    if (plannedId && chosen) {
      const tally = this.tally[def === this.home ? "home" : "away"];
      tally.crossTargetPicks = (tally.crossTargetPicks || 0) + 1;
      if (chosen.id === plannedId) tally.crossHonoured = (tally.crossHonoured || 0) + 1;
    }
    return chosen;
  }

  _burnIdle(sec) {
    const used = Math.min(sec, Math.max(0, this.clock));
    this.clock = Math.max(0, this.clock - sec);
    this.elapsedSec = (this.elapsedSec || 0) + used;
    addMinutes(this.home, this.away, used);
  }

  forceOutInjured(team) {
    if (!team?.onCourt?.length) return 0;
    let n = 0;
    // Loop: multiple injured could be stuck on court
    for (let guard = 0; guard < 5; guard++) {
      const hurt = team.onCourt.find((p) => p.injuredGames > 0);
      if (!hurt) break;
      const sub = team.bench.find((b) => availableBody(b));
      if (!sub) {
        // Throttle nag — once per player until a healthy body appears
        const key = `_injStuck_${team.side}_${hurt.id}`;
        if (team === this.you() && !this[key]) {
          this[key] = true;
          this.emit(
            "coach",
            this.S(`${hurt.name} ${hurt.injuryStatus || "伤停"}仍在场上——板凳没有健康球员可换，只能硬顶`, `${hurt.name} (${hurt.injuryStatus || "injured"}) stays on — no healthy body on the bench, he has to gut it out`)
          );
        }
        break;
      }
      this[`_injStuck_${team.side}_${hurt.id}`] = false;
      if (this.substitute(hurt.id, sub.id, team.side)) {
        n += 1;
        this.emit(
          "coach",
          this.S(`${hurt.name} ${hurt.injuryStatus || "伤停"}不能继续比赛，${sub.name}强制顶上`, `${hurt.name} (${hurt.injuryStatus || "injured"}) cannot continue — ${sub.name} forced in`)
        );
      } else break;
    }
    return n;
  }

  /**
   * A cautious coach (profile foulCaution above neutral) sits a man in early foul trouble: he comes off at the coach's count for this quarter and
   * stays off until the next one. Only the sides the engine coaches ever reach here (the CPU, quiet sims, a human's auto-rotation); a coach who is
   * not cautious, or any coach in the last two minutes of a close game, plays him on, so the engine is exactly as before. Returns true when it subbed.
   */
  protectFouls(team) {
    const limit = foulLimit(team.profile, this.quarter);
    if (limit == null) return false;
    if (this.quarter >= 4 && this.clock <= 120) {
      for (const p of team.roster) p._foulSat = false;   // crunch time: nobody is held back
      return false;
    }
    const pool = (team.bench || []).filter((b) => availableBody(b) && (b.stats.pf || 0) < limit);
    if (!pool.length) return false;
    const risky = [...team.onCourt].filter((p) => (p.stats.pf || 0) >= limit && (p.stats.pf || 0) < 6)
      .sort((a, b) => (b.stats.pf || 0) - (a.stats.pf || 0))[0];
    if (!risky) return false;
    const sub = [...pool].sort((a, b) => nearestToSlot(risky)(a, b) || overall(b) - overall(a))[0];
    if (!this.substitute(risky.id, sub.id, team.side)) return false;
    risky._foulSat = true;
    this.emit("coach", this.S(`${risky.name} 已有 ${risky.stats.pf} 次犯规，教练让他先坐一会儿，${sub.name} 上场`, `${risky.name} has ${risky.stats.pf} fouls — the coach sits him for now, ${sub.name} checks in`));
    return true;
  }

  /**
   * Six personals and he is done. Sits him for a body who can still play.
   * With nobody eligible he stays — the floor is never emptied from here.
   * Returns how many were forced out.
   */
  forceOutFouled(team) {
    if (!team?.onCourt?.length) return 0;
    let n = 0;
    for (let guard = 0; guard < 5; guard++) {
      const out = team.onCourt.find((p) => fouledOut(p));
      if (!out) break;
      const pool = (team.bench || []).filter((b) => availableBody(b));
      if (!pool.length) {
        const key = `_foulStuck_${team.side}_${out.id}`;
        if (team === this.you() && !this[key]) {
          this[key] = true;
          this.emit(
            "coach",
            this.S(`${out.name} 已犯满 6 次，板凳没有还能上场的人`, `${out.name} has fouled out (6) — nobody on the bench can check in`)
          );
        }
        break;
      }
      const sub = [...pool].sort((a, b) => nearestToSlot(out)(a, b) || overall(b) - overall(a))[0];
      if (this.substitute(out.id, sub.id, team.side)) {
        n += 1;
        this.emit(
          "coach",
          this.S(`${out.name} 6 次犯规罚下，${sub.name} 上场`, `${out.name} fouls out (6), ${sub.name} checks in`)
        );
      } else break;
    }
    return n;
  }

  /**
   * In-game injury for glass players (晋级制). Syncs injuredGames onto source card via id.
   * Checked once per offensive possession (~100x/game per team), so the per-check chance
   * must stay small or it compounds into near-certain injuries over a full game.
   * Below risk 60 the chance is 0 — only genuinely fragile players ("玻璃人") are at risk here.
   */
  maybeInGameInjury(team, focus) {
    if (!this.injuriesEnabled || !team.onCourt.length) return;
    const candidates = focus ? [focus, ...team.onCourt.filter((p) => p.id !== focus.id)] : team.onCourt;
    for (const p of candidates.slice(0, 3)) {
      const risk = p.intangibles?.injuryRisk ?? 40;
      const ironBody = (p.skills || []).includes("iron_body");
      const chance = Math.min(0.04, inGameInjuryChance(risk, { fatigue: p.fatigue || 0, ironBody }) * (p.injuryHazard || 1)); // hazard: the load a man carries (workload.js), 1 without a calendar
      if (rnd() > chance) continue;
      const effectiveRisk = ironBody ? Math.max(12, risk - 24) : risk;
      const gamesOut = effectiveRisk >= 80 ? 2 : 1;
      p.injuredGames = gamesOut;
      p.injuryStatus = effectiveRisk >= 80 ? this.S("严重伤病", "serious injury") : this.S("伤停", "injured");
      const src = team.roster.find((r) => r.id === p.id);
      if (src) {
        src.injuredGames = gamesOut;
        src.injuryStatus = p.injuryStatus;
      }
      const sub = team.bench.find((b) => availableBody(b));
      if (sub && this.substitute(p.id, sub.id, team.side)) {
        this.emit(
          "coach",
          this.S(`受伤！${p.name} ${p.injuryStatus}下场（伤病风险 ${effectiveRisk}），${sub.name}顶上。预计缺席后续 ${gamesOut} 场`, `Injury! ${p.name} (${p.injuryStatus}) leaves (injury risk ${effectiveRisk}); ${sub.name} in. Expected to miss ${gamesOut} more game(s)`)
        );
      } else {
        this.emit(
          "coach",
          this.S(`受伤！${p.name} ${p.injuryStatus}——板凳暂无健康球员，暂停后请尽快换下（预计缺席 ${gamesOut} 场）`, `Injury! ${p.name} (${p.injuryStatus}) — no healthy bench option; sub him out at the next timeout (expected to miss ${gamesOut} game(s))`)
        );
        // Dead-ball pause so coach can react when it's the user side
        if (team === this.you() && !this._quiet) {
          this.setPaused(true, "injury");
        }
      }
      break;
    }
  }

  shout() {
    const t = this.you();
    const fiery = avg(t.onCourt.map((p) => p.personality?.fiery || 50));
    const delta = fiery > 60 ? 10 : 5;
    t.morale = clamp(t.morale + delta, 0, 100);
    t.temp.offense = (t.temp.offense || 0) + 0.04;
    t.temp.ttl = Math.max(t.temp.ttl || 0, 6);
    const egoAvg = avg(t.onCourt.map((p) => p.personality?.ego || 50));
    if (egoAvg > 75 && rnd() < 0.25) {
      t.morale = clamp(t.morale - 8, 0, 100);
      for (const p of t.onCourt) p.mood = clamp((p.mood ?? 50) - 6, 15, 95);
      this.emit("coach", this.S("大喊加压——球星不买账，士气反而下滑", "The shout backfires — the star tunes it out and morale dips"));
      return;
    }
    // Core effect: yank freelancers back onto the called tactic for a few possessions
    t.temp.tacticHold = Math.max(t.temp.tacticHold || 0, 0.78);
    let drifted = 0;
    const driftedNames = [];
    for (const p of t.onCourt) {
      p.mood = clamp((p.mood ?? 50) + 5, 15, 95);
      const fit = systemFitScore(p, t.coach, t.tactic);
      const ego = p.personality?.ego || 50;
      const adapt = p.intangibles?.systemAdapt ?? 50;
      const ballNeed = p.intangibles?.ballNeed ?? 50;
      const drift =
        Math.max(0, 64 - fit) +
        Math.max(0, ego - 60) * 0.4 +
        Math.max(0, 52 - adapt) * 0.3 +
        Math.max(0, ballNeed - 70) * 0.15;
      if (drift >= 10) {
        p.tempTacticFocus = Math.max(
          p.tempTacticFocus || 0,
          5 + Math.min(3, Math.floor(drift / 18))
        );
        drifted++;
        driftedNames.push(p.name);
      } else {
        p.tempTacticFocus = Math.max(p.tempTacticFocus || 0, 3);
      }
    }
    const tName = this.tacticName(t.tactic) || this.S("当前战术", "the current system");
    this.emit(
      "coach",
      drifted
        ? this.S(
            `大喊！${driftedNames.join("、")}脱离体系——勒令集中执行「${tName}」`,
            `Shout! ${driftedNames.join(", ")} drifting off-system — ordered to lock into "${tName}"`
          )
        : this.S(`大喊！全员集中注意力，严格执行「${tName}」`, `Shout! Everyone locks in and executes "${tName}"`)
    );
  }

  talk() {
    const t = this.you();
    t.morale = clamp(t.morale + 4, 0, 100);
    t.chem = clamp(t.chem + 3, 0, 100);
    for (const p of t.onCourt) {
      p.mood = clamp((p.mood ?? 50) + 3, 15, 95);
      if ((p.personality?.ego || 0) > 70) p.tempFocus = 3;
    }
    this.emit("coach", this.S("场边沟通：士气与化学反应小幅上升——请为每人布置进攻与防守指令", "Sideline talk: morale and chemistry tick up — now set each player an offense and defense instruction"));
  }

  /** B54: tactic display name in this game's language — nameEn in EN,
   *  falling back to the Chinese name when a tactic has no nameEn. */
  tacticName(tactic) {
    if (!tactic) return "";
    return this.lang === "en" ? tactic.nameEn || tactic.name : tactic.name;
  }

  setTactic(tacticId, sideKey) {
    const t = sideKey ? this.sideByKey(sideKey) : this.you();
    const tactic = TACTICS[tacticId] || TACTICS.balanced;
    t.tactic = tactic;
    t.fit = lineupFit(t.onCourt, t.coach, t.tactic, this.ballOpts(t));
    if (tactic.morale) t.morale = clamp(t.morale + tactic.morale, 0, 100);
    const name = this.tacticName(tactic);
    // AC4: the other coach's switch names his team, so it never reads as yours.
    this.emit("coach", t === this.you()
      ? this.S(`战术切换为「${name}」适配度 ${t.fit}`, `System switched to "${name}" — fit ${t.fit}`)
      : this.S(`${t.name}战术切换为「${name}」适配度 ${t.fit}`, `${t.name} system switched to "${name}" — fit ${t.fit}`));
    this.refreshMeters();
  }

  /** Live-adjust coaching buffs (philosophy is not locked at tip-off). */
  applyPhilosophy(philosophy = {}) {
    const t = this.you();
    const base = t.coach || {};
    const off = clamp(Number(philosophy.offense ?? base.buffs?.offense ?? 5), 0, 18);
    const def = clamp(Number(philosophy.defense ?? base.buffs?.defense ?? 5), 0, 18);
    const morale = clamp(Number(philosophy.morale ?? base.buffs?.morale ?? 5), 0, 18);
    const stamina = clamp(Number(philosophy.stamina ?? base.buffs?.stamina ?? 0), -10, 12);
    t.coach = {
      ...base,
      style: philosophy.styleName || base.style || this.S("临场调整", "Live Adjustment"),
      buffs: { offense: off, defense: def, morale, stamina },
      philosophy: { offense: off, defense: def, morale, stamina },
    };
    // Soft morale nudge toward new management style
    t.morale = clamp(t.morale + (morale - 8) * 0.35, 0, 100);
    t.fit = lineupFit(t.onCourt, t.coach, t.tactic, this.ballOpts(t));
    this.emit(
      "coach",
      this.S(`临场调整方针：抓机会${off} / 防守压迫${def} / 士气${morale} / 负荷${stamina} · 适配 ${t.fit}`, `Live philosophy: opportunism ${off} / defensive pressure ${def} / morale ${morale} / load ${stamina} · fit ${t.fit}`)
    );
    this.refreshMeters();
    return t.coach;
  }

  /** Reassign on-court (or roster) play position mid-game. Occupant swaps. */
  setPlayPos(playerId, pos, sideKey) {
    const t = sideKey ? this.sideByKey(sideKey) : this.you();
    const p = t.roster.find((x) => x.id === playerId);
    if (!p) {
      this.emit("coach", this.S("找不到该球员", "Player not found"));
      return false;
    }
    const slot = String(pos || p.pos).toUpperCase();
    const ok = ["PG", "SG", "SF", "PF", "C"].includes(slot);
    if (!ok) return false;
    const prev = p.playPos || p.pos;
    if (prev === slot) return true;
    // 场上已有人占该位 → 互换，避免两人叠位
    const onCourt = t.onCourt || [];
    const onFloor = onCourt.some((x) => x.id === p.id);
    if (onFloor) {
      const occupant = onCourt.find(
        (x) => x.id !== p.id && String(x.playPos || x.pos).toUpperCase() === slot
      );
      if (occupant) occupant.playPos = prev;
    }
    p.playPos = slot;
    p.playPosManual = true;
    const boostNotes = applyLineupPositionEffects(t.onCourt);
    t.chem = teamChemistry(t.onCourt, this.ballOpts(t));
    t.fit = lineupFit(t.onCourt, t.coach, t.tactic, this.ballOpts(t));
    const boostBit = boostNotes.find((n) => n.startsWith(p.name)) || boostNotes[0];
    this.emit(
      "coach",
      this.S(`站位调整：${p.name} ${prev} → ${slot}（适配 ${t.fit} · 化学反应 ${t.chem}${
        boostBit ? ` · ${boostBit}` : ""
      }）`, `Positioning: ${p.name} ${prev} → ${slot} (fit ${t.fit} · chemistry ${t.chem}${
        boostBit ? ` · ${boostBit}` : ""
      })`)
    );
    this.refreshMeters();
    return true;
  }

  substitute(outId, inId, sideKey) {
    const t = sideKey ? this.sideByKey(sideKey) : this.you();
    const outIdx = t.onCourt.findIndex((p) => p.id === outId);
    const inbound = t.bench.find((p) => p.id === inId);
    if (outIdx < 0 || !inbound) {
      if (t === this.you()) this.emit("coach", this.S("换人失败", "Substitution failed"));
      return false;
    }
    // Star Surge: while it lasts, the star who has taken the game over stays on the floor (the rotation autopilots all come through here). An injury
    // or a sixth foul still takes him off.
    const leaving = t.onCourt[outIdx];
    if (this.surge?.left > 0 && outId === this.surge.playerId && !(leaving.injuredGames > 0) && !fouledOut(leaving)) return false;
    // Never check an injured player back onto the floor
    if (inbound.injuredGames > 0) {
      if (t === this.you()) {
        this.emit("coach", this.S(`${inbound.name} ${inbound.injuryStatus || "伤停"}，不能上场`, `${inbound.name} (${inbound.injuryStatus || "injured"}) cannot check in`));
      }
      return false;
    }
    if (fouledOut(inbound)) {
      if (t === this.you()) {
        this.emit("coach", this.S(`${inbound.name} 已犯满 6 次，不能再上场`, `${inbound.name} has fouled out (6) and cannot return`));
      }
      return false;
    }
    const out = t.onCourt[outIdx];
    // Settle any pending bench rest for the inbound before they check in
    applyBenchRecoveryForPlayer(inbound, this);
    // 上场者继承下场者的场上位置，避免空位/叠位
    inbound.playPos = out.playPos || out.pos;
    t.onCourt[outIdx] = inbound;
    // The rotations pick a replacement by rest, not position; if he is two or more steps from the slot he just
    // inherited, re-seat the five so nobody ends up a PG at centre (js/engine/lineupSlots.js).
    if (positionGap(inbound.pos, inbound.playPos) >= 2) reseatLineup(t.onCourt);
    t.bench = t.bench.filter((p) => p.id !== inId).concat(out);
    // No instant fatigue dump on sub — rest only accrues with real bench time
    out.benchSinceElapsed = this.elapsedSec || 0;
    inbound.benchSinceElapsed = null;
    applyLineupPositionEffects(t.onCourt);
    t.chem = teamChemistry(t.onCourt, this.ballOpts(t));
    t.fit = lineupFit(t.onCourt, t.coach, t.tactic, this.ballOpts(t));
    // Focus / matchup targets that left the floor are cleared
    if (t === this.you() && this.offenseFocusId === outId) {
      this.offenseFocusId = null;
      this.emit("coach", this.S(`${out.name} 下场——已清空持球人指定，请从新阵容重选`, `${out.name} subs out — ball-handler assignment cleared; pick a new one from this lineup`));
    }
    if (t.gameplan?.offenseFocusId === outId) t.gameplan.offenseFocusId = null;
    if (this.defensePlan) {
      const assignments = { ...(this.defensePlan.assignments || {}) };
      let defenderId = this.defensePlan.defenderId || null;
      let targetId = this.defensePlan.targetId || null;
      let changed = false;
      if (t === this.you()) {
        // 我方防守人下场 → 对位交给换上的人
        for (const [tid, did] of Object.entries(assignments)) {
          if (did === outId) {
            assignments[tid] = inbound.id;
            changed = true;
          }
        }
        if (defenderId === outId) {
          defenderId = inbound.id;
          changed = true;
        }
      } else {
        // 对方进攻人下场 → 把对位表迁到新人
        if (assignments[outId]) {
          assignments[inbound.id] = assignments[outId];
          delete assignments[outId];
          changed = true;
        }
        if (targetId === outId) {
          targetId = inbound.id;
          changed = true;
        }
      }
      if (changed) {
        this.defensePlan = { ...this.defensePlan, defenderId, targetId, assignments };
      }
    }
    const tag = t === this.you() ? "" : `【${t.name}】`;
    this.emit("coach", this.S(`${tag}换人：${inbound.name} 换下 ${out.name}`, `${tag}Sub: ${inbound.name} in for ${out.name}`), { actorId: inbound.id, sub: { inId: inbound.id, outId: out.id, side: t.side } });
    this.refreshMeters();
    return true;
  }

  /**
   * Run the rest of the game synchronously (no UI ticks / feed spam).
   * Both sides auto-rotate on fatigue & minutes. Returns final snapshot.
   * Safe to call mid-game (clears pause / pending quarter break).
   */
  runFast() {
    clearTimeout(this._timer);
    this._timer = null;
    this._quiet = true;
    this.running = true;
    this.paused = false;
    this.breakReason = null;
    this._pendingQuarterStart = false;
    let guard = 0;
    while (this.running && guard++ < 8000) {
      this.step();
    }
    this._quiet = false;
    return this.snapshot(true);
  }

  decayMods() {
    for (const side of [this.home, this.away]) {
      if (side.temp.ttl > 0) {
        side.temp.ttl -= 1;
        if (side.temp.ttl <= 0) side.temp = { ttl: 0 };
      }
    }
    // Momentum naturally cools if no consecutive makes
    if (this.momentum.streak > 0 && rnd() < 0.08) {
      this.momentum.points = Math.max(0, this.momentum.points - 2);
      if (this.momentum.points <= 0) this.momentum = { side: null, points: 0, streak: 0 };
    }
  }

  refreshMeters() {
    for (const side of [this.home, this.away]) {
      // chem/fit are pure functions of the lineup, each man's playPos and
      // orders, the coach, the tactic and the designated primary — none of
      // which move between possessions (ratings/personality/intangibles are
      // static in-game; fatigue and fouls are not read). This runs every
      // possession, so reuse the last result while every input is identical
      // (B241: the recompute was ~12% of a fast-forwarded game). Any input
      // change — sub, playPos swap, orders, tactic, coach, primary — misses
      // the snapshot compare and recomputes exactly as before.
      const primaryId = this.ballOpts(side).primaryId;
      const prev = side._meterInputs;
      const court = side.onCourt;
      let same = !!prev && prev[0] === side.coach && prev[1] === side.tactic && prev[2] === primaryId
        && prev.length === 3 + court.length * 6;
      if (same) {
        for (let i = 0; i < court.length; i += 1) {
          const p = court[i];
          const o = p.orders || {};
          const at = 3 + i * 6;
          if (prev[at] !== p || prev[at + 1] !== p.playPos || prev[at + 2] !== o.usage
            || prev[at + 3] !== o.action || prev[at + 4] !== o.attack || prev[at + 5] !== o.aggression) {
            same = false;
            break;
          }
        }
      }
      if (same) continue;
      const inputs = [side.coach, side.tactic, primaryId];
      for (const p of court) {
        const o = p.orders || {};
        inputs.push(p, p.playPos, o.usage, o.action, o.attack, o.aggression);
      }
      side._meterInputs = inputs;
      side.chem = teamChemistry(court, { primaryId });
      side.fit = lineupFit(court, side.coach, side.tactic, { primaryId });
    }
  }

  finish() {
    if (this.clutchDecision) this._settleClutch(this.clutchDecision, { reason: "no_possession" });
    this.stop();
    // plus/minus already tracked live; finalize minutes rounding
    for (const side of [this.home, this.away]) {
      for (const p of side.roster) p.stats.min = Math.round(p.stats.min);
    }
    this.emit("coach", this.S("终场哨响！", "Final buzzer!"));
    this.onEnd(this.snapshot(true));
  }

  /** Pick a feed/UI string in this game's language. */
  S(zh, en) {
    return this.lang === "en" ? en : zh;
  }

  /** Focus-play label in this game's language (stored labels may predate the language or carry the zh name). */
  focusLabel(focus) {
    const def = FOCUS_PLAYS.find((f) => f.id === focus?.id);
    return def ? this.S(def.name, def.nameEn || def.name) : (focus?.label || "");
  }

  /** Translate a skill display name into this game's language. */
  nL(name) {
    return skillNameL(name, this.lang);
  }

  /**
   * Every emitted event carries a monotonic `seq` (0, 1, 2 ... for the whole game, continued across a save/reload). It is the
   * authoritative identity of an event: the feed, the scoreboard and the 3D presentation all refer to the same `seq`. A counter only:
   * it consumes no random numbers, and a quiet (fast-sim) game emits nothing, so nothing else about a game changes.
   */
  emit(type, text, meta = null) {
    if (this._quiet) return;
    const seq = this._eventSeq || 0;
    this._eventSeq = seq + 1;
    const payload = { type, text, seq, ...this.snapshot() };
    if (meta) payload.meta = meta;
    this.onEvent(payload);
  }

  /**
   * `final` (the runFast return and the onEnd payload, the two snapshots settlement reads) also carries
   * each man's per-quarter points (B183 slice 9), signature-moment count (slice 10) and go-ahead count
   * (slice 11). Mid-game snapshots
   * — every event and tick — do not:
   * they are byte-for-byte what they were, golden event hashes included.
   */
  snapshot(final = false) {
    return {
      quarter: this.quarter,
      clock: this.clock,
      score: { ...this.score },
      possession: this.possession,
      home: publicTeam(this.home, this.lang, final),
      away: publicTeam(this.away, this.lang, final),
      youSide: this.youSide,
      timeouts: { ...this.timeouts },
      defensePlan: {
        ...this.defensePlan,
        assignments: { ...(this.defensePlan?.assignments || {}) },
      },
      paused: !!this.paused,
      breakReason: this.breakReason,
      momentum: { ...this.momentum },
      focusPlay: this.focusPlay ? { ...this.focusPlay } : null,
      offenseFocusId: this.offenseFocusId,
      autoOffense: !!this.autoOffense,
      autoDefense: !!this.autoDefense,
      autoRotation: !!this.autoRotation,
      timeoutTier: this.timeoutTier || "balanced",
    };
  }
}

/** Every public GameSim method that can roll dice (directly or through the tick chain). Add new ones here. */
export const SEEDED_ENTRY_POINTS = [
  "start", "step", "nextQuarter", "runFast", "callTimeout", "shout", "talk", "substitute",
  "runManagedBreak", "setPaused", "setTactic", "setAutoOffense", "setAutoDefense", "setAutoRotation",
];
for (const name of SEEDED_ENTRY_POINTS) {
  const original = GameSim.prototype[name];
  if (typeof original !== "function") throw new Error(`SEEDED_ENTRY_POINTS: GameSim.${name} does not exist`);
  const seeded = function (...args) {
    return withRng(this.rng, () => original.apply(this, args));
  };
  seeded.seededEntry = true;
  GameSim.prototype[name] = seeded;
}

/**
 * Pure defense-scheme judgment, shared by managedDefense (auto) and the live
 * advice line (manual). Hottest opponent by pts*1.2 + hot*7 + scoring*0.18 +
 * fgPct*0.15; double when NOT protecting a lead (deficit > -6) and the threat
 * is hot (>=2) or has >=22 pts; bump for a lanky threat with scoring >=78;
 * else focus. managedDefense adds its own 40% random gate on bump; the advice
 * line shows the ungated suggestion. Numbers unchanged.
 */
export function suggestDefenseScheme(oppOnCourt, deficit, { pts: doublePts = 22, hot: doubleHot = 2 } = {}) {
  if (!oppOnCourt?.length) return { scheme: "focus", threat: null };
  const protecting = deficit <= -6;
  const threat = [...oppOnCourt].sort((a, b) => {
    const sa =
      (a.stats?.pts || 0) * 1.2 + (a.hot || 0) * 7 + (a.scoring || 50) * 0.18 + (a.fgPct || 40) * 0.15;
    const sb =
      (b.stats?.pts || 0) * 1.2 + (b.hot || 0) * 7 + (b.scoring || 50) * 0.18 + (b.fgPct || 40) * 0.15;
    return sb - sa;
  })[0];
  if (!threat) return { scheme: "focus", threat: null };
  if (!protecting && ((threat.hot || 0) >= doubleHot || (threat.stats?.pts || 0) >= doublePts))
    return { scheme: "double", threat };
  if (isLanky(threat) && (threat.scoring || 0) >= 78) return { scheme: "bump", threat };
  return { scheme: "focus", threat };
}

/**
 * Turnover calibration (scripts/measure/gamesim-calibration.mjs, 6 eras x paired fixed seeds). Measured per team-game, before -> after:
 * turnovers 18.3 -> 16.6 (real league 14.4), steals 10.1 -> 9.2 (real 7.7), unforced 6.4 -> 5.7. Each source has its OWN base, because the two paths were
 * both about 25-30% above the real league per possession; a single multiplier would have hidden which path was wrong. The scoring side effect is
 * +1.5 points per team-game (more possessions end in a shot), reported rather than hidden.
 * What this does NOT fix: bigs are handed the ball ~26% more often than real (FGA/36 14.8 vs 11.7) and guards ~13% less, so big men still turn the ball
 * over more than they should. That is who-gets-the-possession (shot distribution), not the per-touch rate calibrated here.
 */
/**
 * Pace follows the team's own real shot volume. A possession lasted rand(8,20)/pace seconds whatever the era, so every team played about the same
 * number of possessions: right for 1986 (real 89 shots), too slow or fast elsewhere. Compared with the real totals of the very teams simulated
 * (scripts/measure/gamesim-calibration.mjs). The factor is the roster's real shots per game (gp-weighted, from the cards) over 76.5, the divisor that makes
 * the engine's own shot volume land on the real one (shots do not scale 1:1 with possession time: turnovers and rebounds absorb some), kept in 0.85-1.25.
 * Rosters without real stats (custom, created) get 1. Coach tactics and the player's tempo setting still multiply on top of it.
 * Re-calibrated after the fouled-miss accounting fix (a missed shot that draws a shooting foul is no field-goal attempt): the first calibration (83.5)
 * was fitted to attempts that included about 7 phantom ones per team-game.
 */
const SHOTS_PER_GAME_AT_PACE_1 = 76.5;

/**
 * The factor above is only meaningful for ONE real team: its players' shots add up to that team's shots and their minutes to ~240. A roster built out of
 * player-seasons from different clubs and eras (the My Team league's all-era franchise clubs, a collector's all-star five) adds up every star's own
 * shot volume instead: ~310 minutes of shooting, so 30 of 31 league clubs sat on the 1.25 cap and played ~123 possessions where real teams play ~92
 * (scripts/measure/superteam-scoring.mjs). Such a roster has no real pace of its own: it plays at the neutral 1. A roster counts as a mashup when no
 * single team-season holds MASHUP_SHARE of its rows; rows without a team and season (custom players) never make it one, so nothing else changes.
 */
const MASHUP_SHARE = 0.7;
/** AC5 pacing state for one side: pregame usage snapshot, applied (ramped) multipliers, held cross-match set, cooldown clocks in possessions. */
function freshAdaptation() {
  return { usageBase: null, usageApplied: {}, crossHeld: null, crossCooldownUntil: 0, tacticCooldownUntil: 0, coverageHeld: null, coverageCooldownUntil: 0, rotationCount: 0, rotationCooldownUntil: 0, rotationHold: null };
}

/** Sanitise one side's saved AC5 state; anything malformed re-derives fresh rather than breaking the resume. */
function restoreAdaptation(raw) {
  const state = freshAdaptation();
  if (!raw || typeof raw !== "object") return state;
  const multMap = (m) => (m && typeof m === "object"
    ? Object.fromEntries(Object.entries(m).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => [k, Math.min(1.28, Math.max(0.82, v))]))
    : null);
  state.usageBase = multMap(raw.usageBase);
  state.usageApplied = multMap(raw.usageApplied) || {};
  if (Array.isArray(raw.crossHeld)) {
    state.crossHeld = raw.crossHeld
      .filter((c) => c && typeof c.attackerId === "string" && typeof c.defenderId === "string")
      .map((c) => ({ ...c }));
  }
  if (Number.isFinite(raw.crossCooldownUntil)) state.crossCooldownUntil = Math.max(0, raw.crossCooldownUntil);
  if (Number.isFinite(raw.tacticCooldownUntil)) state.tacticCooldownUntil = Math.max(0, raw.tacticCooldownUntil);
  // AC7 held coverage: only a known coverage (or none) with named threats survives a resume.
  if (raw.coverageHeld && typeof raw.coverageHeld === "object"
    && [null, "switch", "drop", "hedge", "blitz"].includes(raw.coverageHeld.coverage ?? null)
    && typeof raw.coverageHeld.handlerId === "string" && typeof raw.coverageHeld.screenerId === "string") {
    state.coverageHeld = { ...raw.coverageHeld };
  }
  if (Number.isFinite(raw.coverageCooldownUntil)) state.coverageCooldownUntil = Math.max(0, raw.coverageCooldownUntil);
  // AC8 targeted-rotation pacing: count/cooldown are plain numbers, the hold
  // only survives with named men and a finite expiry.
  if (Number.isFinite(raw.rotationCount)) state.rotationCount = Math.max(0, Math.floor(raw.rotationCount));
  if (Number.isFinite(raw.rotationCooldownUntil)) state.rotationCooldownUntil = Math.max(0, raw.rotationCooldownUntil);
  if (raw.rotationHold && typeof raw.rotationHold === "object"
    && typeof raw.rotationHold.outId === "string" && typeof raw.rotationHold.inId === "string"
    && Number.isFinite(raw.rotationHold.untilPoss)) {
    state.rotationHold = {
      outId: raw.rotationHold.outId, inId: raw.rotationHold.inId,
      threatId: typeof raw.rotationHold.threatId === "string" ? raw.rotationHold.threatId : null,
      untilPoss: Math.max(0, raw.rotationHold.untilPoss),
    };
  }
  return state;
}

function isMashupRoster(rows) {
  const keyed = rows.filter((p) => p.team && p.season);
  if (keyed.length < 5) return false;
  const counts = new Map();
  for (const p of keyed) counts.set(`${p.team}|${p.season}`, (counts.get(`${p.team}|${p.season}`) || 0) + 1);
  return Math.max(...counts.values()) / keyed.length < MASHUP_SHARE;
}
export function realPaceFactor(players) {
  const rows = (players || []).filter((p) => p?.raw?.gp > 0 && p.raw.fga >= 0 && p.raw.mpg > 0);
  if (rows.length < 5) return 1;
  if (isMashupRoster(rows)) return 1;
  const games = Math.max(...rows.map((p) => p.raw.gp));
  const perGame = rows.reduce((sum, p) => sum + p.raw.fga * p.raw.gp, 0) / games;
  return Math.min(1.25, Math.max(0.85, perGame / SHOTS_PER_GAME_AT_PACE_1));
}

/**
 * Free throws follow the shooter's own real free-throw rate. Every shooter had the same foul chance, so the simulated rate sat at 0.19 FTA per shot for
 * everyone (guards, centres, the best foul-drawers alike; correlation with the players' real rates -0.03) while the real rate is 0.33 on average and runs
 * from 0.18 to 0.45+ (centres 0.40). The card has ppg, fg%, fga, 3p%, 3pa and ft%, so FTA/FGA = (ppg - 2 FGM - 3PM) / ft% / fga. The habit is that rate over
 * the 0.33 league rate (shot-weighted, so its mean is 1), kept in 0.4-2.6; FOUL_RATE_SCALE lifts the shared base so the league rate lands on the real one.
 * Players without real stats get 1.
 */
const FOUL_RATE_SCALE = 1.64; // 1.52 before B76: role players no longer wait for wide-open looks, stars take fewer shots, so fewer free throws came per shot
const LEAGUE_FTA_PER_FGA = 0.33;
export function foulDrawHabit(p) {
  const raw = p?.raw;
  if (!(raw?.fga >= 3) || !(raw.ft > 0.3) || !(raw.gp >= 10)) return 1;
  const ftm = raw.ppg - 2 * raw.fg * raw.fga - (raw.tp || 0) * (raw.tpa || 0);
  if (!Number.isFinite(ftm) || ftm <= 0) return 1;
  return Math.min(2.6, Math.max(0.4, ftm / raw.ft / raw.fga / LEAGUE_FTA_PER_FGA));
}

const THREE_SHARE_SLOPE = 0.5;
const THREE_SHARE_SHIFT = -0.44; // -0.38 before B76: ungated role shooters took ~1.7 more threes per team-game
const THREE_SHARE_ANCHOR = 0.75; // B35 §30: weight of the player's own real 3PA share in the final-share blend (logit space)
const THREE_SKILL_BONUS_CAP = 0.03; // B35 §31: passive skill stack on threes caps here (Miller's rainmaker+splash_spot+big_heart total +0.086); 0.04 first, tightened to 0.03 when the §31 offset lift (three 0.168 -> 0.148) pushed him back up ~1.5pt — single-skill role players sit below 0.03, so only stacked shooters feel it
const ZONE_STACK_OFFSET = { three: 0.148, mid: 0.080, paint: 0.080 }; // mid/paint 0.100 before B76: more of the shots now come off non-wide-open looks, which the open term already prices; three 0.168 -> 0.148 in B35 §31: the §30 sig filter + §31 skill cap / sig-ceiling cut cost the league ~1.5pt of 3P% (34.8 -> 33.0 vs real ~36.5) and the jumbo mismatch band; stars are ceiling-pinned so the offset lift does not move them, it restores the level for the shooters below the ceiling

const STEAL_BASE = 0.023;           // 0.04 originally; 0.034 after Phase A; re-fitted per possession once pace and the fga accounting changed (7.8 per team-game, real 8.1)
const UNFORCED_TOV_BASE = 0.042;    // 0.06 originally; 0.052 after Phase A; re-fitted per possession with the pace change (turnovers 14.2 per team-game, real 14.4)
const TOV_HABIT_EXPONENT = 0.5;     // softened: a high-usage player already has the ball more, which is counted by possessions, not by this
const REAL_TOV_PER_36 = 2.2;        // the real league's average (roster.json, six eras): 2.18 turnovers per 36 minutes

/**
 * A player's own real turnover habit as a multiplier on his unforced-turnover chance: (his real turnovers per 36 / the league's)^0.5, kept in 0.75-1.35.
 * Before this the engine ignored `raw.tpg` entirely: simulated and real turnovers per 36 correlated at 0.14 (assists: 0.77), and the simulated league
 * could not follow the real one down from 17.4 per team-game in 1986 to 13.1 in 2008. Players made without real stats (custom, created) get 1.
 */
export function turnoverHabit(p) {
  const raw = p?.raw;
  if (!(raw?.mpg >= 12) || !(raw.tpg >= 0)) return 1;
  const per36 = Math.max(0.3, (raw.tpg / raw.mpg) * 36);
  return Math.min(1.35, Math.max(0.75, (per36 / REAL_TOV_PER_36) ** TOV_HABIT_EXPONENT));
}

/**
 * B183 slice 9: per-quarter points [Q1, Q2, Q3, Q4, OT] on the sim player (NOT in `stats`: the box-line
 * golden checksums hash every stats value, and a recording counter must not move them). Pure recording —
 * no RNG, no decision reads it; it exists so the highlight classifier can prove a fourth-quarter burst
 * from the box. A player from a save written before this counter existed has none: it starts empty here,
 * so its sum falls short of his points and the classifier reads the split as unknown, never as no burst.
 */
function noteQuarterPoints(p, quarter, pts) {
  if (!Array.isArray(p.qpts) || p.qpts.length !== 5) p.qpts = [0, 0, 0, 0, 0];
  const q = Number.isFinite(quarter) ? Math.min(Math.max(Math.round(quarter), 1), 5) : 1;
  p.qpts[q - 1] += pts;
}

/**
 * B183 slice 10: signature-skill firings on the sim player (NOT in `stats`, same golden-checksum reason as
 * qpts above). Pure recording — no RNG, no decision reads it. Counted at the engine's three real firing
 * points, the same three that emit a `skill` feed event: an offensive move (the random proc and a
 * player-fired active signature share that path, so both count), a signature block, and a signature steal.
 * A count that is not a non-negative integer is unknown (a save from before this counter, normalized to
 * null in fromSave) and stays unknown: firings after a resume are not tallied into a partial count that
 * would read as the whole game.
 */
function noteSignatureMoment(p) {
  if (Number.isInteger(p.sigMoments) && p.sigMoments >= 0) p.sigMoments += 1;
}

/**
 * B183 slice 11: late go-ahead baskets on the sim player (NOT in `stats`, same golden-checksum reason
 * as qpts above). Pure recording — no RNG, no decision reads it. A go-ahead basket is a made field goal
 * or free throw in Q4 or overtime that takes his team from tied-or-trailing to leading: each basket is
 * judged on its own, so in a free-throw sequence (or an and-one) only the one that crosses into the
 * lead counts, a basket that only ties does not, and extending an existing lead does not. A count that
 * is not a non-negative integer is unknown (a save from before this counter, normalized to null in
 * fromSave) and stays unknown: go-aheads after a resume are not tallied into a partial count that
 * would read as the whole game.
 */
function noteGoAhead(p, quarter, diffBefore, pts) {
  if (quarter >= 4 && diffBefore <= 0 && diffBefore + pts > 0
    && Number.isInteger(p.goAhead) && p.goAhead >= 0) p.goAhead += 1;
}

/**
 * B183 slice 12: the takeover streak on the sim player (NOT in `stats`, same golden-checksum reason
 * as qpts above) — the longest run of consecutive made field goals, the sim-native takeover moment:
 * he keeps scoring and the defence cannot stop him. The game's named takeover surfaces cannot be
 * this counter: the match-event card asks only your top-2 hot stars in a live game, and the Star
 * Surge / takeover-kind stretch is an experimental meter for the Reborn hero alone, so in most
 * settlement modes (fast sim, hosted, CPU games) those mechanisms never run and a count of them
 * would read unknown almost everywhere — the type would never fire. A made-shot streak is a real
 * event for every man on both teams in every mode. Pure recording — no RNG, no decision/probability/
 * rotation reads it. Judged on field-goal attempts, as the box line counts them: a made field goal
 * extends the run, a missed attempt (blocked included) ends it; a fouled miss is no attempt and
 * free throws neither extend nor end it. The running length (`_makeStreakNow`, saved with the live
 * game, never in a snapshot) rides beside the longest; a longest that is not a non-negative integer
 * is unknown (a save from before this counter, normalized to null in fromSave) and stays unknown.
 */
function noteMakeStreak(p, made) {
  if (!Number.isInteger(p.makeStreak) || p.makeStreak < 0) return;
  if (made) {
    p._makeStreakNow = (Number.isInteger(p._makeStreakNow) && p._makeStreakNow >= 0 ? p._makeStreakNow : 0) + 1;
    if (p._makeStreakNow > p.makeStreak) p.makeStreak = p._makeStreakNow;
  } else {
    p._makeStreakNow = 0;
  }
}

function emptyStats() {
  return {
    min: 0,
    pts: 0,
    reb: 0,
    oreb: 0,
    dreb: 0,
    ast: 0,
    stl: 0,
    blk: 0,
    tov: 0,
    pf: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
    pm: 0,
  };
}

/**
 * Soft auto-orders from carry-over form (won't override coach manual picks).
 * Hot scorers ask for the rock; good passers look for them.
 */
function applyFormAutoOrders(p) {
  if (!p?.orders) return;
  const conf = formConfidence(p);
  const tac = formTactical(p);
  const scoreForm = p.scoreForm ?? 50;
  const passForm = p.passForm ?? 50;
  const o = p.orders;
  if (o.usage === "auto") {
    if (scoreForm >= 68 && conf >= 62 && (p.scoring || 50) >= 72) o.usage = "score";
    else if (passForm >= 68 && (p.pass || 50) >= 70) o.usage = "organize";
    else if (tac >= 70 && (p.scoring || 50) >= 78) o.usage = "score";
  }
  if (o.hunt === "auto" && conf >= 68) o.hunt = "hunt";
  if (o.action === "auto") {
    if (o.usage === "organize" || passForm >= 65) o.action = "drive_kick";
    else if (scoreForm >= 70 && conf >= 65) o.action = p.offenseStyle === "post" ? "post" : "iso";
  }
}

function wrapTeam(team, side) {
  ensureRoles(team.players || []);
  const roster = team.players.map((p) => {
    const conf = formConfidence(p);
    const tac = formTactical(p);
    const baseMood = clamp(
      48 + (p.personality?.calm || 50) * 0.15 + (p.personality?.fiery || 50) * 0.08,
      35,
      70
    );
    // Carry last-game confidence into tip-off feel / role gravity
    let role = p.roleExpectation || inferPlayerRole(p);
    if (p._formRoleBoost === "alpha") role = "alpha";
    else if (p._formRoleBoost === "starter" && role !== "alpha") role = "starter";
    const baseMin = p.targetMinutes ?? undefined;
    const cardName = p.cardName || p.name;
    return {
      // A rating-only card (a generated rookie saved before B123) has no shooting percentages and would
      // miss every shot; completing the per-game copy heals old saves without touching the saved card.
      ...completeProspectCard(structuredClone(p)),
      cardName,
      name: cardName,
      roleExpectation: role,
      targetMinutes: baseMin,
      orders: p.orders ? { ...p.orders } : undefined,
      skills: Array.isArray(p.skills) ? [...p.skills] : [],
      shotTend: p.shotTend,
      threeTend: p.threeTend,
      midTend: p.midTend,
      paintTend: p.paintTend,
      offenseStyle: p.offenseStyle,
      confidence: conf,
      tacticalStatus: tac,
      scoreForm: p.scoreForm ?? 50,
      passForm: p.passForm ?? 50,
      lastGame: p.lastGame || null,
      fatigue: clamp(Number(p.startFatigue) || 0, 0, 60), // legs carried in from the schedule (engine/workload.js); 0 everywhere that has no calendar
      benchSinceElapsed: null, // game elapsedSec when sat; rest accrues with clock
      tempFocus: 0,
      tempTacticFocus: 0, // shout: possessions left of "execute our tactic"
      hot: conf >= 74 ? 1 : conf <= 34 ? -1 : 0, // -3..+3 手感 streak
      mood: clamp(baseMood + (conf - 50) * 0.28, 30, 88),
      stats: emptyStats(),
      qpts: [0, 0, 0, 0, 0], // B183 slice 9: per-quarter points, recording only (see noteQuarterPoints)
      sigMoments: 0, // B183 slice 10: signature-skill firings, recording only (see noteSignatureMoment)
      goAhead: 0, // B183 slice 11: Q4/OT go-ahead baskets, recording only (see noteGoAhead)
      makeStreak: 0, // B183 slice 12: longest consecutive made FGs, recording only (see noteMakeStreak)
      _makeStreakNow: 0, // B183 slice 12: the running streak; saved with the live game, never in a snapshot
      gradeScore: 78,
      grade: "C+",
      gradeLast: null,
    };
  });
  ensureUniqueRosterIds(roster);
  ensureRoles(roster);
  ensurePlayerOrders(roster);
  // 技能带来的能力加成（半兽人等）：只作用于本场比赛副本
  for (const p of roster) applySkillAttributeBoosts(p);
  // Auto-mode: hot scorers lean score; feeders lean organize / kick
  for (const p of roster) {
    applyFormAutoOrders(p);
  }
  const active = roster.filter((p) => !(p.injuredGames > 0));
  const injured = roster.filter((p) => p.injuredGames > 0);
  let onCourt;
  let bench;
  const starterIds = team.starterIds || [];
  if (starterIds.length >= 5) {
    const pick = starterIds
      .map((id) => active.find((p) => p.id === id))
      .filter(Boolean)
      .slice(0, 5);
    // Fill remaining slots from healthy pool
    if (pick.length < 5) {
      const have = new Set(pick.map((p) => p.id));
      const fillers = [...active]
        .filter((p) => !have.has(p.id))
        .sort((a, b) => overall(b) - overall(a));
      while (pick.length < 5 && fillers.length) pick.push(fillers.shift());
    }
    if (pick.length >= 5) {
      onCourt = pick.slice(0, 5);
      const onIds = new Set(onCourt.map((p) => p.id));
      bench = active.filter((p) => !onIds.has(p.id)).concat(injured);
    }
  }
  if (!onCourt) {
    const sorted = [...active].sort((a, b) => overall(b) - overall(a));
    onCourt = sorted.slice(0, 5);
    bench = sorted.slice(5).concat(injured);
  }
  // 巨星队超额订分钟 → 按首发/OVR 排出真实轮换（只改本场副本）
  fitMinuteBudget(roster, { starterIds: onCourt.map((p) => p.id), rank: overall });
  // Coach personality: the coach's profile reshapes the minute targets of this game's copies (a Reborn hero's own target is his contract, not a mood).
  const profile = coachStyleFor(team.coach);
  shapeMinutes(roster, profile, { starterIds: onCourt.map((p) => p.id), rank: overall, protectedPlayer: (p) => !!p.rebornClone });
  const coach = composeStaff(team.coach, team.assistant);
  if (coach && Number(team.staffBonus?.shot)) coach.staffShot = Number(team.staffBonus.shot);
  const tactics = coach ? coachTactics(coach) : [TACTICS.balanced];
  const tactic = tactics[0];
  return {
    side,
    name: team.name,
    roster,
    onCourt,
    bench,
    coach,
    profile,
    tactic,
    lineupPacks: team.lineupPacks || null,
    // A copy, not the caller's object: live overrides (setTempo, setOffenseFocus, autopilot) belong to this match.
    // Gold passes career.team itself, so sharing the reference leaked them into the save as the next Team Default.
    gameplan: team.gameplan ? structuredClone(team.gameplan) : null,
    chem: teamChemistry(onCourt, { primaryId: team.gameplan?.offenseFocusId || null }),
    fit: lineupFit(onCourt, coach, tactic, { primaryId: team.gameplan?.offenseFocusId || null }),
    morale: clamp(55 + (coach?.buffs?.morale || 0), 20, 90),
    temp: { ttl: 0 },
  };
}

function publicTeam(t, lang = "zh", final = false) {
  const s = (p) => slim(p, lang, final);
  return {
    name: t.name,
    side: t.side,
    chem: t.chem,
    fit: t.fit,
    morale: t.morale,
    temp: t.temp ? { ...t.temp } : { ttl: 0 },
    tactic: t.tactic,
    coach: t.coach,
    onCourt: t.onCourt.map(s),
    bench: t.bench.map(s),
    roster: t.roster.map(s),
  };
}

/** 同队重复卡（同 id）拆成唯一实例，否则换人/统计会串号 */
function ensureUniqueRosterIds(roster) {
  const seen = new Set();
  for (const p of roster || []) {
    if (!p?.id) continue;
    if (!seen.has(p.id)) {
      seen.add(p.id);
      continue;
    }
    let n = 2;
    let nid;
    do {
      nid = `${p.id}#${n++}`;
    } while (seen.has(nid));
    p.instanceDup = true;
    p.id = nid;
    seen.add(nid);
  }
}

export function shortTeamTag(teamName, side, otherName, lang = "zh") {
  const short = (n) => {
    const s = String(n || "").trim();
    if (!s) return lang === "en" ? (side === "home" ? "H" : "A") : side === "home" ? "主" : "客";
    if (/[\u4e00-\u9fff]/.test(s)) {
      // Shorten to the last two CHINESE characters, not the last two raw ones: the
      // user team's display name ends in " ***" (league.js defaultDisplayName), so a
      // raw slice(-2) produced "**" and the broadcast showed "**·某某".
      const cjk = s.replace(/[^\u4e00-\u9fff]/g, "");
      return cjk.length <= 2 ? cjk : cjk.slice(-2);
    }
    return s.length <= 4 ? s : s.slice(0, 3);
  };
  const a = short(teamName);
  const b = short(otherName);
  if (a === b) return lang === "en" ? (side === "home" ? "H" : "A") : side === "home" ? "主" : "客";
  return a;
}

function seasonShort(p) {
  const s = p?.season;
  if (s == null || s === "") return "";
  const y = String(s);
  return y.length >= 2 ? `'${y.slice(-2)}` : y;
}

/**
 * 战报用显示名：两边同名 →「湖人·詹姆斯」；同队两张同名卡 →「詹姆斯('95)」或「詹姆斯#2」。
 * 只改本场 sim 副本的 name，名单卡面原名在 cardName。
 */
function assignFeedDisplayNames(home, away, lang = "zh") {
  if (!home?.roster || !away?.roster) return;
  const entries = [
    ...home.roster.map((p) => ({ p, side: "home", team: home.name })),
    ...away.roster.map((p) => ({ p, side: "away", team: away.name })),
  ];
  for (const e of entries) {
    if (!e.p.cardName) e.p.cardName = e.p.name;
    e.p.name = e.p.cardName;
    e.base = String(e.p.cardName || "?").trim() || "?";
  }

  const groups = new Map();
  for (const e of entries) {
    if (!groups.has(e.base)) groups.set(e.base, []);
    groups.get(e.base).push(e);
  }

  for (const [, group] of groups) {
    if (group.length <= 1) continue;
    const onHome = group.some((g) => g.side === "home");
    const onAway = group.some((g) => g.side === "away");
    const crossTeam = onHome && onAway;

    for (const side of ["home", "away"]) {
      const sideGroup = group.filter((g) => g.side === side);
      if (!sideGroup.length) continue;
      const multi = sideGroup.length > 1;
      const seasons = sideGroup.map((g) => String(g.p.season ?? ""));
      const seasonOk =
        multi &&
        seasons.every((s) => s) &&
        new Set(seasons).size === sideGroup.length;

      sideGroup.forEach((e, i) => {
        let core = e.base;
        if (multi) {
          if (seasonOk) core = `${e.base}(${seasonShort(e.p)})`;
          else core = `${e.base}#${i + 1}`;
        }
        if (crossTeam) {
          const tag = shortTeamTag(
            e.team,
            e.side,
            e.side === "home" ? away.name : home.name,
            lang
          );
          e.p.name = `${tag}·${core}`;
        } else {
          e.p.name = core;
        }
      });
    }
  }
}

function slim(p, slimLang = "zh", final = false) {
  const s = p.stats || emptyStats();
  const fgPct = s.fga ? Math.round((s.fgm / s.fga) * 100) : null;
  ensureGrade(p);
  return {
    id: p.id,
    name: p.name,
    cardName: p.cardName || p.name,
    season: p.season,
    pos: p.pos,
    playPos: p.playPos || p.pos,
    team: p.team,
    franchiseId: p.franchiseId || null,
    photo: p.photo,
    nbaId: p.nbaId,
    scoring: p.scoring,
    defense: p.defense,
    pass: p.pass,
    rebound: p.rebound,
    steal: p.steal,
    block: p.block,
    speed: p.speed,
    strength: p.strength,
    roleExpectation: p.roleExpectation || null,
    targetMinutes: p.targetMinutes ?? null,
    orders: p.orders ? { ...p.orders } : null,
    skills: Array.isArray(p.skills) ? [...p.skills] : [],
    intangibles: p.intangibles,
    fatigue: Math.round(p.fatigue),
    fatigueNote: fatigueTierNote(p, slimLang),
    stamina: p.stamina ?? null,
    ironLungs: hasEliteStaminaSkill(p) || fatigueResist(p) >= 92,
    hot: p.hot || 0,
    mood: Math.round(p.mood ?? 50),
    hotLabel: hotLabel(p.hot || 0, slimLang),
    moodLabel: moodLabel(p.mood ?? 50, slimLang),
    confidence: Math.round(formConfidence(p)),
    confidenceLabel: confidenceLabel(p.confidence, slimLang),
    tacticalStatus: Math.round(formTactical(p)),
    tacticalLabel: tacticalLabel(p.tacticalStatus),
    lastGame: p.lastGame || null,
    grade: p.grade || gradeLetter(p.gradeScore),
    gradeScore: Math.round(p.gradeScore ?? 78),
    gradeTone: gradeTone(p.grade || gradeLetter(p.gradeScore)),
    gradeLast: p.gradeLast || null,
    fgPct,
    stats: { ...s, min: Math.round(s.min) },
    // B183 slices 9-12: the quarter split and the signature / go-ahead / takeover-streak counts ride
    // only the final snapshot settlement reads (see snapshot()); an unknown count rides as null.
    ...(final ? { qpts: Array.isArray(p.qpts) ? [...p.qpts] : null, sigMoments: Number.isInteger(p.sigMoments) && p.sigMoments >= 0 ? p.sigMoments : null, goAhead: Number.isInteger(p.goAhead) && p.goAhead >= 0 ? p.goAhead : null, makeStreak: Number.isInteger(p.makeStreak) && p.makeStreak >= 0 ? p.makeStreak : null } : {}),
    overall: overall(p),
    injuredGames: p.injuredGames || 0,
    injuryStatus: p.injuryStatus || null,
    valueArchetype: p.valueArchetype || null,
  };
}

const HOT_LABELS_EN = { frozen: "Frozen", ice: "Ice Cold", cold: "Cold", even: "Steady", warm: "Warming Up", hot: "On Fire", nuclear: "Nuclear" };
function hotLabel(hot, lang = "zh") {
  if (lang === "en") {
    if (hot <= -3) return HOT_LABELS_EN.frozen;
    if (hot === -2) return HOT_LABELS_EN.ice;
    if (hot === -1) return HOT_LABELS_EN.cold;
    if (hot === 0) return HOT_LABELS_EN.even;
    if (hot === 1) return HOT_LABELS_EN.warm;
    if (hot === 2) return HOT_LABELS_EN.hot;
    return HOT_LABELS_EN.nuclear;
  }
  if (hot <= -3) return "冰冻";
  if (hot === -2) return "手感冰";
  if (hot === -1) return "偏冷";
  if (hot === 0) return "平稳";
  if (hot === 1) return "渐热";
  if (hot === 2) return "火热";
  return "爆表";
}

function moodLabel(mood, lang = "zh") {
  if (lang === "en") {
    if (mood < 35) return "Down";
    if (mood < 48) return "Flat";
    if (mood < 58) return "Calm";
    if (mood < 72) return "Fired Up";
    return "Sky High";
  }
  if (mood < 35) return "低落";
  if (mood < 48) return "沉闷";
  if (mood < 58) return "平静";
  if (mood < 72) return "兴奋";
  return "高昂";
}

function registerShotFeel(baller, made) {
  const swing = skillHotSwingMult(baller); // 神经刀：每次命中/未中都跃得更大，教人更快触到极热/极冷
  if (made) {
    baller.hot = clamp((baller.hot || 0) + swing, -3, 3);
    baller.mood = clamp((baller.mood ?? 50) + 4 + Math.max(0, baller.hot), 15, 95);
  } else {
    baller.hot = clamp((baller.hot || 0) - swing, -3, 3);
    baller.mood = clamp((baller.mood ?? 50) - 3 - (baller.hot < 0 ? 1 : 0), 15, 95);
  }
}

/** 战报/招牌是否算灌篮（暴扣、砸筐等） */
function isDunkFinish(label, baller = null) {
  const text = `${label || ""} ${baller?._sigLabel || ""}`;
  if (/暴扣|灌篮|砸筐|劈扣|钉板|起飞|泰山压顶|暴力灌篮|空接暴扣|隔扣|dunk|slam/i.test(text)) return true;
  // 招牌灌篮技触发时 label 常为技能名
  const sk = baller?.skills || [];
  if (
    baller?._sigMakeBoost &&
    (sk.includes("poster_slam") || sk.includes("mountain_slam") || sk.includes("lob_finisher"))
  ) {
    return true;
  }
  return false;
}

/**
 * 灌篮 / 盖帽：点燃全队士气与信心（场上为主，板凳也吃一点）。
 * @param {"dunk"|"block"} kind
 */
function sparkTeamFromHighlight(team, kind, hero, emitFn = null, lang = "zh") {
  if (!team) return;
  const dunk = kind === "dunk";
  const moraleBump = dunk ? 3.8 : 3.4;
  const moodOn = dunk ? 4.2 : 3.8;
  const moodBench = dunk ? 1.8 : 1.6;
  const confOn = dunk ? 2.8 : 2.5;
  const confBench = dunk ? 1.2 : 1.1;
  team.morale = clamp((team.morale || 50) + moraleBump, 0, 100);
  for (const p of team.onCourt || []) {
    const heroMul = hero && p.id === hero.id ? 1.55 : 1;
    p.mood = clamp((p.mood ?? 50) + moodOn * heroMul, 15, 95);
    p.confidence = clamp((Number(p.confidence) || 50) + confOn * heroMul, 25, 95);
    if (hero && p.id === hero.id) {
      p.hot = clamp((p.hot || 0) + 1, -3, 3);
    } else if (rnd() < 0.35) {
      p.hot = clamp((p.hot || 0) + 1, -3, 3);
    }
  }
  for (const p of team.bench || []) {
    p.mood = clamp((p.mood ?? 50) + moodBench, 15, 95);
    p.confidence = clamp((Number(p.confidence) || 50) + confBench, 25, 95);
  }
  if (typeof emitFn === "function" && hero) {
    emitFn(
      "coach",
      dunk
        ? lang === "en"
          ? `${hero.name}'s dunk ignites the whole team — morale and confidence surge!`
          : `${hero.name} 灌篮点燃全队——士气与信心一起上扬！`
        : lang === "en"
          ? `${hero.name}'s block fires up the whole team — defensive morale and confidence soar!`
          : `${hero.name} 盖帽振奋全队——防线士气与信心大涨！`
    );
  }
}

/** 壮硕下盘 vs 瘦高外线/锋线 */
function isSturdy(p) {
  return (p.strength || 50) >= 70 && (p.speed || 50) <= 78;
}
function isLanky(p) {
  return (p.strength || 50) <= 58 && ((p.block || 40) >= 55 || (p.speed || 50) >= 72 || ["SF", "PF", "C"].includes(p.playPos || p.pos));
}

/** Six personal fouls ends the night. Technicals already count, because they increment pf. */
function fouledOut(p) {
  return (p?.stats?.pf || 0) >= 6;
}

/** A saved game is JSON, so the floor and the bench are copies of the roster. Point them back at the roster player. */
function relinkCourtToRoster(team) {
  const byId = new Map((team?.roster || []).filter((p) => p?.id).map((p) => [p.id, p]));
  const link = (p) => (p?.id && byId.get(p.id)) || p;
  if (team?.onCourt) team.onCourt = team.onCourt.map(link);
  if (team?.bench) team.bench = team.bench.map(link);
}

/** Healthy and still allowed to check in. */
function availableBody(p) {
  return !!p && !(p.injuredGames > 0) && !fouledOut(p) && !p._foulSat;   // _foulSat: a coach sat him for foul trouble, for the rest of the quarter
}

function addMinutes(off, def, used) {
  const mins = used / 60;
  for (const p of off.onCourt || []) {
    p.stats.min += mins;
    p.stats.pm += 0; // updated on scores
  }
  for (const p of def.onCourt || []) p.stats.min += mins;
}

function applyPlusMinus(scoringSide, other, pts) {
  for (const p of scoringSide.onCourt) p.stats.pm += pts;
  for (const p of other.onCourt) p.stats.pm -= pts;
}

/** 场上三分最有把握的人：手感 + 出手信心 + 关键 + 热区 */
function bestThreeShooter(onCourt) {
  const list = onCourt || [];
  if (!list.length) return null;
  let best = null;
  let bestScore = -1;
  for (const p of list) {
    const three = p.three || 40;
    const tend = p.threeTend ?? clamp(Math.round(three * 0.55), 1, 80);
    if (three < 48 && tend < 28) continue; // 砖匠不进候选
    const clutch = p.clutch || p.intangibles?.clutch || 50;
    const hot = p.hot || 0;
    const conf = typeof formConfidence === "function" ? formConfidence(p) : 50;
    const score =
      three * 1.35 +
      tend * 0.55 +
      clutch * 0.4 +
      hot * 10 +
      conf * 0.28 +
      (p.offenseStyle === "stretch" || p.offenseStyle === "spot" ? 8 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  // 无人够格时退回场上 three 最高
  if (!best) {
    return [...list].sort((a, b) => (b.three || 0) - (a.three || 0))[0] || null;
  }
  return best;
}

/**
 * 终场局势：落后分差 / 是否抢攻 / 是否需要三分 / 是否该战术犯规。
 * side = 评估方（进攻或防守均可）。
 */
function lateGameInfo(sim, side) {
  const other = side.side === "home" ? sim.away : sim.home;
  const deficit = (sim.score[other.side] || 0) - (sim.score[side.side] || 0);
  const q = sim.quarter || 1;
  const clock = sim.clock || 0;
  // End of game only: Q3's last 90 s used to count, so teams chased, hunted threes and fouled on purpose before the third-quarter buzzer.
  const late = q >= 4;
  // 分差不大：末节/加时落后 1–9，时间越紧窗口越大
  const chasing =
    late &&
    deficit >= 1 &&
    deficit <= 9 &&
    (clock <= 150 || (deficit <= 6 && clock <= 200) || (deficit <= 3 && clock <= 240));
  // 需要三分翻盘 / 扳平：落后 3；或 4–6 且时间极紧；或最后一投要三分
  const needThree =
    chasing &&
    ((deficit === 3 && clock <= 90) ||
      (deficit >= 4 && deficit <= 6 && clock <= 48) ||
      (deficit >= 1 && deficit <= 2 && clock <= 18) ||
      (deficit >= 1 && deficit <= 3 && clock <= 12));
  // 战术犯规：本方落后、对方持球，有机会犯规后抢攻三分翻盘
  const wantIntentionalFoul =
    late &&
    deficit >= 1 &&
    deficit <= 6 &&
    clock <= 36 &&
    clock > 2 &&
    (deficit <= 3 || clock <= 24);
  return { deficit, clock, late, chasing, needThree, wantIntentionalFoul };
}

/**
 * Pace three-tier (§4.3): a pure-UI suggestion read — it never changes tactics.
 * In the chase zone (lateGameInfo window + B4 zone) with tempo != push and a lineup
 * fit to run (runningFit >= 0.4), tell the coach pushing buys more possessions.
 * Returns null otherwise (tempo already push, too tired to run, not chasing, quiet sim).
 * Numbers are computed from the live lineup (scaleTempoCosts), not hardcoded.
 */
export function paceChaseHint(sim) {
  if (!sim || sim._quiet) return null;
  const you = sim.you?.();
  if (!you) return null;
  const tempoId = you.gameplan?.tempo || "normal";
  if (tempoId === "push") return null;
  const fit = runningFit(you.onCourt);
  if (fit < 0.4) return null;
  const info = lateGameInfo(sim, you);
  const b4Zone = (sim.quarter || 1) >= 3 && info.deficit >= 10;
  if (!info.chasing && !b4Zone) return null;
  const clock = info.clock;
  // Avg seconds per possession (§4.1): push ~10, normal ~14, grind ~20.
  const perPoss = tempoId === "grind" ? 20 : 14;
  const extra = Math.max(0, Math.round(clock / 10 - clock / perPoss));
  const scaled = scaleTempoCosts(getTempoDef("push"), fit);
  const makeCost = Math.abs((scaled?.makeBonus ?? -0.024) * 100);
  const tovCost = Math.round(((scaled?.tovMult ?? 1.22) - 1) * 100);
  return { deficit: info.deficit, clock, extra, makeCost, tovCost };
}

// B4 — a team that trails big in the second half changes its approach (the final minutes are the late-game script's).
const COMEBACK_MIN_DEFICIT = 10; // no change below this
const COMEBACK_FULL_DEFICIT = 22; // full effect at/after this
const COMEBACK_PACE = 0.12; // max pace gain, and only for a lineup that can run
const COMEBACK_THREE = 0.3; // max extra weight on threes (shooters only)
const COMEBACK_THREE_MIN_SKILL = 55;
const COMEBACK_HUNT = 0.2; // max extra willingness to attack

/**
 * Second half, down 10+: pace up, more threes, more hunting -- graded by the deficit, from the score alone (no dice).
 * Pace is a trade-off, not a free lunch: it only helps a lineup that is fast and fresh (a tired or slow one gains
 * nothing). Applies to the CPU side and to a quick-simmed side; a coach playing live keeps their own tactics.
 */
function updateComeback(sim, off, def) {
  const t = off.temp || (off.temp = {});
  const managed = off !== sim.you() || sim._quiet;
  const deficit = (sim.score[def.side] || 0) - (sim.score[off.side] || 0);
  const level = managed && !t.lateChase && sim.quarter >= 3
    ? clamp((deficit - COMEBACK_MIN_DEFICIT) / (COMEBACK_FULL_DEFICIT - COMEBACK_MIN_DEFICIT), 0, 1)
    : 0;
  if (level <= 0) {
    delete t.comeback;
    sim._comebackSaid = sim._comebackSaid || {};
    sim._comebackSaid[off.side] = false;
    return;
  }
  const runs = runningFit(off.onCourt);
  t.comeback = { level, paceMult: 1 + COMEBACK_PACE * level * runs };
  sim._comebackSaid = sim._comebackSaid || {};
  if (!sim._comebackSaid[off.side] && off !== sim.you()) {
    sim._comebackSaid[off.side] = true;
    sim.emit("coach", sim.S(`${off.name} 落后 ${deficit} 分，开始抢三分、加快节奏`, `${off.name} trail by ${deficit} and start pushing: more threes, faster pace`));
  }
}

/**
 * 落后方终场脚本：进攻抢攻 + 指定射手；防守侧战术犯规。
 * @returns {boolean} true = 本回合已被战术犯规吃掉，勿继续 resolvePossession
 */
function applyLateGameScripts(sim, off, def) {
  if (!off.temp) off.temp = {};
  if (!def.temp) def.temp = {};

  const offInfo = lateGameInfo(sim, off);
  if (offInfo.chasing) {
    const shooter = bestThreeShooter(off.onCourt);
    const needThree = !!offInfo.needThree;
    off.temp.lateChase = {
      needThree,
      // a critical call that named the lead keeps him as the lead: the script then names nobody (pace and clock stay)
      shooterId: off === sim.you() && sim.callLeadId ? null : shooter?.id || null,
      paceBoost: true,
      paceMult: chasePaceMult(offInfo.deficit, sim.clock || 0, runningFit(off.onCourt)),
      deficit: offInfo.deficit,
    };
    // 同步到你方 UI：焦点战术 + 持球人（玩家在关键时刻点名的主导球员优先，脚本不改写）
    if (off === sim.you() && shooter && !sim.callLeadId) {
      if (needThree) {
        sim.focusPlay = { id: "pace_three", label: sim.S("终场抢攻三分", "Late-Game Three Hunt"), ttl: 10 };
      }
      sim.offenseFocusId = shooter.id;
      if (!off.gameplan) off.gameplan = {};
      off.gameplan.offenseFocusId = shooter.id;
    }
    const key = `${off.side}:${Math.floor((sim.clock || 0) / 20)}:${needThree ? "3" : "c"}`;
    if (sim._lateChaseAnnounce !== key) {
      sim._lateChaseAnnounce = key;
      if (needThree && shooter) {
        sim.emit(
          "coach",
          sim.S(`落后 ${offInfo.deficit} 分 · 终场抢攻三分：球给 ${shooter.name}`, `Down ${offInfo.deficit} · late three hunt: ball to ${shooter.name}`)
        );
      } else if (shooter) {
        sim.emit("coach", sim.S(`落后 ${offInfo.deficit} 分 · 终场抢攻提速`, `Down ${offInfo.deficit} · late push, pace up`));
      } else {
        sim.emit("coach", sim.S(`落后 ${offInfo.deficit} 分 · 终场抢攻`, `Down ${offInfo.deficit} · late push`));
      }
    }
  } else if (off.temp.lateChase) {
    off.temp.lateChase = null;
  }

  // 防守方落后 → 对持球领先方战术犯规
  const defInfo = lateGameInfo(sim, def);
  if (defInfo.wantIntentionalFoul) {
    return tryIntentionalFoul(sim, off, def, defInfo);
  }
  return false;
}

/** 故意犯规停表：罚完球权归落后方，立刻进入抢攻三分窗口 */
function tryIntentionalFoul(sim, off, def, info) {
  const chance = info.clock <= 12 ? 0.92 : info.clock <= 24 ? 0.78 : 0.58;
  if (rnd() > chance) return false;

  const victim =
    pickBallHandler(off, null, off === sim.you() ? sim.offenseFocusId : null) ||
    off.onCourt[0];
  if (!victim) return false;
  const fouler = pickDefender(def, victim, null) || def.onCourt[0];
  if (!fouler) return false;

  fouler.stats.pf += 1;
  gradeFoul(fouler);
  const used = rand(1, 3);
  sim.clock = Math.max(0, sim.clock - used);
  sim.elapsedSec = (sim.elapsedSec || 0) + used;
  addMinutes(off, def, used);

  sim.emit(
    "coach",
    sim.S(`战术犯规！${fouler.name} 故意犯规 ${victim.name}（落后 ${info.deficit} 分抢时间）`, `Intentional foul! ${fouler.name} fouls ${victim.name} (down ${info.deficit}, buying time)`)
  );
  // 布置下一回合：落后方拿到球权后强制三分抢攻
  const shooter = bestThreeShooter(def.onCourt);
  if (!def.temp) def.temp = {};
  def.temp.lateChase = {
    needThree: true,
    shooterId: shooter?.id || null,
    paceBoost: true,
    deficit: info.deficit,
  };
  if (def === sim.you() && shooter) {
    sim.focusPlay = { id: "pace_three", label: sim.S("犯规后抢攻三分", "Post-Foul Three Hunt"), ttl: 10 };
    sim.offenseFocusId = shooter.id;
    if (!def.gameplan) def.gameplan = {};
    def.gameplan.offenseFocusId = shooter.id;
  }
  if (shooter) {
    sim.emit("coach", sim.S(`犯规后三分布置：球给 ${shooter.name}`, `Post-foul three plan: ball to ${shooter.name}`));
  }

  shootFts(victim, off, sim, 2);
  return true;
}

function shootFts(baller, off, sim, n, { dead = false } = {}) {
  const def = off.side === "home" ? sim.away : sim.home;
  for (let i = 0; i < n; i++) {
    baller.stats.fta += 1;
    if (rnd() < baller.ft) {
      baller.stats.ftm += 1;
      baller.stats.pts += 1;
      noteQuarterPoints(baller, sim.quarter, 1);
      noteGoAhead(baller, sim.quarter, sim.score[off.side] - sim.score[def.side], 1); // B183 slice 11: recording only
      sim.score[off.side] += 1;
      applyPlusMinus(off, def, 1);
      gradeFtMake(baller);
      sim.emit("score", sim.S(`${baller.name} 罚球命中 ${sim.score.home}-${sim.score.away}`, `${baller.name} hits the free throw ${sim.score.home}-${sim.score.away}`), { actorId: baller.id, ft: { shooterId: baller.id, made: true, pts: 1 } });
    } else {
      gradeFtMiss(baller);
      sim.emit("miss", sim.S(`${baller.name} 罚球不中`, `${baller.name} misses the free throw`), { actorId: baller.id, ft: { shooterId: baller.id, made: false, pts: 1 } });
      if (i === n - 1) {
        if (dead) {
          sim.possession = off.side;
          return;
        }
        resolveRebound(off, def, sim, false);
        return;
      }
    }
  }
  sim.possession = dead ? off.side : flip(off.side);
}

/**
 * Hothead / low-composure technical. Returns true if possession was consumed.
 * The other team shoots one. The ball is dead (no rebound), and that team keeps it.
 */
function maybeTechnicalFoul(sim, off, def, baller, defender) {
  const candidates = [];
  for (const p of [...(off.onCourt || []), ...(def.onCourt || [])]) {
    const c = skillTechChance(p);
    if (c > 0) candidates.push({ p, c, side: off.onCourt.includes(p) ? off : def });
  }
  if (!candidates.length) return false;
  // Weight toward engaged players (baller / defender) and hotheads
  for (const row of candidates) {
    let chance = row.c * 0.55;
    if (row.p === baller || row.p === defender) chance *= 1.6;
    if (rnd() >= chance) continue;
    const offender = row.p;
    const offenderSide = row.side;
    const victimSide = offenderSide === off ? def : off;
    offender.stats.pf += 1;
    gradeFoul(offender);
    const shooter =
      [...victimSide.onCourt].sort((a, b) => (b.ft || 0.7) - (a.ft || 0.7))[0] || victimSide.onCourt[0];
    // B52: the shooter is picked (deterministic FT% sort, no dice) before the
    // emit, so the foul meta can ride on this broadcast like every other
    // foul (charge / defensive / shooting / and_one). victimId is the FT
    // shooter; null only when the victim side has nobody on court.
    sim.emit(
      "coach",
      sim.S(`${offender.name} 情绪失控吃到技术犯规！${
        (offender.skills || []).includes("hothead") ? "（火爆脾气）" : ""
      }`, `${offender.name} loses it — technical foul!${
        (offender.skills || []).includes("hothead") ? " (Hot Temper)" : ""
      }`),
      { foul: { foulerId: offender.id, victimId: shooter ? shooter.id : null, kind: "technical" } }
    );
    if (shooter) shootFts(shooter, victimSide, sim, 1, { dead: true });
    else sim.possession = victimSide.side;
    return true;
  }
  return false;
}

/** Who cleans the glass — size matters, but not 25-rpg monopolies. */
export function reboundContestWeight(p, { offensive = false } = {}) {
  // R84: offensive and defensive boards are genuinely different skills (crashing for a
  // second chance vs. boxing out/securing a clean miss) -- use the split attribute when
  // it's there, fall back to the shared `rebound` rating for old save snapshots.
  const specialized = offensive ? p.offReb : p.defReb;
  const rating = Math.max(12, (specialized != null ? specialized : p.rebound) || 40);
  // The rebound rating already says who is a rebounder (bigs about 80, guards about 35), so it must not be counted again by position. It was: exponent
  // 1.75 plus position multipliers (C 1.38 ... PG 0.55) made a rating-35 point guard about 1/12 of a rating-80 centre, against about 1/2 in real per-36 numbers
  // (scripts/measure/reb-ast-pairing.mjs, paired fixed seeds): guards got 0.38x their real rebounds per 36 and centres 1.65x. Exponent 0.9 and no position
  // multiplier: guards 0.88x, wings 1.13x, bigs 1.25x of real, against a 1.11x baseline for everyone (about 7% of real rebounds are team rebounds and are in
  // nobody's line, while every simulated rebound goes to a player).
  let w = Math.pow(rating / 50, 0.9) * 36;
  if ((p.heightCm || 0) >= 208) w *= 1.08;
  if ((p.heightCm || 0) >= 213) w *= 1.08;
  if ((p.strength || 50) >= 78) w *= 1.06;
  if (p.offenseStyle === "post") w *= 1.08;
  // Motor / hustle helps OREB a bit; DREB leans on size already
  if (offensive) {
    w *= 0.85 + ((p.intangibles?.motor || 50) / 100) * 0.35;
    // 蓝领冲抢二次：显著提高进攻篮板权重
    if (isHustleOffense(p)) w *= 1.85;
  } else {
    w += (p.defense || 50) * 0.08;
    if (isAllOutDefense(p)) w *= 1.12;
  }
  // Soft diminishing returns so one big can't average 25 rpg
  const already = Number(p.stats?.reb) || 0;
  if (already >= 8) w /= 1 + (already - 7) * 0.12;
  w *= fatiguePerfMult(p);
  w *= skillReboundMult(p, { offensive });
  return Math.max(0.5, w);
}

/** Pace three-tier (T4): a push-tempo possession that ends in a miss/turnover leaves
 *  the pusher's transition defense late — the opponent's next possession gets +0.02 open.
 *  Only the player's team ever carries a tempo; CPU teams never set the flag. */
export function notePushMiss(off, youTeam) {
  if (off && off === youTeam && getTempoDef(off.gameplan?.tempo)?.id === "push") {
    off.temp = off.temp || {};
    off.temp.lastPushMiss = true;
  }
}

/** Pace three-tier (T4) read side: one use of the transition-defense bonus, then cleared. */
export function takePushMissBonus(def) {
  if (!def?.temp?.lastPushMiss) return 0;
  def.temp.lastPushMiss = false;
  return 0.02;
}

function resolveRebound(off, def, sim, afterBlock) {
  // AS4: a request from the player (sim.requestedBoard = { playerId, kind: "box" | "crash", teamDelta, weight? }, set by js/reborn/activeSkills.js; the number is the caller's,
  // like sim.requestedDefense). It acts on the TEAM toss below - which side gets the board - before anyone is picked: "crash" is his side's offensive chance, "box" the other
  // side's offensive chance (so a negative delta). Only "crash" also makes him likelier to be the one who gets it. `boardUsed` says it reached him: he was on the floor on the
  // right side for a rebound that really happened, and whether his side secured it.
  const req = sim.requestedBoard;
  const asked = req ? (req.kind === "crash" ? off : def).onCourt.find((p) => p.id === req.playerId) : null;
  const askDelta = asked ? Number(req.teamDelta) || 0 : 0;
  // Team ORB rate: bigger frontcourts crash more; 冲板指令再抬一档
  const offSize = avg(off.onCourt.map((p) => p.rebound || 50));
  const defSize = avg(def.onCourt.map((p) => p.rebound || 50));
  const crashers = (off.onCourt || []).filter(isHustleOffense).length;
  const tacticOrb = Number(off.tactic?.orbBoost) || 0;
  const offReb =
    (afterBlock ? 0.16 : 0.2) +
    (offSize - defSize) * 0.0022 +
    avg(off.onCourt.map((p) => (["C", "PF"].includes(p.playPos || p.pos) ? 0.025 : 0))) +
    crashers * 0.032 +
    tacticOrb + // B23: the crash tactics' extra 0.025 now lives in their orbBoost (js/data/coaches.js)
    askDelta;
  const offensive = rnd() < clamp(offReb, 0.1, 0.42);
  if (asked) sim.boardUsed = { id: req.kind, playerId: asked.id, mine: req.kind === "crash" ? offensive : !offensive };
  if (offensive) {
    // Pace three-tier (G3): a grinding team crashes harder — offensive rebound
    // contest weight +10% (player side only; CPU has no tempo).
    const grindCrash = off === sim.you() && getTempoDef(off.gameplan?.tempo)?.id === "grind" ? 1.1 : 1;
    const reb = weighted(off.onCourt, (p) => reboundContestWeight(p, { offensive: true }) * grindCrash * (asked && req.kind === "crash" && p === asked ? Number(req.weight) || 1 : 1));
    reb.stats.reb += 1;
    reb.stats.oreb += 1;
    gradeOreb(reb);
    const crash = isHustleOffense(reb);
    if (crash) {
      off.temp = off.temp || {};
      off.temp.crashPutbackId = reb.id;
      off.temp.crashPutbackTtl = 1;
    }
    sim.emit("reb", crash ? sim.S(`${reb.name} 冲到进攻篮板，准备二次进攻`, `${reb.name} crashes the offensive glass — second chance coming`) : sim.S(`${reb.name} 抢到进攻篮板`, `${reb.name} grabs the offensive board`), { actorId: reb.id, reb: { rebounderId: reb.id, offensive: true } });
    sim.clock = Math.max(0, sim.clock - 3);
    // keep possession
  } else {
    const reb = weighted(def.onCourt, (p) => reboundContestWeight(p, { offensive: false }));
    reb.stats.reb += 1;
    reb.stats.dreb += 1;
    gradeDreb(reb);
    sim.emit("reb", sim.S(`${reb.name} 抢到防守篮板`, `${reb.name} secures the defensive rebound`), { actorId: reb.id, reb: { rebounderId: reb.id, offensive: false } });
    notePushMiss(off, sim.you()); // T4: a push possession ending in a miss leaves transition defense late
    sim.possession = flip(off.side);
  }
}

/** Coach offense slider 0–18 → hunt-opportunity intensity 0–1. */
export function offenseHuntLevel(coach, baller = null, team = null) {
  let h = clamp((Number(coach?.buffs?.offense) || 8) / 18, 0, 1);
  // Pace three-tier (P2/G2): push hunts more, grind stays patient — deltas live on
  // TEMPO_OPTIONS. Only the player's team ever carries gameplan.tempo (setTempo
  // writes it to you() only); CPU teams read as normal, so no you-gate is needed.
  // Applied before the player's hunt/patient orders, so a patient order still holds.
  const tempoDelta = getTempoDef(team?.gameplan?.tempo)?.huntDelta || 0;
  if (tempoDelta) h = clamp(h + tempoDelta, 0, 1);
  const oh = baller?.orders?.hunt;
  if (oh === "hunt") h = clamp(h + 0.28, 0, 1);
  if (oh === "patient") h = clamp(h * 0.45, 0, 1);
  // B4: a team chasing a big deficit goes looking for shots (graded by how far behind it is)
  if (team?.temp?.comeback?.level) h = clamp(h + COMEBACK_HUNT * team.temp.comeback.level, 0, 1);
  return h;
}

/** Coach defense slider 0–18 → defensive press intensity 0–1. */
function defensePressLevel(coach) {
  return clamp((Number(coach?.buffs?.defense) || 8) / 18, 0, 1);
}

function isOffenseOriented(p) {
  if (!p) return false;
  const arch = p.archetype || "";
  if (/iso_|scorer|creator|shooter|versatile_scorer|mamba|goat|engine/.test(arch)) return true;
  return (p.scoring || 50) >= 78;
}

function lineupOffenseShare(onCourt) {
  const list = onCourt || [];
  if (!list.length) return 0.4;
  return list.filter(isOffenseOriented).length / list.length;
}

function playerOffenseSkill(p) {
  const shoot = ((p.three || 50) + (p.mid || 50) + (p.paint || 50)) / 3;
  return (p.scoring || 50) * 0.55 + shoot * 0.25 + (p.iq || 50) * 0.1 + (p.clutch || 50) * 0.1;
}

/**
 * Effective fatigue resistance — elite motors (Westbrook) shrug off press.
 * Pure function of static card fields (stamina/intangibles/raw/name/bref/
 * skills), but fatiguePerfMult reads it several times per possession and the
 * name string + regex checks made it ~3.6% of a fast-forwarded game (B242).
 * Cache per player object against an input snapshot: any input change —
 * including an in-place skills push — misses and recomputes exactly as before.
 */
const fatigueResistCache = new WeakMap();
export function fatigueResist(p) {
  if (!p || typeof p !== "object") return computeFatigueResist(p);
  const iron = (p.skills || []).includes("iron_lungs");
  const motorEngine = (p.skills || []).includes("motor_engine");
  const prev = fatigueResistCache.get(p);
  if (prev
    && prev[0] === p.stamina && prev[1] === p.intangibles?.motor
    && prev[2] === p.intangibles?.toughness && prev[3] === p.raw?.spg
    && prev[4] === p.raw?.apg && prev[5] === p.nameEn && prev[6] === p.name
    && prev[7] === p.bref && prev[8] === iron && prev[9] === motorEngine) {
    return prev[10];
  }
  const value = computeFatigueResist(p);
  fatigueResistCache.set(p, [
    p.stamina, p.intangibles?.motor, p.intangibles?.toughness, p.raw?.spg,
    p.raw?.apg, p.nameEn, p.name, p.bref, iron, motorEngine, value,
  ]);
  return value;
}

function computeFatigueResist(p) {
  let r =
    (p.stamina || 70) * 0.5 +
    (p.intangibles?.motor || 50) * 0.35 +
    (p.intangibles?.toughness || 50) * 0.15 +
    // Usage engines / high-steal athletes keep running
    Math.min(12, ((p.raw?.spg || 0) + (p.raw?.apg || 0) * 0.15) * 3);
  const name = `${p.nameEn || ""} ${p.name || ""}`.toLowerCase();
  const bref = String(p.bref || "").toLowerCase();
  // Known iron lungs / perennial motors
  if (bref === "westbru01" || /westbrook|威少|威斯布鲁克/.test(name)) r = Math.max(r, 94);
  if (bref === "jordami01" || /michael jordan|乔丹/.test(name)) r = Math.max(r, 92);
  if (/kobe bryant|科比/.test(name) || bref === "bryanko01") r = Math.max(r, 90); // not bare "kobe": Bufkin and Brown are different people
  // 技能牌：铁肺 / 永动机才是真正的高体力档
  if ((p.skills || []).includes("iron_lungs")) r = Math.max(r, 97);
  if ((p.skills || []).includes("motor_engine")) r = Math.max(r, 91);
  return clamp(r, 28, 99);
}

/**
 * Performance multiplier from fatigue.
 * Typical athlete: ~60 soft hit, ~80 starts sliding, ~100 is awful.
 * Elite stamina (fatigueResist) pushes thresholds later and raises the floor —
 * iron lungs barely notice mid-game gas, soft legs need rotation.
 */
export function fatiguePerfMult(p) {
  return fatigueCurve(p) * wearMult(p);
}

/**
 * Wear: the part of tiredness that a quarter break and a rest do not give back. It comes from the minutes a man has actually played in THIS game beyond `wearStart`,
 * is heavier for soft legs than for iron lungs (the same stamina rating the rest of fatigue reads), and is zero for anyone below the start, so the bench and a normal
 * rotation are untouched. No coach is named here: a coach who plays his star longer simply meets this sooner. Measured (scripts/measure/minutes-gradient-s0.mjs, 900 games): 0.007 takes about a third off the win value of a star's extra minutes and leaves league scoring where it was.
 */
function wearMult(p) {
  const { wearPerMin, wearStart, wearCap } = FATIGUE_TUNING;
  if (!(wearPerMin > 0)) return 1;
  const over = (p?.stats?.min || 0) - wearStart;
  if (over <= 0) return 1;
  const lung = clamp(1 + (60 - fatigueResist(p)) / 100, 0.7, 1.3);
  return 1 - Math.min(wearCap, over * wearPerMin * lung);
}

function fatigueCurve(p) {
  const fat = clamp(Number(p?.fatigue) || 0, 0, 100);
  const resist = fatigueResist(p);
  // Baseline athlete (~resist 60): soft @60, hard @80. Iron lungs push both later.
  const softStart = clamp(60 + (resist - 60) * 0.35, 52, 78);
  const hardStart = clamp(80 + (resist - 60) * 0.32, 72, 93);
  const softMax = clamp(0.07 - (resist - 60) * 0.0007, 0.03, 0.08);
  const floor = clamp(0.42 + (resist - 40) * 0.0065, 0.4, 0.82);
  if (fat < softStart) return 1;
  if (fat < hardStart) {
    const t = (fat - softStart) / Math.max(1e-6, hardStart - softStart);
    // At the soft threshold already a whisper of tax ("一点点折扣")
    return 1 - softMax * (0.12 + 0.88 * t * t);
  }
  const softEnd = 1 - softMax;
  const t = (fat - hardStart) / Math.max(1e-6, 100 - hardStart);
  return softEnd - (softEnd - floor) * Math.pow(t, 1.35);
}

/** UI / feed tag: 略损 → 下滑 → 透支 */
function fatigueTierNote(p, lang = "zh") {
  const m = fatiguePerfMult(p);
  if (m >= 0.99) return "";
  if (lang === "en") {
    if (m >= 0.95) return "Winded";
    if (m >= 0.78) return "Fading";
    return "Spent";
  }
  if (m >= 0.95) return "略损";
  if (m >= 0.78) return "下滑";
  return "透支";
}

/**
 * 体质微调（无铁肺/永动机时只能轻微偏离 1.0）。
 * 标定：普通球员连场约 8 分钟疲劳到 ~60。
 */
function fatigueAccumFactor(p) {
  const resist = fatigueResist(p);
  // 有高体力技能时再吃一层体质优惠；普通人几乎按标定烧
  if (hasEliteStaminaSkill(p)) {
    return clamp(1.05 - (resist - 70) * 0.008, 0.55, 1.0);
  }
  return clamp(1.08 - (resist - 55) * 0.0025, 0.92, 1.18);
}

/**
 * Apply end-of-possession fatigue.
 * 重耗集中在「持球终结 / 主防」；无球站位与纯传球很轻。
 * 降速（grind / 拖慢节奏）时：没参与进攻或只传球的人几乎不耗体能。
 */
function applyPossessionFatigue(
  off,
  def,
  baller,
  defender,
  {
    hunt = 0.4,
    defPress = 0.4,
    offShare = 0.4,
    wasted = false,
    organizerId = null,
    assisterId = null,
    scheme = null,
    tempoId = "normal",
    slowFocus = false,
    pushFocus = false,
    zone = null,
  } = {}
) {
  const load = off.coach?.buffs?.stamina < 0 ? 1.12 : off.coach?.buffs?.stamina > 4 ? 0.92 : 1;
  const tempo = getTempoDef(tempoId);
  const grinding = slowFocus || tempo?.id === "grind";
  const pushing = pushFocus || tempo?.id === "push";
  // 降速半场：走位多、冲刺少 → 无球/传球税大幅下调
  const jogScale = grinding ? 0.32 : pushing ? 1.15 : 1;
  const passScale = grinding ? 0.28 : pushing ? 1.1 : 1;
  const createScale = grinding ? 0.88 : pushing ? 1.12 : 1;
  const weakDefScale = grinding ? 0.4 : pushing ? 1.12 : 1;

  // 慢跑税（过半场折返 / 弱侧站桩）
  const JOG = 0.22 * jogScale;
  // 纯传球 / 发动点（不是终结者）——本来就不该累
  const PASS_ONLY = 0.38 * passScale;
  // 协防等次级对抗
  const SECONDARY = 0.85;
  // 主攻创造基线
  const CREATE = 2.2 * createScale;
  // 主防追防基线
  const PRIMARY_D = 2.15;
  const burnOf = (p) => skillFatigueMult(p) * fatigueAccumFactor(p) * load;

  const skill = playerOffenseSkill(baller);
  let huntCost = 0;
  if (hunt >= 0.35) {
    const weak = Math.max(0, (76 - skill) / 40);
    huntCost = hunt * (0.32 + weak * 1.9);
    if (wasted) huntCost *= 1.25;
    if (offShare >= 0.6) huntCost *= 0.45;
    else if (offShare >= 0.4) huntCost *= 0.75;
    if (grinding) huntCost *= 0.75; // 降速少仓促强打
  }

  const usage = baller?.orders?.usage || "auto";
  const action = baller?.orders?.action || "auto";
  const attack = baller?.orders?.attack || "auto";
  const pHunt = baller?.orders?.hunt || "auto";
  let styleMult = 1;
  if (usage === "score") styleMult += 0.22;
  else if (usage === "organize") styleMult -= 0.18;
  else if (usage === "balanced") styleMult -= 0.05;
  else if (usage === "defend") styleMult -= 0.15;
  else if (usage === "hustle") styleMult -= 0.06;
  if (action === "iso" || action === "post") styleMult += 0.12;
  if (action === "drive_kick" || action === "spot") styleMult -= 0.08;
  if (action === "crash") styleMult += 0.1;
  if (attack === "foul_hunt" || attack === "paint" || attack === "putback") styleMult += 0.1;
  if (pHunt === "hunt") styleMult += 0.14;
  if (pHunt === "patient") styleMult -= 0.1;
  if (hunt >= 0.5) styleMult += (hunt - 0.4) * 0.3;
  styleMult = clamp(styleMult, 0.7, 1.45);

  // —— 进攻方 ——
  for (const p of off.onCourt || []) {
    const m = burnOf(p);
    const isBaller = baller && p.id === baller.id;
    const isOrganizer = organizerId && p.id === organizerId && !isBaller;
    const isAssister = assisterId && p.id === assisterId && !isBaller;
    const pUsage = p.orders?.usage || "auto";
    const pAction = p.orders?.action || "auto";
    const pAttack = p.orders?.attack || "auto";
    const isHustle =
      pUsage === "hustle" ||
      pAction === "crash" ||
      pAttack === "putback" ||
      isHustleOffense(p);
    // 持球人若本回合只是组织传球、球已分出且自己不是终结者——按传球税
    // （baller 仍是终结者时走 CREATE）
    let tax;
    if (isBaller) {
      // Finishing in the paint costs more than a jumper, whatever the
      // orders say: contact, wrestling for position, landing in traffic.
      // (Post/iso orders add their own +12% on top via styleMult.)
      const paintMult = zone === "paint" ? 1.25 : 1;
      tax = (CREATE + huntCost) * styleMult * paintMult * m;
    } else if (isOrganizer || isAssister) {
      // 只传球 / 发动：降速时近乎走路传球
      const pnrBump = scheme === "pnr" || scheme === "drive_kick" ? 1.08 : 1;
      tax = PASS_ONLY * pnrBump * m;
    } else if (isHustle) {
      tax = (JOG + 0.45 * (grinding ? 0.55 : 1)) * m;
    } else {
      // 没参与进攻：弱侧定点 / 折返慢跑
      tax = JOG * m;
      if (pAction === "spot" || pUsage === "defend") tax *= 0.75;
      if (grinding) tax *= 0.7; // 磨阵地时站桩几乎不耗
    }
    p.fatigue = Math.min(100, (p.fatigue || 0) + tax);
  }
  if (baller) {
    baller.mood = clamp((baller.mood ?? 50) - (baller.fatigue || 0) * 0.015, 15, 95);
  }

  // —— 防守方 ——
  for (const p of def.onCourt || []) {
    const m = burnOf(p);
    const isPrimary = defender && p.id === defender.id;
    const df = p.orders?.defFocus || "auto";
    const pUsage = p.orders?.usage || "auto";
    const helping =
      !isPrimary &&
      (df === "help" ||
        df === "allout" ||
        df === "onball" ||
        df === "deny" ||
        pUsage === "defend" ||
        pUsage === "hustle" ||
        isAllOutDefense(p));
    let tax;
    if (isPrimary) {
      tax = PRIMARY_D * (grinding ? 0.92 : 1) * m;
      tax += defPress * 0.6 * m;
      let chase = 0.4 + defPress * 0.45;
      if (df === "onball") chase += 0.35;
      if (df === "deny") chase += 0.3;
      if (df === "allout") chase += 0.45;
      if (df === "smart") chase += 0.12;
      if (df === "help") chase -= 0.08;
      if (pUsage === "defend") chase += 0.2;
      if (pUsage === "hustle") chase += 0.25;
      if (isAllOutDefense(p)) chase += 0.12;
      chase += Math.max(0, (baller?.speed || 50) - (p.speed || 50)) * 0.01;
      if (usage === "score" || pHunt === "hunt" || action === "iso") chase += 0.2;
      if (grinding) chase *= 0.85;
      tax += Math.max(0.25, chase) * m;
    } else if (helping) {
      tax = (SECONDARY * (grinding ? 0.7 : 1) + defPress * 0.28) * m;
      if (df === "allout" || isAllOutDefense(p)) tax += 0.35 * m;
    } else {
      // 弱侧跟防：降速半场时几乎站着看
      tax = JOG * weakDefScale * (1 + defPress * 0.12) * m;
    }
    p.fatigue = Math.min(100, (p.fatigue || 0) + tax);
  }
}

/**
 * B74: the sim's "ball handler" is whoever shoots unless the ball is kicked, so a big man who is the handler takes the shot
 * himself. Measured (reb-ast-pairing.mjs, 6 eras, paired seeds): bigs took 29.6 of a team's ~85 shots that way and ended at
 * 1.21x their real FGA/36 (guards 0.84x), and neither shot appetite nor the kick-out weights moved it. At 0.65 bigs are 1.03x,
 * guards 0.93x, wings 1.02x, per-player correlation 0.66 -> 0.70, team points unchanged.
 */
const BIG_MEN = new Set(["C", "PF"]);
const BIG_INITIATION = 0.65;

/**
 * Tactical status (?exp=status): the standing tilt toward the team's core, by Build and rung. Rung 0-1 buys
 * nothing. Defenders and rebounders get theirs through orders and boards, not the ball — so they are absent
 * here. The focus ×2.05 above stacks on top for rung 3+ ball Builds (their focus is now actually held).
 */
const STATUS_BALL_MULT = Object.freeze({
  scorer: Object.freeze({ 2: 1.18, 3: 1.32, 4: 1.5 }),
  organizer: Object.freeze({ 2: 1.15, 3: 1.25, 4: 1.4 }),
  shooter: Object.freeze({ 2: 1.12, 3: 1.22, 4: 1.35 }),
  allround: Object.freeze({ 2: 1.12, 3: 1.22, 4: 1.35 }),
});
/** The same tilt on the catch: a kick-out finds the core in his own way (a shooter gets chances created for him). */
const STATUS_KICK_MULT = Object.freeze({
  scorer: Object.freeze({ 2: 1.15, 3: 1.3, 4: 1.5 }),
  organizer: Object.freeze({ 2: 1.1, 3: 1.2, 4: 1.3 }),
  shooter: Object.freeze({ 2: 1.25, 3: 1.5, 4: 1.75 }),
  allround: Object.freeze({ 2: 1.15, 3: 1.25, 4: 1.4 }),
});

function pickBallHandler(off, focusPlay = null, offenseFocusId = null) {
  const autonomy = off.coach?.playerAutonomy ?? 40;
  const spark = off.coach?.sparkPotential ?? 40;
  const teamHunt = offenseHuntLevel(off.coach, null, off);
  const offShare = lineupOffenseShare(off.onCourt);
  const focus = focusPlay;
  const tacticHold = clamp(off.temp?.tacticHold || 0, 0, 1);
  return weighted(off.onCourt, (p) => {
    const hunt = offenseHuntLevel(off.coach, p, off);
    // High-autonomy / obscure staff: stars & high-growth get freer usage (奇效)
    const growth = p.intangibles?.growthPotential ?? p.growth ?? 50;
    // Soft star gravity — avoid 50+ FGA vacuums
    const starBias =
      Math.max(0, p.scoring - 80) * 0.7 + Math.max(0, (p.intangibles?.killerInstinct || 50) - 65) * 0.6;
    let freeFloor = (autonomy / 100) * (0.3 * growth + 0.35 * starBias + spark * 0.12);
    // Shout: suppress freelancing so ball finds the tactic / assigned roles
    const locked = (p.tempTacticFocus || 0) > 0;
    if (tacticHold > 0 || locked) {
      freeFloor *= 1 - tacticHold * 0.9;
      if (locked) freeFloor *= 0.35;
    }
    // Overpaid paper stars hog usage; bargains get quieter but efficient touches via impact
    const impact = p.intangibles?.winningImpact ?? 50;
    let hog = p.valueArchetype === "overpaid" ? 1.12 : p.valueArchetype === "bargain" ? 0.94 : 1;
    if (tacticHold > 0.4 && p.valueArchetype === "overpaid") hog *= 1 - tacticHold * 0.12;
    const ballNeed = p.intangibles?.ballNeed ?? 50;
    // Ball-hungry stars demand touches even when it hurts the fit — shout dampens this
    let demand = 0.85 + ballNeed * 0.004;
    if (tacticHold > 0) demand = 0.85 + ballNeed * 0.004 * (1 - tacticHold * 0.55);
    const usage = p.orders?.usage || "auto";
    const action = p.orders?.action || "auto";
    // Organize → pass weight; score → scoring weight; defend → stay off-ball
    const scoreW =
      usage === "organize"
        ? 0.28
        : usage === "score"
          ? 0.62
          : usage === "defend" || usage === "hustle"
            ? 0.2
            : 0.48;
    const passW =
      usage === "organize"
        ? 0.55
        : usage === "score"
          ? 0.22
          : usage === "defend" || usage === "hustle"
            ? 0.26
            : 0.38;
    const fatM = fatiguePerfMult(p);
    // Flatten scoring so 99 vs 80 isn't a 2× touch monopoly
    const scoreFlat = 42 + Math.sqrt(Math.max(0, p.scoring || 50)) * 5.2;
    let w =
      (scoreFlat * scoreW + (p.pass || 50) * passW + (p.iq || 50) * 0.15 + impact * 0.12 + freeFloor) *
      hog *
      demand *
      (0.55 + 0.45 * fatM); // gassed stars still get touches, but scheme leans fresher legs
    // Last-game confidence / tactical status — auto offense feeds the hot hand
    w *= Math.min(1.22, formUsageMult(p));
    w *= shotAppetite(p); // B35: how often he really looked for his own shot (real FGA per 36)
    if (BIG_MEN.has(p.playPos || p.pos)) w *= BIG_INITIATION; // B74: bigs finish plays far more than they start them
    if (usage === "auto" || usage === "score") w *= 0.92 + formConfidence(p) * 0.0012;
    if (usage === "defend") w *= 0.62; // lead-defender role: fewer touches
    if (usage === "hustle" || action === "crash") w *= 0.55; // 蓝领：少持球，靠冲板吃饭
    // Volume soft-cap: real stars top out ~25–30 FGA, not 50+
    const fga = Number(p.stats?.fga) || 0;
    if (fga >= 16) w *= Math.pow(0.9, fga - 15);
    if (fga >= 26) w *= 0.45;
    // Past minute budget → fewer touches (forces ball to rest of rotation)
    const tMin = p.targetMinutes ?? 28;
    if ((p.stats?.min || 0) > tMin + 1) w *= 0.35;
    // 攻击欲望：低欲望少要球；专注防守更少触球
    const agg = shotGateLevel(p);
    if (agg <= 0.25) w *= 0.55;
    else if (agg <= 0.4) w *= 0.72;
    else if (agg >= 0.9) w *= 1.1;
    if ((p.skills || []).includes("floor_commander")) w *= 1.14;
    // Drive-kick / PnR organizers still want the rock to start the play
    if (action === "drive_kick" || action === "pnr") w *= 1.18;
    if (action === "spot") w *= 0.82;
    if (action === "crash") w *= 0.72;
    if (action === "iso" || action === "post") w *= 1.12;
    // When shouted: prefer system-fit players and those with explicit orders
    if (tacticHold > 0.25) {
      const fit = systemFitScore(p, off.coach, off.tactic);
      w *= 1 + tacticHold * (fit - 50) * 0.01;
      if (usage !== "auto" || action !== "auto") w *= 1 + tacticHold * 0.12;
    }
    if (locked && (usage !== "auto" || action !== "auto" || offenseFocusId === p.id)) w *= 1.14;
    // 教练指定持球发起人：显著提高持球权重（仍会分球）
    if (offenseFocusId && p.id === offenseFocusId) w *= 2.05;
    else if (offenseFocusId && p.id !== offenseFocusId && (p.orders?.action || "auto") === "auto") w *= 0.88;
    // Tactical status (?exp=status): the standing tilt toward the team's core, by Build. Only the hero carries one
    // (p.statusTilt, armed by the driver for the game); rung 0-1 buys nothing, and a defender / rebounder gets
    // his tilt through orders and boards, not the ball.
    const st = p.statusTilt;
    if (st && st.rung >= 2) {
      const m = STATUS_BALL_MULT[st.build]?.[st.rung];
      if (m) w *= m;
    }
    // High hunt = green light: weak / defense-first players also attack when they see a window
    // Shout clamps rogue green-light freelancing back toward the scheme
    const huntScale = 1 - tacticHold * (locked ? 0.7 : 0.45);
    if (hunt > 0.35 && agg >= 0.4) {
      const skill = playerOffenseSkill(p);
      const weakHunger = Math.max(0, (80 - skill) / 55);
      w *= 1 + hunt * (0.12 + weakHunger * 0.95) * huntScale;
      // Offense-heavy lineup: real scorers feast on the same green light
      if (offShare >= 0.55 && skill >= 80) w *= 1 + hunt * 0.4 * offShare * huntScale;
    } else if (teamHunt < 0.35 && usage === "organize") {
      w *= 1.08; // patient offense still finds the organizer
    }
    if (focus?.id === "slow_pace") {
      // Half-court grind: organizers and patient scorers keep the rock longer
      const pHunt = p.orders?.hunt || "auto";
      if (usage === "organize" || usage === "balanced" || pHunt === "patient") w *= 1.16;
      if (usage === "score" && pHunt === "hunt") w *= 0.88;
    }
    if (p.tempFocus > 0) {
      w *= 1.1;
      p.tempFocus -= 1;
    }
    // Possession focus boosts
    if (focus?.id === "iso_star") {
      const best = Math.max(...off.onCourt.map((x) => x.scoring || 0));
      if ((p.scoring || 0) >= best - 2) w *= 1.55;
    }
    if (focus?.id === "post_up" && ["C", "PF"].includes(p.playPos || p.pos)) w *= 1.45;
    if (focus?.id === "hunt_mismatch" && (p.scoring || 0) >= 80) w *= 1.25;
    w *= adaptiveUsageMultiplier(off._adaptivePlan, p.id); // AC2: bounded matchup usage, no make bonus
    return Math.max(5, w);
  });
}

function pickDefender(def, baller, plan) {
  // AC3: a planned cross-match primary defender is honoured, not weighted.
  // The coach named this man for this threat before the possession; the draw
  // below still decides every other matchup. This is pregame/possession
  // identity only — in-PnR switch/drop modifiers (defenseCoverage) keep their
  // own meaning on top of whoever the primary is. No dice are drawn here, and
  // with no crossMatch in the plan (manual defence, adaptive off) the draw
  // below is byte-for-byte the old one.
  const primaryId = plan?.crossMatch?.[baller?.id];
  if (primaryId) {
    const primary = def.onCourt.find((p) => p.id === primaryId);
    if (primary) return primary;
  }
  return weighted(def.onCourt, (p) => {
    const bp = baller.playPos || baller.pos;
    const dp = p.playPos || p.pos;
    const posBonus = dp === bp ? 20 : 0;
    // 专注防守的人更常被安排领防
    const aggDef = isAllOutDefense(p)
      ? 1.45
      : (p.orders?.usage || "auto") === "defend"
        ? 1.2
        : 1;
    let w = (p.defense + (p.steal || 50) * 0.25 + posBonus) * fatiguePerfMult(p) * aggDef;
    // Bigs should draw frontcourt defenders — not Dana Barros on Dwight
    if (["C", "PF"].includes(bp)) {
      if (dp === "C") w *= 2.1;
      else if (dp === "PF") w *= 1.7;
      else if (dp === "SF") w *= 0.85;
      else if (dp === "SG") w *= 0.45;
      else if (dp === "PG") w *= 0.22;
      w += (p.block || 40) * 0.35 + ((p.heightCm || 190) - 190) * 0.4 + (p.strength || 50) * 0.15;
    } else if (["PG", "SG"].includes(bp)) {
      if (["PG", "SG"].includes(dp)) w *= 1.35;
      if (dp === "C") w *= 0.7;
    }
    const df = p.orders?.defFocus || "auto";
    const usage = p.orders?.usage || "auto";
    if (df === "onball") w *= 1.75;
    if (df === "deny") w *= 1.35;
    if (df === "allout") w *= 1.95;
    if (df === "help") w *= dp === bp ? 0.85 : 1.4;
    if (df === "switch") w *= 1.15;
    if (df === "smart") w *= 1.1 + (p.steal || 50) * 0.002;
    if (usage === "defend") w *= 1.55; // 偏防守 → 优先领防持球人
    if (usage === "hustle") w *= 1.65;
    // 玩家指定对位表：谁防谁
    if (plan?.assignments?.[baller.id] === p.id) {
      w *= 4.2;
    }
    // Explicit focus matchup (defender + target)
    if (plan?.defenderId && plan.defenderId === p.id && plan.targetId === baller.id) {
      w *= 3.4;
    }
    if (plan?.targetId === baller.id) {
      if (plan.scheme === "focus") w *= 2.6;
      if (plan.scheme === "double") w *= 1.8;
      if (plan.scheme === "bump" && isSturdy(p)) w *= 3.2;
    }
    // Prefer sturdy on lanky when bump scheme is set for this baller
    if (plan?.scheme === "bump" && plan?.targetId === baller.id && isLanky(baller) && isSturdy(p)) {
      w *= 1.5;
    }
    return Math.max(1, w);
  });
}

/** Estimated height when physique missing. */
function estHeightCm(p) {
  if (p?.heightCm) return p.heightCm;
  const pos = p?.playPos || p?.pos || "SF";
  return { PG: 188, SG: 196, SF: 203, PF: 208, C: 213 }[pos] || 198;
}

/**
 * Block odds with severe size/position mismatch penalties.
 * A PG rejecting Howard at the rim should be extremely rare.
 */
export function calcBlockChance(baller, defender, shot, open, { defPress = 0, skillBonus = 0, sigBoost = 0, packPaint = false, coverageMult = 1 } = {}) {
  const blk = defender.block || 40;
  // Calibrated on paired fixed seeds against the same players' real blocks per 36 (scripts/measure/steal-block-pairing.mjs). The old floor (paint 0.055
  // even at block rating 0, so only 3x between a 0 and an 80) gave low-rated men 1.8x their real blocks (a rating-20 guard averaged 0.97 per 36 against 0.00
  // real) while the real league separates them 9x. The floor is now small and the rating does the work. Bases are 0.82x of the first fit (0.012 / 0.0019 in
  // the paint) because the faster, corrected pace gives more shots to block: 4.8 blocks per team-game (real 4.9). The zone multipliers below are untouched.
  let chance =
    shot.zone === "three"
      ? 0.0025 + blk * 0.00012
      : shot.zone === "mid"
        ? 0.0098 + blk * 0.00115 + (100 - open * 100) * 0.0002
        : 0.0098 + blk * 0.00156 + (100 - open * 100) * 0.00022;
  chance += defPress * 0.008;
  chance += skillBonus;
  chance += sigBoost;

  const htGap = estHeightCm(baller) - estHeightCm(defender);
  const strGap = (baller.strength || 50) - (defender.strength || 50);
  const bPos = baller.playPos || baller.pos || "";
  const dPos = defender.playPos || defender.pos || "";
  const bigOnSmall =
    ["C", "PF"].includes(bPos) && ["PG", "SG"].includes(dPos);
  const guardOnBig = ["PG", "SG"].includes(dPos) && ["C", "PF"].includes(bPos);
  const switchGod = (defender.skills || []).includes("positionless");

  if (shot.zone === "paint") {
    if (packPaint) chance *= 1.25; // packed paint: more bodies at the rim
    chance *= coverageMult; // zone_drop on a pick and roll
    // Vertical + strength mismatch
    if (htGap >= 20) chance *= switchGod ? 0.35 : 0.08;
    else if (htGap >= 12) chance *= switchGod ? 0.55 : 0.18;
    else if (htGap >= 6) chance *= switchGod ? 0.75 : 0.4;
    else if (htGap <= -8) chance *= 1.25; // taller rim protector
    if (strGap >= 25) chance *= switchGod ? 0.75 : 0.45;
    else if (strGap >= 15) chance *= switchGod ? 0.85 : 0.65;
    if (guardOnBig || bigOnSmall) chance *= switchGod ? 0.55 : 0.12;
    if (dPos === "PG" && bPos === "C") chance *= switchGod ? 0.85 : 0.45; // extra crush
    // Elite finishers / post bullies harder to reject
    if ((baller.paint || 0) >= 88) chance *= 0.72;
    if ((baller.strength || 0) >= 82 && (baller.paint || 0) >= 80) chance *= 0.8;
    // Signature bully / mountain already boosted make — also resist blocks
    if ((baller._sigLabel && /霸王步|泰山压顶|梦幻脚步/.test(baller._sigLabel)) || baller._sigMakeBoost > 0.2) {
      chance *= 0.55;
    }
  } else if (shot.zone === "mid") {
    if (htGap >= 15 && ["PG", "SG"].includes(dPos)) chance *= switchGod ? 0.7 : 0.35;
    if (guardOnBig) chance *= switchGod ? 0.85 : 0.5;
  } else {
    // threes: tiny block rate already; size matters less
    if (htGap >= 10) chance *= 0.6;
  }

  chance *= fatiguePerfMult(defender);
  const cap = shot.zone === "paint" ? (guardOnBig ? 0.04 : 0.2) : shot.zone === "mid" ? 0.1 : 0.04;
  return clamp(chance, 0, cap);
}

function pickPasser(off, scorer) {
  const others = off.onCourt.filter((p) => p.id !== scorer.id);
  if (!others.length) return null;
  return weighted(others, (p) => {
    // Squared (and rescaled so a rating-80 passer keeps his old weight): the linear weight barely separated passers, so the real bottom third of assist
    // men made 1.8x their real assists per 36 and the top third 1.0x. Now per-player correlation 0.76 -> 0.82 and the thirds 1.28 / 0.92 / 1.02.
    let w = (p.pass + p.iq * 0.3) ** 2 / 80;
    if (p.orders?.usage === "organize" || p.orders?.action === "drive_kick") w *= 1.45;
    w *= skillPassWeight(p);
    return w;
  });
}

/** Ball-handler who can punish with mid pull-ups. */
/** 弹跳/机动内线分：速度+马达+空接/弹跳技能 */
function springAthleteScore(p) {
  if (!p) return 0;
  let s =
    (p.speed || 50) * 0.42 +
    (p.intangibles?.motor || 50) * 0.28 +
    (p.block || 40) * 0.08 +
    (p.paint || 50) * 0.12;
  const sk = p.skills || [];
  if (sk.includes("spring_board")) s += 16;
  if (sk.includes("lob_finisher")) s += 14;
  if (sk.includes("poster_slam")) s += 8;
  if (sk.includes("paint_finisher") || sk.includes("motor_engine")) s += 5;
  return s;
}

/** 能用弹跳拉开空间的中锋/大前（Amare/Griffin/Jordan 型） */
function isSpringySpacer(p) {
  if (!p) return false;
  const pos = p.playPos || p.pos;
  if (!["C", "PF"].includes(pos)) return false;
  const score = springAthleteScore(p);
  if (score >= 78) return true;
  if ((p.speed || 50) >= 70 && (p.paint || 50) >= 74) return true;
  const sk = p.skills || [];
  return sk.includes("spring_board") || sk.includes("lob_finisher");
}

function onCourtHasPasser(onCourt, excludeId = null) {
  return (onCourt || []).some((p) => p && p.id !== excludeId && isQualityPasser(p));
}

function onCourtSpringyBig(onCourt, excludeId = null) {
  return (onCourt || []).find((p) => p && p.id !== excludeId && isSpringySpacer(p)) || null;
}

/** Haliburton-style: start with organizer, finish with a teammate. */
function kickToTeammate(off, organizer, offenseFocusId = null, scheme = null, pnrPlay = null) {
  const others = (off.onCourt || []).filter((p) => p.id !== organizer.id);
  if (!others.length) return null;
  const pnrOrKick = scheme === "pnr" || scheme === "drive_kick";
  const organizerIsPasser = isQualityPasser(organizer);
  return weighted(others, (p) => {
    const threeTend = p.threeTend ?? 30;
    // Prefer real shooters for kick-outs — low-3PT-tend bigs almost never get the swing
    let w =
      (p.scoring || 50) * 0.3 +
      (p.three || 50) * 0.22 +
      threeTend * 0.48 +
      (p.mid || 50) * 0.08;
    const entryPass = off.temp?.clutchPick?.mode === "entry" && off.temp.clutchPick.shooterId === p.id; // post pick is fed inside
    // no kick-out penalty for an entry pass (it is not a swing to the perimeter); `damp` is what was applied, so the pnr plan can take back exactly that
    const damp = entryPass ? 1 : kickOutDamp(p);
    w *= damp;
    if (p.orders?.action === "spot") w *= 1.45;
    if (p.orders?.usage === "score") w *= 1.3;
    if (p.orders?.attack === "perimeter") w *= 1.2;
    // 挡拆/突破分球：射手权重再抬一档；挡拆也可分给顺下内线
    if (pnrOrKick && isFloorShooter(p)) w *= 1.55;
    if (scheme === "pnr" && ["C", "PF"].includes(p.playPos || p.pos) && (p.paint || 0) >= 72) {
      w *= 1.25;
    }
    if (scheme === "pnr" || pnrPlay?.ghost) w *= pnrKickMult(p, pnrPlay, { genericRollApplied: scheme === "pnr", damp }); // the named roll man / pop man / spot / cut, not "any big"
    // 好传球手 → 弹跳内线：空接/短滚成高权重接球点（“打出空间”）
    if (organizerIsPasser && isSpringySpacer(p)) {
      const ath = springAthleteScore(p);
      w *= 1.55 + ath * 0.012;
      if (pnrOrKick) w *= 1.35;
      // 低三分倾向的弹跳大个子：不当射手，当顺下点
      if (threeTend < 28) w *= 2.4;
    }
    w *= shotAppetite(p); // same appetite on the catch: a kick-out goes to someone who takes the shot
    if (offenseFocusId && p.id === offenseFocusId) w *= 1.5;
    // Tactical status (?exp=status): the kick-out finds the core in his own way — a shooter gets catch-and-shoot
    // chances created for him, a scorer gets the ball back to finish, an organizer relocates to run it again.
    const kst = p.statusTilt;
    if (kst && kst.rung >= 2) {
      const m = STATUS_KICK_MULT[kst.build]?.[kst.rung];
      if (m) w *= m;
    }
    // 终场需要三分：分球几乎锁定最稳射手
    const clutchPick = off.temp?.clutchPick;
    const lateChase = off.temp?.lateChase;
    if (clutchPick) {
      if (clutchPick.shooterId === p.id) w *= CLUTCH_DECISION_TUNING.kickWeight; // decision path only
    } else if (lateChase?.needThree && lateChase.shooterId === p.id) {
      w *= 4.5;
    } else if (lateChase?.shooterId === p.id) {
      w *= 1.8;
    }
    // 詹韦连线等：双核互喂
    w *= skillDuoKickTargetMult(organizer, p, off.onCourt);
    // Feed last-game scorers (organizer kick rate already boosted outside)
    w *= formKickTargetMult(p);
    w *= adaptiveUsageMultiplier(off._adaptivePlan, p.id); // AC2: the same bounded usage plan on the catch
    return Math.max(2, w);
  });
}

/**
 * 2K-style shot selection: tendency gates the attempt; rating gates the make.
 * sideCtx.weakSide → more spot-up threes for shooters, not for post bigs.
 */
export function chooseShot(p, off, focusPlay = null, sideCtx = null) {
  const weakSide = !!sideCtx?.weakSide;
  let autonomy = (off.coach?.playerAutonomy ?? 40) / 100;
  const hold = clamp(off.temp?.tacticHold || 0, 0, 1);
  const locked = (p.tempTacticFocus || 0) > 0;
  const lock = clamp(hold + (locked ? 0.38 : 0), 0, 1);
  autonomy *= 1 - lock * 0.92;

  const threeTend = p.threeTend ?? clamp(Math.round((p.three || 40) * 0.55), 1, 80);
  const midTend = p.midTend ?? 45;
  const paintTend = p.paintTend ?? 50;
  const shotTend = p.shotTend ?? 55;
  const style = p.offenseStyle || "balanced";

  // Ability confidence: bad shooters don't "believe" the three even if coached to space
  const threeSkill = p.three || 40;
  const midSkill = p.mid || 50;
  const paintSkill = p.paint || 50;

  const bold = formShotBoldMult(p);
  let w3 = Math.pow(threeTend / 100, 1.55) * (0.25 + threeSkill / 180) * (0.55 + shotTend / 200);
  let wPaint = (paintTend / 100) * (0.45 + paintSkill / 160) * (0.6 + shotTend / 180);
  let wMid = (midTend / 100) * (0.4 + midSkill / 170) * (0.55 + shotTend / 200);
  // Confidence → more decisive creation (pull-ups / attacks), not chuck-threes-only
  wPaint *= 0.92 + bold * 0.12;
  wMid *= 0.9 + bold * 0.16;
  w3 *= 0.94 + bold * 0.08;
  if (formConfidence(p) >= 68) {
    wMid *= 1.08;
    wPaint *= 1.06;
  }

  // Offense style package (2K badges / playstyles)
  if (style === "post") {
    w3 *= 0.04;
    wPaint *= 1.65;
    wMid *= 0.75;
  } else if (style === "stretch") {
    w3 *= 1.55;
    wPaint *= 0.75;
  } else if (style === "spot") {
    w3 *= 1.4;
    wPaint *= 0.7;
    wMid *= 0.85;
  } else if (style === "slash") {
    wPaint *= 1.4;
    w3 *= 0.65;
  } else if (style === "playmake") {
    w3 *= 0.85;
    wMid *= 0.9;
  } else if (style === "midiso") {
    wMid *= 1.5;
    w3 *= 0.8;
  }

  // B4: a team chasing a big deficit looks for threes -- but only players who can shoot one (the gates below still apply)
  const chasing = off.temp?.comeback?.level || 0;
  if (chasing > 0 && threeSkill >= COMEBACK_THREE_MIN_SKILL) w3 *= 1 + COMEBACK_THREE * chasing;

  // Hard gates — Dwight-type: almost never jack a three
  if (threeTend <= 12 || threeSkill < 40) w3 *= 0.05;
  else if (threeTend < 22 || threeSkill < 48) w3 *= 0.2;
  else if (threeTend < 35) w3 *= 0.55;

  // Strong side vs weak side
  if (weakSide) {
    // Weak side = help already committed; shooters fire, posts shouldn't chuck
    if (threeTend >= 45 && threeSkill >= 65) w3 *= 1.45;
    if (style === "post" || threeTend < 25) w3 *= 0.2;
    wPaint *= 0.8;
  } else {
    // Strong side = creation / post / drive
    wPaint *= 1.22;
    wMid *= 1.12;
    if (style === "post") wPaint *= 1.15;
  }

  // Coach orders + tactic
  const attack = p.orders?.attack || "auto";
  const action = p.orders?.action || "auto";
  const orderBoost = 1 + lock * 0.35;
  if (attack === "perimeter") w3 *= 1.55 * orderBoost;
  if (attack === "paint" || attack === "foul_hunt") wPaint *= 1.55 * orderBoost;
  if (attack === "putback" || action === "crash" || sideCtx?.putback) {
    wPaint *= (sideCtx?.putback ? 2.4 : 1.85) * orderBoost;
    w3 *= 0.22;
    wMid *= 0.5;
  }
  if (attack === "mid") wMid *= 1.6 * orderBoost;
  if (action === "post") wPaint *= 1.3 * orderBoost;
  // 挡拆：持球人可杀筐，也会大量拔中投；分球后由 sideCtx 抬射手
  if (action === "pnr") {
    wPaint *= 1.22 * orderBoost;
    wMid *= 1.4 * orderBoost;
    if (midSkill >= 72 || isMidHandler(p)) wMid *= 1.2;
  }
  if (action === "spot") w3 *= 1.35 * orderBoost;
  if (action === "drive_kick") {
    wPaint *= 1.08;
    // 自己偶发抛投；真正空间给分球射手（kickedOut 路径）
    w3 *= 0.9;
    wMid *= 1.05;
  }
  if (action === "iso") wMid *= 1.2;
  // Possession scheme from teammate's 挡拆/突破分球 kick-out
  if (sideCtx?.kickedOut && (sideCtx.scheme === "pnr" || sideCtx.scheme === "drive_kick")) {
    if (isFloorShooter(p)) {
      w3 *= 1.65;
      wMid *= 1.1;
    } else if (["C", "PF"].includes(p.playPos || p.pos)) {
      wPaint *= 1.35; // roll man
    }
  }
  // 弹跳内线 + 场上有传球手：偶发“打出空间”——短滚中投 / 顺下暴扣；有射程时轻弹外线
  if (isSpringySpacer(p) && onCourtHasPasser(off?.onCourt, p.id)) {
    const ath = springAthleteScore(p);
    const fromPasser =
      sideCtx?.kickedOut &&
      (() => {
        const org = (off.onCourt || []).find((x) => x.id === sideCtx.organizerId);
        return org && isQualityPasser(org);
      })();
    const spaceChance = clamp(0.22 + ath * 0.004 + (fromPasser ? 0.28 : 0.08), 0.2, 0.72);
    if (rnd() < spaceChance) {
      wPaint *= 1.45; // dive / lob finish
      wMid *= 1.35 + (midSkill >= 62 ? 0.2 : 0); // short-roll pocket
      if (threeTend >= 32 && threeSkill >= 58) w3 *= 1.25; // rare pop
      else w3 *= 0.55;
    }
  }
  // PnR keep: mid-range pocket for skilled handlers
  if (sideCtx?.scheme === "pnr" && !sideCtx?.kickedOut && isMidHandler(p)) {
    wMid *= 1.35;
  }
  // Roles named on the tactics board (engine/pnrPlan.js): the weights above go to the named men instead of "any C/PF" / "any shooter".
  if (sideCtx?.pnr) {
    const pm = pnrShotMult(p, sideCtx.pnr, { kickedOut: !!sideCtx.kickedOut, genericRollApplied: sideCtx.scheme === "pnr" });
    w3 *= pm.w3;
    wMid *= pm.wMid;
    wPaint *= pm.wPaint;
  }
  // The pace_three focus and the late-chase needThree stack multiplicatively below;
  // the tempo dial (P1/G1) is applied after them — see the cap note there.
  let threeComboMult = 1;
  if (focusPlay?.id === "pace_three") threeComboMult *= 1.5;
  if (focusPlay?.id === "post_up") wPaint *= 1.55;
  if (focusPlay?.id === "slow_pace") {
    // Grind it out: fewer rushed threes, more mid / half-court paint
    w3 *= 0.72;
    wMid *= 1.28;
    wPaint *= 1.12;
  }
  // 终场抢攻三分：把球给有把握的射手后强制拔三分（砖匠仍硬门）
  if (sideCtx?.lateChaseNeedThree) {
    if (threeSkill >= 72 || threeTend >= 48) {
      threeComboMult *= 3.2;
      wPaint *= 0.45;
      wMid *= 0.4;
    } else if (threeSkill >= 62 || threeTend >= 38) {
      threeComboMult *= 2.1;
      wPaint *= 0.65;
      wMid *= 0.55;
    } else {
      threeComboMult *= 0.35;
      wPaint *= 1.25;
    }
  } else if (sideCtx?.lateChase) {
    w3 *= 1.15;
    wPaint *= 1.08;
    wMid *= 0.9;
  }
  // Pace three-tier (P1/G1): the tempo dial reshapes the shot mix — push adds
  // fast-break threes for shooters only (B4's hard gate), grind tilts to mid/paint.
  // The three-way stack (tempo × pace_three × needThree) is capped at ×3.5, but the
  // cap never cuts below what pace_three + needThree already give on their own
  // (1.5 × 3.2 = 4.8): pushing in the chase can only help, never hurt.
  const tempoDef = getTempoDef(sideCtx?.tempoId);
  if (tempoDef?.id === "push") {
    if (threeSkill >= COMEBACK_THREE_MIN_SKILL) {
      threeComboMult = Math.min(threeComboMult * (tempoDef.threeMult ?? 1.25), Math.max(3.5, threeComboMult));
    }
  } else if (tempoDef?.id === "grind") {
    threeComboMult *= tempoDef.threeMult ?? 0.9;
    wMid *= tempoDef.midMult ?? 1.1;
    wPaint *= tempoDef.paintMult ?? 1.05;
  }
  w3 *= threeComboMult;

  const tacticPull = 1 - autonomy * 0.45;
  const tr = off.tactic?.threeRate ?? 1;
  w3 *= 0.75 + tr * 0.35 * tacticPull;
  // 内线进攻 / 二次进攻：抬油漆区权重
  const paintBias = Number(off.tactic?.paintBias) || 0;
  if (paintBias > 1) wPaint *= paintBias;
  w3 *= Number(off.tactic?.threeSqueeze) || 1; // B23: was derived from paintBias; now its own field
  // B23: the per-tactic extras (crash boards x1.12 paint, twin towers x1.18 paint / x0.82 three) live in the tactic data
  wPaint *= Number(off.tactic?.paintExtra) || 1;
  w3 *= Number(off.tactic?.threeExtra) || 1;
  if (lock > 0.4 && attack === "auto") {
    if (tr >= 1.15) w3 *= 1 + lock * 0.3;
    if (tr <= 0.9) {
      w3 *= 1 - lock * 0.3;
      wPaint *= 1 + lock * 0.25;
    }
  }

  // Hunt green light still can't invent threeTend for bricklayers
  const hunt = offenseHuntLevel(off.coach, p, off);
  if (hunt > 0.5 && threeTend < 25) w3 *= 0.35;

  // Shape the final three-point share toward the real one. The weights above are a long stack of multipliers (style, weak side, orders, tactic, form...),
  // so a shooter's share saturates: per player the ranking was right (correlation 0.85) but the spread was not. Real three-point share of shots vs the
  // simulated one (scripts/measure/three-rate-pairing.mjs, same players, paired seeds): top third of real shooters 44% real vs 66% simulated, middle third
  // 18% vs 14%, and by era 2008 x1.51, 2022 x1.41, 1996 x1.31 but 2001 x0.64 and 1986 x0.16. The deviation is linear in logit space, so the share is
  // mapped p' = sigmoid(THREE_SHARE_SLOPE * logit(p) + THREE_SHARE_SHIFT): high shares are pulled down, low and middle ones up. Not applied to the deliberate
  // end-of-game chase for a three. Result: top third x1.15, middle x0.84, eras 0.5-1.2 of real, per-player correlation 0.85 -> 0.90, and the
  // per-player three-point percentage correlation 0.30 -> 0.42.
  // B35 §30: the global mapping alone could not fix per-player outliers — Miller stayed at ~69% vs 43% real, while Byron Scott (attribute-implied
  // share already at his real 34%) barely moved under an attribute-level anchor: the inflation is in the context stack (kick-outs, weak side, orders),
  // which lifts the TAKEN share far above the attribute-implied one. So the anchor lives here, on the FINAL share: blend the shaped share toward the
  // player's own real 3PA share (raw.tpa/raw.fga) in logit space, weight THREE_SHARE_ANCHOR. Context still moves the final share, damped by (1 - anchor).
  // No raw volume (custom/generated players) → global shaping only.
  // wPaint + wMid > 0: a threes-only profile has p3 = 1, logit(1) = Infinity and w3 became Infinity * 0 = NaN (every shot fell to "mid").
  if (!sideCtx?.lateChaseNeedThree && w3 > 0 && wPaint + wMid > 0) {
    const p3 = w3 / (w3 + wPaint + wMid);
    let shaped = 1 / (1 + Math.exp(-(THREE_SHARE_SLOPE * Math.log(p3 / (1 - p3)) + THREE_SHARE_SHIFT)));
    const rawFga = p.raw?.fga || 0;
    if (rawFga > 0) {
      const realShare = clamp(p.raw.tpa / rawFga, 0.03, 0.8);
      const logit = (x) => Math.log(x / (1 - x));
      shaped = 1 / (1 + Math.exp(-((1 - THREE_SHARE_ANCHOR) * logit(shaped) + THREE_SHARE_ANCHOR * logit(realShare))));
    }
    w3 = (shaped / (1 - shaped)) * (wPaint + wMid);
  }

  const sum = w3 + wPaint + wMid;
  let r = rnd() * Math.max(sum, 0.01);
  if (r < w3) return { zone: "three", pts: 3, weakSide };
  r -= w3;
  if (r < wPaint) return { zone: "paint", pts: 2, weakSide };
  return { zone: "mid", pts: 2, weakSide };
}

/**
 * A single `defense` rating has to stand in for both rim protection/post D and 25-foot closeout
 * discipline, but those are genuinely different skills -- a dominant low-post anchor (Duncan,
 * Robinson, Gobert-style) is not automatically a real wing defender just because the number is
 * high. This discounts how much of a traditional big's `defense` rating actually transfers to a
 * jump shot away from the rim; `speed` (mobility) recovers up to half of that discount, since a
 * switchable modern big keeps more of it than a lumbering rim-only one, but it never recovers
 * all of it -- closing out on a shooter is a skill in itself, not just foot speed.
 *
 * This is what actually punishes a jumbo, multi-center lineup (Duncan/Robinson/Towns/Gobert-type
 * frontcourts): with 3-4 true bigs on the floor, pickDefender() ends up assigning one of them to
 * guard a shooter far more often than a balanced lineup would (their otherwise-elite `defense`
 * rating can easily outweigh a guard's, even through the position mismatch penalty), and THAT
 * specific matchup now actually bites instead of being treated as a tough post defender's shot.
 */
function perimeterDefenseRating(defender, zone) {
  if (!zone || zone === "paint") return defender.interiorDef ?? defender.defense; // rim/post D fully counts near the rim
  // R84: prefer the scouted perimDef attribute (derived from real steal rate + mobility,
  // not recomputed on the fly) -- fall back to the old runtime discount for any player
  // object saved before that field existed (old save snapshots).
  if (defender.perimDef != null) return defender.perimDef;
  const pos = defender.playPos || defender.pos;
  if (pos !== "C" && pos !== "PF") return defender.defense;
  const discount = pos === "C" ? 0.4 : 0.25;
  const mobility = clamp(((defender.speed || 50) - 50) / 40, 0, 1);
  return defender.defense * (1 - discount * (1 - mobility * 0.5));
}

export function calcOpenness(baller, defender, off, def, plan, sideCtx = null, shot = null) {
  const defPress = defensePressLevel(def.coach);
  const hunt = offenseHuntLevel(off.coach, baller, off);
  const perimDef = perimeterDefenseRating(defender, shot?.zone);
  // switch_all / zone_drop answer the action they face (defenseCoverage.js); `keep` is 1 for every other defense, so the sums below are unchanged.
  const coverage = coverageOf(def.tactic) || plan?.pnrCoverage || null; // AC7: coach-chosen coverage when the tactic carries none
  const cov = coverageCtx(sideCtx);
  const keep = screenKeep(coverage, cov);
  let open =
    0.45 +
    (baller.speed - defender.speed) * 0.002 +
    (baller.iq - defender.iq) * 0.0015 +
    off.fit * 0.002 -
    perimDef * 0.0025 -
    (def.tactic.defense - 1) * 0.15 +
    (off.chem - 50) * 0.001 +
    skillOpennessDelta(baller, defender, off) +
    skillDefCaptainOpenPenalty(def.onCourt);
  // Weak-side spot: help already gone — more open for real shooters
  if (sideCtx?.weakSide) {
    const threeTend = baller.threeTend ?? 30;
    if (threeTend >= 45) open += 0.06;
    else if (threeTend < 20) open -= 0.02; // post big on weak side still crowded / awkward
    else open += 0.03;
  }
  // Passer + confident scorer: teammates auto cut / clear space
  if (sideCtx?.kickedOut) {
    const organizer = (off.onCourt || []).find((x) => x.id === sideCtx.organizerId) || null;
    open += formSpacingBonus(baller, organizer);
    // 传球魔术：分球找到更大空位（此前该技能在模拟器里没有任何效果）
    if ((organizer?.skills || []).includes("dime_dropper")) open += 0.05;
    // 挡拆高手：挡拆分球找到更大空位（顺下接球、分球射手都算）
    if (sideCtx.scheme === "pnr" && (organizer?.skills || []).includes("pnr_master")) open += 0.05 * keep;
    open += (formTactical(baller) - 50) * 0.00035;
  }
  open += pnrOpenBonus(baller, sideCtx?.pnr, { kickedOut: !!sideCtx?.kickedOut }); // a slipped screen leaves its man open
  open += coverageOpen(coverage, cov, { zone: shot?.zone });
  // 挡拆 / 突破分球：压缩禁区 → 射手大空位；持球中投口袋也更干净
  if (sideCtx?.scheme === "drive_kick" || sideCtx?.scheme === "pnr") {
    // 挡拆高手：挡拆发起者自己终结（持球中投）更干净
    if (sideCtx.scheme === "pnr" && (baller.skills || []).includes("pnr_master")) open += 0.05 * keep;
    if (sideCtx.kickedOut && isFloorShooter(baller)) {
      open += sideCtx.scheme === "drive_kick" ? 0.1 : 0.085 * keep;
    } else if (sideCtx.scheme === "pnr" && !sideCtx.kickedOut && isMidHandler(baller)) {
      open += 0.055 * keep; // pull-up / short mid after screen
    } else if (sideCtx.kickedOut && ["C", "PF"].includes(baller.playPos || baller.pos)) {
      open += 0.04 * keep; // roll dunk window
      if ((baller.skills || []).includes("lob_finisher")) open += 0.07 * keep;
      else if ((baller.skills || []).includes("spring_board")) open += 0.04 * keep;
    }
  }
  // 弹跳型中锋拉空间：自己吃空接窗；队友因协防被扯开
  {
    const springBig = isSpringySpacer(baller)
      ? baller
      : onCourtSpringyBig(off.onCourt, baller?.id);
    if (springBig) {
      const ath = springAthleteScore(springBig);
      const passer =
        sideCtx?.kickedOut && sideCtx.organizerId
          ? (off.onCourt || []).find((x) => x.id === sideCtx.organizerId)
          : (off.onCourt || []).find((x) => x.id !== springBig.id && isQualityPasser(x));
      if (passer && isQualityPasser(passer)) {
        if (baller.id === springBig.id) {
          // 顺下/短滚自己的空位
          open += 0.045 + ath * 0.00055;
          if (sideCtx?.kickedOut) open += 0.06;
        } else if (isFloorShooter(baller) || (baller.threeTend || 0) >= 42) {
          // 大个子切入扯防守 → 弱侧/外线空间
          open += 0.035 + ath * 0.0004;
          if (sideCtx?.kickedOut) open += 0.025;
        }
      }
    }
  }
  // Teammate gravity opens looks; defender switchability closes them
  const gravity = avg(off.onCourt.map((p) => p.intangibles?.gravity || 50));
  open += (gravity - 50) * 0.0012;
  open -= ((defender.intangibles?.switchability || 50) - 50) * 0.001;
  open += (off.temp.offense || 0) - (def.temp.defense || 0);
  if (baller.orders?.action === "drive_kick" || baller.orders?.usage === "organize") {
    open += 0.03 + (baller.pass || 50) * 0.00035;
  }
  if (baller.orders?.action === "pnr") {
    open += (0.025 + (baller.pass || 50) * 0.0002) * keep;
  }
  if (defender.orders?.defFocus === "onball") open -= 0.055;
  if (defender.orders?.defFocus === "deny") open -= 0.05;
  if (defender.orders?.defFocus === "allout") open -= 0.07;
  if (defender.orders?.defFocus === "help") open -= 0.025;
  // Pack the paint concedes the kick-out: collapsing inside leaves shooters open.
  // Only when the ball actually moved (kicked out) — packing does not gift
  // standstill jumpers, and it never applies to paint finishes themselves.
  if (def.tactic?.packPaint && sideCtx?.kickedOut && shot?.zone !== "paint") open += 0.08;
  if ((defender.orders?.usage || "auto") === "defend") open -= 0.025;
  if ((defender.orders?.usage || "auto") === "hustle") open -= 0.03;
  if (isAllOutDefense(defender)) open -= 0.02;
  // D press shrinks space; gassed defenders leak open (stamina delays the leak)
  open -= defPress * 0.07;
  const defFatM = fatiguePerfMult(defender);
  if (defPress > 0.35 && defFatM < 0.98) {
    open += defPress * (1 - defFatM) * 0.22;
  }
  // High hunt with offense-heavy cast finds cracks faster
  const share = lineupOffenseShare(off.onCourt);
  if (hunt >= 0.5 && share >= 0.55 && playerOffenseSkill(baller) >= 80) {
    open += hunt * share * 0.045;
  }
  // AC7 blitz pays the double-team price exactly: handler -0.14 open, the
  // man the second defender left leaks open scaled by his offence.
  const blitzTarget = plan?.pnrCoverage === "blitz" && cov.scheme === "pnr" && cov.screenReal && !cov.kickedOut;
  const blitzLeak = plan?.pnrCoverage === "blitz" && cov.scheme === "pnr" && cov.screenReal && cov.kickedOut;
  if (plan?.targetId === baller.id) {
    if (plan.scheme === "focus") open -= 0.07;
    if (plan.scheme === "double") open -= 0.14;
    if (plan.scheme === "bump") open -= 0.04;
  } else if (plan?.scheme === "double") {
    open += DOUBLE_TEAM.leakOpen * doubleLeakScale(baller); // he is doubling someone else: this man is left alone
  }
  if (blitzTarget && plan?.scheme !== "double") open -= 0.14;
  else if (blitzLeak && plan?.scheme !== "double") open += DOUBLE_TEAM.leakOpen * doubleLeakScale(baller);
  return clamp(open, 0.08, 0.92);
}

/**
 * A normal lineup carries at most two bigs who cannot shoot (a center and a power forward). A season card's
 * paint% was earned with shooters and ball handlers around the player, which is what keeps the paint open;
 * put three, four or five non-shooting bigs on the floor together and that is gone: the defense packs the
 * paint and sags off everyone. Before this, nothing in the shot model noticed: a five-center lineup shot
 * ~67% against a five-out defense (1.46 points per shot, against 1.23 for a balanced lineup of equal
 * strength) and the only cost was a 0.2% fit penalty, so "play five out against them" did not work.
 *
 * Counted by natural position (`pos`), not `playPos`: a center slotted at the wing is still a center.
 * A big who shoots (a stretch four) is a spacer, not a cost. Threes are not affected: they are exactly the
 * shots a packed paint gives up.
 */
export const NORMAL_NON_SHOOTING_BIGS = 2;
export const PAINT_CROWD_PER_BIG = 0.035;
export function paintCrowdPenalty(onCourt, zone) {
  if (zone === "three" || !onCourt?.length) return 0;
  const clogging = onCourt.filter((p) => ["C", "PF"].includes(p.pos) && !isFloorShooter(p)).length;
  const extra = Math.max(0, clogging - NORMAL_NON_SHOOTING_BIGS);
  return extra * PAINT_CROWD_PER_BIG * (zone === "paint" ? 1 : 0.5);
}

export function calcMakeProb(baller, shot, open, off, def, defender, plan, momentum = null, gameCtx = {}) {
  const coverage = coverageOf(def.tactic) || plan?.pnrCoverage || null; // AC7: coach-chosen coverage when the tactic carries none
  const keepMk = screenKeep(coverage, gameCtx.cov);
  // Start from zone FG% with a slight haircut — raw season % already assumes real contests
  let base =
    (shot.zone === "three" ? baller.threeFg : shot.zone === "paint" ? baller.paintFg : baller.midFg) *
    0.9;
  // The player's real zone % already includes the real game's looks, fatigue, tactics and team context, and the terms below add all of that again (open
  // look, kick-outs, pick and roll, skills, form, morale, chemistry, fit). Measured over six eras the stack added +5.8 points in the paint, +6.2 from the
  // mid-range and +9.2 from three, and 91% of threes were pinned at the 45% ceiling, so a 35% and a 42% shooter both shot 45-47% (per-player correlation
  // -0.25). Taking the average stack back off at the start makes the average shot equal the player's real percentage; the terms keep their relative
  // differences (an open look is still better than a contested one) and the ceiling stops being the whole answer. Calibrated on paired fixed seeds
  // (scripts/measure/shooting-pairing.mjs). The offsets were re-fitted once the fouled-miss accounting was fixed (see the fga line in the miss branch): with
  // phantom attempts out of the denominator the true FG% was 4.7 points above real, not 0.5. Now FG% 48.7 (real 48.2), 3P% 36.5 (36.5), points 104.8 (103.6).
  base -= ZONE_STACK_OFFSET[shot.zone] ?? 0;
  base += (open - 0.45) * 0.16;
  // R84: a clean/kicked-out look is a catch-and-shoot shot, a contested or self-created one is
  // off-the-dribble -- same raw three%/mid% doesn't mean the same guy is equally good at both
  // (a spot-up shooter and a pull-up artist can share a shooting percentage and still be very
  // different players). Falls back to the plain three/mid rating for old save snapshots that
  // predate catchShoot/offDribble.
  const isCatchAndShoot = shot.zone !== "paint" && (open >= 0.55 || gameCtx.kickedOut);
  const specialized =
    shot.zone === "paint"
      ? null
      : isCatchAndShoot
        ? baller.catchShoot
        : baller.offDribble;
  const skill =
    specialized != null
      ? specialized
      : shot.zone === "three"
        ? baller.three
        : shot.zone === "paint"
          ? baller.paint
          : baller.mid;
  base += (skill - 75) * 0.00055;
  const tough = baller.intangibles?.toughness || 50;
  // Fatigue curve: ~60 slight, ~80 slide, ~100 brick festival — iron lungs resist
  const fatM = fatiguePerfMult(baller);
  base *= fatM;
  if (fatM < 1) base += (1 - fatM) * (tough / 100) * 0.045; // tough softens deep gas a bit
  const create = baller.intangibles?.shotCreation || 50;
  if (open < 0.4) base += (create - 50) * 0.0009;
  const kill = baller.intangibles?.killerInstinct || 50;
  base += (kill - 50) * 0.00025;
  base += formMakeBonus(baller);
  // 比赛节奏拨档：降速加命中、提速减命中
  if (gameCtx.tempoMakeBonus) base += gameCtx.tempoMakeBonus;
  // Confident scorers finish contested looks a bit more willingly/cleanly
  if (open < 0.42) base += (formConfidence(baller) - 50) * 0.00025;
  // B35 §31: cap the passive skill stack on threes. A star's real threeFg already
  // prices his skill; rainmaker + splash_spot + big_heart stacking additively
  // (+8.6pt on Miller) double-counts it and pins multi-skill shooters far above
  // their real percentage. The cap binds on stacked shooters and leaves
  // single-skill role players alone.
  const skillBonus = skillMakeBonus(baller, shot, {
    quarter: gameCtx.quarter ?? 1,
    scoreDiff: gameCtx.scoreDiff ?? 0,
    open,
    onCourt: off?.onCourt || gameCtx.onCourt || null,
  });
  base += shot.zone === "three" ? Math.min(skillBonus, THREE_SKILL_BONUS_CAP) : skillBonus;
  // Signature proc: big bump, still not a guaranteed make
  if (gameCtx.sigMakeBoost) base += gameCtx.sigMakeBoost;
  // Star Surge: a small lift on his own shots, and unlike a signature proc it does NOT raise the caps below, so a star on fire is still capped like anyone.
  if (gameCtx.surgeBoost) base += gameCtx.surgeBoost;
  // The quality of a real screen he set (opt-in; see engine/pnrPlan.js): signed, so a poor screener costs.
  if (gameCtx.screenBoost) base += gameCtx.screenBoost;
  if (gameCtx.setupBoost) base += gameCtx.setupBoost;
  if (gameCtx.offBallBoost) base += gameCtx.offBallBoost;
  // 挡拆/突破分球制造的优质出手
  const scheme = gameCtx.scheme;
  if (scheme === "pnr" || scheme === "drive_kick") {
    if (shot.zone === "three" && gameCtx.kickedOut && isFloorShooter(baller)) {
      base += scheme === "drive_kick" ? 0.055 : 0.045 * keepMk;
    }
    if (shot.zone === "mid" && isMidHandler(baller) && (scheme === "pnr" || !gameCtx.kickedOut)) {
      // 会中投的持球人：挡拆后中距离口袋球更好打
      base += (0.05 + Math.max(0, (baller.mid || 50) - 70) * 0.0012) * keepMk;
    }
    if (shot.zone === "paint" && gameCtx.kickedOut && ["C", "PF"].includes(baller.playPos || baller.pos)) {
      base += 0.03 * keepMk;
    }
  }
  // 多塔阵破绽：3-4个真中锋同时在场时，defense 评分碾压后卫的大个子常常被派去守射手
  // （pickDefender 只按总 defense + 轻微位置罚分权重，错位常常照样赢），但禁区防守力
  // 不等于外线盯防——传统内线被拉出禁区领防跳投时，命中率要比防守方 defense 评分暗示的更高；
  // mobility 只能部分弥补（换防型现代内线吃亏少一些），不会完全抵消。直接加在 base 上，
  // 不走 calcOpenness 的 open（那条通路系数太小，不足以在整场命中率上体现出来）。
  let bigMismatch = 0;
  if (shot.zone !== "paint" && ["C", "PF"].includes(defender.playPos || defender.pos)) {
    const isCenter = (defender.playPos || defender.pos) === "C";
    const mismatchBase = isCenter ? 0.05 : 0.03;
    const mobility = clamp(((defender.speed || 50) - 50) / 40, 0, 1);
    const bonus = mismatchBase * (1 - mobility * 0.5);
    bigMismatch = bonus * (shot.zone === "three" ? 1 : 0.5) * (isFloorShooter(baller) ? 1.1 : 0.85) * bigMismatchMult(coverage, gameCtx.cov);
    base += bigMismatch;
  }
  base *= personalityOnPlay(baller, off.chem, off.onCourt, {
    coach: off.coach,
    tactic: off.tactic,
    primaryId: gameCtx.primaryId ?? off.gameplan?.offenseFocusId ?? null,
  });
  // Momentum: team on a run shoots better
  if (momentum?.side === off.side && momentum.points >= 6) {
    base += Math.min(0.06, momentum.points * 0.004);
  } else if (momentum?.side === def.side && momentum.points >= 8) {
    base -= 0.02;
  }
  base *= 1 + (off.tactic.offense - 1) * 0.28;
  base *= 1 - (def.tactic.defense - 1) * 0.4;
  base *= 1 + (off.morale - 50) * 0.0009;
  base *= 1 + (off.fit - 50) * 0.0008;
  base *= 1 + (off.chem - 50) * 0.0007;
  base *= 1 + (off.temp.offense || 0) * 0.7;
  base *= 1 - (def.temp.defense || 0) * 0.85;
  // Live feel / mood (keep present, don't balloon eFG%)
  base *= 1 + (baller.hot || 0) * 0.008 * skillHotEffectMult(baller); // 神经刀：热时更热，冷时更冷
  base *= 1 + ((baller.mood ?? 50) - 50) * 0.001;
  // Philosophy: hunt opportunities (not flat make buff)
  const hunt = offenseHuntLevel(off.coach, baller, off);
  const defPress = defensePressLevel(def.coach);
  const offSkill = playerOffenseSkill(baller);
  const share = lineupOffenseShare(off.onCourt);
  if (hunt >= 0.45 && offSkill < 74) {
    // Weak / defense-first players hunting bricks
    base -= (0.035 + ((76 - offSkill) / 100) * 0.14) * hunt;
  } else if (hunt >= 0.45 && offSkill >= 82 && share >= 0.5) {
    // Offense-heavy cast + high hunt = lethal opportunity taking
    base += 0.012 * hunt * share + (offSkill - 82) * 0.00015 * hunt;
  }
  // D press contests more shots (tired low-stamina defenders contest worse — open already leaks)
  base -= defPress * 0.03;
  // Obscure / high-autonomy staff: occasional spark for stars & prospects
  const spark = applyCoachSpark(baller, off);
  if (spark > 0) base += spark;
  // 错位下盘顶防：壮硕顶瘦高 → 一定几率让投篮失去准心
  if (
    plan?.scheme === "bump" &&
    plan?.targetId === baller.id &&
    defender &&
    isSturdy(defender) &&
    (isLanky(baller) || (baller.strength || 50) + 12 < (defender.strength || 50))
  ) {
    const bumpChance = clamp(
      0.28 + ((defender.strength || 50) - (baller.strength || 50)) * 0.008,
      0.22,
      0.55
    );
    if (rnd() < bumpChance) {
      base -= rand(0.045, 0.11);
      baller._bumpCold = true;
    }
  }
  // AC7 blitz: the same double-team make price and leak, on the PnR handler
  // and the man his second defender left (see calcOpenness).
  const blitzTargetMk = plan?.pnrCoverage === "blitz" && gameCtx.cov?.scheme === "pnr" && gameCtx.cov.screenReal && !gameCtx.cov.kickedOut;
  const blitzLeakMk = plan?.pnrCoverage === "blitz" && gameCtx.cov?.scheme === "pnr" && gameCtx.cov.screenReal && gameCtx.cov.kickedOut;
  if ((plan?.scheme === "double" && plan?.targetId === baller.id) || (blitzTargetMk && plan?.scheme !== "double")) {
    base -= 0.03;
    // 独狼硬解包夹：额外掉准，仍不愿传球
    if ((baller.skills || []).includes("lone_wolf")) base -= 0.04;
  } else if (plan?.scheme === "double" || blitzLeakMk) {
    base += DOUBLE_TEAM.leakMake * doubleLeakScale(baller); // the double left this shooter alone
  }
  base += coverageMake(coverage, gameCtx.cov, { zone: shot.zone, baller, defender });
  if (shot.zone === "paint") {
    base += (baller.strength - 70) * 0.0005;
    // Pack the paint: collapsing inside makes the rim crowded.
    if (def.tactic?.packPaint) base -= 0.07;
    // Rim-protection depth: each additional big on the floor helps a little.
    // (Symmetric: a 5-big team also protects its own rim better.)
    const defBigs = (def.onCourt || []).filter((p) => ["C", "PF"].includes(p.playPos || p.pos)).length;
    base -= Math.min(3, Math.max(0, defBigs - 1)) * 0.01;
    // Signature paint moves (霸王步/泰山压顶等) can climb higher — still not automatic
    base = Math.min(base, gameCtx.sigMakeBoost ? 0.8 : 0.68);
  }
  if (shot.zone === "mid") {
    base = Math.min(base, gameCtx.sigMakeBoost ? 0.72 : 0.52 + bigMismatch * 0.5);
  }
  if (shot.zone === "three") {
    // The 45% league-env ceiling below exists to keep a normally-defended three realistic, but
    // it would also swallow the big-mismatch bonus above whenever the shooter's otherwise
    // already near it -- exactly the case we're trying to reward. Let that one specific
    // matchup push a bit past the normal cap instead of being thrown away by it.
    // B35 §31: the signature ceiling lift is 0.52, not 0.62. A 0.62 lift let a star's
    // trademark three (splash_spot fires on 25% of Miller's threes) sit far above his
    // real percentage and pinned his season 3P% near 50%; 0.52 still rewards the
    // signature look without letting it carry the whole line.
    base = Math.min(base, gameCtx.sigMakeBoost ? 0.52 : 0.45 + bigMismatch);
  }
  // Applied after the zone ceilings on purpose: a lineup already pinned at the ceiling must still pay for it.
  base -= paintCrowdPenalty(off.onCourt, shot.zone);
  // Time-travel coach's tactician perk (career/coachPerks.js). After the zone ceilings too, or it
  // would vanish for every shooter already pinned there; fit is no hook for it (clamped at 96, often maxed).
  base *= 1 + (Number(off.coach?.staffShot) || 0);
  // League-env ceiling: keep team PPP near modern NBA (~1.10–1.15)
  return clamp(base, 0.1, gameCtx.sigMakeBoost ? 0.82 : 0.68);
}

/** Rookie/obscure coaches aren't strictly worse — they can unlock stars & potential. */
function applyCoachSpark(baller, off) {
  const coach = off.coach;
  if (!coach) return 0;
  const autonomy = coach.playerAutonomy ?? 40;
  const sparkStat = coach.sparkPotential ?? 40;
  if (autonomy < 55 && sparkStat < 55) return 0;
  const growth = baller.intangibles?.growthPotential ?? baller.growth ?? 50;
  const star = Math.max(baller.scoring, baller.intangibles?.killerInstinct || 50);
  const eligible = growth >= 62 || star >= 82 || (baller.tags || []).some((t) => /潜力|新秀|成长/.test(t));
  if (!eligible) return 0;
  // Chance scales with autonomy+spark; payoff is a small make-prob bump (奇效)
  const chance = clamp((autonomy * 0.004 + sparkStat * 0.0035) * (growth / 100), 0.04, 0.28);
  if (rnd() > chance) return 0;
  return rand(0.018, 0.045) * (0.7 + sparkStat / 100);
}

function shotLabel(shot, open, lang = "zh") {
  if (lang === "en") {
    const space = open > 0.7 ? "wide-open" : open > 0.45 ? "semi-open" : "heavily contested";
    const z = shot.zone === "three" ? "three" : shot.zone === "paint" ? "at the rim" : "mid-range";
    const side = shot.weakSide ? "weak-side " : "";
    return `${side}${space} ${z}`;
  }
  const space = open > 0.7 ? "空位" : open > 0.45 ? "半空位" : "强干扰";
  const z = shot.zone === "three" ? "三分" : shot.zone === "paint" ? "篮下" : "中距离";
  const side = shot.weakSide ? "弱侧" : "";
  return `${side}${space}${z}`;
}

function pickLine(lines) {
  if (!lines?.length) return "";
  return lines[Math.floor(rnd() * lines.length)];
}

/**
 * 文字播报：带上防守人 + 错位/强打/虚晃暴扣等情境。
 * 例：「霍华德强打米尔萨普得手，虚晃起来，暴扣」
 *     「约基奇错位打德里克·罗斯，低位翻身打进」
 */
function matchupFeedStory(baller, defender, shot, open, finishLabel, { made = true, fouled = false, lang = "zh" } = {}) {
  const en = lang === "en";
  const bn = baller?.name || (en ? "the offense" : "进攻方");
  const finish = finishLabel || shotLabel(shot, open, lang);
  if (!defender?.name) {
    if (fouled) return en ? `${bn} — ${finish}, fouled on the attempt` : `${bn} ${finish} 出手被侵`;
    return made
      ? en
        ? `${bn} — ${finish}, good`
        : `${bn} ${finish} 命中`
      : en
        ? `${bn} — ${finish}, no good`
        : `${bn} ${finish} 不中`;
  }
  const dn = defender.name;
  const bPos = baller.playPos || baller.pos || "";
  const dPos = defender.playPos || defender.pos || "";
  const htGap = estHeightCm(baller) - estHeightCm(defender);
  const strGap = (baller.strength || 50) - (defender.strength || 50);
  const spdGap = (baller.speed || 50) - (defender.speed || 50);
  const bigOnGuard = ["C", "PF"].includes(bPos) && ["PG", "SG"].includes(dPos);
  const guardOnBig = ["PG", "SG"].includes(bPos) && ["C", "PF"].includes(dPos);
  const paint = shot?.zone === "paint";
  const mid = shot?.zone === "mid";
  const three = shot?.zone === "three";

  let setup;
  if (bigOnGuard || (htGap >= 12 && ["C", "PF"].includes(bPos))) {
    setup = en
      ? pickLine([`mismatch on ${dn}`, `posts the mismatch vs ${dn}`, `big-on-small, hunting ${dn}`, `calls out ${dn} on the switch`])
      : pickLine([`错位打${dn}`, `错位单打${dn}`, `低位错位收拾${dn}`, `大打小点名${dn}`]);
  } else if (guardOnBig && spdGap >= 8) {
    setup = en
      ? pickLine([`small-on-big, blows by ${dn}`, `speed mismatch past ${dn}`, `crosses up the taller ${dn}`])
      : pickLine([`小打大晃开${dn}`, `速度错位过掉${dn}`, `面对高大的${dn}变向`]);
  } else if (strGap >= 12 && paint) {
    setup = en
      ? pickLine([`bullies ${dn}`, `overpowers ${dn}`, `shoulders through ${dn}`, `bodies ${dn} inside`])
      : pickLine([`强打${dn}`, `吨位碾压${dn}`, `肉搏顶开${dn}`, `硬凿${dn}`]);
  } else if (htGap >= 8 && paint) {
    setup = en
      ? pickLine([`height advantage on ${dn}`, `shoots over the smaller ${dn}`, `rises over ${dn}`])
      : pickLine([`身高优势打${dn}`, `高打低收拾${dn}`, `顶着${dn}起跳`]);
  } else if (spdGap >= 12) {
    setup = en
      ? pickLine([`blows by ${dn}`, `first step past ${dn}`, `speeds clear of ${dn}`])
      : pickLine([`速度甩开${dn}`, `第一步过掉${dn}`, `加速甩开${dn}`]);
  } else if (open < 0.36) {
    setup = en
      ? pickLine([`forces it over ${dn}`, `shoots over ${dn}'s contest`, `smothered by ${dn}`])
      : pickLine([`硬解${dn}`, `在${dn}头顶强投`, `贴身对抗${dn}`]);
  } else if (open >= 0.62) {
    setup = en
      ? pickLine([`shakes free of ${dn}`, `loses ${dn}`, `creates space from ${dn}`])
      : pickLine([`整开${dn}`, `摆脱${dn}`, `晃开${dn}`]);
  } else {
    setup = en
      ? pickLine([`matched with ${dn}`, `works on ${dn}`, `goes at ${dn}`])
      : pickLine([`对位${dn}`, `盯防下打${dn}`, `顶着${dn}`]);
  }

  const dunkish = /暴扣|灌篮|砸筐|劈扣|钉板|起飞|泰山压顶|dunk|slam|poster|alley-oop/i.test(finish);
  const layupish = /上篮|拉杆|挑篮|抛投|穿花|欧洲步|layup|finger roll|floater|euro/i.test(finish);
  const postish = /强打|翻身|低位|霸王|梦幻|柔拨|指尖|post|fadeaway|hook/i.test(finish);

  let action = finish;
  if (made && dunkish) {
    action = en
      ? pickLine([`pump-fake, rises — ${finish}`, `fake, then ${finish}`, `takes off — ${finish}`, `double-clutch fake — ${finish}`, finish])
      : pickLine([`虚晃起来，${finish}`, `假动作后${finish}`, `起跳${finish}`, `连着虚晃，${finish}`, finish]);
  } else if (made && layupish) {
    action = en
      ? pickLine([`crosses over — ${finish}`, `squeezes inside — ${finish}`, `dips the shoulder — ${finish}`, finish])
      : pickLine([`变向后${finish}`, `挤进去${finish}`, `探肩${finish}`, finish]);
  } else if (made && paint && (strGap >= 10 || postish)) {
    action = en
      ? pickLine([`turnaround in the post — good`, `backs him down and scores`, `${finish}`, `fake and power finish — good`])
      : pickLine([`低位翻身打进`, `背身挤进`, `${finish}`, `虚晃后强打打进`]);
  }

  if (fouled) {
    return en
      ? pickLine([
          `${bn} ${setup} — ${finish}, fouled on the shot`,
          `${bn} vs ${dn}: ${finish}, draws the foul`,
          `${dn} reaches in on ${bn} — ${finish}, fouled`,
        ])
      : pickLine([
          `${bn}${setup}，${finish}出手被侵`,
          `${bn}打${dn} ${finish} 造犯规`,
          `${dn}防${bn}下手，${finish}被侵`,
        ]);
  }

  if (made) {
    if (paint && (dunkish || strGap >= 10 || bigOnGuard)) {
      return en
        ? pickLine([`${bn} ${setup} — scores, ${action}`, `${bn} ${setup}, ${action} — good`, `${bn} on ${dn} — ${action}`])
        : pickLine([`${bn}${setup}得手，${action}`, `${bn}${setup}，${action}得手`, `${bn}对位${dn}，${action}`]);
    }
    if (three) {
      return en
        ? pickLine([`${bn} over ${dn} — ${finish}, good`, `${bn} in ${dn}'s face — ${finish} falls`, `${bn} ${setup} — ${finish}, good`])
        : pickLine([`${bn}面对${dn} ${finish} 命中`, `${bn}在${dn}眼前 ${finish} 命中`, `${bn}${setup}，${finish}命中`]);
    }
    if (mid) {
      return en
        ? pickLine([`${bn} ${setup} — ${finish}, good`, `${bn} vs ${dn} — ${finish} falls`, `${bn} pulls up over ${dn} — ${finish}, good`])
        : pickLine([`${bn}${setup}，${finish}命中`, `${bn}对位${dn} ${finish} 打进`, `${bn}干拔甩开${dn}，${finish}命中`]);
    }
    return en
      ? pickLine([`${bn} ${setup} — ${finish}, good`, `${bn} vs ${dn} — ${finish}, good`])
      : pickLine([`${bn}${setup}，${finish}命中`, `${bn}对位${dn} ${finish} 命中`]);
  }

  // miss
  if (paint && (dunkish || strGap >= 8)) {
    return en
      ? pickLine([`${bn} ${setup} — ${finish}, no good`, `${dn} contests — ${bn}'s ${finish} rims out`, `${bn} on ${dn} — ${finish} clangs off`])
      : pickLine([`${bn}${setup}未果，${finish}不中`, `${dn}干扰下 ${bn} ${finish} 砸偏`, `${bn}打${dn} ${finish} 打铁`]);
  }
  return en
    ? pickLine([`${bn} ${setup} — ${finish}, no good`, `${dn} contests — ${bn}'s ${finish} misses`, `${bn} on ${dn} — ${finish} clangs off`])
    : pickLine([`${bn}${setup}未果，${finish}不中`, `${dn}干扰下 ${bn} ${finish} 不中`, `${bn}打${dn} ${finish} 打铁`]);
}

function weighted(arr, weightFn) {
  if (!arr?.length) return null;
  const weights = arr.map((x) => Math.max(0.01, Number(weightFn(x)) || 0.01));
  const sum = weights.reduce((a, b) => a + b, 0);
  let r = rnd() * sum;
  for (let i = 0; i < arr.length; i++) {
    r -= weights[i];
    if (r <= 0) return arr[i];
  }
  return arr[arr.length - 1];
}

function avg(a) {
  return a.reduce((x, y) => x + y, 0) / (a.length || 1);
}
function rand(a, b) {
  return a + rnd() * (b - a);
}
function flip(side) {
  return side === "home" ? "away" : "home";
}
function pct(p) {
  return `${Math.round(p * 100)}%`;
}

/**
 * Continuous bench recovery while game clock runs.
 * `usedSec` = seconds that just elapsed on this possession.
 */
function tickBenchRecovery(side, usedSec) {
  if (!side || !(usedSec > 0)) return;
  const restMin = usedSec / 60;
  for (const p of side.bench || []) {
    recoverPlayerByRestMinutes(p, restMin, 1.0);
    p.benchSinceElapsed = null; // synced continuously while sitting
  }
}

/** Settle accrued bench rest when a player checks back in. */
function applyBenchRecoveryForPlayer(p, sim) {
  if (!p || p.benchSinceElapsed == null || !sim) return;
  const sat = Math.max(0, (sim.elapsedSec || 0) - p.benchSinceElapsed);
  if (sat > 0) recoverPlayerByRestMinutes(p, sat / 60, 1.0);
  p.benchSinceElapsed = null;
}

/**
 * How fast a game gives fatigue back. The defaults are the engine's long-standing values; they are named so a measurement can move them (scripts/measure/minutes-gradient-s0.mjs).
 * `halfFlat` / `quarterFlat`: fatigue every player gets back at halftime / between quarters. `restScale`: stretches the minutes a full rest takes (8-14 min by stamina).
 * `wearPerMin` / `wearStart` / `wearCap`: see wearMult.
 */
/**
 * What a double team costs the side that plays it: the man it leaves. While the defence has doubled `plan.targetId`, every OTHER shooter gets a better look
 * (`leakOpen` added to his open chance) and makes a little more (`leakMake`). Until now a double only paid (target -0.14 open, -0.03 make) and cost nothing, which is why
 * the aggression dial was a free gain (docs/implementation/coach-personality-design.md). Exported so the measurement scripts can sweep it; 0 = the old engine.
 */
/**
 * B209: a man whose recommended orders are `usage: organize` (Draymond 2022, Snow 2001, Parker, Poole) got a pass-first chance up to 0.94, so he almost never shot:
 * 0.13x to 0.50x of his real FGA/36, the two organize groups at 0.66x and 0.46x (scripts/measure/orders-usage-pairing.mjs, 110 players, 240 games).
 * Capped at 0.5 they are 0.86x and 0.91x (Draymond 0.55x), their assists move TOWARD the real ones (1.15 -> 1.09, 1.05 -> 1.03), the other groups move by 0.02-0.07.
 * THE COST: the team's made threes fall, because a pass-first man fed the catch-and-shoot men (gamesim-calibration, 100 games a pairing, sim/real): 3PM 0.960 -> 0.942
 * at 0.5 (0.919 at 0.4, 0.953 at 0.6, 0.962 at 0.7); points 0.958 -> 0.959, FGA unchanged. 0.5 is the point that recovers most of the organizers for about half the
 * three-point loss that 0.4 costs. It is the organize usage only: a cap on every pass-first man also starved the low-aggression defenders (1.03x -> 0.85x).
 * A Reborn hero keeps the old chance (`rebornClone`): his fragment-earning games and his own orders were what the first attempt (everybody, 0.4) damaged.
 */
export const ORGANIZE_KICK_CAP = 0.5;
export const organizeKickCap = (baller, kickChance) => (baller && !baller.rebornClone && baller.orders?.usage === "organize" ? Math.min(kickChance, ORGANIZE_KICK_CAP) : kickChance);
export const DOUBLE_TEAM = { leakOpen: 0.05, leakMake: 0.012 };
/** Leaving a good shooter alone costs more than leaving a bad one: the leak scales with the shot-taker's own offence (80 = 1x, 60 = 0.33x, 95+ = 1.5x). Doubling a star whose teammates cannot shoot is cheap. */
export const doubleLeakScale = (shooter) => clamp((playerOffenseSkill(shooter) - 50) / 30, 0.2, 1.5);

export const FATIGUE_TUNING = { halfFlat: 35, quarterFlat: 15, restScale: 1, wearPerMin: 0.007, wearStart: 24, wearCap: 0.15 };

/** Minutes of rest that bring a man from spent to fresh: 8 for iron lungs, 14 for soft legs, times the game's rest scale. */
function fullRestMinutes(p) {
  return clamp(14 - (fatigueResist(p) - 35) * 0.055, 8, 14) * FATIGUE_TUNING.restScale;
}

function recoverPlayerByRestMinutes(p, restMin, benchMult = 1) {
  if (!(restMin > 0) || !p) return;
  const fullMins = fullRestMinutes(p);
  const rate = (100 / fullMins) * benchMult;
  p.fatigue = Math.max(0, (p.fatigue || 0) - restMin * rate);
}

/**
 * Fatigue recovery.
 * 中场固定回 35；节间（Q1→Q2 / Q3→Q4）固定回 15；
 * 暂停 / 死球仍只是小口喘息。
 */
function recoverFatigue(side, kind) {
  const moodAmt = kind === "timeout" ? 1 : kind === "half" ? 3 : kind === "quarter" ? 1 : 0;

  // 节间 / 中场：固定额度（不按体质放大）
  if (kind === "half" || kind === "quarter") {
    const flat = kind === "half" ? FATIGUE_TUNING.halfFlat : FATIGUE_TUNING.quarterFlat;
    for (const p of side.roster || []) {
      p.fatigue = Math.max(0, (p.fatigue || 0) - flat);
      if (moodAmt) p.mood = clamp((p.mood ?? 50) + moodAmt, 15, 95);
    }
    return;
  }

  const restMin = kind === "timeout" ? 0.7 : kind === "deadball" ? 0.25 : 1;
  const onIds = new Set((side.onCourt || []).map((p) => p.id));

  for (const p of side.roster || []) {
    const resist = fatigueResist(p);
    let rate = 100 / fullRestMinutes(p);
    const onCourt = onIds.has(p.id);
    if (onCourt && (kind === "timeout" || kind === "deadball")) rate *= 0.82;

    let amt = restMin * rate;
    if (kind === "timeout") amt = Math.min(amt, 2.2 + resist * 0.028);
    else if (kind === "deadball") amt = Math.min(amt, 1.0 + resist * 0.012);

    p.fatigue = Math.max(0, (p.fatigue || 0) - amt);
    if (moodAmt) p.mood = clamp((p.mood ?? 50) + moodAmt, 15, 95);
  }
}
