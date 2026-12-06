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
