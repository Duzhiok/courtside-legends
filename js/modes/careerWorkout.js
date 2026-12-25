/**
 * GM6-S1 (B272): invite a prospect to a private workout. The front office pays WORKOUT_COST scouting points (the same derived
 * budget as the scouts, js/modes/careerScouting.js) for ONE real GameSim 3v3 and gets his real box line plus four area reads
 * (js/engine/draftWorkout.js). One workout per prospect per draft year; the save keeps only that line, so it cannot be re-rolled.
 *
 * The squad is the user's own roster, ranked by overall: the prospect plays with the 5th and 6th best against the 2nd to 4th
 * (the star sits out as the host). Everything about the game is GameSim's; nothing here scores a player.
 */
import { overall } from "../data/players.js";
import { WORKOUT_COST, WORKOUT_ROSTER_MIN, workoutLine } from "../engine/draftWorkout.js";
import { buildHalfCourtTeam, playHalfCourtGame } from "./halfCourt3v3.js";
import {
  canScout,
  rosterCanWorkout,
  scoutingBudget,
  scoutingClass,
  scoutingWorkouts,
  scoutingLevels,
} from "./careerScouting.js";
import { requireCapability } from "../career/careerGuards.js";

/** The rotation a workout is played with, best first. Throws when the roster is too thin to field both sides. */
export function workoutSquad(career) {
  const team = career?.season?.teams?.[career.season?.userTeamId];
  // B320: a corrupt roster (non-array, null/junk entries) is a thin roster, not a throw or a spread of characters.
  const players = Array.isArray(team?.players) ? team.players.filter((p) => p && typeof p === "object") : [];
  const roster = [...players].sort((a, b) => overall(b) - overall(a) || String(a.id).localeCompare(String(b.id)));
  if (roster.length < WORKOUT_ROSTER_MIN) throw new Error("the roster is too thin to run a workout (6 players needed)");
  return { partners: [roster[4], roster[5]], opponents: [roster[1], roster[2], roster[3]] };
}

/** Why a workout cannot be held right now, or null. (UI: disables the button; invite: refuses.) */
export function workoutBlock(career, prospectId, { players } = {}) {
  if (!canScout(career)) return "role";
  const scoutable = scoutingClass(career, { players });
  if (!scoutable) return "no-class";
  if (!scoutable.prospects.some((prospect) => prospect?.prospectId === prospectId)) return "not-in-class";
  // B320: own key only -- "constructor"/"__proto__" must not read inherited values as a held workout.
  const workouts = scoutingWorkouts(career, scoutable.year);
  if (Object.hasOwn(workouts, prospectId) && workouts[prospectId]) return "held";
  if (scoutingBudget(career, scoutable.year).available < WORKOUT_COST) return "points";
  if (!rosterCanWorkout(career)) return "roster";
  return null;
}

/** Hold the workout. Returns a new career; throws on any refusal. */
export function inviteWorkout(career, prospectId, { players, lang = "zh" } = {}) {
  const block = workoutBlock(career, prospectId, { players });
  if (block === "role") requireCapability(career, "draft");
  if (block) throw new Error(`workout refused: ${block}`);
  const scoutable = scoutingClass(career, { players });
  const prospect = scoutable.prospects.find((entry) => entry?.prospectId === prospectId);
  const { partners, opponents } = workoutSquad(career);
  const home = buildHalfCourtTeam("Workout", [prospect.player, ...partners], { side: "home" });
  const away = buildHalfCourtTeam("Hosts", opponents, { side: "away" });
  const game = playHalfCourtGame({ home, away, seed: `${scoutable.seed}|workout|${prospectId}`, lang });
  const homeBox = Array.isArray(game?.box?.home) ? game.box.home : [];
  const mine = homeBox.find((line) => typeof line?.id === "string" && line.id.startsWith(`${prospect.player.id}~sbx`));
  if (!mine) throw new Error("the workout game did not produce the prospect's line");
  return {
    ...career,
    management: {
      ...career.management,
      scouting: {
        year: scoutable.year,
        levels: scoutingLevels(career, scoutable.year),
        workouts: { ...scoutingWorkouts(career, scoutable.year), [prospectId]: { line: workoutLine(mine) } },
      },
    },
  };
}
