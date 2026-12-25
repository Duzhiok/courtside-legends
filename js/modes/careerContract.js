import { clamp } from "../core/seededRandom.js";
import { deriveEnding } from "../story/eventEngine.js";
import {
  FIRING_TRUST_FLOOR,
  INITIAL_CONTRACT_YEARS,
  RENEWAL_DYNASTY_CHAMPIONSHIPS,
  RENEWAL_TRIAL_GOAL_RATE,
  RENEWAL_TRIAL_REPUTATION_CEILING,
  SEASON_GOAL_TRUST_BONUS,
  SEASON_GOAL_TRUST_PENALTY,
} from "../career/balance.js";
import { buildSeasonGoal, goalAchieved } from "../career/seasonGoals.js";
import { buildStintRecord } from "../career/stints.js";
import { OFFER_TEMPLATES, grantsForPrivileges } from "../career/contractOffers.js";

/**
 * B3: which offer ids a tenure actually earns, from worst to best. A great tenure (2+ rings)
 * only ever ADDS a stronger option on top of the familiar rebuild/contender pair; a tenure with
 * zero rings AND a poor full-career goal record AND below-average reputation gets boiled down to
 * a single trial offer -- everything in between (most careers) sees exactly what the game always
 * offered, so this only changes outcomes at the two tails.
 */
function renewalOfferIds(performance, reputation) {
  if (performance.championships >= RENEWAL_DYNASTY_CHAMPIONSHIPS) {
    return ["dynasty-extension", "contender-extension", "rebuild-extension"];
  }
  const roughRide =
    performance.championships === 0 &&
    performance.goalHitRate !== null &&
    performance.goalHitRate <= RENEWAL_TRIAL_GOAL_RATE &&
    reputation < RENEWAL_TRIAL_REPUTATION_CEILING;
  if (roughRide) return ["trial-extension"];
  return ["contender-extension", "rebuild-extension"];
}

function clone(value) {
  return structuredClone(value);
}

function requireCareerRoot(root) {
  // B328: truthy string/array story or leagueCareer shapes used to pass the
  // gate and throw downstream; they refuse here with the existing error.
  const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
  if (!plain(root?.story) || !plain(root?.leagueCareer)) {
    throw new TypeError("root with a career story is required");
  }
}

// B328: shared corrupt-shape fallbacks. Only finite numbers count (a string
// "50" must not concatenate, NaN/Infinity must not poison or bypass), only
// arrays spread as logs/stints/offers, only plain objects spread as coach.
function cleanNumber(value, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
function logOf(value) {
  return Array.isArray(value) ? value : [];
}
function plainObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function cleanPerformance(performance) {
  const source = plainObject(performance);
  return {
    ...source,
    seasons: cleanCount(source.seasons),
    wins: cleanCount(source.wins),
    games: cleanCount(source.games),
    championships: cleanCount(source.championships),
  };
}
function endingOf(root) {
  // deriveEnding requires an array eventLog; hand it the cleaned log so a
  // corrupt log cannot throw on the firing/decline paths.
  return deriveEnding({ ...root, story: { ...root.story, eventLog: logOf(root.story.eventLog) } });
}

// B327: corrupt-save guards. Only finite non-negative numbers count as
// wins/losses (a string "50", Infinity, or a negative record reads as 0
// rather than poisoning wins/winRate), non-array history/eventLog and
// non-object entries read as empty, and a championship requires a real
// champion id equal to the team id (both ids missing must not fabricate one).
function cleanCount(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function winRate(summary) {
  const wins = cleanCount(summary?.record?.w);
  const losses = cleanCount(summary?.record?.l);
  return wins + losses > 0 ? wins / (wins + losses) : 0;
}

export function careerPerformance(root) {
  requireCareerRoot(root);
  const rawHistory = root.leagueCareer.management?.seasonHistory;
  const history = (Array.isArray(rawHistory) ? rawHistory : []).filter(
    (summary) => summary && typeof summary === "object" && !Array.isArray(summary),
  );
  const rates = history.map(winRate);
  const wins = history.reduce((total, summary) => total + cleanCount(summary.record?.w), 0);
  const games = history.reduce(
    (total, summary) => total + cleanCount(summary.record?.w) + cleanCount(summary.record?.l),
    0,
  );
  const championships = history.filter(
    (summary) => summary.championId && summary.championId === summary.teamId,
  ).length;
  const lastTwo = rates.slice(-2);
  // B1 logs one "season-goal-result" entry per resolved goal (chronological, since advanceSeasonGoal
  // only ever appends). Filtering eventLog rather than tracking a separate counter keeps this a
  // read-only derived value with a single source of truth, same as how wins/games/championships
  // above are all derived from seasonHistory rather than duplicated counters.
  const goalResults = (Array.isArray(root.story.eventLog) ? root.story.eventLog : []).filter(
    (entry) => entry?.type === "season-goal-result",
  );
  const lastTwoGoals = goalResults.slice(-2);
  return {
    seasons: history.length,
    wins,
    games,
    winRate: games ? wins / games : 0,
    championships,
    lastSeasonRate: rates.at(-1) || 0,
    consecutiveBadSeasons: lastTwo.length === 2 && lastTwo.every((rate) => rate < 0.4),
    consecutiveMissedGoals: lastTwoGoals.length === 2 && lastTwoGoals.every((entry) => !entry.achieved),
    // B3: the full-tenure hit rate (not just the last two like consecutiveMissedGoals above) is
    // what sizes the renewal menu. null -- not 0 -- when there's no goal history at all (very old
    // saves, or a tenure that never got far enough for a goal to resolve), so renewalOfferIds()
    // can tell "never had a goal judged" apart from "had goals and whiffed every one".
    goalHitRate: goalResults.length ? goalResults.filter((entry) => entry.achieved).length / goalResults.length : null,
  };
}

/**
 * Resolve the season goal that was pending for the year that just finished (trust up on a hit,
 * down on a miss -- B1 of the roadmap), then hand down a new one sized to the roster as it
 * stands right now for the season about to be played. Safe to call every offseason transition:
 * if there's no pending goal yet (very old saves, or called before a goal was ever set) it just
 * assigns one without touching trust. If the next season's teams/userTeamId aren't available yet
 * for some reason, the pending goal is left as-is rather than crashing -- this is called from a
 * UI flow, not a place that should blow up the whole offseason over a goal.
 */
export function advanceSeasonGoal(root) {
  requireCareerRoot(root);
  const rawHistory = root.leagueCareer.management?.seasonHistory;
  const history = Array.isArray(rawHistory) ? rawHistory : [];
  const pending = root.story.seasonGoal;
  let trust = cleanNumber(root.story.frontOfficeTrust);
  let eventLog = logOf(root.story.eventLog);

  if (pending?.status === "active") {
    const summary = history.find((entry) => entry?.year === pending.year);
    if (summary) {
      const achieved = goalAchieved(pending, summary);
      const trustDelta = achieved ? SEASON_GOAL_TRUST_BONUS : SEASON_GOAL_TRUST_PENALTY;
      trust += trustDelta;
      eventLog = [
        ...eventLog,
        {
          type: "season-goal-result",
          year: pending.year,
          goal: clone(pending),
          achieved,
          trustDelta,
          at: Date.now(),
        },
      ];
    }
  }

  const season = root.leagueCareer.season;
  const nextYear = season?.year;
  const nextGoal =
    Number.isInteger(nextYear) &&
      season?.teams &&
      typeof season.teams === "object" &&
      !Array.isArray(season.teams) &&
      typeof season.userTeamId === "string" &&
      season.userTeamId
      ? { ...buildSeasonGoal(season.teams, season.userTeamId), year: nextYear, status: "active" }
      : pending;

  return {
    ...root,
    story: {
      ...root.story,
      frontOfficeTrust: clamp(trust, 0, 100),
      seasonGoal: nextGoal,
      eventLog,
    },
  };
}

// B2 of the roadmap: firing used to be a single hardcoded win-rate check. Now there are three
// independent triggers, checked in this order (most personal/direct reason first):
//   1. Front-office trust has collapsed below the floor -- the board has simply stopped believing
//      in you, regardless of the scoreboard (this is what makes B1's trust swings actually matter).
//   2. Two straight missed season goals -- you keep failing what the board explicitly asked for,
//      even if the raw win rate isn't catastrophic.
//   3. Two straight seasons under a 40% win rate -- the original blunt safety net, kept as a
//      fallback for saves/situations with no goal history yet (very old saves predate B1 entirely).
// Returns null when none apply (still employed).
function resolveFiringReason(root, performance) {
  if (cleanNumber(root.story.frontOfficeTrust) < FIRING_TRUST_FLOOR) {
    return { reason: "trust-collapsed", label: "信任破产下课" };
  }
  if (performance.consecutiveMissedGoals) {
    return { reason: "missed-goals", label: "连续两季目标落空下课" };
  }
  if (performance.consecutiveBadSeasons) {
    return { reason: "two-bad-seasons", label: "在低谷中下课" };
  }
  return null;
}

/**
 * B4: seasons left on the CURRENT contract, not the whole career. tenureStartSeasonCount
 * snapshots careerPerformance(root).seasons at the moment this contract began (set by
 * acceptInterviewOffer() for the very first hire, and by acceptCareerContract() on every renewal
 * after that) -- so a renewal resets the clock to 0 without needing to touch seasonHistory at
 * all. Both fields default for saves from before this existed, reproducing the old hardcoded
 * "always a 5-year chapter starting at hire" behavior exactly.
 */
function contractExpired(employment, performance) {
  // B328: NaN/Infinity/string years used to mean never-expires (or coerced),
  // zero/negative years an instant renewal, a negative tenure start an
  // inflated elapsed count. Corrupt values fall back to the initial term.
  const years = employment.contractYears;
  const contractYears =
    typeof years === "number" && Number.isFinite(years) && years > 0
      ? years
      : INITIAL_CONTRACT_YEARS;
  const tenureStartSeasonCount = cleanCount(employment.tenureStartSeasonCount);
  return performance.seasons - tenureStartSeasonCount >= contractYears;
}

export function evaluateCareerEmployment(root) {
  requireCareerRoot(root);
  const performance = careerPerformance(root);
  const employment = root.story.employment || { status: "active" };
  if (employment.status !== "active") return root;

  const firing = resolveFiringReason(root, performance);
  if (firing) {
    const ending = {
      id: "fired-before-finale",
      label: firing.label,
      tone: "hard",
      // Without this the rich 4-tier narrative verdict (deriveEnding: Dynasty
      // Builder / History Maker / Unfinished Revolution / Departed Under
      // Pressure) was 100% dead code -- getting fired always showed this same
      // flat label no matter how the tenure actually went up to that point.
      narrativeTier: endingOf(root),
    };
    // B4: this tenure at this team is over -- record it as a completed stint (root.coach.stints)
    // before the terminal employment status replaces the active one. B5/B6/B7 build the "now go
    // find a new job / retire" flow on top of this record; for now the chapter still ends here,
    // same as before, just with the stint properly archived for later.
    const stint = buildStintRecord(root, performance, firing.reason);
    return {
      ...root,
      coach: { ...plainObject(root.coach), stints: [...logOf(root.coach?.stints), stint] },
      story: {
        ...root.story,
        employment: { status: "fired", reason: firing.reason, performance },
        currentChapter: "epilogue",
        ending,
        pendingDecision: null,
        eventLog: [
          ...logOf(root.story.eventLog),
          { type: "employment-ended", reason: firing.reason, year: root.leagueCareer.season?.year, ending: clone(ending), at: Date.now() },
        ],
      },
    };
  }

  if (contractExpired(employment, performance)) {
    const offerIds = renewalOfferIds(performance, cleanNumber(root.coach?.reputation, 50));
    const offers = offerIds.map((id) => clone(OFFER_TEMPLATES.find((offer) => offer.id === id)));
    return {
      ...root,
      story: {
        ...root.story,
        employment: {
          status: "renewal",
          offers,
          performance,
        },
        currentChapter: "contract",
        pendingDecision: { type: "contract-renewal", year: root.leagueCareer.season?.year },
        eventLog: [
          ...logOf(root.story.eventLog),
          { type: "renewal-offers", year: root.leagueCareer.season?.year, offers: offerIds, at: Date.now() },
        ],
      },
    };
  }
  return root;
}

export function acceptCareerContract(root, offerId) {
  requireCareerRoot(root);
  const employment = root.story.employment;
  if (employment?.status !== "renewal" || root.story.pendingDecision?.type !== "contract-renewal") {
    throw new Error("career renewal is not pending");
  }
  // B3: validate against the offers this tenure actually earned (employment.offers), not the
  // full OFFER_TEMPLATES catalog -- a trial-only tenure should not be able to accept
  // "dynasty-extension" just because that id exists somewhere in the module.
  const offer = logOf(employment.offers).find((candidate) => candidate?.id === offerId);
  if (!offer) throw new RangeError("unknown career contract offer");
  // B328: corrupt offer years/effects and corrupt trust/pressure/divergence
  // bases fall back (initial term / zero delta / zero base) instead of
  // throwing, concatenating strings, or persisting NaN/Infinity.
  const effects = plainObject(offer.effects);
  const contractYears =
    typeof offer.years === "number" && Number.isFinite(offer.years) && offer.years > 0
      ? offer.years
      : INITIAL_CONTRACT_YEARS;
  // B4: signing a new contract no longer ends the career -- it starts a fresh term at the SAME
  // team (the stint continues; nothing is appended to root.coach.stints here, only a real
  // departure does that). tenureStartSeasonCount snapshots the season count right now so the
  // NEXT contractExpired() check measures from this moment, under this contract's own `years`,
  // not from whenever the whole tenure first began.
  // ADR-006 R6: the signed offer's privileges replace the previous
  // contract's grants — a new contract is a new job, so nothing from
  // the old one survives, even when the new offer grants less.
  return {
    ...root,
    leagueCareer: {
      ...root.leagueCareer,
      grants: grantsForPrivileges(offer.privileges),
    },
    story: {
      ...root.story,
      employment: {
        status: "active",
        contractYears,
        tenureStartSeasonCount: cleanCount(employment.performance?.seasons),
        // Same field name the legacy "renewed" terminal status already used (endingShareCard.js's
        // contractResult() reads it for old saves) -- just carried on an "active" employment now
        // instead of a terminal one.
        offer: clone(offer),
      },
      currentChapter: "active-tenure",
      frontOfficeTrust: clamp(cleanNumber(root.story.frontOfficeTrust) + cleanNumber(effects.trust), 0, 100),
      mediaPressure: Math.max(0, cleanNumber(root.story.mediaPressure) + cleanNumber(effects.pressure)),
      timelineDivergence: cleanNumber(root.story.timelineDivergence) + cleanNumber(effects.divergence),
      pendingDecision: null,
      eventLog: [
        ...logOf(root.story.eventLog),
        { type: "contract-signed", offerId, year: root.leagueCareer.season?.year, at: Date.now() },
      ],
    },
  };
}

export function declineCareerContracts(root) {
  requireCareerRoot(root);
  const employment = root.story.employment;
  if (employment?.status !== "renewal" || root.story.pendingDecision?.type !== "contract-renewal") {
    throw new Error("career renewal is not pending");
  }
  const ending = {
    id: "left-as-legend",
    label: "带着成果离开",
    tone: "success",
    narrativeTier: endingOf(root),
  };
  // B4: declining ends this stint too (same as being fired, just a voluntary "departed" reason) --
  // archive it before the terminal status replaces the active one. See the firing branch above for
  // the same comment about B5/B6/B7 eventually turning this into a "go find a new job" moment.
  const stint = buildStintRecord(root, cleanPerformance(employment.performance), "departed");
  return {
    ...root,
    coach: { ...plainObject(root.coach), stints: [...logOf(root.coach?.stints), stint] },
    story: {
      ...root.story,
      employment: { status: "departed", performance: employment.performance },
      currentChapter: "epilogue",
      ending,
      pendingDecision: null,
      eventLog: [
        ...logOf(root.story.eventLog),
        { type: "contract-declined", year: root.leagueCareer.season?.year, ending: clone(ending), at: Date.now() },
      ],
    },
  };
}

export function contractOffers(root) {
  requireCareerRoot(root);
  if (root.story.employment?.status !== "renewal") return [];
  // B328: non-array offers read as no offers; an uncloneable corrupt offer
  // list (e.g. holding a function) likewise, instead of throwing.
  const offers = root.story.employment.offers;
  if (!Array.isArray(offers)) return [];
  try {
    return clone(offers);
  } catch {
    return [];
  }
}
