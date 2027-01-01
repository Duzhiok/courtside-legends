/**
 * GM5-S1 (B271): the front office's scouting of the coming draft class inside a managed career.
 *
 * The class can be scouted all season: rookieClassForYear is deterministic in (year, seed, size, generator), so the class shown
 * before the draft is exactly the class beginCareerDraft will draw (pinned by tests/careerScouting.test.js). Points and spending
 * are DERIVED (games the team has played, levels, workouts and interviews held), so the save stores only `management.scouting = {year, levels, workouts, interviews}` and there
 * is nothing to farm: talking to the board again changes nothing, only games played earn points.
 */
import { GAMES_PER_WEEK } from "../career/calendar.js";
import { canDo, requireCapability } from "../career/careerGuards.js";
import { isPlayersReady, PLAYERS } from "../data/players.js";
import { buildNaturalPicks, PROSPECT_GENERATOR, rookieClassForYear } from "../engine/leagueDraft.js";
import {
  clampLevel,
  nextLevelCost,
  pointsEarned,
  pointsSpent,
  SCOUTING_RULE,
  scoutReport,
} from "../engine/draftScouting.js";
import { WORKOUT_COST, WORKOUT_ROSTER_MIN, workoutRead } from "../engine/draftWorkout.js";
import { INTERVIEW_COST, interviewRead } from "../engine/draftInterview.js";

/** The one draft seed of a career's season (beginCareerDraft and the preview must agree). */
export function careerDraftSeed(career) {
  // B322: a null career/season (corrupt save) reads as the inert
  // "undefined:undefined:draft" instead of throwing; valid seeds unchanged.
  return `${career?.careerId}:${career?.season?.year}:draft`;
}

/** Scouting goes with taking part in the draft: the GM picks, the coach suggests (ADR-006 R4). */
export function canScout(career) {
  return canDo(career, "draft") || canDo(career, "suggestDraft");
}

/** A workout is played with the user's own players on both sides: the roster must be deep enough. */
export function rosterCanWorkout(career) {
  const roster = career.season?.teams?.[career.season?.userTeamId]?.players;
  return Array.isArray(roster) && roster.length >= WORKOUT_ROSTER_MIN;
}

let previewMemo = { key: null, pool: null, prospects: null };

function previewClass(career, players) {
  const seed = careerDraftSeed(career);
  const size = buildNaturalPicks(career.season).length;
  // The pool size is in the key: a class drawn from another pool is another class.
  // B322: PLAYERS is reassigned wholesale when the pool loads, so pool identity
  // joins the key -- a same-length replacement pool is another class too.
  const key = players ? null : `${seed}|${size}|${PROSPECT_GENERATOR}|${PLAYERS.length}`;
  if (key && previewMemo.key === key && previewMemo.pool === PLAYERS) return previewMemo.prospects;
  const prospects = rookieClassForYear(career.season.year, {
    seed,
    minimumSize: size,
    generator: PROSPECT_GENERATOR,
    ...(players ? { players } : {}),
  });
  if (key) previewMemo = { key, pool: PLAYERS, prospects };
  return prospects;
}

/**
 * The class the front office can scout right now, or null:
 * - before this season's draft opens: the preview of the round-1 class;
 * - during a scouted draft (stamped gm5-s1): the prospects still on the board (round 2 included);
 * - a finished draft, or a draft opened before B271 (no stamp, legacy board): nothing to scout.
 */
export function scoutingClass(career, { players } = {}) {
  if (!career?.season || !Number.isInteger(career.season.year) || !career.management) return null;
  const year = career.season.year;
  const draft = career.management.draft;
  if (draft && draft.year === year) {
    if (draft.status !== "in_progress" || draft.scouting !== SCOUTING_RULE) return null;
    // B322: a corrupt live board (non-array prospects, null/junk entries)
    // reads as the real prospects only; downstream reads prospectId raw.
    const prospects = (Array.isArray(draft.prospects) ? draft.prospects : [])
      .filter((prospect) => prospect && typeof prospect === "object" && prospect.prospectId != null);
    return { year, seed: draft.seed, live: true, prospects };
  }
  // No standings = no season to draw a class for (a bare fixture, a half-built save): nothing to scout rather than a throw.
  const standings = career.season.standings;
  if (!standings || typeof standings !== "object" || Array.isArray(standings)) return null;
  // A cold boot builds the card pool in the background: a class drawn from half of it is NOT the class the draft will draw
  // (QA caught it: the preview came out all-generated, then changed after a reload). Nothing to scout until the pool is whole.
  if (!players && !isPlayersReady()) return null;
  return { year, seed: careerDraftSeed(career), live: false, prospects: previewClass(career, players) };
}

/** Levels held for `year` ({prospectId: level}); another year's levels (last season's class) count as none. */
export function scoutingLevels(career, year) {
  const scouting = career?.management?.scouting;
  const levels = scouting?.year === year ? scouting.levels : null;
  return levels && typeof levels === "object" && !Array.isArray(levels) ? levels : {};
}

/** Workouts held for `year` ({prospectId: {line}}); another year's count as none. */
export function scoutingWorkouts(career, year) {
  const scouting = career?.management?.scouting;
  const held = scouting?.year === year ? scouting.workouts : null;
  return held && typeof held === "object" && !Array.isArray(held) ? held : {};
}

/** Interviews held for `year` ({prospectId: true}); another year's count as none. Only the fact is saved: what he says is read off his card. */
export function scoutingInterviews(career, year) {
  const scouting = career?.management?.scouting;
  const held = scouting?.year === year ? scouting.interviews : null;
  return held && typeof held === "object" && !Array.isArray(held) ? held : {};
}

/**
 * Why a one-per-prospect front-office action (a workout, an interview) cannot be taken right now, or null. `held(year)` is the saved record of that action,
 * `cost` its price in scouting points. Shared so the two cannot drift apart on who may act, on what, and when.
 */
export function scoutActionBlock(career, prospectId, { players, held, cost }) {
  if (!canScout(career)) return "role";
  const scoutable = scoutingClass(career, { players });
  if (!scoutable) return "no-class";
  if (!scoutable.prospects.some((prospect) => prospect?.prospectId === prospectId)) return "not-in-class";
  // B320: own key only -- "constructor"/"__proto__" must not read inherited values as a held action.
  const done = held(career, scoutable.year);
  if (Object.hasOwn(done, prospectId) && done[prospectId]) return "held";
  if (scoutingBudget(career, scoutable.year).available < cost) return "points";
  return null;
}

function gamesPlayed(career) {
  const record = career.season?.standings?.[career.season?.userTeamId];
  // B322: only a finite non-negative count is games played -- Infinity used
  // to mint earned=Infinity, negatives/strings passed through Number().
  const count = (value) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  return count(record?.w) + count(record?.l);
}

// B322: no real prospectId is a prototype key; a forged own "__proto__" /
// "constructor" / "prototype" level or workout must not count as spent.
const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const realKeys = (held) => Object.fromEntries(Object.entries(held).filter(([id]) => !PROTOTYPE_KEYS.has(id)));

/** {earned, spent, available}: all derived from games played, levels held and workouts held. */
export function scoutingBudget(career, year = career?.season?.year) {
  const earned = pointsEarned(gamesPlayed(career), GAMES_PER_WEEK);
  const spent = pointsSpent(realKeys(scoutingLevels(career, year)))
    + WORKOUT_COST * Object.keys(realKeys(scoutingWorkouts(career, year))).length
    + INTERVIEW_COST * Object.keys(realKeys(scoutingInterviews(career, year))).length;
  // Overspent (forged levels) blocks at zero; available never displays negative.
  return { earned, spent, available: Math.max(0, earned - spent) };
}

/** Everything the board shows: the class with the front office's bands, best potential ceiling first. */
export function scoutingBoard(career, { players, ladder } = {}) {
  const scoutable = scoutingClass(career, { players });
  if (!scoutable) return null;
  const levels = scoutingLevels(career, scoutable.year);
  const workouts = scoutingWorkouts(career, scoutable.year);
  const interviews = scoutingInterviews(career, scoutable.year);
  const rows = scoutable.prospects.map((prospect) => {
    const level = clampLevel(levels[prospect.prospectId]);
    const held = workouts[prospect.prospectId];
    return {
      prospect,
      report: scoutReport(prospect, { seed: scoutable.seed, level, ladder }),
      nextCost: nextLevelCost(level),
      // B272: a workout held = his real box line + the four area reads; none held = it can be invited for WORKOUT_COST.
      workout: held ? { line: held.line, areas: workoutRead(prospect, { seed: scoutable.seed }) } : null,
      workoutCost: held ? null : WORKOUT_COST,
      // The interview: his character (what the contract rules and the free market read) once held; otherwise it can be had for INTERVIEW_COST.
      interview: Object.hasOwn(interviews, prospect.prospectId) && interviews[prospect.prospectId] ? interviewRead(prospect, { ladder }) : null,
      interviewCost: Object.hasOwn(interviews, prospect.prospectId) && interviews[prospect.prospectId] ? null : INTERVIEW_COST,
    };
  });
  rows.sort((a, b) =>
    b.report.potential.max - a.report.potential.max ||
    b.report.potential.min - a.report.potential.min ||
    String(a.prospect.name || "").localeCompare(String(b.prospect.name || "")),
  );
  return {
    year: scoutable.year,
    live: scoutable.live,
    budget: scoutingBudget(career, scoutable.year),
    canScout: canScout(career),
    canWorkout: canScout(career) && rosterCanWorkout(career),
    rows,
  };
}

/** Send a scout: one more level on one prospect, paid from the derived budget. Returns a new career; throws on any refusal. */
export function scoutProspect(career, prospectId, { players } = {}) {
  if (!canScout(career)) requireCapability(career, "draft");
  const scoutable = scoutingClass(career, { players });
  if (!scoutable) throw new Error("no draft class to scout right now");
  if (!scoutable.prospects.some((prospect) => prospect.prospectId === prospectId)) {
    throw new Error("that prospect is not in the class being scouted");
  }
  const levels = scoutingLevels(career, scoutable.year);
  const level = clampLevel(levels[prospectId]);
  const cost = nextLevelCost(level);
  if (cost === null) throw new Error("that prospect is already fully scouted");
  if (scoutingBudget(career, scoutable.year).available < cost) throw new Error("not enough scouting points");
  return {
    ...career,
    management: {
      ...career.management,
      scouting: {
        year: scoutable.year,
        levels: { ...levels, [prospectId]: level + 1 },
        workouts: scoutingWorkouts(career, scoutable.year),
        interviews: scoutingInterviews(career, scoutable.year),
      },
    },
  };
}
