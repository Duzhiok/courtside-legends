/**
 * B6 of docs/CAREER_LIFE_ROADMAP.md: another team tries to poach a well-regarded coach.
 *
 * Shape of the feature:
 *  - An offer is rolled at the season rollover (maybeCreatePoachOffer), only for a coach with the
 *    reputation, track record and quiet desk to deserve it. It is stored as `story.poachOffer` and,
 *    deliberately, is NOT a pendingDecision: the single pendingDecision slot already belongs to story
 *    events and contract renewals, and a poach offer must neither starve nor be starved by them.
 *  - It stays valid until the new season's first game: acceptance rebuilds the league career from
 *    scratch (same as B5), so letting a coach jump halfway through a season would silently throw that
 *    season's progress away. Once a game is played it lapses, and is cleaned up at the next rollover.
 *  - Accepting costs something (the stint is archived as "poached", a little reputation, and that club
 *    won't hire you again); declining is rewarded (front-office trust) -- so it is a real choice.
 *
 * All functions are pure: root in, new root out. The offer roll is deterministic per (story, year) so
 * reloading the save can't re-roll it.
 */
import { clamp, hashSeed, seededStream } from "../core/seededRandom.js";
import { ensureCoachProfile } from "../career/coachProfile.js";
import { buildStintRecord, burnedBridgeTeamIds } from "../career/stints.js";
import {
  COACH_START_REPUTATION, POACH_ACCEPT_REPUTATION_DELTA, POACH_BASE_CHANCE, POACH_CHANCE_PER_REPUTATION,
  POACH_COOLDOWN_SEASONS, POACH_DECLINE_TRUST_BONUS, POACH_MAX_CHANCE, POACH_MIN_REPUTATION,
  POACH_MIN_SEASONS_IN_STINT, POACH_SIGNING_SALARY, POACH_SIGNING_TRUST_BONUS,
} from "../career/balance.js";
import { historicalSeason } from "../data/historicalSeasons.js";
import { userGamesPlayed } from "../engine/season.js";
import { careerPerformance } from "./careerContract.js";
import { generateInterviewOffers, startNewStint } from "./timeTravelCareer.js";

function requireRoot(root) {
  if (!root?.story || !root?.leagueCareer) throw new TypeError("root with a career story is required");
}

// A corrupt saved reputation (NaN, a string, Infinity) reads as the start
// default, which sits below the poach bar: NaN comparisons are all false, so
// raw NaN slipped past the low-reputation gate and made poachChance NaN --
// and rng() >= NaN is false, guaranteeing an offer the design caps at 0.75.
const cleanReputation = (value) =>
  typeof value === "number" && Number.isFinite(value) ? value : COACH_START_REPUTATION;

const reputationOf = (root) => cleanReputation(root.coach?.reputation);

// B321: a corrupt eventLog (missing, non-array, null entries) reads as the
// entries it really has; a corrupt front-office trust reads as the existing
// 0 base the `|| 0` default already used -- a string "50" used to concatenate
// ("50" + 5) and clamp to a fabricated 100.
const logOf = (root) =>
  (Array.isArray(root?.story?.eventLog) ? root.story.eventLog : [])
    .filter((entry) => Boolean(entry) && typeof entry === "object");
const cleanTrust = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** Chance an eligible coach is poached this offseason: 0 below the threshold, then BASE rising by
 * PER_REPUTATION per point, capped -- nobody is ever guaranteed an offer. */
export function poachChance(reputation) {
  if (typeof reputation !== "number" || !Number.isFinite(reputation) || reputation < POACH_MIN_REPUTATION) return 0;
  return clamp(POACH_BASE_CHANCE + (reputation - POACH_MIN_REPUTATION) * POACH_CHANCE_PER_REPUTATION, 0, POACH_MAX_CHANCE);
}

/**
 * Why this coach can't be poached right now, or null if they can. A string (not a boolean) so tests
 * and callers can say exactly which gate closed.
 */
export function poachBlocker(root) {
  requireRoot(root);
  if (root.story.employment?.status !== "active") return "not-active";
  if (root.story.pendingDecision) return "pending-decision";
  if (root.story.poachOffer) return "has-offer";
  if (reputationOf(root) < POACH_MIN_REPUTATION) return "low-reputation";
  // careerPerformance filters the log raw; hand it the cleaned log.
  const performance = careerPerformance({ ...root, story: { ...root.story, eventLog: logOf(root) } });
  if (performance.seasons < POACH_MIN_SEASONS_IN_STINT) return "too-early";
  const year = root.leagueCareer.season?.year;
  const lastOffer = [...logOf(root)].reverse().find((entry) => entry?.type === "poach-offer");
  if (lastOffer && year - lastOffer.year < POACH_COOLDOWN_SEASONS) return "cooldown";
  return null;
}

/** Roll for a poach offer at the season rollover. Returns the same root if nothing happens. */
export function maybeCreatePoachOffer(root) {
  if (poachBlocker(root)) return root;
  const year = root.leagueCareer.season.year;
  const rng = seededStream(hashSeed(`${root.story.storyId}:poach:${year}`));
  if (rng() >= poachChance(reputationOf(root))) return root;

  const excludeTeamIds = [root.story.employer, ...burnedBridgeTeamIds(root)];
  // Every club excluded (employer plus a career of burned bridges) leaves no
  // poacher: that is no offer, not a throw inside generateInterviewOffers.
  const historical = historicalSeason(year);
  if (historical && historical.teams.every((team) => excludeTeamIds.includes(team.id))) return root;
  const board = generateInterviewOffers({
    year,
    philosophy: root.story.philosophy,
    seed: hashSeed(`${root.story.storyId}:poach-board:${year}`),
    origin: root.story.origin,
    excludeTeamIds,
  });
  // Poachers come from the top: a contender if the year has one to offer, else a solid middle team.
  const offer = board.find((candidate) => candidate.archetype === "contender")
    ?? board.find((candidate) => candidate.archetype === "middle")
    ?? board[0];
  if (!offer) return root;
  return {
    ...root,
    story: {
      ...root.story,
      poachOffer: { ...offer, year },
      eventLog: [...logOf(root), { type: "poach-offer", year, teamId: offer.teamId, teamName: offer.teamName, at: Date.now() }],
    },
  };
}

/** True while the offer can still be acted on: it exists and the season hasn't started. */
export function poachWindowOpen(root) {
  const offer = root?.story?.poachOffer;
  if (!offer || root.story.employment?.status !== "active") return false;
  return offer.year === root.leagueCareer?.season?.year && userGamesPlayed(root.leagueCareer.season) === 0;
}

/** Clear an offer that is stale (a new year has begun) and log that it lapsed. */
export function expirePoachOffer(root) {
  const offer = root?.story?.poachOffer;
  if (!offer) return root;
  const year = root.leagueCareer?.season?.year;
  // B321: with either year unreadable, staleness cannot be shown -- the
  // comparison used to fall through false and falsely expire a live offer,
  // logging year=undefined. Leave it untouched.
  if (!Number.isFinite(offer.year) || !Number.isFinite(year) || offer.year >= year) return root;
  return {
    ...root,
    story: {
      ...root.story,
      poachOffer: null,
      eventLog: [...logOf(root), { type: "poach-expired", year: offer.year, teamId: offer.teamId, teamName: offer.teamName, at: Date.now() }],
    },
  };
}

/** Say no. Remembered in the log, and the front office notices the loyalty. */
export function declinePoachOffer(root) {
  requireRoot(root);
  const offer = root.story.poachOffer;
  if (!offer) throw new Error("no poach offer is pending");
  return {
    ...root,
    story: {
      ...root.story,
      poachOffer: null,
      frontOfficeTrust: clamp(cleanTrust(root.story.frontOfficeTrust) + POACH_DECLINE_TRUST_BONUS, 0, 100),
      eventLog: [...logOf(root), { type: "poach-declined", year: offer.year, teamId: offer.teamId, teamName: offer.teamName, at: Date.now() }],
    },
  };
}

/** Say yes: archive this stint as "poached", pay the reputation cost, start fresh at the new club. */
export function acceptPoachOffer(root) {
  requireRoot(root);
  const offer = root.story.poachOffer;
  if (!offer) throw new Error("no poach offer is pending");
  if (!poachWindowOpen(root)) throw new Error("the poach offer has lapsed");
  const coach = ensureCoachProfile(root);
  // B322 (B321 residual): hand careerPerformance the cleaned log, as
  // poachBlocker already does -- a corrupt eventLog threw here raw.
  const stint = buildStintRecord(root, careerPerformance({ ...root, story: { ...root.story, eventLog: logOf(root) } }), "poached");
  const archived = {
    ...root,
    coach: {
      ...coach,
      reputation: clamp(Math.round(cleanReputation(coach.reputation)) + POACH_ACCEPT_REPUTATION_DELTA, 0, 100),
      stints: [...(coach.stints || []), stint],
    },
  };
  const signed = startNewStint(archived, offer, "poached-in");
  // The signing terms ride on the new employment record the same way a renewal's do, which is where
  // finance.js reads the salary from.
  return {
    ...signed,
    story: {
      ...signed.story,
      frontOfficeTrust: clamp(cleanTrust(signed.story.frontOfficeTrust) + POACH_SIGNING_TRUST_BONUS, 0, 100),
      employment: {
        ...signed.story.employment,
        offer: {
          id: "poach-signing",
          title: "挖角签约",
          years: signed.story.employment.contractYears,
          salary: POACH_SIGNING_SALARY,
        },
      },
    },
  };
}
