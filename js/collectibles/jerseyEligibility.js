/**
 * Who may offer you a jersey, and why (J3). Pure: no DOM, no storage, no Math.random.
 *
 * "Respect" is DERIVED from the run's real rivalry ledger (reborn.rivalries) -- it is not a second trust ledger. It
 * grows with real meetings, close games and duels. A man does not have to be a formal rival: the ledger's `watch` list
 * (the men you keep guarding) counts too, which is what makes this reachable in a real season.
 *
 * The three triggers of the design:
 *   - CHAMPIONSHIP  a title won against him. Playoffs landed in P2/P3, so a real Finals-clinching report now
 *                   carries `isChampionship`; the rule consumes that game evidence (proven in P4).
 *   - MUTUAL RESPECT / RIVALRY RESOLUTION  enough real meetings that the respect score alone reaches MIN_RESPECT.
 *
 * All numbers are initial values to tune with fixed-seed seasons, not final balance.
 */
import { directMatchup } from "../reborn/rivalry.js";

export const EXCHANGE_RULES = Object.freeze({
  // Respect needed on its own (no title). 60 = three meetings with one close game, or four meetings. Measured on 16 fixed-seed careers x 3
  // seasons (scripts/measure/jersey-exchange-thresholds.mjs): 65 gave 0.31 offers/season (21% of seasons any), 55 and 60 give an identical
  // 0.60 (31%; respect has almost no values in 55..59, so the two are the same rule), 50 gives 0.65, 45 and below 0.73 (40%). 60 is the
  // highest bar that keeps that result, so a keepsake still needs a real rivalry behind it.
  MIN_RESPECT: 60,
  RESPECT_FLOOR: 40, // even after a title, a stranger offers nothing
  CHAMPIONSHIP_BONUS: 20,
  RIVALRY_BONUS: 10,
  MATCHUP_BONUS: 10,
  MIN_MEETINGS: 2,
  MAX_OFFERS: 3, // per game
  MAX_PER_PERSON_SEASON: 1,
  MAX_PER_SEASON: 2, // a keepsake stays rare: pending + kept, all rivals together
  MAX_ACCEPTED_PER_GAME: 1,
});

const RESPECT_BASE = 30;
const PER_MEETING = 8;
const MEETINGS_COUNTED = 6;
const PER_CLOSE_GAME = 6;
const CLOSE_MARGIN = 6;
const PER_DUEL = 8;
const DUEL_GAME_SCORE = 10;
const PER_EXTRA_HEAT = 7; // between a close game (6) and a duel (8)

const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const finiteOr = (v, fallback) => (Number.isFinite(v) ? v : fallback);
const countOf = (v) => Math.max(0, Math.floor(finiteOr(v, 0)));

/** Respect (0..100) he has for you, read off the real head-to-head games of a rivalry record. */
export function respectFromRival(rival) {
  // Corrupt entries are not meetings, and a coerced margin/game score is not a close game or a duel:
  // only real records with finite numbers earn respect (B367).
  const games = (Array.isArray(rival?.games) ? rival.games : []).filter(isRecord);
  if (!games.length) return 0;
  const close = games.filter((g) => Number.isFinite(g.margin) && Math.abs(g.margin) <= CLOSE_MARGIN).length;
  const duels = games.filter((g) => finiteOr(g.you?.gs, 0) >= DUEL_GAME_SCORE && finiteOr(g.rival?.gs, 0) >= DUEL_GAME_SCORE).length;
  const raw = RESPECT_BASE + PER_MEETING * Math.min(games.length, MEETINGS_COUNTED) + PER_CLOSE_GAME * close + PER_DUEL * duels;
  return Math.min(100, raw);
}

/**
 * Respect for a man you keep facing who is NOT (yet) a rival: the ledger only keeps `meetings` and `heat` for him
 * (heat = 1 per meeting, +1 for a close game, +1 for a duel), so the close/duel part is read back from the heat
 * above one-per-meeting. Same scale as respectFromRival, so the two never disagree about a man who is both.
 */
export function respectFromWatch(watch) {
  const meetings = countOf(watch?.meetings);
  if (!meetings) return 0;
  const extra = Math.max(0, countOf(watch?.heat) - meetings);
  return Math.min(100, RESPECT_BASE + PER_MEETING * Math.min(meetings, MEETINGS_COUNTED) + PER_EXTRA_HEAT * extra);
}

/** Respect and meetings for either kind of relationship record (a rival with games, or a watch entry). */
export function relationSummary(rel) {
  if (!isRecord(rel)) return null;
  if (Array.isArray(rel.games)) return { respect: respectFromRival(rel), meetings: rel.games.filter(isRecord).length };
  if (rel.games !== undefined) return { respect: 0, meetings: 0 }; // a rival record with a corrupt games list is not a watch entry
  return { respect: respectFromWatch(rel), meetings: countOf(rel.meetings) };
}

/**
 * The game as evidence, built ONLY from what the run recorded: who really played (`opponents` with minutes), who is a
 * rival, and who was your direct matchup. Nothing here is invented; a missing field stays missing.
 */
export function gameEvidenceFromReport(report, ledger) {
  // Sanitise before directMatchup (it reads opponents bare): corrupt entries/minutes are not
  // participation, a coerced minute total does not settle a game, "false" is not a win (B367).
  const opponents = (Array.isArray(report?.opponents) ? report.opponents : []).filter(
    (o) => isRecord(o) && typeof o.bref === "string" && o.bref && Number.isFinite(o.min),
  );
  const lineMin = finiteOr(report?.line?.min, 0);
  const matchup = directMatchup({
    ...report,
    line: { ...report?.line, min: lineMin },
    you: isRecord(report?.you) ? { ...report.you, ovr: finiteOr(report.you.ovr, 0) } : report?.you,
    opponents: opponents.map((o) => ({ ...o, ovr: finiteOr(o.ovr, 0) })),
  });
  return {
    id: typeof report?.gameId === "string" && report.gameId ? report.gameId : null,
    settled: typeof report?.gameId === "string" && !!report.gameId && lineMin > 0,
    isChampionship: report?.isChampionship === true,
    year: Number.isInteger(report?.year) ? report.year : null,
    game: Number.isInteger(report?.game) ? report.game : null,
    won: report?.won === true,
    margin: finiteOr(report?.margin, null),
    participants: opponents.filter((o) => o.min > 0).map((o) => o.bref),
    rivalIds: (Array.isArray(ledger?.rivals) ? ledger.rivals : [])
      .filter((r) => isRecord(r) && typeof r.bref === "string" && r.bref)
      .map((r) => r.bref),
    directMatchups: matchup ? [{ playerId: "you", opponentId: matchup.bref }] : [],
  };
}

/**
 * Is `opponent` willing to swap a jersey after this game? Returns { eligible, reason } or { eligible, score, reasons }.
 * `respect` is respectFromRival(...); `player` is only used to match the direct-matchup evidence ("you").
 */
export function evaluateExchangeCandidate(input) {
  const { opponent, game, respect, meetings = 0, rules: rulesIn } = isRecord(input) ? input : {};
  // A corrupt rules override falls back per-field to the shipped rules, never string-concatenates a score.
  const rules = Object.fromEntries(
    Object.entries(EXCHANGE_RULES).map(([k, v]) => [k, Number.isFinite(rulesIn?.[k]) ? rulesIn[k] : v]),
  );
  if (!isRecord(game) || typeof game.id !== "string" || !game.id || game.settled !== true) return { eligible: false, reason: "GAME_NOT_SETTLED" };
  const participants = Array.isArray(game.participants) ? game.participants : [];
  if (typeof opponent?.bref !== "string" || !opponent.bref || !participants.includes(opponent.bref)) return { eligible: false, reason: "NOT_A_PARTICIPANT" };
  if (!Number.isFinite(respect) || respect < 0 || respect > 100) return { eligible: false, reason: "MISSING_RELATIONSHIP" };
  if (countOf(meetings) < rules.MIN_MEETINGS) return { eligible: false, reason: "TOO_FEW_MEETINGS" };

  const championship = game.isChampionship === true;
  const rivalry = Array.isArray(game.rivalIds) && game.rivalIds.includes(opponent.bref);
  const matchup = Array.isArray(game.directMatchups) && game.directMatchups.some((m) => isRecord(m) && m.opponentId === opponent.bref);
  const reasons = [...(championship ? ["CHAMPIONSHIP"] : []), ...(rivalry ? ["RIVALRY"] : []), ...(matchup ? ["DIRECT_MATCHUP"] : [])];
  const score =
    respect +
    (championship ? rules.CHAMPIONSHIP_BONUS : 0) +
    (rivalry ? rules.RIVALRY_BONUS : 0) +
    (matchup ? rules.MATCHUP_BONUS : 0);

  if (championship) {
    if (respect < rules.RESPECT_FLOOR) return { eligible: false, reason: "LOW_RESPECT", score };
    return { eligible: score >= rules.MIN_RESPECT, score, reasons: reasons.length ? reasons : ["CHAMPIONSHIP"], ...(score < rules.MIN_RESPECT ? { reason: "LOW_SCORE" } : {}) };
  }
  if (respect < rules.MIN_RESPECT) return { eligible: false, reason: "LOW_RESPECT", score };
  // Mutual respect needs real evidence that the two of you actually faced off tonight.
  if (!matchup) return { eligible: false, reason: "NO_DIRECT_MATCHUP", score };
  return { eligible: true, score, reasons: ["MUTUAL_RESPECT", ...reasons] };
}
