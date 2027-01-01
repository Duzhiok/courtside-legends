/**
 * B400-R1: the manager's watch-list of men on OTHER clubs, and the bonds that grow from real meetings with them.
 *
 * Saved state is `management.recruiting = {watch, bonds}` -- inside THIS career, so another career (or Academy, My Team, Reborn) never sees it:
 *  - watch: [{bref, name, sinceYear, sinceDay}] who you follow, by his stable person id (bref), never by a season card or his current club;
 *  - bonds: {[bref]: [{year, source}]} the meetings you really had (see career/recruiting.js); kept when you stop following him.
 * Nothing here moves a man, a contract or a rating. Where he is, his deal and his form are read off the real season every time, never stored, so
 * the panel cannot disagree with the league. A man who is on no roster and not in the pool is "gone" (retired or out of the league): the entry
 * stays so you can read it and remove it, and offers nothing.
 */
import { RECRUIT, knownNeedsFor, levelOf, countedMeetings, LEVEL_IDS } from "../career/recruiting.js";
import { overall } from "../data/players.js";
import { resolvedAge } from "../data/playerAge.js";
import { NEED_IDS, playerNeeds } from "../engine/playerNeeds.js";
import { contractsOn } from "./careerContracts.js";

export const asList = (value) => (Array.isArray(value) ? value : []);
export const isCard = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** The saved list and bonds, defensively read; null when this career has no contracts rule (the same gate as the free-agent window). */
export function recruitingState(career) {
  if (!contractsOn(career)) return null;
  const raw = career.management?.recruiting;
  const seen = new Set();
  const watch = asList(raw?.watch).filter((entry) => isCard(entry) && typeof entry.bref === "string" && entry.bref && !seen.has(entry.bref) && seen.add(entry.bref));
  const bonds = {};
  if (isCard(raw?.bonds)) for (const [bref, events] of Object.entries(raw.bonds)) bonds[bref] = asList(events).filter(isCard);
  // R2: the chats of this and last season (the keys that stop a night being used twice, and what each one said), what men told you, and the names of
  // everyone you have a bond with (so he is still a contact when he leaves the league). Old R1 saves have none of these: they read as empty.
  const chats = asList(raw?.chats).filter((chat) => isCard(chat) && typeof chat.key === "string" && typeof chat.bref === "string");
  const known = {};
  if (isCard(raw?.known)) {
    for (const [bref, said] of Object.entries(raw.known)) {
      if (!isCard(said)) continue;
      const role = isCard(said.role) && Number.isFinite(Number(said.role.year)) && typeof said.role.state === "string" ? { year: Number(said.role.year), state: said.role.state } : null;
      known[bref] = { needs: asList(said.needs).filter((id) => NEED_IDS.includes(id)), role };
    }
  }
  const people = {};
  if (isCard(raw?.people)) for (const [bref, name] of Object.entries(raw.people)) if (typeof name === "string" && name) people[bref] = name;
  return { watch, bonds, chats, known, people };
}

export const withRecruiting = (career, state) => ({ ...career, management: { ...(isCard(career.management) ? career.management : {}), recruiting: state } });

/** Every man you could follow: on a club other than yours, or in the free-agent pool. bref -> {card, teamId (null in the pool)}. */
export function otherMen(season) {
  const found = new Map();
  for (const [teamId, team] of Object.entries(season?.teams ?? {})) {
    if (teamId === season.userTeamId) continue;
    for (const card of asList(team?.players)) if (isCard(card) && card.bref && !found.has(card.bref)) found.set(card.bref, { card, teamId });
  }
  for (const card of asList(season?.freeAgents)) if (isCard(card) && card.bref && !found.has(card.bref)) found.set(card.bref, { card, teamId: null });
  return found;
}

export function follow(career, bref) {
  const state = recruitingState(career);
  if (!state) throw new Error("this career has no contracts rule: there is no market to watch");
  if (state.watch.some((entry) => entry.bref === bref)) return career;
  const man = otherMen(career.season).get(bref);
  if (!man) throw new Error("he is not a man you can follow: he is on your own club, or not in the league");
  if (state.watch.length >= RECRUIT.maxWatch) throw new Error(`your watch-list is full (${RECRUIT.maxWatch}): stop following someone first`);
  const entry = { bref, name: man.card.name || bref, sinceYear: career.season.year, sinceDay: Number(career.season.dayIndex) || 0 };
  return withRecruiting(career, { ...state, watch: [...state.watch, entry] });
}

export function unfollow(career, bref) {
  const state = recruitingState(career);
  if (!state || !state.watch.some((entry) => entry.bref === bref)) return career;
  // He stays a contact: the bond, what he told you and his name are all kept; only the watching stops.
  const entry = state.watch.find((one) => one.bref === bref);
  return withRecruiting(career, { ...state, watch: state.watch.filter((one) => one.bref !== bref), people: { ...state.people, [bref]: entry.name } });
}

/** Is this scheduled game the user's club against `teamId`? */
export const isUserVs = (game, userId, teamId) => Boolean(game) && ((game.homeId === userId && game.awayId === teamId) || (game.awayId === userId && game.homeId === teamId));

/** The played nights of the user's games against `teamId`, as night indexes. */
export const playedAgainst = (season, teamId) =>
  asList(season.schedule).flatMap((night, index) => (asList(night).some((game) => game.played && isUserVs(game, season.userTeamId, teamId)) ? [index] : []));

/** The clubs he has actually played for this season (the stat rows are per club): the rows with games in them. */
export const clubsPlayedFor = (season, bref) =>
  Object.values(season.playerSeason ?? {}).filter((row) => isCard(row) && row.bref === bref && Number(row.stats?.gp) > 0).map((row) => row.teamId);

/**
 * Did this man really face your club this season, since you started following him? His club played yours on a night after you began following him,
 * and he has games for that club. (A man traded mid-season can be credited for a game played before he arrived: his stat rows are per club, not per game.)
 */
function facedYou(season, entry) {
  const from = entry.sinceYear === season.year ? Number(entry.sinceDay) || 0 : 0;
  return clubsPlayedFor(season, entry.bref).some((teamId) => teamId !== season.userTeamId && playedAgainst(season, teamId).some((night) => night >= from));
}

/**
 * Write down the meetings that happened. Safe any number of times: one meeting per man per season, so calling it again, or reloading, adds nothing.
 * Returns the same career when nothing new happened. Call it before the season's stat rows reset (the offseason start does) and when the panel opens.
 */
export function settleRecruiting(career) {
  const state = recruitingState(career);
  if (!state || !isCard(career.season)) return career;
  const year = career.season.year;
  const bonds = { ...state.bonds };
  const people = { ...state.people };
  let changed = false;
  for (const entry of state.watch) {
    if (countedMeetings(bonds[entry.bref]).some((event) => event.year === year && event.source === "faced")) continue;
    if (!facedYou(career.season, entry)) continue;
    bonds[entry.bref] = [...asList(bonds[entry.bref]), { year, source: "faced" }];
    people[entry.bref] = entry.name;
    changed = true;
  }
  return changed ? withRecruiting(career, { ...state, bonds, people }) : career;
}

/**
 * Write down ONE meeting with a man who is not (yet) on the watch-list, e.g. a prospect interviewed or worked out before the draft. Safe any number of times: one meeting
 * per man, per source, per season, so pressing twice or reloading adds nothing. A career with no contracts rule has no bonds: returns the same career.
 */
export function recordMeeting(career, { bref, name, source }) {
  const state = recruitingState(career);
  if (!state || !isCard(career.season) || typeof bref !== "string" || !bref || !Object.hasOwn(RECRUIT.sourceWeight, source)) return career;
  const year = career.season.year;
  if (countedMeetings(state.bonds[bref]).some((event) => event.year === year && event.source === source)) return career;
  return withRecruiting(career, {
    ...state,
    bonds: { ...state.bonds, [bref]: [...asList(state.bonds[bref]), { year, source }] },
    people: { ...state.people, [bref]: String(name || bref) },
  });
}

/** What the panel shows about the men you follow, plus who you could add. Reads only. */
export function recruitingBoard(career) {
  const state = recruitingState(career);
  if (!state) return null;
  const season = career.season;
  const world = otherMen(season);
  const mine = new Set(asList(season.teams?.[season.userTeamId]?.players).map((card) => card?.bref));
  const entries = state.watch.map((entry) => {
    const found = world.get(entry.bref);
    const meetings = countedMeetings(state.bonds[entry.bref]);
    const level = levelOf(meetings);
    const base = { bref: entry.bref, name: entry.name, level, levelId: LEVEL_IDS[level], metYears: [...new Set(meetings.filter((event) => event.source === "faced").map((event) => event.year))] };
    if (!found) return { ...base, status: mine.has(entry.bref) ? "yours" : "gone" };
    const { card, teamId } = found;
    const focus = playerNeeds(card, { overall: overall(card) }).focus;
    const rows = Object.values(season.playerSeason ?? {}).filter((row) => isCard(row) && row.bref === entry.bref);
    const total = (key) => rows.reduce((sum, row) => sum + (Number(row.stats?.[key]) || 0), 0);
    const gp = total("gp");
    return {
      ...base,
      status: teamId ? "team" : "free",
      teamId, teamName: teamId ? season.teams[teamId]?.name || teamId : null,
      pos: card.pos ?? null, overall: overall(card), age: resolvedAge(card),
      yearsLeft: Number.isFinite(Number(card.contract?.yearsRemaining)) ? Number(card.contract.yearsRemaining) : null,
      form: gp > 0 ? { gp, min: total("min") / gp, pts: total("pts") / gp, reb: total("reb") / gp, ast: total("ast") / gp } : null,
      needs: knownNeedsFor(focus, level, state.known[entry.bref]?.needs), needsHidden: Math.max(0, focus.length - knownNeedsFor(focus, level, state.known[entry.bref]?.needs).length),
      metThisYear: meetings.some((event) => event.source === "faced" && event.year === season.year),
      gamesLeft: teamId ? asList(season.schedule).filter((night) => asList(night).some((game) => !game.played && isUserVs(game, season.userTeamId, teamId))).length : 0,
    };
  });
  const followed = new Set(state.watch.map((entry) => entry.bref));
  const options = [...world.entries()]
    .filter(([bref]) => !followed.has(bref))
    .map(([bref, { card, teamId }]) => ({ bref, name: card.name || bref, pos: card.pos ?? null, overall: overall(card), teamId, teamName: teamId ? season.teams[teamId]?.name || teamId : null }))
    .sort((a, b) => b.overall - a.overall);
  return { year: season.year, max: RECRUIT.maxWatch, full: state.watch.length >= RECRUIT.maxWatch, entries, options };
}

/** For the free-agent window: what you already know about a man you follow (null when you do not follow him). */
export function recruitInfo(career, card) {
  const state = recruitingState(career);
  if (!state || !state.watch.some((entry) => entry.bref === card?.bref)) return null;
  const level = levelOf(state.bonds[card.bref]);
  return { level, levelId: LEVEL_IDS[level], needs: knownNeedsFor(playerNeeds(card, { overall: overall(card) }).focus, level, state.known[card.bref]?.needs) };
}
