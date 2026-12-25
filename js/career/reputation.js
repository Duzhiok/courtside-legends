/**
 * Coach reputation moves (B6 of docs/CAREER_LIFE_ROADMAP.md). root.coach.reputation used to be set
 * once at hire and never touched again, which made every reputation gate (B3 renewal menu, B5 job
 * board, B6 poaching) read a constant. This settles it once per finished season.
 *
 * Pure: takes a root, returns a new root. Idempotent per season year (an eventLog entry marks it
 * settled), the same guard-by-log pattern finances use, so a re-run of the offseason hook can never
 * double-pay a title bonus.
 */
import { ensureCoachProfile, withCoachProfile } from "./coachProfile.js";
import { softenReputationLoss } from "./coachPerks.js";
import {
  REPUTATION_BAD_SEASON, REPUTATION_BAD_WIN_RATE, REPUTATION_CHAMPIONSHIP, REPUTATION_GOAL_HIT,
  REPUTATION_GOAL_MISS, REPUTATION_GOOD_SEASON, REPUTATION_GOOD_WIN_RATE, REPUTATION_WINNING_SEASON,
  REPUTATION_WINNING_WIN_RATE,
} from "./balance.js";

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** Reputation change for one finished season. goalAchieved: true / false / null (no goal on record). */
export function seasonReputationDelta(input) {
  const { record, champion = false, goalAchieved = null } = input != null && typeof input === "object" ? input : {};
  // Only a real record counts: string wins/losses would concatenate into a
  // fabricated bad season, negative losses into a fabricated 1.000 one.
  // A corrupt record reads as the empty record (average), never a band.
  const valid = Number.isFinite(record?.w) && Number.isFinite(record?.l) && record.w >= 0 && record.l >= 0;
  const games = valid ? record.w + record.l : 0;
  const winRate = games ? record.w / games : 0.5;
  let delta = 0;
  if (champion === true) delta = REPUTATION_CHAMPIONSHIP;
  else if (winRate >= REPUTATION_GOOD_WIN_RATE) delta = REPUTATION_GOOD_SEASON;
  else if (winRate >= REPUTATION_WINNING_WIN_RATE) delta = REPUTATION_WINNING_SEASON;
  else if (winRate < REPUTATION_BAD_WIN_RATE) delta = REPUTATION_BAD_SEASON;
  if (goalAchieved === true) delta += REPUTATION_GOAL_HIT;
  if (goalAchieved === false) delta += REPUTATION_GOAL_MISS;
  return delta;
}

/** Settle the most recently finished season's reputation change. No-op if there is no finished
 * season yet, or it was already settled. */
export function settleSeasonReputation(root) {
  const history = root?.leagueCareer?.management?.seasonHistory;
  const last = Array.isArray(history) ? history.at(-1) : null;
  // A corrupt history entry / story settles nothing. The year must be a real
  // integer: a NaN year never matches its own settled marker, so settling it
  // would re-pay the delta on every offseason run.
  if (!isPlainObject(last) || !isPlainObject(root?.story) || !Number.isInteger(last.year)) return root;
  const log = root.story.eventLog || [];
  if (!Array.isArray(log)) return root; // refuse rather than silently drop a corrupt log
  if (log.some((entry) => entry?.type === "reputation-settled" && entry.year === last.year)) return root;

  const goalEntry = [...log].reverse().find((entry) => entry?.type === "season-goal-result" && entry.year === last.year);
  const coach = ensureCoachProfile(root);
  const delta = softenReputationLoss(seasonReputationDelta({
    record: last.record,
    champion: Boolean(last.championId) && last.championId === last.teamId,
    goalAchieved: goalEntry ? goalEntry.achieved : null,
  }), coach);
  // A corrupt stored reputation reads as the 0 default, clamped into range:
  // NaN/"abc" must never be written back, Infinity never logged as a delta.
  const from = Number.isFinite(coach.reputation)
    ? Math.max(0, Math.min(100, Math.round(coach.reputation)))
    : 0;
  const to = Math.max(0, Math.min(100, from + delta));
  return {
    ...withCoachProfile(root, { ...coach, reputation: to }),
    story: {
      ...root.story,
      eventLog: [...log, { type: "reputation-settled", year: last.year, delta: to - from, from, to, at: Date.now() }],
    },
  };
}
