/**
 * B401 follow-up (GM6 interview): what a private interview tells the front office. Pure, no save, no DOM.
 *
 * An interview reads his CHARACTER, the same `playerNeeds` focus the contract rules, the free market and the locker-room talks read (so what you learn is what he will act on),
 * from his real card. It is categorical, not a band, so there is nothing to re-roll and nothing to noise: the save keeps only that the interview was held.
 * A generated prospect's character is his seeded `needsBias` on top of his age (js/engine/playerNeeds.js); a historical one's comes from his real card.
 * Like every report here it changes what the front office KNOWS, never the man.
 */
import { playerNeeds } from "./playerNeeds.js";
import { prospectTruth } from "./draftScouting.js";

export const INTERVIEW_COST = 1;

/** The two things that stand out about him, from his real card and his current ability. */
export function interviewRead(prospect, { ladder } = {}) {
  const { current } = prospectTruth(prospect, { ladder });
  return { focus: playerNeeds(prospect.player, { overall: current }).focus };
}
