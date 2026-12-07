/**
 * Skills M3a: SKILL STUDY - the Player Reborn training path for signature moves, bought with the run's career fragments (never gold:
 * the fragments ledger exists precisely so account gold cannot buy competitive power, and nothing here converts between the two).
 *
 * One study a week, STUDY_COST fragments, one of two kinds:
 *  - "practice": a move he HAS. This week its proficiency XP is x STUDY_XP_MULTIPLIER (the per-game cap scales with it).
 *  - "learn": a move he does not have yet and could actually awaken (rating gate met, a free skill slot). This week it needs
 *    STUDY_QUALIFYING qualifying games instead of 3. The key game, the gate, 8 minutes and the per-season cap are unchanged.
 * Studying creates no evidence and grants no move: progress still has to come from real games. Pure; inputs are never mutated.
 */
import { fragmentLedger } from "./fragments.js";
import { STUDY_QUALIFYING, studyableRules } from "../career/player/signatureAwakening.js";
import { shelfOf } from "./skillTree.js";
import { signaturesOf } from "./signature.js";

export { STUDY_QUALIFYING };
export const STUDY_COST = 2;
export const STUDY_XP_MULTIPLIER = 1.5;

/** What he can study right now: `practice` = the offensive signature moves he has, `learn` = the moves he could go for. */
export function studyTargets(reborn, card) {
  return {
    practice: signaturesOf(card),
    learn: studyableRules(reborn?.player?.awakening, card, { shelved: shelfOf(reborn) }).map((rule) => rule.skillId),
  };
}

/** Why `skillId` can't be studied this week (null when it can). */
export function studyBlocker(reborn, week, card, skillId) {
  if (!Number.isInteger(week) || week < 1) return "no-week";
  if (fragmentLedger(reborn).studyWeek === week) return "already";
  const { practice, learn } = studyTargets(reborn, card);
  if (!practice.includes(skillId) && !learn.includes(skillId)) return "bad-target";
  if (fragmentLedger(reborn).balance < STUDY_COST) return "short";
  return null;
}

/** Spend STUDY_COST on this week's study of `skillId`. Returns a new reborn state; throws when blocked. */
export function buyStudy(reborn, week, card, skillId) {
  const blocker = studyBlocker(reborn, week, card, skillId);
  if (blocker) throw new Error(`skill study unavailable: ${blocker}`);
  const ledger = fragmentLedger(reborn);
  const kind = studyTargets(reborn, card).practice.includes(skillId) ? "practice" : "learn";
  const next = structuredClone(reborn);
  next.player.fragments = { ...ledger, balance: ledger.balance - STUDY_COST, studyWeek: week, studySkill: skillId, studyKind: kind };
  return next;
}

/** The study a game played in `week` is under: `{ skillId, kind }` or null. A study lasts exactly the week it was bought for. */
export function activeStudy(reborn, week) {
  const ledger = fragmentLedger(reborn);
  if (!Number.isInteger(week) || ledger.studyWeek !== week || !ledger.studySkill || !ledger.studyKind) return null;
  return { skillId: ledger.studySkill, kind: ledger.studyKind };
}
