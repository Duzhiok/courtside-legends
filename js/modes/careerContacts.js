/**
 * B400-R2: the manager's chats with men on other clubs, and the network of everyone he has a bond with.
 *
 * A chat OPPORTUNITY is never stored: it is read off the real schedule every time -- the latest night your club really played a club the man you follow has
 * games for, since you began following him. What IS stored (in management.recruiting, see careerRecruiting.js) is only the used nights and what each chat
 * said, so reloading, pressing twice or coming back later cannot make a second chat out of one night. Leaving a chat alone costs nothing: the chance simply
 * stays until your club plays his again (then the newer night replaces it) or the season ends.
 * A chat gives a bond point and/or something he tells you; it never touches a contract, a rating or a signing, and it is refused for a man who is on
 * your own club or out of the league.
 */
import { CHAT, CHAT_CHOICES, chatKey, resolveChat } from "../career/contactChat.js";
import { LEVEL_IDS, countedMeetings, knownNeedsFor, levelOf } from "../career/recruiting.js";
import { ROLE_GAP, minutesExpectation, rankBaseline, rankedRoster } from "../career/lockerRoom.js";
import { overall } from "../data/players.js";
import { playerNeeds } from "../engine/playerNeeds.js";
import { asList, clubsPlayedFor, isCard, otherMen, playedAgainst, recruitingState, withRecruiting } from "./careerRecruiting.js";

/** A man with fewer games than this for his club has no role to read yet (a few nights say nothing about minutes). */
const ROLE_MIN_GAMES = 10;
/** Over this share of what the men at his rank get is "more than his rank asks". The line below is ROLE_GAP.line. */
const MORE_LINE = 1.25;
const KEEP_SEASONS = 1;

/** The state of his real role: "short" / "fair" / "more", or null when the game cannot say (no baseline, hurt, too few games, outside the top eight). */
export function roleOf(season, teamId, card, baseline = rankBaseline(season)) {
  const team = season?.teams?.[teamId];
  if (!team || !card) return null;
  const rank = rankedRoster(team.players).findIndex((player) => player.bref === card.bref);
  if (rank < 0 || !minutesExpectation(rank) || Number(card.injuredGames) > 0) return null;
  const wanted = baseline[rank];
  const stats = season.playerSeason?.[`${teamId}:${card.id}`]?.stats;
  const games = Number(stats?.gp) || 0;
  if (!(wanted > 0) || games < ROLE_MIN_GAMES) return null;
  const ratio = (Number(stats?.min) || 0) / games / wanted;
  return ratio < ROLE_GAP.line ? "short" : ratio > MORE_LINE ? "more" : "fair";
}

const traitsOf = (card) => {
  const { dims } = playerNeeds(card, { overall: overall(card) });
  return { team: card.personality?.team, ego: card.personality?.ego, development: dims.development, loyalty: dims.loyalty, professionalism: dims.professionalism };
};

const chatPointsThisYear = (bonds, year) => countedMeetings(bonds).filter((event) => event.source === "chat" && event.year === year).length;

/** Every chat open right now: bref -> {key, night, year, teamId, teamName}. At most one per man, never for a night already used. */
export function chatOpportunities(career) {
  const state = recruitingState(career);
  const found = new Map();
  if (!state || !isCard(career.season)) return found;
  const season = career.season;
  const world = otherMen(season);
  const used = new Set(state.chats.map((chat) => chat.key));
  for (const entry of state.watch) {
    if (!world.has(entry.bref) || chatPointsThisYear(state.bonds[entry.bref], season.year) >= CHAT.gainPerSeason) continue;
    const from = entry.sinceYear === season.year ? Number(entry.sinceDay) || 0 : 0;
    const nights = clubsPlayedFor(season, entry.bref)
      .filter((teamId) => teamId !== season.userTeamId)
      .flatMap((teamId) => playedAgainst(season, teamId).filter((night) => night >= from).map((night) => ({ night, teamId })));
    if (!nights.length) continue;
    const latest = nights.reduce((best, one) => (one.night > best.night ? one : best));
    const key = chatKey(season.year, latest.night, entry.bref);
    if (used.has(key)) continue;
    found.set(entry.bref, { key, year: season.year, night: latest.night, teamId: latest.teamId, teamName: season.teams[latest.teamId]?.name || latest.teamId });
  }
  return found;
}

/** What he could still tell you: the first thing that stands out about him that you do not know yet, or null. */
function untold(card, level, known) {
  const focus = playerNeeds(card, { overall: overall(card) }).focus;
  const have = knownNeedsFor(focus, level, known?.needs);
  return focus.find((id) => !have.includes(id)) ?? null;
}

/** The four choices of one open chat, each enabled or not and why (a disabled one never costs the chance). */
function choicesFor(career, state, bref, card, teamId) {
  const level = levelOf(state.bonds[bref]);
  const known = state.known[bref];
  const role = teamId ? roleOf(career.season, teamId, card) : null;
  return CHAT_CHOICES.map((id) => {
    if (id === "future" && !untold(card, level, known)) return { id, enabled: false, why: "nothing-new" };
    if (id === "role" && !role) return { id, enabled: false, why: "no-data" };
    if (id === "role" && known?.role?.year === career.season.year) return { id, enabled: false, why: "asked" };
    return { id, enabled: true, why: null };
  });
}

/**
 * Take the open chat with `bref`, the way `choice` says. Throws (and changes nothing) when there is no chance open, the choice is not one of the four, the man
 * is not someone you may talk to (your own player, gone), or the choice has nothing real behind it. Returns the new career.
 */
export function chat(career, bref, choice) {
  const state = recruitingState(career);
  if (!state) throw new Error("this career has no contracts rule: there is nobody to talk to");
  if (!CHAT_CHOICES.includes(choice)) throw new Error(`unknown chat choice: ${choice}`);
  const opp = chatOpportunities(career).get(bref);
  if (!opp) throw new Error("there is no chat open with him: you need to have really played his club since you began following him");
  const { card, teamId } = otherMen(career.season).get(bref);
  const choices = choicesFor(career, state, bref, card, teamId);
  const picked = choices.find((one) => one.id === choice);
  if (!picked.enabled) throw new Error(`he has nothing real to say about that (${picked.why})`);
  const level = levelOf(state.bonds[bref]);
  const role = teamId ? roleOf(career.season, teamId, card) : null;
  const told = untold(card, level, state.known[bref]);
  const result = resolveChat({ choice, level, traits: traitsOf(card), short: role === "short", seed: `${career.careerId ?? ""}|${opp.key}`, told, role });
  const entry = state.watch.find((one) => one.bref === bref);
  const year = career.season.year;
  const record = { key: opp.key, year, night: opp.night, bref, club: opp.teamName, choice, open: result.open, gain: result.gain, needs: result.needs, role: result.role };
  const known = { ...state.known };
  if (result.needs.length || result.role) {
    known[bref] = {
      needs: [...new Set([...(known[bref]?.needs ?? []), ...result.needs])],
      role: result.role ? { year, state: result.role } : known[bref]?.role ?? null,
    };
  }
  return withRecruiting(career, {
    ...state,
    chats: [...state.chats.filter((one) => one.year >= year - KEEP_SEASONS), record],
    bonds: result.gain ? { ...state.bonds, [bref]: [...asList(state.bonds[bref]), { year, source: "chat", id: opp.key }] } : state.bonds,
    known,
    people: { ...state.people, [bref]: entry.name },
  });
}

/**
 * What the panel needs beyond recruitingBoard: per followed man the open chat (with its four choices), the last chat of this season, and what you know about
 * his role; and the contact network -- everyone you have a bond with or something told by, whether or not you follow him now. Reads only.
 */
export function contactsBoard(career) {
  const state = recruitingState(career);
  if (!state || !isCard(career.season)) return null;
  const season = career.season;
  const world = otherMen(season);
  const baseline = rankBaseline(season);
  const opportunities = chatOpportunities(career);
  const watched = new Set(state.watch.map((entry) => entry.bref));
  const mine = new Set(asList(season.teams?.[season.userTeamId]?.players).map((card) => card?.bref));

  const people = {};
  for (const entry of state.watch) {
    const found = world.get(entry.bref);
    const level = levelOf(state.bonds[entry.bref]);
    const opp = opportunities.get(entry.bref);
    const last = [...state.chats].filter((one) => one.bref === entry.bref && one.year === season.year).sort((a, b) => b.night - a.night)[0] ?? null;
    const live = found?.teamId && level >= 3 ? roleOf(season, found.teamId, found.card, baseline) : null;
    const said = state.known[entry.bref]?.role ?? null;
    people[entry.bref] = {
      chat: opp && found ? { ...opp, choices: choicesFor(career, state, entry.bref, found.card, found.teamId) } : null,
      last,
      role: live ? { state: live, live: true, year: season.year } : said ? { ...said, live: false } : null,
    };
  }

  const brefs = new Set([
    ...Object.keys(state.bonds).filter((bref) => countedMeetings(state.bonds[bref]).length > 0),
    ...Object.keys(state.known),
    ...Object.keys(state.people),
  ]);
  const contacts = [...brefs].filter((bref) => !watched.has(bref)).map((bref) => {
    const found = world.get(bref);
    const meetings = countedMeetings(state.bonds[bref]);
    const level = levelOf(state.bonds[bref]);
    const told = state.known[bref]?.needs ?? [];
    const focus = found ? playerNeeds(found.card, { overall: overall(found.card) }).focus : [];
    return {
      bref, name: state.people[bref] || found?.card?.name || bref, level, levelId: LEVEL_IDS[level],
      status: mine.has(bref) ? "yours" : found ? (found.teamId ? "team" : "free") : "gone",
      teamName: found?.teamId ? season.teams[found.teamId]?.name || found.teamId : null,
      lastYear: meetings.length ? Math.max(...meetings.map((event) => event.year)) : null,
      needs: knownNeedsFor(focus, level, told),
    };
  }).sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
  return { people, contacts };
}

