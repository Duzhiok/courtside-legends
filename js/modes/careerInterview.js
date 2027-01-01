/**
 * B401 follow-up (GM6 interview): sit a prospect down for a private interview. The front office pays INTERVIEW_COST scouting points (the same derived budget as the scouts and the
 * workouts, js/modes/careerScouting.js) and learns his character (js/engine/draftInterview.js). One interview per prospect per draft year; the save keeps only that it was held
 * (the answer is read off his card, so there is nothing to re-roll and no way to farm it: a held interview is refused, and the points come from games played).
 */
import { INTERVIEW_COST } from "../engine/draftInterview.js";
import { requireCapability } from "../career/careerGuards.js";
import { scoutActionBlock, scoutingClass, scoutingInterviews, scoutingLevels, scoutingWorkouts } from "./careerScouting.js";

/** Why an interview cannot be held right now, or null. (UI: disables the button; interview: refuses.) */
export const interviewBlock = (career, prospectId, { players } = {}) => scoutActionBlock(career, prospectId, { players, held: scoutingInterviews, cost: INTERVIEW_COST });

/** Hold the interview. Returns a new career; throws on any refusal. */
export function interviewProspect(career, prospectId, { players } = {}) {
  const block = interviewBlock(career, prospectId, { players });
  if (block === "role") requireCapability(career, "draft");
  if (block) throw new Error(`interview refused: ${block}`);
  const scoutable = scoutingClass(career, { players });
  return {
    ...career,
    management: {
      ...career.management,
      scouting: {
        year: scoutable.year,
        levels: scoutingLevels(career, scoutable.year),
        workouts: scoutingWorkouts(career, scoutable.year),
        interviews: { ...scoutingInterviews(career, scoutable.year), [prospectId]: true },
      },
    },
  };
}
