/**
 * Player Reborn rivalries (Career 2.0 final ruling, decision 2).
 *
 * A rivalry is a story about two real players who keep meeting. It is born
 * three ways, all from real games the run actually played:
 *   - "auto":      repeated meaningful meetings with your direct matchup
 *                  (same position group, real minutes, comparable level).
 *                  Never on first sight: it needs AUTO_MIN_MEETINGS meetings.
 *   - "story":     a story beat read off a real game — a public taunt after
 *                  he buried you, or a clutch possession you took against
 *                  him. Needs at least a second meeting.
 *   - "challenge": the player names someone he really just faced.
 *
 * What a rivalry changes: the pre-game card, a wider takeover window in
 * games against him (more clutch CHANCES; GameSim still decides every shot),
 * the head-to-head record, the career timeline and the account's legacy.
 * What it never changes: OVR, shooting, any dice. There is no rating field
 * here to change.
 *
 * Source of truth is the run's own ledger (`reborn.rivalries`, additive and
 * optional — a guest has no account). mirrorRivalriesToAccount() projects it
 * into the account relationship store with stable ids, so calling it twice
 * changes nothing.
 *
 * Pure: no DOM, no storage, no Math.random. Callers persist what is returned.
 */
import {
  addRelationship,
  appendLegacyEvent,
  personById,
  recordPerson,
  recordRivalryGame,
} from "../career/careerRelationships.js";
import { expectedGameScore } from "./trust.js";

/** A meeting only counts when both of you really played. */
const MEETING_MIN_MINUTES = 12;
/** "Comparable level": the direct matchup's OVR is within this gap of yours. */
const RIVAL_OVR_GAP = 12;
/** Auto rivalries: at least this many meetings, and this much heat. */
export const AUTO_MIN_MEETINGS = 3;
const AUTO_HEAT_TO_FORM = 6;
/** Story beats need at least this many meetings (the current one included). */
const STORY_MIN_MEETINGS = 2;
const CLOSE_GAME_MARGIN = 6;
const DUEL_GAME_SCORE = 10;
/** Taunt: he out-produced you by this much game score, with 20+ points, in your loss. */
const TAUNT_GS_GAP = 10;
const TAUNT_MIN_PTS = 20;
export const MAX_ACTIVE_RIVALS = 3;
/**
 * A rival you have not faced for this many seasons is dormant (retired, traded out of your conference, out of the rotation). He stays in the ledger - the
 * timeline, the museum and the head-to-head do not change - but he stops holding one of the MAX_ACTIVE_RIVALS slots. Before this the ledger only ever
 * grew, so a career that filled its three slots in the first seasons could never form another rivalry, whoever had since retired.
 */
export const RIVAL_DORMANT_AFTER_YEARS = 3;
/** The Reborn driver's normal clutch window, and the wider one vs a rival. */
export const DEFAULT_TAKEOVER_WINDOW = Object.freeze({ clock: 120, margin: 5 });
export const RIVALRY_TAKEOVER_WINDOW = Object.freeze({ clock: 180, margin: 8 });

const EMPTY = Object.freeze({ version: 1, watch: {}, rivals: [] });

/** The ledger on a run; missing or malformed reads as empty. */
export function rivalryLedger(reborn) {
  const raw = reborn?.rivalries;
  if (!raw || typeof raw !== "object") return { version: 1, watch: {}, rivals: [] };
  return {
    version: 1,
    watch: raw.watch && typeof raw.watch === "object" ? raw.watch : {},
    rivals: Array.isArray(raw.rivals) ? raw.rivals : [],
  };
}

/** The last season this rival was faced (or formed). Null when the ledger has no year for him. */
function lastMetYear(rival) {
  const years = [rival?.since?.year, ...(Array.isArray(rival?.games) ? rival.games.map((g) => g?.year) : [])].filter(Number.isFinite);
  return years.length ? Math.max(...years) : null;
}

/** Rivals who still hold a slot in season `year`. An unknown year (an old save, a missing report year) counts as active: nobody is ever dropped on a guess. */
export function activeRivals(ledger, year) {
  const all = Array.isArray(ledger?.rivals) ? ledger.rivals : [];
  if (!Number.isFinite(year)) return all;
  return all.filter((r) => {
    const met = lastMetYear(r);
    return met == null || year - met < RIVAL_DORMANT_AFTER_YEARS;
  });
}

const slotsFull = (ledger, year) => activeRivals(ledger, year).length >= MAX_ACTIVE_RIVALS;

/** G / F / C — enough to say "he guards you". */
function posGroup(pos) {
  const p = String(pos || "").toUpperCase();
  if (p.startsWith("C")) return "C";
  if (p.includes("G")) return "G";
  return "F";
}

const isRival = (ledger, bref) => ledger.rivals.some((r) => r.bref === bref);

/** Active rivals on an opponent roster (cards with bref). */
export function rivalsOnRoster(ledger, cards = []) {
  const onRoster = new Set(cards.map((c) => c.bref).filter(Boolean));
  return ledger.rivals.filter((r) => onRoster.has(r.bref));
}

/** The takeover window for a game against these cards. */
export function takeoverWindowFor(ledger, cards) {
  return rivalsOnRoster(ledger, cards).length ? RIVALRY_TAKEOVER_WINDOW : DEFAULT_TAKEOVER_WINDOW;
}

/** W-L and meetings against one rival. */
export function headToHead(rival) {
  const games = Array.isArray(rival?.games) ? rival.games : [];
  const wins = games.filter((g) => g.won).length;
  return { meetings: games.length, wins, losses: games.length - wins };
}

/** This season's series against one rival, derived from his meetings' `won` — pure derivation, no engine change (#6 S3). */
export function seasonHeadToHead(rival, year) {
  const games = (Array.isArray(rival?.games) ? rival.games : []).filter((g) => g?.year === year);
  const wins = games.filter((g) => g.won).length;
  return { meetings: games.length, wins, losses: games.length - wins };
}

// --- #6 S1/S3: the matchup goal (A 档) ---------------------------------------------------------------
// The goal is chosen by Build and role (owner table, Q6: tiering is mandatory —
// a one-size "outscore him" is unwinnable below starter, S0 §6C), and it is
// settled ONLY from numbers the post-game report already carries (the meeting's
// you/rival pts and gs, rivalry.js meetingRecord). What a Build's goal MEASURES
// is its own stat direction, but the only scoreboard the report has for it is
// Game Score — a playmaker's Game Score is his assists minus his turnovers, a
// defender's is his steals and blocks, a rebounder's is his boards — so the
// copy always names Game Score as the judge, never a stat the report does not
// carry. A fringe bench player does not duel the rival at all: his goal is to
// beat his own role's expectation (expectedGameScore, the same bar the
// standout fragment rule uses).
export function duelGoalFor({ build = "allround", role = "bench" } = {}) {
  const fringe = role === "bench" || role === "garbage" || role === "dnp";
  if (fringe) return { kind: "expectation", build, expected: expectedGameScore(role) };
  if ((build === "scorer" || build === "shooter") && role === "starter") return { kind: "pts", build };
  return { kind: "gs", build };
}

/** Settle a goal from the meeting's own numbers only. A tie is not a win. Returns { kind, build, expected?, won, tied }. */
export function settleDuel(goal, meeting) {
  const g = goal || { kind: "gs", build: "allround" };
  const you = meeting?.you || {};
  const rival = meeting?.rival || {};
  if (g.kind === "pts") return { kind: "pts", build: g.build, won: (you.pts || 0) > (rival.pts || 0), tied: (you.pts || 0) === (rival.pts || 0) };
  if (g.kind === "expectation") {
    const expected = Number.isFinite(g.expected) ? g.expected : 0;
    return { kind: "expectation", build: g.build, expected, won: (you.gs || 0) > expected, tied: (you.gs || 0) === expected };
  }
  return { kind: "gs", build: g.build, won: (you.gs || 0) > (rival.gs || 0), tied: (you.gs || 0) === (rival.gs || 0) };
}

/** The pre-game goal line: what tonight's duel is, and what judges it. */
export function duelGoalText(goal, lang = "zh") {
  const en = lang === "en";
  if (!goal) return "";
  if (goal.kind === "pts") return en ? "Tonight's duel: outscore him." : "今晚的对位：得分赢过他。";
  if (goal.kind === "expectation") {
    return en
      ? `Tonight's duel: beat your role's expectation (Game Score over ${goal.expected}).`
      : `今晚的对位：打出超过角色预期的表现（Game Score 超过 ${goal.expected}）。`;
  }
  if (goal.build === "organizer") return en ? "Tonight's duel: out-create him — Game Score decides." : "今晚的对位：用组织赢他——比 Game Score。";
  if (goal.build === "defender") return en ? "Tonight's duel: out-defend him — Game Score decides." : "今晚的对位：用防守赢他——比 Game Score。";
  if (goal.build === "rebounder") return en ? "Tonight's duel: out-rebound him — Game Score decides." : "今晚的对位：用篮板赢他——比 Game Score。";
  return en ? "Tonight's duel: beat him on Game Score." : "今晚的对位：Game Score 赢过他。";
}

/** The post-game settlement sentence: won or lost the matchup, judged on the meeting's own numbers. */
export function duelSettlementText(duel, meeting, lang = "zh") {
  const en = lang === "en";
  if (!duel) return "";
  const you = meeting?.you || {};
  const rival = meeting?.rival || {};
  if (duel.kind === "pts") {
    if (duel.tied) return en ? `duel tied: ${you.pts || 0} points each` : `对位打平：得分都是 ${you.pts || 0}`;
    return en
      ? `duel ${duel.won ? "won" : "lost"}: ${you.pts || 0} points to his ${rival.pts || 0}`
      : `对位${duel.won ? "赢了" : "输了"}：得分 ${you.pts || 0} 比 ${rival.pts || 0}`;
  }
  if (duel.kind === "expectation") {
    if (duel.tied) return en ? `met your role's expectation exactly: Game Score ${you.gs || 0}` : `刚好达到角色预期：Game Score ${you.gs || 0}`;
    return en
      ? `${duel.won ? "beat" : "missed"} your role's expectation: Game Score ${you.gs || 0} (expected ${duel.expected})`
      : `${duel.won ? "超过了" : "没达到"}角色预期：Game Score ${you.gs || 0}（预期 ${duel.expected}）`;
  }
  if (duel.tied) return en ? `duel tied: Game Score ${you.gs || 0} each` : `对位打平：Game Score 都是 ${you.gs || 0}`;
  return en
    ? `duel ${duel.won ? "won" : "lost"}: Game Score ${you.gs || 0} to his ${rival.gs || 0}`
    : `对位${duel.won ? "赢了" : "输了"}：Game Score ${you.gs || 0} 比 ${rival.gs || 0}`;
}

/**
 * The pre-game stakes line for a season series (#6 S3): a revenge game when
 * trailing it, a pivotal game when it is tied. Leading — or no meetings yet —
 * gets no line: tonight is just another game. Pure copy, no mechanical effect.
 */
export function seriesStakesText(series, lang = "zh") {
  const en = lang === "en";
  if (!series || (series.meetings || 0) === 0) return null;
  if (series.wins < series.losses) {
    return en
      ? `Revenge game: ${series.wins}-${series.losses} against him this season — take it back tonight.`
      : `复仇场：本赛季对他 ${series.wins}胜${series.losses}负，今晚赢回来。`;
  }
  if (series.wins === series.losses) {
    return en
      ? `Pivotal game: ${series.wins}-${series.losses} this season — tonight decides it.`
      : `天王山：本赛季对他 ${series.wins}胜${series.losses}负，今晚定胜负。`;
  }
  return null;
}

/**
 * Your direct matchup in this game: same position group, real minutes,
 * comparable level; the one who played the most. Null when nobody fits.
 */
export function directMatchup(report) {
  const you = report?.you;
  // Corrupt entries/minutes/ratings invent no matchup for any caller (B368; B367 sanitised only
  // the collectibles evidence entry): only real records with finite numbers can match.
  if (!you || typeof you !== "object" || Array.isArray(you) || !Number.isFinite(you.ovr)) return null;
  if (!Number.isFinite(report.line?.min) || report.line.min < MEETING_MIN_MINUTES) return null;
  const group = posGroup(you.pos);
  return (Array.isArray(report.opponents) ? report.opponents : [])
    .filter((o) => o && typeof o === "object" && !Array.isArray(o) && typeof o.bref === "string" && o.bref
      && Number.isFinite(o.min) && o.min >= MEETING_MIN_MINUTES && Number.isFinite(o.ovr) && posGroup(o.pos) === group)
    .filter((o) => Math.abs(o.ovr - you.ovr) <= RIVAL_OVR_GAP)
    .sort((a, b) => b.min - a.min)[0] || null;
}

const personOf = (o) => ({ bref: o.bref, name: o.name, nameEn: o.nameEn || o.name, pos: o.pos, team: o.team || null });

function meetingRecord(report, opp) {
  return {
    gameId: report.gameId,
    year: report.year,
    game: report.game,
    won: !!report.won,
    margin: report.margin,
    you: { pts: report.line?.pts || 0, gs: report.gameScore || 0 },
    rival: { pts: opp.pts || 0, gs: opp.gs || 0 },
  };
}

function formRival(ledger, opp, report, origin, reason) {
  const rival = {
    ...personOf(opp),
    origin,
    reason,
    since: { year: report.year, game: report.game, gameId: report.gameId },
    games: [meetingRecord(report, opp)],
  };
  delete ledger.watch[opp.bref];
  ledger.rivals.push(rival);
  return rival;
}

/** The story beat this game offers against the matchup, or null. */
function storyBeat(report, opp) {
  const youGs = report.gameScore || 0;
  if (!report.won && (opp.pts || 0) >= TAUNT_MIN_PTS && (opp.gs || 0) - youGs >= TAUNT_GS_GAP) return "taunt";
  if (report.takeover?.attempted && Math.abs(report.margin ?? 99) <= 3) return "clutch";
  return null;
}

/**
 * Record one played game into the ledger. Idempotent per report.gameId:
 * feeding the same report twice changes nothing. Returns
 * { ledger, formed: [rival], met: [{ rival, meeting }] }.
 */
export function recordRivalryMeetings(ledgerIn, report) {
  const ledger = structuredClone(ledgerIn || EMPTY);
  const out = { ledger, formed: [], met: [] };
  if (!report?.gameId || (report.line?.min || 0) <= 0) return out;

  // 1. Every active rival who really played tonight: one more meeting.
  for (const rival of ledger.rivals) {
    const opp = (report.opponents || []).find((o) => o.bref === rival.bref && o.min > 0);
    if (!opp || rival.games.some((g) => g.gameId === report.gameId)) continue;
    const meeting = meetingRecord(report, opp);
    rival.games.push(meeting);
    out.met.push({ rival, meeting });
  }

  // 2. The direct matchup heats up toward a rivalry (auto or story).
  const opp = directMatchup(report);
  if (!opp || isRival(ledger, opp.bref) || slotsFull(ledger, report.year)) return out;
  const prev = ledger.watch[opp.bref];
  if (prev?.lastGameId === report.gameId) return out;
  const close = Math.abs(report.margin ?? 99) <= CLOSE_GAME_MARGIN;
  const duel = (report.gameScore || 0) >= DUEL_GAME_SCORE && (opp.gs || 0) >= DUEL_GAME_SCORE;
  const watch = {
    ...personOf(opp),
    meetings: (prev?.meetings || 0) + 1,
    heat: (prev?.heat || 0) + 1 + (close ? 1 : 0) + (duel ? 1 : 0),
    lastGameId: report.gameId,
  };
  ledger.watch[opp.bref] = watch;

  const beat = watch.meetings >= STORY_MIN_MEETINGS ? storyBeat(report, opp) : null;
  if (beat) out.formed.push(formRival(ledger, opp, report, "story", beat));
  else if (watch.meetings >= AUTO_MIN_MEETINGS && watch.heat >= AUTO_HEAT_TO_FORM) {
    out.formed.push(formRival(ledger, opp, report, "auto", "repeated"));
  }
  return out;
}

/**
 * The player names a rival from the game he just played. Only someone who
 * really played in that report can be challenged. Returns
 * { ledger, rival } or { ledger, rival: null, reason }.
 */
export function challengeRival(ledgerIn, report, bref) {
  const ledger = structuredClone(ledgerIn || EMPTY);
  const opp = (report?.opponents || []).find((o) => o.bref === bref && o.min > 0);
  if (!opp || !report?.gameId) return { ledger, rival: null, reason: "not-faced" };
  if (isRival(ledger, bref)) return { ledger, rival: null, reason: "already" };
  if (slotsFull(ledger, report.year)) return { ledger, rival: null, reason: "full" };
  return { ledger, rival: formRival(ledger, opp, report, "challenge", "challenge") };
}

/** Who can be challenged after this game: the top performers you faced, not yet rivals. */
export function challengeCandidates(ledger, report, limit = 3) {
  if (!report?.gameId || slotsFull(ledger, report.year)) return [];
  return (report.opponents || [])
    .filter((o) => o.bref && o.min > 0 && !isRival(ledger, o.bref))
    .sort((a, b) => (b.gs || 0) - (a.gs || 0))
    .slice(0, limit);
}

/** A timeline event per newly formed rival (the view appends them). */
export function rivalryTimelineEvent(rival) {
  return { year: rival.since.year, event: "rivalry", origin: rival.origin, reason: rival.reason, bref: rival.bref, name: rival.name, nameEn: rival.nameEn, game: rival.since.game };
}

/** A timeline event for a season series this game just tied (#6 S3). */
export function rivalrySeriesTiedEvent(rival, season, meeting) {
  return { year: meeting?.year ?? rival?.since?.year, event: "rivalry", kind: "series-tied", bref: rival.bref, name: rival.name, nameEn: rival.nameEn, game: meeting?.game, wins: season.wins, losses: season.losses };
}

/** The run's own person id in the account store (fictional runs have no bref). */
export const selfPersonId = (reborn) => reborn?.identity?.bref || `reborn:${reborn?.seed}`;

/**
 * Project the run's rivals into the account relationship store + legacy.
 * Stable ids everywhere: safe to call after every game. Mutates `account`.
 */
export function mirrorRivalriesToAccount(account, reborn) {
  if (!account || !reborn) return account;
  const selfId = selfPersonId(reborn);
  // Never overwrite an existing self record (it may carry the revealed name);
  // an unrevealed run must not leak who you are.
  if (!personById(account, selfId)) recordPerson(account, { id: selfId, kind: "player", name: "你", nameEn: "You" });
  for (const rival of rivalryLedger(reborn).rivals) {
    recordPerson(account, { id: rival.bref, kind: "player", name: rival.name, nameEn: rival.nameEn, bref: rival.bref, teamId: rival.team || undefined });
    addRelationship(account, { aId: selfId, bId: rival.bref, kind: "rivalry", season: rival.since.year });
    appendLegacyEvent(account, {
      id: `rivalry:${reborn.seed}:${rival.bref}`,
      type: "rivalry",
      season: rival.since.year,
      summary: `宿敌诞生：${rival.name}`,
      summaryEn: `Rivalry born: ${rival.nameEn || rival.name}`,
      data: { bref: rival.bref, origin: rival.origin, reason: rival.reason },
    });
    for (const g of rival.games) {
      recordRivalryGame(account, { season: g.year, opponentBref: rival.bref, won: g.won, gameId: g.gameId });
    }
  }
  return account;
}
