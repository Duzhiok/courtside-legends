/**
 * Player Reborn: retirement (R1/R2, docs/implementation/reborn-retirement.md). A career phase, never a game over:
 * the player chooses it, the run freezes into ONE record, and the account keeps that record after a new career
 * replaces `root.reborn` (there is one run slot; the old hero must not be lost).
 *
 * The record is computed once, at the choice, from the run's own sources (the season log, the timeline, honours,
 * milestones, rivals, mentor, awakening ledger, the frozen look) and read-only after. Whatever the run never
 * recorded is listed in `unknown`, never invented: individual awards (Reborn has no award system), and the OVR of
 * seasons played before season snapshots existed (the growth ledger is cumulative, so an old season's card cannot
 * be rebuilt honestly from it).
 *
 * The memorial card is collection-only: `competitive: false`, and a sandbox career keeps `sandbox: true`. Nothing
 * here (or anywhere) imports a retired card into My Team or another competitive mode.
 *
 * Pure: no DOM, no storage. Idempotent: retiring a retired run returns it unchanged; mirroring twice adds once.
 */
import { overall } from "../data/players.js";
import { awakenedSkillIds } from "../career/player/signatureAwakening.js";
import { appendLegacyEvent } from "../career/careerRelationships.js";
import { CUSTOM_ATTRIBUTES } from "./customPlayer.js";
import { buildPlayerCard } from "./identity.js";
import { careerTotals, milestonesFor } from "./milestones.js";
import { rivalryLedger } from "./rivalry.js";
import { mentorshipRecord } from "./mentorship.js";

export const RETIREMENT_VERSION = 1;

export const isRetired = (reborn) => !!reborn?.retired;
export const legendId = (reborn) => `retired:${reborn?.seed}`;

/** The 14 ratings and the OVR of a card: the snapshot a season (or the retirement) leaves. */
export function ratingSnapshot(card) {
  const ratings = {};
  for (const k of CUSTOM_ATTRIBUTES) if (Number.isFinite(card?.[k])) ratings[k] = card[k];
  return { ovr: overall(card), ratings };
}

/** Write the snapshot of season `year` onto a run (mutates `next`, a clone the caller owns). Called by the rollover and by retirement. */
export function recordSeasonSnapshot(next, year, card) {
  if (!next?.player || !card || !Number.isInteger(Number(year))) return next;
  next.player.seasonSnapshots = { ...(next.player.seasonSnapshots || {}), [Number(year)]: ratingSnapshot(card) };
  return next;
}

/** The card the run has in `year`: growth ledger + awakened skills, the recipe the season screen uses. */
function cardIn(reborn, players, year) {
  return buildPlayerCard(reborn.identity, players, {
    growth: reborn.player.growth,
    season: year,
    extraSkills: awakenedSkillIds(reborn.player.awakening),
  });
}

/** Team per season: the team he started with, then every season_start that moved him. */
export function teamsByYear(reborn) {
  const out = {};
  let team = reborn?.identity?.team || null;
  const start = Number(reborn?.identity?.season ?? reborn?.startYear);   // a season year (1996 start = the 1996-97 season = 1997), not the start label
  if (team && Number.isFinite(start)) out[start] = team;
  for (const e of reborn?.timeline?.events || []) {
    if (e?.event === "season_start" && Number.isInteger(e.year)) {
      if (e.team) team = e.team;
      if (team) out[e.year] = team;
    }
  }
  return out;
}

const STAT_KEYS = ["min", "pts", "reb", "ast", "stl", "blk"];
const num = (v) => (Number.isFinite(v) ? v : 0);

/** One line per season from the append-only season log: regular season and playoffs apart. */
export function seasonLines(reborn) {
  const teams = teamsByYear(reborn);
  const byYear = new Map();
  for (const e of reborn?.player?.seasonLog || []) {
    if (!Number.isInteger(e?.year)) continue;
    if (!byYear.has(e.year)) byYear.set(e.year, { year: e.year, team: null, gp: 0, gs: 0, w: 0, l: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, playoffs: null });
    const line = byYear.get(e.year);
    const bucket = e.po ? (line.playoffs ||= { gp: 0, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 }) : line;
    if (!e.po) {
      if (e.won === true) line.w += 1;
      else if (e.won === false) line.l += 1;
      if (e.started) line.gs += 1;
    }
    if (num(e.min) > 0) bucket.gp += 1;
    for (const k of STAT_KEYS) bucket[k] += num(e[k]);
  }
  // The team of a year: the last move at or before it.
  const known = Object.keys(teams).map(Number).sort((a, b) => a - b);
  for (const line of byYear.values()) {
    const at = known.filter((y) => y <= line.year).pop();
    line.team = at != null ? teams[at] : null;
    line.min = Math.round(line.min);
    if (line.playoffs) line.playoffs.min = Math.round(line.playoffs.min);
  }
  return [...byYear.values()].sort((a, b) => a.year - b.year);
}

/** The frozen record of a career, computed from the run as it stands (`card` = his card the season he retires). */
export function legacyRecord(reborn, card, year) {
  const id = reborn.identity || {};
  const seasons = seasonLines(reborn);
  const snapshots = { ...(reborn.player?.seasonSnapshots || {}), [Number(year)]: ratingSnapshot(card) };
  const snapYears = Object.keys(snapshots).map(Number).sort((a, b) => a - b);
  const peakYear = snapYears.reduce((best, y) => (best == null || snapshots[y].ovr > snapshots[best].ovr ? y : best), null);
  const unknownOvrSeasons = seasons.map((s) => s.year).filter((y) => !snapshots[y]);
  const totals = careerTotals(reborn);
  const unknown = ["awards"];
  if (unknownOvrSeasons.length) unknown.push("ovrBefore");
  const mentor = mentorshipRecord(reborn);
  return {
    id: legendId(reborn),
    version: RETIREMENT_VERSION,
    seed: String(reborn.seed),
    retiredYear: Number(year),
    startYear: Number(reborn.startYear ?? id.season),   // the label the player picked
    firstSeason: Number(id.season ?? reborn.startYear),   // the season year of his first season
    age: Number.isFinite(card?.age) ? card.age : null,
    seasonsPlayed: seasons.length,
    identity: {
      kind: id.kind,
      ...(id.custom ? { custom: true, originId: id.originId ?? null } : {}),
      ...(id.bref ? { bref: id.bref } : {}),
      name: id.name ?? card?.name ?? null,
      nameEn: id.nameEn ?? id.name ?? null,
      pos: id.pos ?? card?.pos ?? null,
      ...(id.generated?.secondaryPos ? { secondaryPos: id.generated.secondaryPos } : {}),
      heightCm: Number.isFinite(card?.heightCm) ? card.heightCm : null,
      weightKg: Number.isFinite(card?.weightKg) ? card.weightKg : null,
      ...(id.generated?.archetype ? { archetype: id.generated.archetype } : {}),
    },
    look: id.look ?? null,
    sandbox: !!reborn.rules?.sandbox,
    competitive: false,
    teams: [...new Set(seasons.map((s) => s.team).filter(Boolean))],
    seasons,
    totals: { ...totals, min: seasons.reduce((s, x) => s + x.min, 0), playoffGames: seasons.reduce((s, x) => s + (x.playoffs?.gp || 0), 0) },
    ovr: {
      retire: snapshots[Number(year)].ovr,
      peak: peakYear != null ? snapshots[peakYear].ovr : null,
      peakYear,
      unknownSeasons: unknownOvrSeasons,
    },
    cards: { retire: snapshots[Number(year)], peak: peakYear != null ? snapshots[peakYear] : null },
    skills: [...(card?.skills || [])],
    awakened: (reborn.player?.awakening?.awakened || []).map((a) => ({ skillId: a.skillId, season: a.season ?? null })),
    honors: (reborn.honors || []).map((h) => ({ type: h.type, year: h.year, teamId: h.teamId ?? null })),
    // The fields milestoneName renders from, frozen (the log they were computed from does not travel with the record).
    milestones: milestonesFor(reborn).map((m) => ({ id: m.id, kind: m.kind, year: m.year ?? null, ...(m.metric ? { metric: m.metric } : {}), ...(m.threshold != null ? { threshold: m.threshold } : {}), ...(m.round != null ? { round: m.round } : {}) })),
    rivals: rivalryLedger(reborn).rivals.map((r) => ({ name: r.name ?? null, nameEn: r.nameEn ?? null, bref: r.bref ?? null, games: Array.isArray(r.games) ? r.games.length : 0 })),
    mentor: mentor ? { mentorBref: mentor.mentorBref, name: mentor.name, nameEn: mentor.nameEn ?? null, sinceYear: mentor.sinceYear } : null,
    unknown,
  };
}

/**
 * Retire the run in season `year`. Returns a new run with `retired` (the frozen record) and one timeline line; a run that is
 * already retired comes back unchanged (a reload or a double click never writes a second record).
 */
export function retireCareer(reborn, { players, year } = {}) {
  if (!reborn || isRetired(reborn)) return reborn;
  const seasonYear = Number(year ?? reborn.player?.seasonYear);
  const card = cardIn(reborn, players, seasonYear);
  const next = structuredClone(reborn);
  recordSeasonSnapshot(next, seasonYear, card);
  next.retired = legacyRecord(next, card, seasonYear);
  next.timeline = { ...(next.timeline || {}), events: [...(next.timeline?.events || []), { year: seasonYear, event: "retired", age: next.retired.age }] };
  return next;
}

/** The account's retired heroes (the collection room), oldest first. */
export const legendsOf = (account) => (Array.isArray(account?.rebornLegends) ? account.rebornLegends : []);

/**
 * How many retired heroes the account holds — or null when the account has
 * never recorded one (the field exists only after a first retirement).
 * `legendsOf` erases that distinction (absent reads as []), but a derived
 * readout must not: no record is "no record", never a fabricated zero.
 * Read-only: this is the accessor other modules use instead of touching
 * the store directly (see the guard in tests/rebornRetirement.test.js).
 */
export const retiredCount = (account) => (Array.isArray(account?.rebornLegends) ? account.rebornLegends.length : null);

/** Give the account its copy of a retired run's record (deduped by id) and one legacy line. Returns 1 when added, else 0. */
export function mirrorRetirementToAccount(account, reborn) {
  if (!account || !isRetired(reborn)) return 0;
  const record = reborn.retired;
  if (legendsOf(account).some((r) => r.id === record.id)) return 0;
  account.rebornLegends = [...legendsOf(account), structuredClone(record)];
  const lastTeam = record.seasons.at(-1)?.team || null;
  const name = record.identity.name || "—";
  appendLegacyEvent(account, {
    id: `retire:${record.seed}`, type: "transition", season: record.retiredYear,
    summary: `${name} 退役（${record.seasonsPlayed} 个赛季，生涯 ${record.totals.pts} 分）`,
    summaryEn: `${record.identity.nameEn || name} retired (${record.seasonsPlayed} seasons, ${record.totals.pts} career points)`,
    data: { from: lastTeam, to: null, reason: "retired" },
  });
  return 1;
}
