/**
 * Skills: settle ONE finished Reborn game into the skill record - the single place a game's real evidence becomes progress, so the
 * screen, the fast-forward and the tests all do exactly the same thing.
 *
 *  1. awakening evidence (recordGame), under this game's week of study when it was a "learn" week (M3a) — a
 *     "mentor" week (#7) is a learn week with a teacher: the same fewer-games bar, and a skill that fires under
 *     it is recorded with provenance "mentor" instead of "awakened";
 *  2. the loadout stays in step with what he now owns (M1c), and the game's real usage + proficiency XP are added once per game
 *     (M2), x STUDY_XP_MULTIPLIER on the one move he practised that week (M3a);
 *  3. what changed, for the screen to announce: the moves that awakened, the moves that gained a proficiency level, the prepared fragments given back
 *     because the move came by another road, and the prepared moves that just became takeable (once each).
 *  4. skill tree (S2/S3, behind `?exp=skilltree`): an awakening of a tree node is free AND still needs its chain
 *     prerequisite owned (owner ruling) — the gate is passed into recordGame, so a gated rule cannot complete or
 *     fire; a fired tree awakening is recorded in the tree ledger with provenance `evidence`.
 *
 * Mutates `reborn.player` (the caller hands it the working state, as the screen always did). `cardFor(reborn, year)` builds his card.
 * The study comes from the REPORT (`report.study`, set when the game was played), so a game is judged by the week it was played in.
 */
import { evidenceFromReport, recordGame } from "../career/player/signatureAwakening.js";
import { loadoutOf, recordUsage, syncLoadout } from "./loadout.js";
import { levelUps } from "./proficiency.js";
import { signaturesOf } from "./signature.js";
import { STUDY_XP_MULTIPLIER } from "./study.js";
import { evidenceBlockedSkillIds, recordEvidenceUnlock, shelfOf, sweepPrep } from "./skillTree.js";
import { collectReadyNotices } from "./skillStage.js";

export function settleSkills(reborn, report, cardFor, { skillTree = false } = {}) {
  if (!reborn || !report) return { awakened: [], levelUps: [] };
  const study = report.study || null;
  const card = cardFor(reborn, report.year);
  // The tree gate only exists while the experiment is on: with it off the awakening path is bit-for-bit what it was.
  const blocked = skillTree ? evidenceBlockedSkillIds(reborn, card) : null;
  const out = recordGame(reborn.player.awakening, {
    evidence: evidenceFromReport(report),
    card,
    study: study?.kind === "learn" || study?.kind === "mentor" ? study.skillId : null,
    studyKind: study?.kind === "mentor" ? "mentor" : null,
    canAwaken: blocked ? (skillId) => !blocked.has(skillId) : null,
    shelved: shelfOf(reborn),
  });
  reborn.player.awakening = out.state;
  if (skillTree) {
    for (const a of out.awakened) recordEvidenceUnlock(reborn, a.skillId, { game: a.game, season: a.season });
  }
  // B185: anything prepared for a skill that is now on the card by any road is given back (idempotent: the entry is gone afterwards).
  const prepRefunded = skillTree ? sweepPrep(reborn, cardFor(reborn, report.year)) : [];
  // Task B: a prepared skill that is now takeable is announced once (the marker lives in the save, so a refresh never repeats it).
  const prepReady = skillTree ? collectReadyNotices(reborn, cardFor(reborn, report.year)) : [];
  const synced = syncLoadout(loadoutOf(reborn.player), signaturesOf(cardFor(reborn, report.year)));
  const boost = study?.kind === "practice" ? { skillId: study.skillId, multiplier: STUDY_XP_MULTIPLIER } : null;
  reborn.player.loadout = recordUsage(synced, report.gameId, report.line?.zones?.sig, boost);
  return { awakened: out.awakened, levelUps: levelUps(synced.xp, reborn.player.loadout.xp), prepRefunded, prepReady };
}
