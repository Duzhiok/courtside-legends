/**
 * Hometown Challenge lineup building (ADR-009 H4, M4-B): your represented
 * city's legends vs a random historic strong team. This file only builds
 * teams from the sourced relation table — the game itself is played on the
 * EXISTING GameSim by js/modes/hometownChallengeGame.js (playChallengeGame),
 * no second simulator, no rule changes, no fabricated players.
 *
 * The lineup is generated from the sourced relation table only. When the
 * represented city itself has fewer than 5 people, the lineup fills from
 * the fallback levels (region, then country) and says which levels it used.
 * Still fewer than 5 distinct people -> the challenge is unavailable
 * (hidden), never padded with invented players.
 *
 * B442 corrupt-input guards: only real strings/records/arrays line up — a
 * toString place/team/season, a prototype/unknown relation, a wrong-bref or
 * throwing cardFor and a corrupt rng/size/ovr fall back to the existing
 * unavailable/null/default shape, never a fabricated lineup or team name.
 */
import { CURATED, locationChain, matchPlace } from "./hometown.js";

const CHALLENGE_MIN_PLAYERS = 5;
const CHALLENGE_TEAM_SIZE = 10;
const RELATION_ORDER = { BIRTHPLACE: 0, RAISED_IN: 1, TEAM_LEGACY: 2 };
const SCAN_CAP = 100000; // far above the real tables/pool; bounds a corrupt scan

const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const field = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const isText = (v) => typeof v === "string" && v.length > 0;

/** A location row matchPlace/locationChain can read without coercion or a throw. */
function cleanLocations(locations) {
  if (locations === undefined) return undefined; // matchPlace's own default table
  if (!Array.isArray(locations)) return null;
  return locations.slice(0, SCAN_CAP).filter((l) => {
    const names = field(l, "names");
    const aliases = field(l, "aliases");
    const parentId = field(l, "parentId");
    return isText(field(l, "id")) && isText(field(l, "level"))
      && isRecord(names) && typeof field(names, "zh") === "string" && typeof field(names, "en") === "string"
      && (aliases === undefined || (Array.isArray(aliases) && aliases.every((a) => typeof a === "string")))
      && (parentId === undefined || parentId === null || typeof parentId === "string");
  });
}

/**
 * Build the hometown team for a place. `cardFor(bref)` must return that
 * person's best card (the caller owns the roster); a bref without a card
 * is skipped, never replaced by someone else.
 * Returns { available, players, brefs, filledFrom, team }.
 */
export function buildChallengeTeam(opts = {}) {
  const empty = { available: false, players: [], brefs: [], filledFrom: [], team: null };
  if (!isRecord(opts)) return empty;
  const placeText = field(opts, "placeText");
  const cardFor = field(opts, "cardFor");
  const recordsIn = field(opts, "records");
  const locations = cleanLocations(field(opts, "locations"));
  const teamName = field(opts, "teamName");
  if (locations === null || typeof placeText !== "string" || typeof cardFor !== "function") return empty;
  const records = (recordsIn === undefined ? CURATED.records : Array.isArray(recordsIn) ? recordsIn : [])
    .slice(0, SCAN_CAP)
    .map((r) => ({ bref: field(r, "bref"), locationId: field(r, "locationId"), relation: field(r, "relation") }))
    .filter((r) => isText(r.bref) && isText(r.locationId) && Object.hasOwn(RELATION_ORDER, r.relation));
  const location = matchPlace(placeText, locations);
  if (!location) return empty;
  const people = new Map(); // bref -> { relation, level }
  const filledFrom = [];
  for (const loc of locationChain(location, locations)) {
    const recs = records.filter((r) => r.locationId === loc.id)
      .sort((a, b) => (RELATION_ORDER[a.relation] - RELATION_ORDER[b.relation]) || a.bref.localeCompare(b.bref));
    let added = false;
    for (const r of recs) {
      if (!people.has(r.bref)) {
        people.set(r.bref, { relation: r.relation, level: loc.level });
        added = true;
      }
    }
    if (added) filledFrom.push(loc.level);
    if (people.size >= CHALLENGE_TEAM_SIZE) break;
  }
  if (people.size < CHALLENGE_MIN_PLAYERS) return empty;
  const brefs = [...people.keys()].slice(0, CHALLENGE_TEAM_SIZE);
  const players = [];
  for (const b of brefs) {
    let card;
    try { card = cardFor(b); } catch { card = null; }
    if (isRecord(card) && field(card, "bref") === b) players.push(card);
  }
  if (players.length < CHALLENGE_MIN_PLAYERS) return empty;
  return {
    available: true,
    players,
    brefs: players.map((p) => p.bref),
    filledFrom,
    team: { name: isText(teamName) ? teamName : `${placeText.trim()} Legends`, players },
  };
}

/**
 * A random historic strong team from a card pool: a real (team, season)
 * group with at least 5 distinct people, chosen with the injected rng,
 * taking that group's best cards. Returns { name, players } or null.
 */
export function pickOpponentTeam(cards, opts = {}) {
  const o = isRecord(opts) ? opts : {};
  const rngIn = field(o, "rng");
  const rng = typeof rngIn === "function" ? rngIn : Math.random;
  const sizeIn = field(o, "size");
  const size = Number.isInteger(sizeIn) && sizeIn >= CHALLENGE_MIN_PLAYERS ? sizeIn : CHALLENGE_TEAM_SIZE;
  const ovrIn = field(o, "ovrOf");
  const ovrOf = typeof ovrIn === "function" ? ovrIn : (c) => c.ovr2k ?? c.ovr ?? 0;
  const ovr = (c) => { try { const v = ovrOf(c); return Number.isFinite(v) ? v : 0; } catch { return 0; } };
  const groups = new Map();
  for (const c of (Array.isArray(cards) ? cards.slice(0, SCAN_CAP) : [])) {
    const team = field(c, "team");
    const season = field(c, "season");
    const bref = field(c, "bref");
    const seasonOk = (isText(season) && !season.includes("|")) || Number.isInteger(season);
    if (!isText(team) || team.includes("|") || !seasonOk || !isText(bref)) continue;
    const key = `${team}|${season}`;
    const byBref = groups.get(key) || new Map();
    const prev = byBref.get(bref);
    const entry = { card: c, ovr: ovr(c) };
    if (!prev || entry.ovr > prev.ovr) byBref.set(bref, entry);
    groups.set(key, byBref);
  }
  const strong = [...groups.entries()]
    .map(([key, byBref]) => ({ key, entries: [...byBref.values()].sort((a, b) => b.ovr - a.ovr) }))
    .filter((g) => g.entries.length >= CHALLENGE_MIN_PLAYERS)
    // "Strong": judge by the starting five, not by roster depth.
    .map((g) => ({ ...g, power: g.entries.slice(0, 5).reduce((s, e) => s + e.ovr, 0) }))
    .sort((a, b) => b.power - a.power)
    .slice(0, 24);
  if (!strong.length) return null;
  let roll;
  try { roll = rng(); } catch { return null; }
  if (!Number.isFinite(roll)) return null;
  const pick = strong[Math.max(0, Math.min(strong.length - 1, Math.floor(roll * strong.length)))];
  const [team, season] = pick.key.split("|");
  return { name: `${team} ${season}`, players: pick.entries.slice(0, size).map((e) => e.card) };
}
