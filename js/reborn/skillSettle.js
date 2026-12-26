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

const PROTO_KEYS = new Set(["__proto__", "constructor", "prototype", "toString", "hasOwnProperty", "valueOf"]); // never real move ids
const isRecord = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** One field of a record, isolated: an array impersonator or a throwing getter reads as absent, never throws through. */
const field = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const isId = (v) => typeof v === "string" && v.length > 0 && !PROTO_KEYS.has(v);
/** Whether `obj[key] = ...` can land: a frozen/sealed/read-only player must refuse up front, not throw mid-settlement. */
function canWrite(obj, key) {
  for (let o = obj; o; o = Object.getPrototypeOf(o)) {
    const d = Object.getOwnPropertyDescriptor(o, key);
    if (d) return "writable" in d ? d.writable : typeof d.set === "function";
  }
  return Object.isExtensible(obj);
}

export function settleSkills(reborn, report, cardFor, options) {
  const player = field(reborn, "player");
  if (!isRecord(player) || !isRecord(report) || typeof cardFor !== "function") return { awakened: [], levelUps: [] };
  if (!canWrite(player, "awakening") || !canWrite(player, "loadout")) return { awakened: [], levelUps: [] };
  const skillTree = field(options, "skillTree") === true; // only a real true opens the tree; "false"/1/null do not
  const rawStudy = field(report, "study");
  const kind = field(rawStudy, "kind");
  const studyId = field(rawStudy, "skillId");
  const study = (kind === "learn" || kind === "mentor" || kind === "practice") && isId(studyId) ? { kind, skillId: studyId } : null;
  const year = field(report, "year");
  // The first card is load-bearing (ownership sync): a builder that throws or
  // returns a non-record refuses before anything is mutated. Later rebuilds
  // only refresh that card, so a late failure falls back to the first one
  // instead of throwing with the save half-written.
  let card;
  try { card = cardFor(reborn, year); } catch { return { awakened: [], levelUps: [] }; }
  if (!isRecord(card)) return { awakened: [], levelUps: [] };
  const freshCard = () => {
    try { const c = cardFor(reborn, year); return isRecord(c) ? c : card; } catch { return card; }
  };
  // The tree gate only exists while the experiment is on: with it off the awakening path is bit-for-bit what it was.
  const blocked = skillTree ? evidenceBlockedSkillIds(reborn, card) : null;
  let evidence;
  try { evidence = evidenceFromReport(report); } catch { evidence = {}; } // an unreadable report is no evidence, never a crash
  const out = recordGame(field(player, "awakening"), {
    evidence,
    card,
    study: study && study.kind !== "practice" ? study.skillId : null,
    studyKind: study?.kind === "mentor" ? "mentor" : null,
    canAwaken: blocked ? (skillId) => !blocked.has(skillId) : null,
    shelved: shelfOf(reborn),
  });
  player.awakening = out.state;
  if (skillTree) {
    for (const a of out.awakened) recordEvidenceUnlock(reborn, a.skillId, { game: a.game, season: a.season });
  }
  // B185: anything prepared for a skill that is now on the card by any road is given back (idempotent: the entry is gone afterwards).
  const prepRefunded = skillTree ? sweepPrep(reborn, freshCard()) : [];
  // Task B: a prepared skill that is now takeable is announced once (the marker lives in the save, so a refresh never repeats it).
  const prepReady = skillTree ? collectReadyNotices(reborn, freshCard()) : [];
  const synced = syncLoadout(loadoutOf(player), signaturesOf(freshCard()));
  const boost = study?.kind === "practice" ? { skillId: study.skillId, multiplier: STUDY_XP_MULTIPLIER } : null;
  const settledLoadout = recordUsage(synced, field(report, "gameId"), field(field(field(report, "line"), "zones"), "sig"), boost);
  player.loadout = settledLoadout;
  return { awakened: out.awakened, levelUps: levelUps(synced.xp, settledLoadout.xp), prepRefunded, prepReady };
}
