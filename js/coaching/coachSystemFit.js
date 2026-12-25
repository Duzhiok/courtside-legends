/**
 * Coach-System Fit (Team Intelligence v3).
 *
 * The score IS `lineupFit(players, coach, tactic)` — the same number GameSim feeds into shot quality — so this part of
 * the analysis is sim-backed, not decoration. We only add a traceable breakdown of where the points come from, and the
 * coach's proficiency with the system (native vs off-system), which is shown as context.
 */
import { lineupFit } from "../engine/chemistry.js";
import { systemFitScore } from "../data/intangibles.js";
import { systemProficiency } from "./coachTacticalProfile.js";

const HIT_PREFERRED = 6; // mirrors lineupFit()
const HIT_NEED = 5;

// Corrupted saves/input can carry non-array players/preferred/needs: a string
// preferred would substring-match archetypes ("goatkeeper".includes("goat"))
// and a number throws on .includes/.filter. Treat non-arrays as empty (B291);
// valid arrays pass through untouched, so the sim-backed score is unchanged.
const asArray = (v) => (Array.isArray(v) ? v : []);
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// Only string archetypes can hit: an undefined archetype used to "hit" an
// undefined/null preferred/needs entry and fabricate points (B370).
const archetypes = (v) => asArray(v).filter((a) => typeof a === "string");

export function coachSystemFit(coach, tactic, players) {
  // Non-record entries ("x"/42/true) are not players; they used to score a
  // fabricated fit instead of the empty-lineup shape.
  const list = asArray(players).filter(isRecord);
  if (!list.length) return { score: 0, simBacked: true, proficiency: 0, parts: [] };
  const preferred = archetypes(coach?.preferred);
  const needs = archetypes(tactic?.needs);
  const raw = lineupFit(list,
    isRecord(coach) ? { ...coach, preferred } : { preferred },
    isRecord(tactic) ? { ...tactic, needs } : { needs });
  // A corrupt player field (e.g. NaN defense under grind) must not surface as
  // a NaN score; 50 is lineupFit's neutral base.
  const score = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 50;
  const arch = list.map((p) => p.archetype);
  const prefHits = arch.filter((a) => typeof a === "string" && preferred.includes(a)).length;
  const needHits = arch.filter((a) => typeof a === "string" && needs.includes(a)).length;
  return {
    score,
    simBacked: true,
    proficiency: systemProficiency(coach, tactic?.id),
    parts: [
      { key: "preferred", points: prefHits * HIT_PREFERRED, detail: prefHits },
      { key: "needs", points: needHits * HIT_NEED, detail: needHits },
    ],
  };
}

/** Per-player system fit (sim-backed: GameSim multiplies play by hiddenPlayFactor, which reads this). */
export function playerSystemFit(player, coach, tactic) {
  // Sanitize what systemFitScore coerces: a string/Infinity systemAdapt, a
  // string preferred/needs (substring match), or string buffs used to
  // fabricate fit points. Corrupt fields fall back to its own defaults
  // (adapt 50, no archetype hits, neutral buffs 5); valid input is untouched.
  let p = isRecord(player) ? player : null;
  if (p && isRecord(p.intangibles) && p.intangibles.systemAdapt != null
      && !Number.isFinite(p.intangibles.systemAdapt)) {
    p = { ...p, intangibles: { ...p.intangibles, systemAdapt: undefined } };
  }
  const buff = (v) => (Number.isFinite(v) ? v : 5);
  const c = isRecord(coach)
    ? { ...coach, preferred: archetypes(coach.preferred),
        buffs: isRecord(coach.buffs)
          ? { ...coach.buffs, offense: buff(coach.buffs.offense), defense: buff(coach.buffs.defense) }
          : {} }
    : { preferred: [], buffs: {} };
  const t = isRecord(tactic) ? { ...tactic, needs: archetypes(tactic.needs) } : { needs: [] };
  const score = Math.round(systemFitScore(p, c, t));
  // A corrupted (NaN) systemAdapt must not surface as a NaN fit; 50 is the
  // same neutral systemFitScore returns for a missing player.
  return Number.isFinite(score) ? score : 50;
}
