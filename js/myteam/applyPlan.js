/**
 * Apply a counter-plan for ONE opponent. Writes only `team.matchupPlan` (opponent-bound); the saved default
 * starters / system / rotation are left untouched, so the plan never leaks into games against other teams.
 * resolveEffectiveGameplan() is the single reader. This is the only writer in the matchup feature and runs only
 * from the explicit "Apply plan" button. Unknown ids are refused so a stale plan can't corrupt a lineup.
 */
import { captureRotationPlan } from "../engine/gameplan.js";

const STARTER_MIN = 28;
const BENCHED_MAX = 24;

/** The rotation plan a matchup plan plays with: the plan's five + system, minutes nudged to match the new roles. */
export function matchupRotation(team, plan) {
  if (!team || !Array.isArray(plan?.ids)) return null;
  // Null/corrupt roster entries are dropped before capture (the engine maps
  // p.id and would throw); a clean roster passes through untouched.
  const players = Array.isArray(team.players) ? team.players.filter((p) => p && typeof p === "object") : [];
  const rot = captureRotationPlan(players.length === (team.players || []).length ? team : { ...team, players }, plan.ids);
  const five = new Set(plan.ids);
  const oldFive = new Set(Array.isArray(team.starterIds) ? team.starterIds : []);
  for (const p of rot.players) {
    // A NaN/non-finite targetMinutes would survive Math.max/min as NaN; fall
    // back to the same floor/cap the nudge enforces.
    if (five.has(p.id)) p.targetMinutes = Math.max(Number.isFinite(p.targetMinutes) ? p.targetMinutes : STARTER_MIN, STARTER_MIN);
    else if (oldFive.has(p.id)) p.targetMinutes = Math.min(Number.isFinite(p.targetMinutes) ? p.targetMinutes : BENCHED_MAX, BENCHED_MAX);
  }
  if (plan.tacticId) rot.specialTactics = [plan.tacticId, ...rot.specialTactics.filter((t) => t !== plan.tacticId)];
  return rot;
}

export function applyCounterPlan(team, plan, opponentId) {
  if (!team || !opponentId || !Array.isArray(plan?.ids)) return false;
  const have = new Set((Array.isArray(team.players) ? team.players : []).map((p) => p?.id));
  // Five DISTINCT known ids: a duplicate (same player twice) is refused like
  // an unknown id, never padded with an invented replacement.
  if (plan.ids.length !== 5 || new Set(plan.ids).size !== 5 || !plan.ids.every((id) => have.has(id))) return false;
  team.matchupPlan = { opponentId, planId: plan.id || null, tacticId: plan.tacticId || null, rotation: matchupRotation(team, plan) };
  return true;
}

/** Drop the matchup plan (back to the saved default). Returns whether anything changed. */
export function clearMatchupPlan(team) {
  if (!team?.matchupPlan) return false;
  delete team.matchupPlan;
  return true;
}
