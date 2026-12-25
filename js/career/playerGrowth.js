/**
 * C2: player XP and in-season growth (docs/CAREER_LIFE_ROADMAP.md 2.2).
 *
 * Every game your players earn XP (minutes x how well they played x how young they are). Enough XP
 * is a level, and a level is +1 on one attribute -- small, capped, and never past what the player's
 * REAL later cards ever reached (plus a sliver for "you changed his timeline").
 *
 * Pure functions: nothing here touches a season or a save. `awardGrowth` takes the state and the
 * game's lines and hands back the new state + which attribute values changed; the caller applies it.
 * State is only `{ [bref]: { year, xp, levels, deltas } }` for players who earned something, so it
 * stays tiny (roadmap principle: store aggregates, not per-game logs).
 */
import {
  GROWTH_AGE_TABLE,
  GROWTH_CEILING_SLACK,
  GROWTH_PERF_BASE,
  GROWTH_PERF_MAX,
  GROWTH_PERF_MIN,
  GROWTH_PERF_PER_SCORE,
  GROWTH_PRACTICE_XP,
  GROWTH_XP_PER_LEVEL,
} from "./balance.js";
import { FOCUS_ATTRIBUTES } from "../engine/developmentRules.js";
import { resolvedAge } from "../data/playerAge.js";
import { clamp } from "../core/seededRandom.js";

const ATTRIBUTE_MAX = 99;

// Corrupt-save guards (B351): only real finite numbers count -- a string "30",
// Infinity or NaN in a line/entry must not fabricate XP, levels or ratings.
const finite = (value) => typeof value === "number" && Number.isFinite(value);
// A year/season as a finite number or a numeric string ("2030"); anything
// else is corrupt and reads as null (B352).
const yearOf = (value) =>
  finite(value) ? value
  : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value)
  : null;
const plainObject = (value) =>
  value && typeof value === "object" && !Array.isArray(value) ? value : null;
// Assign even a "__proto__" bref/id as an own key instead of mutating the prototype.
const setOwn = (obj, key, value) =>
  Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });

/** Row of GROWTH_AGE_TABLE for an age: XP speed and the season's level cap. A corrupt age reads as a veteran (slowest XP, no levels), never undefined. */
export const ageRow = (age) =>
  finite(age) && age >= 0
    ? GROWTH_AGE_TABLE.find((row) => age <= row.maxAge)
    : GROWTH_AGE_TABLE[GROWTH_AGE_TABLE.length - 1];

/** XP one game is worth. `line` is a settled report line ({ min, score }). */
export function gameXp(line, age) {
  const minutes = finite(line?.min) ? line.min : 0;
  if (minutes <= 0) return 0;
  const perf = clamp(
    GROWTH_PERF_BASE + (finite(line.score) ? line.score : 0) * GROWTH_PERF_PER_SCORE,
    GROWTH_PERF_MIN,
    GROWTH_PERF_MAX,
  );
  return Math.round(minutes * perf * ageRow(age).xp);
}

/** Practice-day XP: only a line marked `practice` (a completed training week) earns it; youth speeds it like game XP. */
export const practiceXp = (line, age) => (line?.practice === true ? Math.round(GROWTH_PRACTICE_XP * ageRow(age).xp) : 0);

/**
 * The attributes a player trains: the plan's own list when it names one (a Reborn specialisation week), else his
 * focus's, else the balanced trio. Either way the level cap and the ceilings below decide how far they go.
 */
export const trainedAttributes = (plan) => {
  const own = Array.isArray(plan?.attributes)
    ? plan.attributes.filter(
        (attribute) =>
          typeof attribute === "string" && attribute &&
          attribute !== "__proto__" && attribute !== "constructor" && attribute !== "prototype",
      )
    : [];
  if (own.length) return own;
  // Own-key lookup: focus "constructor"/"__proto__" must not read inherited values.
  // Copy (B352): callers must not mutate the shared FOCUS_ATTRIBUTES arrays.
  return Object.hasOwn(FOCUS_ATTRIBUTES, plan?.focus) && Array.isArray(FOCUS_ATTRIBUTES[plan.focus])
    ? [...FOCUS_ATTRIBUTES[plan.focus]]
    : [...FOCUS_ATTRIBUTES.balanced];
};

/**
 * Highest value `attribute` may reach this season. `base` is the value at the start of the season
 * (current minus what he has gained since). With a real career, the best that attribute ever was on
 * a card from this season onward, plus the slack; without one, only the 99 wall.
 */
export function attributeCeiling(player, attribute, base, ladder) {
  // A custom player has no real later cards; the potential he was built with is his ceiling (never below where he already is).
  if (!finite(base)) return base === Infinity ? ATTRIBUTE_MAX : Number.NEGATIVE_INFINITY;
  const own = player?.ceilings?.[attribute];
  if (finite(own)) return Math.min(ATTRIBUTE_MAX, Math.max(base, own));
  // Corrupt season (B352): which ladder cards are "later" is unknowable, so
  // refuse growth (like a corrupt base) instead of counting the whole ladder
  // -- past peaks included -- as the ceiling. No ladder evidence at all
  // keeps the existing 99 wall below. A numeric-string season reads as that
  // season, matching resolvedAge's numeric-string age.
  const season = yearOf(player?.season);
  const cards = (Array.isArray(ladder) ? ladder : []).filter((card) => card && finite(card.season));
  if (season === null && cards.length) return Number.NEGATIVE_INFINITY;
  const later = cards
    .filter((card) => season !== null && card.season >= season)
    .map((card) => card[attribute])
    .filter(finite);
  if (!later.length) return ATTRIBUTE_MAX;
  return Math.min(ATTRIBUTE_MAX, Math.max(base, ...later) + GROWTH_CEILING_SLACK);
}

/**
 * Award one game's XP to your players.
 *
 * @param {object} args
 * @param {object} args.growth     current state (`career.management.growth`); never mutated
 * @param {object} args.plans      `career.management.developmentPlans` (picks which attributes train)
 * @param {number} args.year       the season's year; entries from other years are dropped
 * @param {Array}  args.players    the user roster (cards with `id`, `bref`, attributes)
 * @param {Array}  args.lines      `report.lines` of the settled game
 * @param {Function} [args.ladderOf]  bref -> that player's real card ladder (injected: keeps this pure)
 * @param {number} [args.xpMultiplier]  the coach's development perk (career/coachPerks.js); 1 = none
 * @returns {{ growth: object, changes: Object<string, Object<string, number>>, entries: Array }}
 *   `changes[playerId]` = the new VALUES of the attributes that levelled; `entries` feeds the card.
 */
export function awardGrowth(args) {
  const {
    growth = {}, plans = {}, year, players = [], lines = [],
    ladderOf = () => [], xpMultiplier = 1,
  } = plainObject(args) || {};
  const boost = Number.isFinite(xpMultiplier) && xpMultiplier > 0 ? xpMultiplier : 1;
  // Year type mismatch (B352): a banked entry stamped "2030" against year
  // 2030 (or vice versa) is the same season -- keep it and normalize the
  // stamp instead of silently dropping the banked XP/levels.
  const seasonYear = yearOf(year);
  const next = {};
  for (const [bref, entry] of Object.entries(plainObject(growth) || {})) {
    if (!plainObject(entry) || seasonYear === null || yearOf(entry.year) !== seasonYear) continue;
    // A corrupt banked entry resets to fresh instead of fabricating levels
    // (string xp concatenated, negative levels, NaN xp saved back).
    const banked = finite(entry.xp) && entry.xp >= 0 && finite(entry.levels) && entry.levels >= 0;
    const deltas = {};
    for (const [attribute, delta] of Object.entries(plainObject(entry.deltas) || {})) {
      if (attribute !== "__proto__" && finite(delta)) deltas[attribute] = delta;
    }
    setOwn(next, bref, {
      ...entry,
      year: seasonYear,
      xp: banked ? entry.xp : 0,
      levels: banked ? Math.floor(entry.levels) : 0,
      deltas,
    });
  }
  const planOf = plainObject(plans) || {};
  const roster = Array.isArray(players) ? players : [];
  const reportLines = Array.isArray(lines) ? lines : [];
  const ladderFor = typeof ladderOf === "function" ? ladderOf : () => [];
  const changes = {};
  const entries = [];

  const seen = new Set();
  for (const line of reportLines) {
    if (!plainObject(line)) continue;
    const player = roster.find((candidate) => plainObject(candidate) && candidate.id === line.id);
    if (!player || typeof player.id !== "string" || !player.id) continue;
    if (typeof player.bref !== "string" || !player.bref) continue;
    if (seen.has(player.id)) continue; // one report line per player; a duplicate must not double-count
    seen.add(player.id);
    const age = resolvedAge(player);
    const row = ageRow(age);
    const practice = Math.round(practiceXp(line, age) * boost);
    const gain = Math.round(gameXp(line, age) * boost) + practice;
    if (!finite(gain) || gain <= 0) continue;

    const entry = Object.hasOwn(next, player.bref)
      ? next[player.bref]
      : { year: seasonYear ?? year, xp: 0, levels: 0, deltas: {} };
    const attributes = trainedAttributes(Object.hasOwn(planOf, player.bref) ? planOf[player.bref] : undefined);
    const ladder = ladderFor(player.bref);
    const leveled = [];
    let xp = entry.xp + gain;
    let blocked = false;

    while (xp >= GROWTH_XP_PER_LEVEL && entry.levels < row.levels) {
      const start = entry.levels % attributes.length;
      const order = attributes.map((_, i) => attributes[(start + i) % attributes.length]);
      const valueOf = (attribute) => {
        const changed = Object.hasOwn(changes, player.id) ? changes[player.id][attribute] : undefined;
        const raw = changed ?? player[attribute];
        // Missing attribute keeps the old 50 default; a present-but-corrupt
        // value ("80", NaN, Infinity) is not levelable instead of fabricating a rating.
        return raw == null ? 50 : finite(raw) ? raw : NaN;
      };
      const pick = order.find((attribute) => {
        const value = valueOf(attribute);
        const base = value - (finite(entry.deltas[attribute]) ? entry.deltas[attribute] : 0);
        return value < attributeCeiling(player, attribute, base, ladder);
      });
      if (!pick) { blocked = true; break; }
      const from = valueOf(pick);
      setOwn(changes, player.id, {
        ...(Object.hasOwn(changes, player.id) ? changes[player.id] : {}),
        [pick]: from + 1,
      });
      entry.deltas[pick] = (entry.deltas[pick] || 0) + 1;
      entry.levels += 1;
      xp -= GROWTH_XP_PER_LEVEL;
      leveled.push({ attribute: pick, from, to: from + 1 });
    }
    // Nothing left to buy (level cap or ceiling): the bar sits full instead of overflowing forever.
    const capped = blocked || entry.levels >= row.levels;
    entry.xp = capped ? Math.min(xp, GROWTH_XP_PER_LEVEL) : xp;
    setOwn(next, player.bref, entry);

    entries.push({
      id: line.id,
      name: line.name,
      xp: gain,
      practice,
      total: entry.xp,
      progress: Math.min(1, entry.xp / GROWTH_XP_PER_LEVEL),
      levels: entry.levels,
      levelCap: row.levels,
      capped,
      leveled,
    });
  }

  entries.sort((a, b) => b.leveled.length - a.leveled.length || b.xp - a.xp);
  return { growth: next, changes, entries };
}
