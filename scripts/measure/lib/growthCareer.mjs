// A hero's whole career through the REAL growth machinery (applyGameGrowth per game, seasonDevelopment + rolloverSeason each summer, buildPlayerCard with
// aging and followRatings), fed a SYNTHETIC season log. Shared by growth-career.mjs (custom players, a flat stat line) and prospect-growth-s2.mjs (B236).
import { buildPlayerCard } from "../../../js/reborn/identity.js";
import { rolloverSeason } from "../../../js/reborn/contract.js";
import { applyGameGrowth } from "../../../js/reborn/training.js";

export const PROFILES = {
  "starter, trains   ": { mpg: 30, gs: 10, trains: true },
  "rotation, trains  ": { mpg: 20, gs: 7, trains: true },
  "bench, trains     ": { mpg: 8, gs: 3, trains: true },
  "never plays       ": { mpg: 1, gs: 0, trains: false },
  "starter, AUTO     ": { mpg: 30, gs: 10, trains: false },   // never touches training: the automatic path
};

const clip = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
/**
 * A rough stat line FOR THIS CARD, per minute: the evidence a season log gives development follows what the man is (a rebounder rebounds), which a flat line cannot show.
 * An ASSUMPTION of the measurement, not the engine: linear in the rating, clipped to a human range.
 */
export function statLineOf(card, mpg) {
  const per36 = {
    pts: clip(4 + 0.30 * (card.scoring - 40) + 0.10 * (card.three - 40), 2, 32),
    reb: clip(0.14 * (card.rebound - 20), 1, 14),
    ast: clip(0.13 * (card.pass - 25), 0.5, 11),
    stl: clip(0.05 * (card.steal - 25), 0.3, 2.6),
    blk: clip(0.055 * (card.block - 20), 0.1, 3.5),
  };
  const k = mpg / 36;
  return Object.fromEntries(Object.entries(per36).map(([key, v]) => [key, v * k]));
}

/** Play `seasons` seasons; returns the card of each season's START (index 0 = the rookie season). `flat` = the old flat stat line (0.5 pts, .17 reb ... per minute). */
export function runCareer({ reborn: start, rows, profile, seasons, flat = false }) {
  let reborn = start;
  const cards = [];
  for (let k = 0; k < seasons; k += 1) {
    const year = reborn.player.seasonYear;
    let card = buildPlayerCard(reborn.identity, rows, { growth: reborn.player.growth, season: year });
    cards.push(card);
    reborn.player.training = profile.trains ? { focus: "shooting", week: 1 } : undefined;
    const log = [];
    for (let g = 1; g <= 82; g += 1) {
      const trained = profile.trains && g % 4 === 0;
      const line = flat
        ? { pts: profile.mpg * 0.5, reb: profile.mpg * 0.17, ast: profile.mpg * 0.11, stl: profile.mpg * 0.033, blk: profile.mpg * 0.02 }
        : statLineOf(card, profile.mpg);
      const entry = { year, game: g, min: profile.mpg, ...line, gs: profile.gs, ...(trained ? { trained: true } : {}) };
      log.push(entry);
      reborn = applyGameGrowth(reborn, { year, cards: [card], rows, lines: [{ id: card.id, name: card.name, min: entry.min, score: entry.gs, practice: !!trained }] }).reborn;
      card = buildPlayerCard(reborn.identity, rows, { growth: reborn.player.growth, season: year });
    }
    reborn.player.seasonLog = log;
    reborn = rolloverSeason(reborn, { year, players: rows }).reborn;
  }
  return cards;
}
