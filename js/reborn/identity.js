/**
 * Player Reborn PR1 — identity draw (ADR-005 §3, prep doc).
 *
 * Pure functions: the same seed + the same roster rows always draw the same
 * person. No Math.random anywhere — determinism is pinned by tests.
 *
 * Rules (ADR-005 Q4 defaults):
 * - 1996-97 preseason, Player, random destiny, UNDERDOG difficulty.
 * - 70% historical bench player (1996-97, mpg < 12, gp >= 10 — 80 players,
 *   ADR-005's "100" is an outdated number, the pool is measured at 80) /
 *   30% fictional training-camp player (generated rookie, assigned to a team).
 * - The drawn identity is a CLONE: the original roster row is never modified
 *   and never appears twice (applyIdentityToRoster replaces it).
 * - Staged reveal (the standing small-to-large reveal rule): a historical
 *   identity starts as an unnamed camp player; the real name is revealed
 *   once coach trust reaches REVEAL_TRUST. A fictional identity is yours
 *   from the start, so it is revealed immediately.
 */
import { completeProspectCard, followRatings } from "../data/prospectCard.js";
import { hashSeed, seededStream } from "../core/seededRandom.js";
import { rookieClassForYear } from "../engine/leagueDraft.js";
import { overall, seasonToCard } from "../data/players.js";
import { isLearnableSkill, canRetainSkill, skillSlotsFull } from "../data/skills.js";
import { snapshotIdentityPlaces } from "../career/careerIdentitySnapshot.js";
import { TRUST_START, roleForTrust } from "./trust.js";
import { REBORN_START_YEARS } from "./eras.js";
import { REBORN_EAST_IDS, REBORN_WEST_IDS, REBORN_TEAM_IDS, stableTeamId } from "./teamCodes.js";
import { ageCard } from "./aging.js";
import { ceilingsFromPotential, DEFAULT_POTENTIAL_GAP } from "./development.js";
import { resolvedAge } from "../data/playerAge.js";
import { leagueLayout } from "./franchises.js";

const REBORN_START_YEAR = 1996;
/** roster.json season = end year, so the 1996-97 season is season 1997. */
export const REBORN_SEASON = 1997;
/** Start years the public creation flow offers: the verified eras of reborn/eras.js (re-exported, so existing imports keep working). */
export { REBORN_START_YEARS };
/** A start year maps to the roster season that ends the following spring. */
export function seasonForStartYear(startYear) {
  const year = Number(startYear);
  if (!REBORN_START_YEARS.includes(year)) {
    throw new RangeError(`reborn start year is not offered: ${startYear}`);
  }
  return year + 1;
}
const HISTORICAL_SHARE = 0.7;
/** Trust at which a historical identity's real name is revealed. */
export const REVEAL_TRUST = 40;

// The 1996-97 franchise ids live in teamCodes.js (franchises.js needs them too and must not import this file); re-exported for existing callers.
export { REBORN_EAST_IDS, REBORN_WEST_IDS, REBORN_TEAM_IDS };

/**
 * The bench pool for one season, sorted by id so the draw never depends on file order. Only players of an actual club count: the roster
 * data also holds a stray "NBA" bucket (50 rows in 2016, 70 in 2023) that is not a team, and a hero drawn from it would have nowhere to play.
 * "An actual club" is the league of THAT season (franchises.js leagueLayout), so the Charlotte expansion club's players are offered from 2005 on.
 */
export function benchPool(players, season = REBORN_SEASON) {
  return (players || [])
    .filter(
      (r) =>
        r &&
        leagueLayout(season).teamIds.includes(stableTeamId(r.team, season)) &&
        Number(r.season) === Number(season) &&
        Number(r.mpg) < 12 &&
        Number(r.gp) >= 10,
    )
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

/**
 * Seeded identity draw. Returns the identity object stored in root.reborn.
 * Historical identities start unrevealed; fictional ones are revealed at once.
 * `season` is the roster season (1996 or 1997); it defaults to the 1996-97
 * pool so every existing caller keeps drawing from the same 80 players.
 */
export function drawIdentity(seed, players, { season = REBORN_SEASON } = {}) {
  const seasonYear = Number(season);
  const seedText = String(seed ?? "");
  if (!seedText) throw new TypeError("drawIdentity requires a seed");
  const pool = benchPool(players, seasonYear);
  if (!pool.length) throw new Error(`drawIdentity: empty ${seasonYear} bench pool`);
  const rng = seededStream(hashSeed(seedText));
  const kind = rng() < HISTORICAL_SHARE ? "historical" : "fictional";
  if (kind === "historical") {
    const row = pool[Math.floor(rng() * pool.length)];
    return {
      kind,
      bref: row.bref,
      name: row.name,
      nameEn: row.nameEn || row.name,
      team: stableTeamId(row.team, seasonYear),   // the franchise's stable id, not the code that season's roster happens to use
      pos: row.pos,
      season: seasonYear,
      cardId: row.id,
      revealed: false,
    };
  }
  // Fictional: a generated rookie from the debut class of the start year
  // (season - 1), assigned to a team as a camp invitee.
  const startYear = seasonYear - 1;
  const generated = generatedProspects(seedText, players, startYear);
  if (!generated.length) throw new Error("drawIdentity: no generated prospect");
  // A generated prospect is a wrapper ({ prospectId, bref, player, ... });
  // the playable card is the nested player object.
  const wrapper = generated[Math.floor(rng() * generated.length)];
  const hero = withHeroRoom(wrapper.player, wrapper.potential);
  const pick = hero.player;
  const clubs = leagueLayout(seasonYear).teamIds;   // the first 29 are the 1996-97 franchises, in the same order, so earlier seeds draw the same club
  const team = clubs[Math.floor(rng() * clubs.length)];
  return {
    kind,
    bref: pick.bref,
    name: pick.name,
    nameEn: pick.nameEn || pick.name,
    team,
    pos: pick.pos,
    season: seasonYear,
    cardId: pick.id,
    revealed: true,
    generated: pick,
    ...(Number.isFinite(hero.potential) ? { potential: hero.potential } : {}),   // the OVR he may reach: a ceiling, not a promise (reborn/development.js)
  };
}

/**
 * The generated prospects for one start year (deterministic given the
 * seed): the debut class of that year, filtered to generated rookies.
 * Shared by the random draw and the creation flow's fictional choice. A run stores the chosen card (identity.generated), so a
 * saved run never depends on this again.
 */
export function generatedProspects(seed, players, startYear, { generator } = {}) {
  const seedText = String(seed ?? "");
  const historical = rookieClassForYear(Number(startYear), {
    seed: seedText,
    minimumSize: 0,
    players,
  });
  return rookieClassForYear(Number(startYear), {
    seed: seedText,
    minimumSize: historical.length + 20,
    players,
    ...(generator ? { generator } : {}),   // B236: a new run uses the current generator; measurements may ask for the legacy one
  }).filter((p) => String(p.bref || "").startsWith("generated-"));
}

/** A chosen historical identity: the row must be a bench-pool row for that season. */
export function identityForRow(row, season = REBORN_SEASON) {
  if (!row || !benchPool([row], Number(season)).length) {
    throw new Error(`identityForRow: not a ${season} bench player`);
  }
  return {
    kind: "historical",
    bref: row.bref,
    name: row.name,
    nameEn: row.nameEn || row.name,
    team: stableTeamId(row.team, season),
    pos: row.pos,
    season: Number(season),
    cardId: row.id,
    // Chosen, not drawn: the player picked this identity, so they know who
    // they are. The staged reveal only applies to the random draw.
    revealed: true,
  };
}

/**
 * The room a Reborn hero is always given (owner 2026-12-15, B236-B follow-up). The league's generated prospects carry the real rookies' potential
 * (a quarter never beat their debut; the better a man arrives, the less room), which is right for the league and wrong for the man the player
 * chose: 40-45% of the best-of-20 had no room at all. A hero's ceilings are lifted to at least current OVR + HERO_ROOM_FLOOR (a real rookie's
 * median gain is +5); a hero already above it, a custom hero (his own ceilings) and the league's drafted cards are untouched. Idempotent.
 * Returns the (possibly new) prospect card, its potential OVR and the scouting range moved with it.
 */
export const HERO_ROOM_FLOOR = 6;
export function withHeroRoom(player, potential, range = null) {
  if (!player || player.custom || !Number.isFinite(potential)) return { player, potential, range };
  const card = completeProspectCard(player);
  const current = overall(card);
  if (potential >= current + HERO_ROOM_FLOOR) return { player, potential, range };
  const target = Math.min(99, current + HERO_ROOM_FLOOR);
  const shift = target - potential;
  return {
    player: { ...player, ceilings: ceilingsFromPotential(card, target) },
    potential: target,
    range: range ? { min: Math.min(98, range.min + shift), max: Math.min(99, range.max + shift) } : range,
  };
}

/** A chosen fictional identity: the prospect must be a generated rookie. */
export function identityForGenerated(player, team, season = REBORN_SEASON, { potential = null } = {}) {
  if (!player || !String(player.bref || "").startsWith("generated-")) {
    throw new TypeError("identityForGenerated: not a generated prospect");
  }
  if (!leagueLayout(season).teamIds.includes(team)) {
    throw new RangeError(`identityForGenerated: not a league team: ${team}`);
  }
  const hero = withHeroRoom(player, potential);
  return {
    kind: "fictional",
    bref: player.bref,
    name: player.name,
    nameEn: player.nameEn || player.name,
    team,
    pos: player.pos,
    season: Number(season),
    cardId: player.id,
    revealed: true,
    generated: hero.player,
    ...(Number.isFinite(hero.potential) ? { potential: hero.potential } : {}),
  };
}

/** What the identity card shows. Unrevealed historical identities hide the name. */
export function identityCard(identity) {
  if (!identity) return null;
  if (identity.kind === "fictional" || identity.revealed) {
    return {
      name: identity.name,
      nameEn: identity.nameEn || identity.name,
      team: identity.team,
      pos: identity.pos,
      kind: identity.kind,
      revealed: true,
    };
  }
  return {
    name: "无名训练营球员",
    nameEn: "Unnamed Camp Player",
    team: identity.team,
    pos: identity.pos,
    kind: "historical",
    revealed: false,
    hint: "随信任提升揭示真实身份",
  };
}

/** Reveal the real name once trust reaches REVEAL_TRUST. Pure; returns a copy on change. */
export function maybeReveal(identity, trust) {
  if (!identity || identity.revealed || identity.kind !== "historical") return identity;
  if (Number(trust) >= REVEAL_TRUST) return { ...identity, revealed: true };
  return identity;
}

/**
 * Build the sim-ready card for an identity (a clone; the roster row is never
 * mutated). Growth deltas from root.reborn.player.growth are applied on read,
 * clamped to the attribute range — the original row stays untouched.
 */
export function buildPlayerCard(identity, players, { growth = {}, season = REBORN_SEASON, extraSkills = [] } = {}) {
  if (!identity) throw new TypeError("buildPlayerCard requires an identity");
  let card;
  if (identity.kind === "historical") {
    // The requested season's real card. A season beyond his real career (or a gap year) is his LAST real card at or before it, aged by the
    // years since: he does not slip back to the card of the season he started in, and he is not forty years old at twenty-eight ratings.
    const mine = (players || []).filter((r) => r?.bref === identity.bref && Number(r.season) <= Number(season));
    const row = mine.find((r) => Number(r.season) === Number(season)) || mine.reduce((a, b) => (!a || Number(b.season) > Number(a.season) ? b : a), null);
    if (!row) throw new Error(`buildPlayerCard: no ${season} row for ${identity.bref}`);
    card = seasonToCard(row);
    const yearsPast = Number(season) - Number(row.season);
    if (yearsPast > 0) {
      const age = resolvedAge(card);
      ageCard(card, age, age + yearsPast);
    }
  } else {
    const generated = identity.generated;
    if (!generated) throw new Error("buildPlayerCard: fictional identity has no generated prospect");
    // A generated prospect is rating-only; the engine needs shooting percentages (see prospectCard.js).
    card = completeProspectCard({ ...generated, team: identity.team });
    // Potential is a per-attribute ceiling for every hero without real later cards (a custom hero brings his own): derived from the prospect's potential
    // OVR, or the draft's rule of thumb for a save that kept none. Growth and offseason development never buy past it.
    if (!card.ceilings) card.ceilings = ceilingsFromPotential(card, Number.isFinite(identity.potential) ? identity.potential : overall(card) + DEFAULT_POTENTIAL_GAP);
  }
  const before = { ...card };   // the card as its derived fields were made: followRatings moves them by what the ratings change below
  // Every fictional identity ages with the seasons: older, and from 27 on weaker attribute by attribute (aging.js). A historical card brings its own real ratings.
  if (identity.kind === "fictional" && Number.isFinite(card.age)) ageCard(card, card.age, card.age + Math.max(0, season - identity.season));
  const deltas = growth?.[identity.bref]?.deltas || {};
  for (const [attribute, delta] of Object.entries(deltas)) {
    if (Number.isFinite(card[attribute]) && Number.isFinite(delta)) {
      // Deltas are small (+1 per level); only the 99 wall binds them.
      card[attribute] = Math.max(1, Math.min(99, card[attribute] + delta));
    }
  }
  followRatings(card, before);   // the engine reads percentages and sub-attributes, not the ratings: they must move with them
  // Signature Awakening (workstream D): skills the player awakened through
  // real game performance ride on the card, under the same gates the
  // epiphany path uses — learnable, retainable, and only while a slot is
  // free. Innate skills (from the roster row / generated prospect) are
  // untouched; extraSkills is additive only.
  for (const skillId of extraSkills || []) {
    if (!isLearnableSkill(skillId)) continue;
    if ((card.skills || []).includes(skillId)) continue;
    if (skillSlotsFull(card)) continue;
    if (!canRetainSkill(card, skillId)) continue;
    card.skills = [...(card.skills || []), skillId];
  }
  card.rebornClone = true;
  return card;
}

/**
 * Put the cloned player into his team's roster: the original card (same bref)
 * is replaced, never duplicated. A fictional identity is appended as the
 * camp invitee. Returns a new array; the input is untouched. Pass a
 * prebuilt `clone` to insert that exact card object (season driver).
 */
export function applyIdentityToRoster(teamCards, identity, { players, growth = {}, clone = null } = {}) {
  const card = clone || buildPlayerCard(identity, players, { growth });
  const next = (teamCards || []).filter((p) => p?.bref !== identity.bref);
  next.push(card);
  return next;
}

/** The root.reborn state for a fresh run (ADR-005 §4 data model). */
export function createRebornState(
  seed,
  players,
  { startYear = REBORN_START_YEAR, identity = null, origin = null, identityPlaces, startTrust = TRUST_START } = {},
) {
  const season = seasonForStartYear(startYear);
  // A chosen identity skips the draw (creation flow); a random run draws.
  const drawn = identity || drawIdentity(seed, players, { season });
  if (drawn.season !== season) {
    throw new Error(`createRebornState: identity is from season ${drawn.season}, not ${season}`);
  }
  // M4-C: freeze the account's identity places as they are at creation
  // (ADR-004 D1). Absent when the account has none — old saves and
  // place-less accounts read through the live-account fallback instead.
  const identitySnapshot = snapshotIdentityPlaces(identityPlaces);
  return {
    version: 1,
    seed: String(seed),
    startYear: Number(startYear),
    boundary: "preseason",
    role: "player",
    origin: origin || (identity ? "chosen-identity" : "random-destiny"),
    difficulty: "underdog",
    ...(identitySnapshot ? { identitySnapshot } : {}),
    identity: drawn,
    player: {
      teamId: drawn.team,
      coachTrust: startTrust,
      rotationRole: roleForTrust(startTrust),
      contractStatus: "camp",
      seasonYear: season,
      growth: {},
      seasonLog: [],
    },
    timeline: { events: [] },
  };
}
