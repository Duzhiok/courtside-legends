/**
 * Skills: settle ONE finished Reborn game into the skill record - the single place a game's real evidence becomes progress, so the
 * screen, the fast-forward and the tests all do exactly the same thing.
 *
 *  1. awakening evidence (recordGame), under this game's week of study when it was a "learn" week (M3a);
 *  2. the loadout stays in step with what he now owns (M1c), and the game's real usage + proficiency XP are added once per game
 *     (M2), x STUDY_XP_MULTIPLIER on the one move he practised that week (M3a);
 *  3. what changed, for the screen to announce: the moves that awakened and the moves that gained a proficiency level.
 *
 * Mutates `reborn.player` (the caller hands it the working state, as the screen always did). `cardFor(reborn, year)` builds his card.
 * The study comes from the REPORT (`report.study`, set when the game was played), so a game is judged by the week it was played in.
 */
import { evidenceFromReport, recordGame } from "../career/player/signatureAwakening.js";
import { loadoutOf, recordUsage, syncLoadout } from "./loadout.js";
import { levelUps } from "./proficiency.js";
import { signaturesOf } from "./signature.js";
import { STUDY_XP_MULTIPLIER } from "./study.js";

export function settleSkills(reborn, report, cardFor) {
  if (!reborn || !report) return { awakened: [], levelUps: [] };
  const study = report.study || null;
  const out = recordGame(reborn.player.awakening, {
    evidence: evidenceFromReport(report),
    card: cardFor(reborn, report.year),
    study: study?.kind === "learn" ? study.skillId : null,
  });
  reborn.player.awakening = out.state;
  const synced = syncLoadout(loadoutOf(reborn.player), signaturesOf(cardFor(reborn, report.year)));
  const boost = study?.kind === "practice" ? { skillId: study.skillId, multiplier: STUDY_XP_MULTIPLIER } : null;
  reborn.player.loadout = recordUsage(synced, report.gameId, report.line?.zones?.sig, boost);
  return { awakened: out.awakened, levelUps: levelUps(synced.xp, reborn.player.loadout.xp) };
}
