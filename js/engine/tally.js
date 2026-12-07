import { coachName } from "../data/coaches.js";

/**
 * What one side of a finished (or running) game actually did, from the engine's own counts (`GameSim.tally`, counted a possession at a time, no randomness):
 * `{ poss, tactics: { id: possessions }, doubles }`. Counted, never estimated. Shared by every mode's report.
 */
export const styleOf = (sim, side = "home") => {
  const t = sim.tally[side];
  return { poss: t.poss, tactics: { ...t.tactics }, doubles: t.doubles };
};

/** `{ id: possessions }` as `[{ id, share }]`, the most-used first; `[]` when nothing was counted. */
export const sharesOf = (counts) => {
  const total = Object.values(counts || {}).reduce((a, b) => a + b, 0);
  return total ? Object.entries(counts).map(([id, n]) => ({ id, share: n / total })).sort((a, b) => b.share - a.share) : [];
};

/** Who played how long for one side: `[{ id, min, pts }]`, only the men who got on the floor. This is what makes a coach visible in a game nobody watched. */
export const usageOf = (side) => side.roster
  .filter((p) => (p.stats?.min || 0) > 0)
  .map((p) => ({ id: p.id, min: Math.round(p.stats.min * 10) / 10, pts: p.stats.pts || 0 }));

/** What a game's usage says about the rotation: `core` = the minutes of the man who played most, `deep` = men with 10+ minutes. `null` when nobody played. */
export const rotationOf = (usage) => (usage.length ? { core: Math.max(...usage.map((u) => u.min)), deep: usage.filter((u) => u.min >= 10).length } : null);

/** One side of a finished game as a coach's report needs it: the counts (`styleOf`) plus the box score's `core` and `deep` (absent when nobody has minutes). Shared by the result page and Reborn's report. */
export const gameStyleOf = (sim, side = "home") => {
  const s = styleOf(sim, side);
  return s.poss > 0 ? { ...s, ...(rotationOf(usageOf(sim[side])) || {}) } : s; // nothing counted is no report: the bench is not even read
};

/**
 * `{ poss, tactics, doubles, core?, deep?, coach? }` for one side of a finished game, or null when nothing was counted (so no sentence is ever made up).
 * `core`/`deep` are the box score's: the minutes of the man who played most, and the men with 10+ minutes. `coach` is who was on the bench, in both languages.
 * A detached copy: safe to keep on a snapshot.
 */
export function styleOfSide(sim, side) {
  if (!sim?.tally || sim.tallyPartial) return null; // tallyPartial: resumed from a save that carried no tally, so it only counted the second half
  const key = side === "away" ? "away" : "home";
  const s = gameStyleOf(sim, key);
  if (!(s.poss > 0)) return null;
  const coach = sim[key].coach;
  return { ...s, ...(coach ? { coach: { zh: coachName(coach, "zh"), en: coachName(coach, "en") } } : {}) };
}
