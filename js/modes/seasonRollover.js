/**
 * What happens to a time-travel career between two seasons, in the one order that works. Pulled
 * out of the screen controller (where it was bound to DOM + global state) so the ORDER -- which is
 * where the subtle bugs live -- can be unit-tested with real saves.
 *
 *   goal result -> pay salary -> reputation -> draft prophecy -> age -> (drop a stale poach offer) -> next story
 *   beat -> firing check -> retirement age gate -> poach offer
 *
 * Reputation goes before the firing check so a renewal menu is priced off the season just played;
 * the age gate goes after it so a coach who is fired AND of retirement age has the firing recorded
 * first; the poach offer goes last because it only fires for a coach with a clear desk.
 */
import { settleSeasonReputation } from "../career/reputation.js";
import { settleCoachFinances } from "../career/finance.js";
import { settleProphecy } from "../career/draftProphecy.js";
import { queueNextStoryEvent } from "../story/eventEngine.js";
import { advanceSeasonGoal, evaluateCareerEmployment } from "./careerContract.js";
import { expirePoachOffer, maybeCreatePoachOffer } from "./poaching.js";
import { retireIfDue, settleCoachAge } from "./retirement.js";

/**
 * Only a coach who holds a job drifts forward between seasons. Fired / departed: no team to coach.
 * Retired: done. Renewal: no signed contract for the next season yet. Any of these running the
 * pipeline would pay a salary, swing reputation, age him and queue a story beat for nobody.
 */
const NOT_COACHING = new Set(["retired", "fired", "departed", "renewal"]);

/** The log entry `type` that a step just appended, or null if it did nothing this time. */
const justLogged = (root, type) => {
  const log = root?.story?.eventLog;
  const last = Array.isArray(log) ? log.at(-1) : null;
  return last?.type === type ? last : null;
};

/**
 * @returns {{ root, resolvedGoal?, settledFinances?, settledReputation?, prophecy?, poachOffer?, retirement?, nextGoal? }}
 *   `root` is the input itself when nothing changed (a coach with no job is sealed: no salary, no
 *   story beats, no aging); the other fields are the facts the caller recaps to the player.
 */
export function settleSeasonRollover(root, { year } = {}) {
  // No story at all: nobody to pay, age or queue beats for -- sealed, like a coach with no job.
  if (!root?.story || typeof root.story !== "object") return { root };
  if (NOT_COACHING.has(root.story.employment?.status)) return { root };
  // A missing/corrupt eventLog falls back to the empty log every sub-step already defaults to,
  // so the pipeline (and the recap below) never spreads or reads a non-array.
  if (!Array.isArray(root.story.eventLog)) root = { ...root, story: { ...root.story, eventLog: [] } };
  const goaled = advanceSeasonGoal(root);
  const financed = settleCoachFinances(goaled);
  const reputed = settleSeasonReputation(financed);
  const prophesied = settleProphecy(reputed, { year });
  const aged = settleCoachAge(prophesied);
  const next = queueNextStoryEvent(expirePoachOffer(aged), { year });
  const employed = evaluateCareerEmployment(next);
  const retired = retireIfDue(employed);
  const result = maybeCreatePoachOffer(retired);
  if (result === root) return { root };
  return {
    root: result,
    resolvedGoal: justLogged(goaled, "season-goal-result"),
    settledFinances: justLogged(financed, "finances-settled"),
    settledReputation: justLogged(reputed, "reputation-settled"),
    prophecy: justLogged(prophesied, "prophecy-result"),
    poachOffer: result !== retired ? result.story?.poachOffer ?? null : null,
    retirement: retired !== employed ? { age: retired.story?.employment?.age, tier: retired.story?.ending?.tier } : null,
    nextGoal: result.story?.seasonGoal || null,
  };
}
