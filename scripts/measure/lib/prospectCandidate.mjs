// B236: the candidate generator and the real-rookie populations it is fitted on / judged against. Shared by prospect-candidate-s1.mjs and prospect-growth-s2.mjs.
// Prototype (scripts/measure): nothing under js/ imports this.
import { seasonToCard } from "../../../js/data/players.js";
import { completeProspectCard } from "../../../js/data/prospectCard.js";
import { clamp } from "../../../js/core/seededRandom.js";
import { played, ovr } from "./prospectMetrics.mjs";
import { fitModel, sampleVector, seededStream, VARS } from "./prospectModel.mjs";

export const POSITIONS = ["PG", "SG", "SF", "PF", "C"];
// The "specials" (a share p of prospects with their factors scaled by k). OFF: { p: 0.2, k: 1.8 } was fitted to a real-rookie tail that the 35% 2K blend
// inflated (see ovr in prospectMetrics.mjs); with the rating-only yardstick and the era-varying spread the plain model already matches it
// (OVR sd 7.3 vs 7.2, best of 20 69 vs 68, ladder 69/62/56/44 vs 69/61/55/49) and the specials overshoot (best of 20 71, p99 74 vs 71). TAIL_P/TAIL_K re-test it.
export const DEFAULT_TAIL = null;

/** Real debut rookies (R) and real rotation seasons (T), each { row, card, pos (the CARD's), year }. */
export function realPopulations(rows) {
  const first = new Map();
  for (const r of rows) if (!first.has(r.bref) || r.season < first.get(r.bref)) first.set(r.bref, r.season);
  const withCard = (r) => { const card = seasonToCard(r); return card ? { row: r, card, pos: card.pos, year: r.season } : null; };
  const R = rows.filter((r) => r.season === first.get(r.bref) && r.season >= 1986 && r.season <= 2024 && played(r, 20, 10)).map(withCard).filter(Boolean);
  const T = rows.filter((r) => played(r, 30, 15)).map(withCard).filter(Boolean);
  return { R, T };
}

/** A first guess at the ceiling above a prospect (to be calibrated against the growth system): room for the young and the not-yet-good. */
export function potentialFor(rng, current, age) {
  const room = 3 + 22 * rng() ** 1.6;
  const youth = 1 + 0.06 * (21 - age);
  const headroom = 1 - 0.35 * clamp((current - 55) / 30, -0.5, 1);
  return Math.round(current + Math.max(2, room * youth * headroom));
}

/** candidate(year, index, seed) -> { year, pos, player (the card source, bref "generated-..."), card (completed), potential } */
export function makeCandidate(model, { shift = 0, tail = DEFAULT_TAIL } = {}) {
  return function candidate(year, index, seed) {
    const id = `generated-${year}-${index}`;
    const rng = seededStream(`${seed}|${id}`);
    const pos = POSITIONS[Math.floor(rng() * POSITIONS.length)];
    const x = sampleVector(model, pos, year + 1, rng, { shift, tail });
    const player = { id, bref: id, name: "Candidate", nameEn: "Candidate", season: year + 1, pos, age: 19 + Math.floor(rng() * 4) };
    VARS.forEach((k, j) => { player[k] = k === "heightCm" || k === "weightKg" ? Math.round(x[j]) : Math.round(clamp(x[j], 20, 99)); });
    const card = completeProspectCard(player);
    return { year, pos, player, card, potential: potentialFor(rng, ovr(card), player.age) };
  };
}

export { fitModel };
