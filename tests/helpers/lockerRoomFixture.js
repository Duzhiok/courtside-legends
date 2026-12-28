/** Shared fixture for the locker-room tests: a 10-man user team T3 inside a four-team league (p0 the best). */
import { createLeagueCareer } from "../../js/modes/leagueCareer.js";
import { playerNeeds } from "../../js/engine/playerNeeds.js";

const STAT = ["scoring", "three", "mid", "paint", "pass", "defense", "rebound", "steal", "block", "speed", "strength", "stamina", "iq", "clutch"];
export const card = (id, base) => ({
  id, bref: id, name: id, pos: "SF", age: 26, season: 2030, overall: base,
  ...Object.fromEntries(STAT.map((key) => [key, base])),
});

export const usual = (i) => (i < 5 ? 30 : i < 8 ? 22 : 5);

/** A status-minded character a test can pin on a man (playerNeeds reads it): his focus leads with roleAmbition, never with growth. Ego alone: any raw stat would move his overall, and with it his rank. */
const STATUS_HIGH = { personality: { ego: 100 } };

/**
 * A 10-man user team T3 (p0 is the best), `games` played, `left` still to play, with the given season minutes per man.
 * `ages` pins a man's age ({index: years}; the default is an adult of 26), `status: {index: "high"}` pins a status-minded character.
 */
export function career({ games = 20, left = 60, minutes = {}, ages = {}, status = {}, role = "GM_COACH", wins = null, titleStar = false } = {}) {
  const ids = Array.from({ length: 4 }, (_, i) => `T${i}`);
  // A title-minded star: old, rated high, a winner (what playerNeeds reads for "championship").
  const star = (c) => (titleStar && c.id.endsWith("-p0") ? { ...c, age: 33, intangibles: { winningImpact: 100 } } : c);
  const mk = (id) => ({
    id, name: id,
    players: Array.from({ length: 10 }, (_, i) => ({
      ...star(card(`${id}-p${i}`, 90 - i * 4)),
      ...(ages[i] === undefined ? {} : { age: ages[i] }),
      ...(status[i] === "high" ? STATUS_HIGH : {}),
    })),
  });
  const playerSeason = {};
  for (let i = 0; i < 10; i += 1) {
    playerSeason[`T3:T3-p${i}`] = { stats: { gp: games, min: (minutes[i] ?? usual(i)) * games } };
  }
  return createLeagueCareer({
    kind: "franchise", role, careerId: "lk",
    season: {
      phase: "regular", year: 2030, userTeamId: "T3", league: { teamIds: ids },
      teams: Object.fromEntries(ids.map((id) => [id, mk(id)])),
      standings: Object.fromEntries(ids.map((id) => [id, { w: wins ?? Math.ceil(games / 2), l: wins === null ? Math.floor(games / 2) : games - wins, pf: 0, pa: 0, streak: 0 }])),
      schedule: Array.from({ length: left }, () => ({ homeId: "T3", awayId: "T0", played: false })),
      playerSeason,
      freeAgents: [],
    },
  });
}

/** Play `n` more team games in which man i got `mpg[i]` minutes. Returns a new career. */
export function play(c, n, mpg) {
  const next = structuredClone(c);
  const record = next.season.standings.T3;
  record.w += n;
  // Everyone keeps his usual pace unless `mpg` says otherwise (a man not mentioned must not look like he sat).
  // By roster slot, not by id: a man swapped in (swapIn) keeps his own id.
  next.season.teams.T3.players.forEach((man, i) => {
    const row = next.season.playerSeason[`T3:${man.id}`];
    if (!row) return; // a man who arrived mid-season has no season row yet
    row.stats.min += (mpg[i] ?? usual(i)) * n;
    row.stats.gp += n;
  });
  next.season.schedule = next.season.schedule.slice(n);
  return next;
}

/**
 * B401: the contract judges a man against the men at his team rank across the league, so the league needs minutes of its own. Adds `extra` more clubs
 * (clones of T0) and gives every club except the user's the usual pace per rank (`usual(i)`, or `pace[i]`). Returns a new career.
 */
export function withLeagueMinutes(c, { extra = 7, pace = null } = {}) {
  const next = structuredClone(c);
  const season = next.season;
  const played = Object.values(season.playerSeason).find(Boolean)?.stats.gp ?? 0;
  for (let k = 0; k < extra; k += 1) {
    const id = `X${k}`;
    season.teams[id] = { ...structuredClone(season.teams.T0), id, name: id, players: season.teams.T0.players.map((p, i) => ({ ...p, id: `${id}-p${i}`, bref: `${id}-p${i}` })) };
    season.league.teamIds.push(id);
    season.standings[id] = { w: 20, l: 20, pf: 0, pa: 0, streak: 0 };
  }
  for (const id of season.league.teamIds.filter((t) => t !== season.userTeamId)) {
    season.teams[id].players.forEach((p, i) => {
      season.playerSeason[`${id}:${p.id}`] = { stats: { gp: played, min: (pace?.[i] ?? usual(i)) * played } };
    });
  }
  return next;
}

/** The usual test career for talks and contracts: the user's club plus a league whose men play the usual pace per rank (what the role gap is measured against). */
export const lockerCareer = (options, pace = null) => withLeagueMinutes(career(options), pace ? { pace } : {});

/** A card whose own character stands out for `need` and for none of `not` (the focus has a small id-seeded jitter, so scan for one instead of hard-coding). */
export function withFocus(need, { not = [], base = 70, extra = {} } = {}) {
  for (let i = 0; i < 400; i += 1) {
    const candidate = { ...card(`x${i}`, base), ...extra };
    const { focus } = playerNeeds(candidate, { overall: base });
    if (focus.includes(need) && !not.some((other) => focus.includes(other))) return candidate;
  }
  throw new Error(`no card found whose focus includes ${need}`);
}

/**
 * Put `man` in the user's roster slot `index` (a new career). His character is seeded by his OWN id, so he keeps it, and the minutes row of the man he replaces moves
 * to him: nobody reading the season can tell he was ever swapped in.
 */
export function swapIn(c, index, man) {
  const next = structuredClone(c);
  const room = next.season.teams.T3.players;
  const rows = next.season.playerSeason;
  rows[`T3:${man.id}`] = rows[`T3:${room[index].id}`];
  delete rows[`T3:${room[index].id}`];
  room[index] = man;
  return next;
}
