/**
 * GM2-S1 (B274): private talks with your own players, and the promises that come out of them. Pure rules, no state of its own.
 *
 * A talk is never random and never scripted: a player raises something only when the season's real numbers back it. In this slice
 * that is MINUTES -- a man the roster ranks as a starter or a rotation player who is getting clearly less run than that. Each talk
 * ends in one of two honest answers: promise him a floor of minutes over a fixed window, or turn him down. He judges the promise by
 * the minutes in every team game of the window (a game he sits counts as zero), so keeping it means really playing him.
 *
 * A promise is judged by what really happens (his minutes per team game in the window, from the season's own stat rows), with the
 * judging rule reused from the promise engine (careerRelationships.evaluatePromise, a pure function over a promise and a state).
 * It is kept or broken exactly once; kept lifts his morale, broken hurts it. Morale only reaches the game through the existing
 * offseason growth rules, so nothing here touches shooting percentages, and talking can never raise an attribute.
 *
 * Nothing can be farmed: a talk exists only while the concern does, one talk per player per cooldown, a few open promises at a time,
 * and a promise made to a man who is not short of minutes cannot be made at all.
 *
 * Reach: the minutes talk looks at the top 8 of the roster. The one exception (GM2-S3, B276) is a young man whose own character is about
 * growing: he may ask for a chance even from the end of the bench, in the same talk and judged by the same real minutes.
 * B401: what he "should" get is what the league's men at his team rank get (roleGap), the same fact the contract reads, from a higher, earlier line.
 */
import { evaluatePromise } from "./careerRelationships.js";
import { overall } from "../data/players.js";
import { resolvedAge } from "../data/playerAge.js";
import { standsOutFor } from "../engine/playerNeeds.js";

export const LOCKER_RULE = Object.freeze({
  minTeamGames: 8, // before this a minutes line is noise
  cooldownGames: 10, // team games before the same man raises it again (after a promise or a refusal)
  windowGames: 8, // a promise runs this many team games and is judged at the end
  maxOpen: 2, // open promises at once
  margin: 4, // a promise commits to what he expects minus this (per TEAM game, so he really has to play), so "about right" counts
  moraleKept: 4,
  moraleBroken: -8,
  // GM2-S2: a title-minded star asks what the plan is when the team is really losing.
  reinforce: Object.freeze({
    minTeamGames: 20, // a record before this is noise
    winPct: 0.4, // below this, or ...
    streak: -5, // ... on a losing run this long while under .500
    cooldownGames: 20, // the whole club answers for one plan talk per this many games, whoever asked
    windowGames: 12, // team games the front office has to bring someone in
    askRank: 3, // only a top-3 man (by overall) speaks for the room
    bar: 4, // the arrival must be at least as good as the 4th-best player the team has right now
  }),
  // GM2-S3: a young man whose own character is about growing is asked about even outside the top 8 (what he should get is the league's, see ROLE_GAP).
  kid: Object.freeze({ maxAge: 22 }),
  // GM2 answer "explain his role": no promise, no minutes -- an honest word. A man whose character allows it takes it and stops asking for twice the cooldown;
  // one who needed a real chance (growth or status), or whom you have let down, is brushed off and loses a little morale. Never an attribute.
  explain: Object.freeze({ silenceFactor: 2, moraleRefused: -3 }),
  keep: 30, // settled promises kept in the save (the kept/broken totals are separate and never trimmed)
});

/**
 * Does a man ranked N-th on the roster (by overall) have a place in the rotation (the top 8), so that his minutes are asked about at all? What he
 * should GET is not stored here: it is what the league's men at that rank get (rankBaseline). A corrupt rank (null/-1/"0"/NaN) is no rank at all.
 */
export const rotationRank = (rank) => Number.isInteger(rank) && rank >= 0 && rank < 8;

// Only a real finite number counts: a string/boolean/array from a corrupt save is not a count, never coerced.
const num = (value, fallback = 0) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
// Counts that cannot be negative (wins, minutes, games): a corrupt negative reads as none, not as a negative win share.
const count = (value) => Math.max(0, num(value));
// The saved promises list, or none: a corrupt non-array / null entries never throw and never count as open.
const promiseList = (lockerRoom) => (Array.isArray(lockerRoom?.promises) ? lockerRoom.promises.filter((p) => p && typeof p === "object") : []);

/** A young man whose own character is about growing: asked about even outside the top 8 (the roster's rank decides who else). */
const isGrowingKid = (player) => resolvedAge(player) <= LOCKER_RULE.kid.maxAge && standsOutFor(player, "development");

/** The user team's games played so far (the season's own record). */
export function teamGames(season) {
  const record = season?.standings?.[season?.userTeamId];
  return count(record?.w) + count(record?.l);
}

/** The user team's regular-season games still to play. */
export function gamesRemaining(season) {
  const id = season?.userTeamId;
  // The real schedule is nights of games ([night][game]); a flat list of games reads the same.
  const schedule = Array.isArray(season?.schedule) ? season.schedule : [];
  return schedule.flat().filter((game) => game && typeof game === "object" && !game.played && (game.homeId === id || game.awayId === id)).length;
}

/** A player's season minutes (the season's own stat row; 0 when he has not played). */
export function seasonMinutes(season, player) {
  const row = season?.playerSeason?.[`${season?.userTeamId}:${player?.id}`];
  return count(row?.stats?.min);
}

/** Average over `games` (0 when there are none). */
function perGame(minutes, games) {
  return games > 0 ? minutes / games : 0;
}

/** Games he actually played (the season's own stat row). */
export function seasonGamesPlayed(season, player) {
  return count(season?.playerSeason?.[`${season?.userTeamId}:${player?.id}`]?.stats?.gp);
}

/** The roster best first (ties by bref): the one ranking every talk, and the contract, reads. */
export const rankedRoster = (roster) => (Array.isArray(roster) ? roster.filter((p) => p && typeof p === "object") : [])
  .sort((a, b) => overall(b) - overall(a) || String(a.bref ?? "").localeCompare(String(b.bref ?? "")));

/**
 * B401: THE role-gap signal. The private talk and the contract read this one fact -- "is he getting the role his rank gives?" -- and nothing else, so
 * the room can never call a man content while the contract calls him neglected. What "I should be playing more" means follows the league, not a table: a
 * fixed role table put 27% of the untouched bench men under half their budget in a 2014-style league (scripts/measure/contracts-role-gap.mjs). A man is
 * judged against the men at his own team rank in the same league this same season.
 *
 * The talk and the contract read ONE line; they differ in WHEN they act, not in what they see: the talk is the early chance to fix it (any game from
 * the 8th), the contract the late choice (at renewal, on the whole season). So every man the contract would call neglected could already have asked.
 *  - `line`: under this ratio he is neglected (he asks; at renewal he may leave).
 *  - `watchLine`: the quiet early stage. A man between `line` and this is slipping but has not asked: the manager can SEE it (watchList), nothing pops up.
 * CALIBRATED against the real engine (docs/implementation/gm-role-talk.txt): of men nobody touched, the share EVER short at a checkpoint over a whole season
 * was 0.7-2.2% at 0.6, 1.6-4.1% at 0.65 and 3.1-6.2% at 0.7, so only 0.6 stays under the 3.2% false-alarm bar in all three eras. Persistence (two checkpoints
 * in a row) and a late start cut nobody: those men are short all season. `watchLine` and `minSample` are still guesses.
 */
export const ROLE_GAP = Object.freeze({ minGames: 20, line: 0.6, watchLine: 0.85, minSample: 10 });

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Minutes per game by team rank (index = rank) that the men who have played enough this season got, league-wide: the median per rank, or null where
 * fewer than `minSample` men are known. Reads every club's own rows (CPU clubs have them too); a season without them has no baseline.
 */
export function rankBaseline(season) {
  const teams = season?.teams && typeof season.teams === "object" ? season.teams : {};
  const ids = Array.isArray(season?.league?.teamIds) ? season.league.teamIds : Object.keys(teams);
  const byRank = [];
  for (const id of ids) {
    rankedRoster(teams[id]?.players).forEach((player, rank) => {
      const stats = season?.playerSeason?.[`${id}:${player.id}`]?.stats;
      const games = count(stats?.gp);
      if (games >= ROLE_GAP.minGames) (byRank[rank] ||= []).push(perGame(count(stats?.min), games));
    });
  }
  return Array.from(byRank, (minutes) => (minutes && minutes.length >= ROLE_GAP.minSample ? median(minutes) : null));
}

/**
 * Is he getting the role his rank gives? null when nothing is asked of him (no rank expectation and not a kid), when he is hurt now (not
 * neglected), or when the league has no baseline for his rank. No games floor: a DNP is not a game, so a buried man has ~0 of them.
 * Else {wanted, actual, ratio, short, kid}: `wanted` is what the men at his rank get, `short` is a ratio under `line` (the contract's by default; the talk
 * passes `line`), `kid` that only his youth and character (not his rank) ask something of him.
 */
export function roleGap(season, player, rank, baseline = rankBaseline(season), line = ROLE_GAP.line) {
  if (!player || typeof player !== "object") return null;
  const byRank = rotationRank(rank);
  if (!(byRank || isGrowingKid(player))) return null;
  const wanted = baseline[rank];
  if (!(wanted > 0) || count(player?.injuredGames) > 0) return null;
  // A healthy man who never got on the floor reads 0 (the engine does not count a DNP as a game): the most neglected man is exactly the one to catch.
  const actual = perGame(seasonMinutes(season, player), seasonGamesPlayed(season, player));
  const ratio = actual / wanted;
  return { wanted, actual, ratio, short: ratio < line, kid: !byRank };
}

/**
 * The talks a player is asking for right now, most pressing first. Each: {bref, id, name, wanted, actual, shortfall}.
 * `lockerRoom` is the saved {talks, promises}; a man in a cooldown, with an open promise, or injured is not asking.
 */
export function concerns(season, roster, lockerRoom) {
  const games = teamGames(season);
  if (games < LOCKER_RULE.minTeamGames || !Array.isArray(roster)) return [];
  const talks = lockerRoom?.talks || {};
  const open = new Set(promiseList(lockerRoom).filter((p) => p.status === "open").map((p) => p.bref));
  const baseline = rankBaseline(season);
  const out = [];
  rankedRoster(roster).forEach((player, rank) => {
    if (!player.bref || open.has(player.bref)) return;
    if (talks[player.bref] !== undefined && games - talks[player.bref] < LOCKER_RULE.cooldownGames) return;
    // A man who is hurt is not neglected: roleGap says nothing about him.
    const gap = roleGap(season, player, rank, baseline, ROLE_GAP.line);
    if (gap?.short) {
      out.push({ kind: "minutes", bref: player.bref, id: player.id, name: player.name || player.bref, wanted: gap.wanted, actual: gap.actual, shortfall: gap.wanted - gap.actual, kid: gap.kid });
    }
  });
  return out.sort((a, b) => b.shortfall - a.shortfall || a.bref.localeCompare(b.bref));
}

/** The reserved key in `talks` for the club-wide plan talk (a name key can never collide: brefs have no "~"). */
export const PLAN_TALK = "~plan";

/** A club's winning share so far (.500 before it has played). */
export const winPct = (record) => (count(record?.w) + count(record?.l) > 0 ? count(record?.w) / (count(record?.w) + count(record?.l)) : 0.5);

/**
 * GM2-S2: the star who wants to know the plan. At most one at a time: the best healthy top-3 player whose own character stands out for
 * wanting titles (playerNeeds focus), when the team is really losing (record under .400, or a long losing run under .500) -- and not
 * while a reinforcement promise is already open or he was talked to lately. Returns [] or [{kind: "reinforce", ...}].
 */
export function reinforceConcerns(season, roster, lockerRoom) {
  const rule = LOCKER_RULE.reinforce;
  const record = season?.standings?.[season?.userTeamId];
  const games = teamGames(season);
  if (games < rule.minTeamGames || !Array.isArray(roster) || roster.length < rule.bar) return [];
  const losing = winPct(record) < rule.winPct || (num(record?.streak) <= rule.streak && winPct(record) < 0.5);
  if (!losing || promiseList(lockerRoom).some((p) => p.status === "open" && p.kind === "reinforce")) return [];
  const ranked = rankedRoster(roster);
  const talks = lockerRoom?.talks || {};
  if (talks[PLAN_TALK] !== undefined && games - talks[PLAN_TALK] < rule.cooldownGames) return [];
  const asker = ranked.slice(0, rule.askRank).find((player) => player.bref && count(player.injuredGames) === 0
    && !(talks[player.bref] !== undefined && games - talks[player.bref] < rule.cooldownGames)
    && !promiseList(lockerRoom).some((p) => p.status === "open" && p.bref === player.bref)
    && standsOutFor(player, "championship"));
  if (!asker) return [];
  return [{
    kind: "reinforce", bref: asker.bref, id: asker.id, name: asker.name || asker.bref,
    minOvr: overall(ranked[rule.bar - 1]), w: count(record?.w), l: count(record?.l), windowGames: rule.windowGames,
  }];
}

/** The floor a promise to this concern commits to, per team game (whole minutes). */
export function promisedMinutes(concern) {
  // A corrupt wanted (NaN/"24"/missing) commits to the existing floor of 1, never a NaN floor.
  // Keeping it must lift him out of the gap that raised it: never below the line of what his rank gets.
  const wanted = num(concern?.wanted);
  return Math.max(1, Math.round(wanted - LOCKER_RULE.margin), Math.ceil(wanted * ROLE_GAP.line));
}

/** Team games a promise to this concern runs. */
export const windowOf = (concern) => (concern?.kind === "reinforce" ? LOCKER_RULE.reinforce.windowGames : LOCKER_RULE.windowGames);

/** Why a promise cannot be made right now, or null. */
export function promiseBlock(season, lockerRoom, concern) {
  if (!concern) return "no-concern";
  const open = promiseList(lockerRoom).filter((p) => p.status === "open").length;
  if (open >= LOCKER_RULE.maxOpen) return "too-many";
  // A window that would run past the last game could never be judged in this season.
  if (gamesRemaining(season) < windowOf(concern)) return "season-ending";
  return null;
}

/** The record of a promise as saved. The baseline (minutes and team games at the moment of the promise) is what the window is measured from. */
export function newPromise(season, player, concern) {
  if (concern.kind === "reinforce") {
    return {
      id: `${player.bref}@${teamGames(season)}`, bref: player.bref, name: player.name || player.bref, kind: "reinforce", status: "open",
      madeYear: season.year, madeGame: teamGames(season),
      // The window is read off the season's own transaction log from here on, so a deal done BEFORE the promise never counts.
      baseLog: Array.isArray(season?.tradeLog) ? season.tradeLog.length : 0,
      check: {
        type: "reinforce",
        minOvr: num(concern.minOvr),
        dueAfterGames: Number.isInteger(concern.windowGames) && concern.windowGames > 0 ? concern.windowGames : LOCKER_RULE.reinforce.windowGames,
      },
    };
  }
  const minMpg = promisedMinutes(concern);
  return {
    id: `${player.bref}@${teamGames(season)}`,
    bref: player.bref,
    name: player.name || player.bref,
    kind: "minutes",
    status: "open",
    madeYear: season.year,
    madeGame: teamGames(season),
    baseMinutes: seasonMinutes(season, player),
    check: { type: "minutes", minGames: LOCKER_RULE.windowGames, minMpg, dueAfterGames: LOCKER_RULE.windowGames },
  };
}

/** Players who joined the user team since the promise: signings and trades in the season's own log (3-team deals included). */
function arrivalsSince(promise, season) {
  const ids = new Set();
  const log = Array.isArray(season?.tradeLog) ? season.tradeLog : [];
  // A corrupt baseLog (negative/string/NaN) is no evidence: slicing from the end or from 0 would count
  // signings made BEFORE the promise as reinforced, fabricating the verdict. Count nothing instead.
  const base = Number.isInteger(promise?.baseLog) && promise.baseLog >= 0 && promise.baseLog <= log.length ? promise.baseLog : log.length;
  for (const entry of log.slice(base)) {
    if (!entry || typeof entry !== "object") continue;
    if (entry.type === "sign") ids.add(entry.playerId);
    else if (entry.type === "trade" || entry.type === "trade_3team") {
      for (const got of Array.isArray(entry.get) ? entry.get : []) if (got && typeof got === "object") ids.add(got.id);
    }
  }
  return ids;
}

/**
 * Where an open promise stands -- judged by evaluatePromise on the window's real numbers. `roster` is the user team's players.
 * Minutes: {elapsed, mpg, status}. Reinforce: {elapsed, reinforced, status} (an arrival still on the roster and rated at least minOvr).
 */
export function promiseProgress(promise, season, roster) {
  const games = teamGames(season);
  if (!promise || typeof promise !== "object") return { elapsed: 0, mpg: 0, reinforced: false, status: "open" };
  const elapsed = Math.max(0, games - count(promise.madeGame));
  const players = Array.isArray(roster) ? roster.filter((p) => p && typeof p === "object") : [];
  if (promise.kind === "reinforce") {
    const arrived = arrivalsSince(promise, season);
    const minOvr = promise.check && typeof promise.check === "object" ? num(promise.check.minOvr, Infinity) : Infinity;
    const reinforced = players.some((p) => arrived.has(p.id) && overall(p) >= minOvr);
    return { elapsed, reinforced, status: evaluatePromise(promise, { game: games, reinforced }) };
  }
  const player = players.find((entry) => entry.bref === promise.bref);
  const mpg = perGame(seasonMinutes(season, player) - count(promise.baseMinutes), elapsed);
  const status = evaluatePromise(promise, { game: games, gamesPlayed: elapsed, mpg });
  return { elapsed, mpg, status };
}

/** Men who are slipping but have not asked yet: between the line and the watch line, most behind first. Read-only: no popup, no event, just what a manager would notice. */
export function watchList(season, roster, lockerRoom, limit = 3) {
  if (teamGames(season) < LOCKER_RULE.minTeamGames || !Array.isArray(roster)) return [];
  const baseline = rankBaseline(season);
  const open = new Set(promiseList(lockerRoom).filter((p) => p.status === "open").map((p) => p.bref));
  const out = [];
  rankedRoster(roster).forEach((player, rank) => {
    if (!player.bref || open.has(player.bref)) return;
    const gap = roleGap(season, player, rank, baseline, ROLE_GAP.watchLine);
    if (gap?.short && gap.ratio >= ROLE_GAP.line) out.push({ bref: player.bref, name: player.name || player.bref, wanted: gap.wanted, actual: gap.actual, ratio: gap.ratio, kid: gap.kid });
  });
  return out.sort((a, b) => a.ratio - b.ratio || a.bref.localeCompare(b.bref)).slice(0, limit);
}

/**
 * What your word has been worth to this one man: his promises you kept and broke (void ones, where he left, count for neither), and how many of the
 * broken ones real minutes have since made up for (`forgiven`, never more than `broken`: the record itself is never rewritten).
 */
export function recordWith(lockerRoom, bref) {
  const mine = promiseList(lockerRoom).filter((p) => p.bref === bref);
  const broken = mine.filter((p) => p.status === "broken").length;
  const saved = lockerRoom?.forgiven && typeof lockerRoom.forgiven === "object" ? lockerRoom.forgiven[bref] : 0;
  return { kept: mine.filter((p) => p.status === "fulfilled").length, broken, forgiven: Math.min(broken, Math.floor(count(saved))) };
}

/** Broken promises he still holds against you: those real minutes have not yet made up for. */
export const owedBroken = (record) => Math.max(0, count(record?.broken) - count(record?.forgiven));

/**
 * B401 trust recovery. A man you let down is not lost for good: every `windowGames` team games in which he really got what his rank gets (at least
 * `ratio` of the league's median minutes at his rank, the same line that stops a man being called slipping) makes up for one broken promise.
 * Only minutes count: no talk, no promise, no click can earn it, and a window that holds an open promise is thrown away so one set of minutes is
 * never paid twice (the promise judges those). The injured, men outside the rotation, and leagues with no baseline for the rank do not advance a window.
 */
export const TRUST_RULE = Object.freeze({ windowGames: 20, ratio: ROLE_GAP.watchLine });

/**
 * One step of recovery for everyone on the roster who is owed. `lockerRoom` is the saved {promises, mend, forgiven}: `mend[bref]` is the start of his
 * current window {year, game, minutes}. Returns the new {mend, forgiven} and whether anything changed. Safe to call any number of times: a window moves
 * only when it is judged.
 */
export function mendTrust(season, roster, lockerRoom) {
  const games = teamGames(season);
  const plain = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
  const mend = { ...plain(lockerRoom?.mend) };
  const forgiven = { ...plain(lockerRoom?.forgiven) };
  const baseline = rankBaseline(season);
  const open = new Set(promiseList(lockerRoom).filter((p) => p.status === "open").map((p) => p.bref));
  const owing = new Set();
  let changed = false;
  const start = (player) => { mend[player.bref] = { year: season?.year, game: games, minutes: seasonMinutes(season, player) }; changed = true; };
  rankedRoster(roster).forEach((player, rank) => {
    const bref = player.bref;
    if (!bref) return;
    const record = recordWith({ ...lockerRoom, forgiven }, bref);
    if (owedBroken(record) <= 0) return;
    owing.add(bref);
    const mark = plain(mend[bref]);
    const live = mark.year === season?.year && Number.isFinite(mark.game) && mark.game <= games;
    if (!live || open.has(bref)) {
      if (!live || mark.game !== games) start(player);
      return;
    }
    const elapsed = games - count(mark.game);
    const gap = roleGap(season, player, rank, baseline);
    if (elapsed < TRUST_RULE.windowGames || !gap) return;
    const earned = perGame(seasonMinutes(season, player) - count(mark.minutes), elapsed) / gap.wanted >= TRUST_RULE.ratio;
    if (earned) forgiven[bref] = record.forgiven + 1;
    // The last one made up for: he owes nothing, so no new window (and the next call has nothing to tidy).
    if (earned && record.forgiven + 1 >= record.broken) { delete mend[bref]; changed = true; } else start(player);
  });
  // A man who owes nothing, or has left, keeps no window.
  for (const bref of Object.keys(mend)) if (!owing.has(bref)) { delete mend[bref]; changed = true; }
  return { mend, forgiven, changed };
}

/** Would he take "this is your role, and why" with no promise? Not if you have broken your word to him more than you kept it, nor if his own character needs a real chance (growth or status). */
export function takesExplanation(player, record) {
  return explanationRefusal(player, record) === null;
}

/** Why he would not take it: "record" (you broke your word to him more than you kept it; checked first) or "character" (he needs a real chance); null if he would. */
export function explanationRefusal(player, record) {
  if (owedBroken(record) > count(record?.kept)) return "record";
  return standsOutFor(player, "development") || standsOutFor(player, "roleAmbition") ? "character" : null;
}

/** The morale a settled promise is worth to the man it was made to. */
export function moraleFor(status) {
  return status === "fulfilled" ? LOCKER_RULE.moraleKept : status === "broken" ? LOCKER_RULE.moraleBroken : 0;
}
