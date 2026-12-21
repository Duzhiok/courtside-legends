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
 */
import { evaluatePromise } from "./careerRelationships.js";
import { overall } from "../data/players.js";

export const LOCKER_RULE = Object.freeze({
  minTeamGames: 8, // before this a minutes line is noise
  cooldownGames: 10, // team games before the same man raises it again (after a promise or a refusal)
  windowGames: 8, // a promise runs this many team games and is judged at the end
  maxOpen: 2, // open promises at once
  margin: 4, // a promise commits to what he expects minus this (per TEAM game, so he really has to play), so "about right" counts
  moraleKept: 4,
  moraleBroken: -8,
  keep: 30, // settled promises kept in the save (the kept/broken totals are separate and never trimmed)
});

/**
 * What a man ranked N-th on the roster by overall expects (minutes in a game he plays), and the line below which he says something.
 * Calibrated on real simulated seasons (scripts/measure/gm2-locker-room.mjs): the engine's own rotation is flat, a top-5 man plays about
 * 24 a game (10th percentile 17) and ranks 6-8 about 23 (10th percentile 11), so a talk is a real outlier, not a normal night.
 * Ranks beyond 8 ask for nothing: null.
 */
export function minutesExpectation(rank) {
  if (rank < 5) return { expect: 24, trigger: 17 };
  if (rank < 8) return { expect: 16, trigger: 10 };
  return null;
}

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : fallback);

/** The user team's games played so far (the season's own record). */
export function teamGames(season) {
  const record = season?.standings?.[season?.userTeamId];
  return num(record?.w) + num(record?.l);
}

/** The user team's regular-season games still to play. */
export function gamesRemaining(season) {
  const id = season?.userTeamId;
  // The real schedule is nights of games ([night][game]); a flat list of games reads the same.
  return (season?.schedule || []).flat().filter((game) => !game.played && (game.homeId === id || game.awayId === id)).length;
}

/** A player's season minutes (the season's own stat row; 0 when he has not played). */
export function seasonMinutes(season, player) {
  const row = season?.playerSeason?.[`${season?.userTeamId}:${player?.id}`];
  return num(row?.stats?.min);
}

/** Average over `games` (0 when there are none). */
function perGame(minutes, games) {
  return games > 0 ? minutes / games : 0;
}

/** Games he actually played (the season's own stat row). */
export function seasonGamesPlayed(season, player) {
  return num(season?.playerSeason?.[`${season?.userTeamId}:${player?.id}`]?.stats?.gp);
}

/**
 * The talks a player is asking for right now, most pressing first. Each: {bref, id, name, wanted, actual, shortfall}.
 * `lockerRoom` is the saved {talks, promises}; a man in a cooldown, with an open promise, or injured is not asking.
 */
export function concerns(season, roster, lockerRoom) {
  const games = teamGames(season);
  if (games < LOCKER_RULE.minTeamGames || !Array.isArray(roster)) return [];
  const ranked = [...roster].sort((a, b) => overall(b) - overall(a) || String(a.bref).localeCompare(String(b.bref)));
  const talks = lockerRoom?.talks || {};
  const open = new Set((lockerRoom?.promises || []).filter((p) => p.status === "open").map((p) => p.bref));
  const out = [];
  ranked.forEach((player, rank) => {
    const tier = minutesExpectation(rank);
    if (!tier || !player.bref || open.has(player.bref) || num(player.injuredGames) > 0) return;
    if (talks[player.bref] !== undefined && games - talks[player.bref] < LOCKER_RULE.cooldownGames) return;
    // What he sees in the games he plays: a man who is hurt is not neglected. A healthy man who has not played at all reads 0.
    const actual = perGame(seasonMinutes(season, player), seasonGamesPlayed(season, player));
    if (actual < tier.trigger) {
      const wanted = tier.expect;
      out.push({ bref: player.bref, id: player.id, name: player.name || player.bref, wanted, actual, shortfall: wanted - actual });
    }
  });
  return out.sort((a, b) => b.shortfall - a.shortfall || a.bref.localeCompare(b.bref));
}

/** The floor a promise to this concern commits to, per team game (whole minutes). */
export function promisedMinutes(concern) {
  return Math.max(1, Math.round(concern.wanted - LOCKER_RULE.margin));
}

/** Why a promise cannot be made right now, or null. */
export function promiseBlock(season, lockerRoom, concern) {
  if (!concern) return "no-concern";
  const open = (lockerRoom?.promises || []).filter((p) => p.status === "open").length;
  if (open >= LOCKER_RULE.maxOpen) return "too-many";
  // A window that would run past the last game could never be judged in this season.
  if (gamesRemaining(season) < LOCKER_RULE.windowGames) return "season-ending";
  return null;
}

/** The record of a promise as saved. The baseline (minutes and team games at the moment of the promise) is what the window is measured from. */
export function newPromise(season, player, concern) {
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

/** Where an open promise stands: {elapsed, mpg, status} -- judged by evaluatePromise on the window's real numbers. */
export function promiseProgress(promise, season, player) {
  const games = teamGames(season);
  const elapsed = Math.max(0, games - num(promise.madeGame));
  const mpg = perGame(seasonMinutes(season, player) - num(promise.baseMinutes), elapsed);
  const status = evaluatePromise(promise, { game: games, gamesPlayed: elapsed, mpg });
  return { elapsed, mpg, status };
}

/** The morale a settled promise is worth to the man it was made to. */
export function moraleFor(status) {
  return status === "fulfilled" ? LOCKER_RULE.moraleKept : status === "broken" ? LOCKER_RULE.moraleBroken : 0;
}
