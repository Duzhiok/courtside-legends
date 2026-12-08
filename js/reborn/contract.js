/**
 * Player Reborn PR5 — season-end contract (ADR-005 §4, prep doc).
 *
 * The contract is decided by the coach's trust — the season's performance
 * summary, already earned on court (no interview, no prophecy):
 *   trust >= 50 (rotation or better)  -> re-sign, a real contract
 *   trust 30-49 (bench)               -> minimum deal
 *   trust < 30 (garbage / DNP)        -> cut
 * Being cut is NOT a Game Over: the player goes to tryout / free agency and
 * the timeline continues into the next season. The timeline stays
 * continuous across 2 seasons: growth carries over at the engine's rate
 * (carriedDeltas), the coach's trust carries on the same team and resets to
 * camp for a cut player, and timeline events store aggregate values only.
 */
import { applyTransfer } from "./teamchange.js";
import { carriedDeltas } from "../engine/developmentRules.js";
import { GROWTH_CARRYOVER } from "../core/tuning.js";
import { combineGrowthBoosts, developOffseason } from "./development.js";
import { focusAttributes } from "./training.js";
import { seasonResetFragments } from "./fragments.js";
import { summerBoostBonus } from "./summerBoost.js";
import { upkeepRelief } from "./upkeep.js";
import { effectiveExtras } from "./skillShelf.js";
import { buildPlayerCard, REBORN_SEASON } from "./identity.js";
import { roleForTrust, TRUST_START } from "./trust.js";
import { archivePlayoffSeason } from "./honors.js";
import { recordSeasonSnapshot } from "./retirement.js";

const CONTRACT_LABEL = {
  resign: { zh: "续约", en: "Re-signed" },
  minimum: { zh: "底薪留队", en: "Minimum deal" },
  cut: { zh: "被裁", en: "Cut" },
  // The starting state: on a camp tryout, no contract decision yet.
  camp: { zh: "试训期", en: "Camp" },
};

/** Localized label for a contract status; unknown values fall back to the raw id. */
export function contractStatusLabel(status, lang = "zh") {
  return CONTRACT_LABEL[status]?.[lang === "en" ? "en" : "zh"] || status;
}

/** Trust thresholds for the contract decision. */
export const CONTRACT_TRUST = { resign: 50, minimum: 30 };

/** Season aggregates from the log (aggregates only — no per-play data). */
export function seasonSummary(reborn, year) {
  // The regular season only: a playoff game (`po`) is not one of the 82 and must not move the contract decision's games / wins / minutes.
  const log = (reborn?.player?.seasonLog || []).filter((g) => g.year === year && !g.po);
  const games = log.length;
  const wins = log.filter((g) => g.won).length;
  const minutes = log.reduce((n, g) => n + (g.min || 0), 0);
  const points = log.reduce((n, g) => n + (g.pts || 0), 0);
  return {
    year,
    games,
    wins,
    avgMin: games ? Math.round((minutes / games) * 10) / 10 : 0,
    avgPts: games ? Math.round((points / games) * 10) / 10 : 0,
    takeovers: log.reduce((n, g) => n + (g.takeovers || 0), 0),
  };
}

/** The contract decision: trust is the season's performance summary. */
export function contractDecision(reborn, year) {
  const trust = reborn?.player?.coachTrust ?? 0;
  const summary = seasonSummary(reborn, year);
  // #9: a struck security negotiation covers the season after the deal (its year is the offseason before
  // this season): the cut line is the negotiated one, not 30. The 50/30 thresholds are unchanged otherwise.
  const neg = reborn?.player?.negotiation;
  const cutLine = neg?.outcome === "struck" && Number(neg.year) === Number(year) - 1 && Number.isFinite(neg.cutLine)
    ? neg.cutLine
    : CONTRACT_TRUST.minimum;
  const type = trust >= CONTRACT_TRUST.resign
    ? "resign"
    : trust >= cutLine
      ? "minimum"
      : "cut";
  return { type, trust, ...summary };
}

/**
 * Settle the season-end contract. Returns the new state + the outcome.
 * Cut is not a Game Over — the player goes to tryout / free agency.
 */
export function settleContract(reborn, { year } = {}) {
  const seasonYear = year ?? reborn?.player?.seasonYear ?? REBORN_SEASON;
  const decision = contractDecision(reborn, seasonYear);
  const next = structuredClone(reborn);
  next.player.contractStatus = decision.type;
  if (decision.type === "cut") {
    next.player.freeAgency = { status: "tryout", sinceYear: seasonYear };
  } else {
    delete next.player.freeAgency;
  }
  const events = [...(next.timeline?.events || [])];
  events.push({
    year: seasonYear,
    event: "contract",
    outcome: decision.type,
    trust: decision.trust,
    games: decision.games,
    avgMin: decision.avgMin,
  });
  next.timeline = { ...(next.timeline || {}), events };
  return { reborn: next, outcome: decision };
}

/**
 * Share of a season's growth that survives the rollover. A hero with a real card next season keeps half (that card brings its own growth);
 * one WITHOUT (a fictional or custom hero, or a historical one past the end of his real career) keeps all of it: his card is rebuilt from the
 * same base every season, so with half he would never get further than one season's gains from where he started.
 */
export function growthCarryShare(reborn, nextYear, players) {
  const { identity } = reborn;
  if (identity.kind !== "historical") return 1;
  const real = (players || []).some((r) => r?.bref === identity.bref && Number(r.season) === Number(nextYear));
  return real || !players ? GROWTH_CARRYOVER : 1;
}

/**
 * What the summer will add to a hero with no real next card (reborn/development.js), or null for one whose next real card brings real growth.
 * Pure: the contract panel previews it before the rollover and the rollover applies exactly this, so what the player was told is what happens.
 */
export function seasonDevelopment(reborn, { year, players } = {}) {
  const seasonYear = year ?? reborn?.player?.seasonYear ?? REBORN_SEASON;
  if (growthCarryShare(reborn, seasonYear + 1, players) !== 1) return null;
  const card = buildPlayerCard(reborn.identity, players || [], { growth: reborn.player.growth || {}, season: seasonYear });
  const focus = reborn.player.training?.focus ? focusAttributes(reborn.player.training.focus) : [];
  return {
    year: seasonYear,
    ...developOffseason({ card, log: reborn.player.seasonLog, year: seasonYear, focus, plan: reborn.player.offseasonPlan, bank: reborn.player.development?.bank, multiplier: combineGrowthBoosts({ fragments: summerBoostBonus(reborn) }), relief: upkeepRelief(reborn) }),
  };
}

/** The ledger entry for the new year: last season's growth carried, plus what the summer bought. */
function rolloverEntry(reborn, seasonYear, nextYear, players) {
  const carried = carriedDeltas(reborn.player.growth?.[reborn.identity.bref], seasonYear, growthCarryShare(reborn, nextYear, players));
  const summer = seasonDevelopment(reborn, { year: seasonYear, players });
  const deltas = { ...carried };
  for (const [attribute, n] of Object.entries(summer?.deltas || {})) deltas[attribute] = (deltas[attribute] || 0) + n;
  return { entry: { year: nextYear, xp: 0, levels: 0, deltas }, summer };
}

/**
 * The player's card for the next season: the new year's real card when it
 * exists (else the last real card), with the carried growth on top.
 */
export function nextSeasonCard(reborn, { year, players } = {}) {
  const nextYear = year ?? (reborn?.player?.seasonYear ?? REBORN_SEASON) + 1;
  const oldYear = nextYear - 1;
  const growth = { [reborn.identity.bref]: rolloverEntry(reborn, oldYear, nextYear, players).entry };
  return buildPlayerCard(reborn.identity, players, {
    growth,
    season: nextYear,
    // Signature Awakening (workstream D): awakened skills survive the
    // rollover — the next season's card is a new roster row.
    extraSkills: effectiveExtras(reborn),
  });
}

/**
 * Start the next season. The growth ledger carries over at the engine's
 * rate; the coach's trust carries on the same team and resets to camp for
 * a cut player. The season log is append-only (summaries filter by year),
 * so the timeline stays continuous.
 */
export function rolloverSeason(reborn, { year, players } = {}) {
  const seasonYear = year ?? reborn?.player?.seasonYear ?? REBORN_SEASON;
  const nextYear = seasonYear + 1;
  // The card is built from the ORIGINAL ledger — the rollover below
  // overwrites it with the carried deltas, and carriedDeltas only reads
  // the old year's entry.
  const card = players ? nextSeasonCard(reborn, { year: nextYear, players }) : null;
  const next = archivePlayoffSeason(reborn, seasonYear);   // a clone: the year's bracket and league results become a one-line history
  // The closing season's real card (the ledger as the season ended): the career record's peak and retirement snapshots read it.
  if (players) recordSeasonSnapshot(next, seasonYear, buildPlayerCard(reborn.identity, players, { growth: reborn.player.growth, season: seasonYear, extraSkills: effectiveExtras(reborn) }));
  const { entry, summer } = rolloverEntry(next, seasonYear, nextYear, players);
  next.player.growth = { [next.identity.bref]: entry };
  if (summer) next.player.development = { year: nextYear, age: summer.age, points: summer.points, spent: summer.spent, held: summer.held, bank: summer.bank, direction: summer.direction, factors: summer.factors };   // last summer, for the report; `bank` is what the next summer starts with
  delete next.player.offseasonPlan;   // a new summer, a new choice (the default is to let the season decide)
  next.player.seasonYear = nextYear;
  delete next.player.training;
  if (next.player.fragments) next.player.fragments = seasonResetFragments(next);   // balance carries, last season's weekly buys don't
  // A trade the team agreed to (teamchange.js) happens now: a new team, a new coach, part of his standing, a fresh contract.
  const moved = applyTransfer(next, seasonYear);
  if (!moved && next.player.contractStatus === "cut") {
    next.player.coachTrust = TRUST_START;
    next.player.contractStatus = "camp";
  }
  // #9: a struck negotiation sets next season's starting trust to the negotiated tier floor, exactly (50
  // rotation / 75 starter) — the ladder still rules afterwards, so a negotiated 50 is a trust number, not a
  // promised role. It overrides the carried trust for a mover and the carried-over trust for a stayer alike.
  const neg = next.player.negotiation;
  if (neg?.outcome === "struck" && Number(neg.year) === Number(seasonYear) && Number.isFinite(neg.negotiatedTrust)) {
    next.player.coachTrust = neg.negotiatedTrust;
  }
  next.player.rotationRole = roleForTrust(next.player.coachTrust);
  const events = [...(next.timeline?.events || [])];
  events.push({
    year: nextYear,
    event: "season_start",
    ...(moved ? { team: next.player.teamId } : {}),
    outcome: next.player.contractStatus,
    trust: next.player.coachTrust,
  });
  next.timeline = { ...(next.timeline || {}), events };
  return { reborn: next, year: nextYear, card };
}

/** Render a contract outcome for the card, zh + en. */
export function describeContract(outcome, lang = "zh") {
  if (!outcome) return null;
  const zh = lang !== "en";
  const label = CONTRACT_LABEL[outcome.type]?.[zh ? "zh" : "en"] || outcome.type;
  const base = zh
    ? `${outcome.year} 赛季结束：${label}（信任 ${outcome.trust}，出战 ${outcome.games} 场，场均 ${outcome.avgMin} 分钟）`
    : `End of ${outcome.year}: ${label} (trust ${outcome.trust}, ${outcome.games} games, ${outcome.avgMin} min/game)`;
  if (outcome.type === "cut") {
    return zh ? `${base}——不是结束，去试训，继续打球。` : `${base} — not the end. Go to tryouts and keep playing.`;
  }
  return base;
}
