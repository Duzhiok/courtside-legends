/**
 * GM2-S1 (B274): the locker room of a managed career -- the board of talks players ask for, the answers, and the settling of promises.
 *
 * Saved state is only `management.lockerRoom = {talks, promises, answers, kept, broken}`: when each man was last talked to (team games), the
 * promises made (open, then settled with their outcome), how each talk was answered (the manager's side of the conversation) and the running totals. What a player is asking for is never stored: it is read
 * off the season's real minutes every time (career/lockerRoom.js), so it cannot be farmed or fall out of step with the games.
 *
 * Only someone who can keep a promise can make it: minutes need the rotation (setRotation), a reinforcement needs the power to trade and
 * to sign (trade + signFreeAgent). Two kinds of talk so far: playing time, and "what is the plan" from a title-minded star on a losing team.
 * Settling is idempotent: a promise
 * leaves "open" once, and the morale it earns or costs is applied in that same step.
 */
import { requireCapability } from "../career/careerGuards.js";
import { teamReputation } from "../career/teamReputation.js";
import {
  concerns,
  gamesRemaining,
  LOCKER_RULE,
  moraleFor,
  newPromise,
  promiseBlock,
  promiseProgress,
  PLAN_TALK,
  promisedMinutes,
  recordWith,
  reinforceConcerns,
  explanationRefusal,
  takesExplanation,
  teamGames,
  watchList,
  mendTrust,
} from "../career/lockerRoom.js";
import { playerNeeds } from "../engine/playerNeeds.js";
import { payrollSummary } from "../engine/seasonMarket.js";
import { salaryLimits } from "../engine/salaryRules.js";
import { overall } from "../data/players.js";

const clampMorale = (value) => Math.max(0, Math.min(100, value));

/** Move one man's morale (a corrupt or missing value reads as 50), kept inside 0-100. The only thing a talk ever changes on a card. */
function moveMorale(card, delta) {
  const morale = Number.isFinite(Number(card.morale)) && card.morale !== null && card.morale !== "" ? Number(card.morale) : 50;
  card.morale = clampMorale(morale + delta);
}

function rosterOf(career) {
  // B322: a corrupt roster (non-array players, null/junk entries) reads as
  // the real men only; downstream maps/finds read bref raw.
  const players = career?.season?.teams?.[career?.season?.userTeamId]?.players;
  return (Array.isArray(players) ? players : []).filter((player) => player && typeof player === "object");
}

// B322: kept/broken are counts -- Infinity/negative/fraction/string values
// in a corrupt save read as zero (fractions floor), never pass through.
const cleanCount = (value) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

// A per-man map from a save: only real brefs, only whole non-negative counts / real {year, game, minutes} windows; junk is dropped, never passed on.
const plainMap = (value) => (value && typeof value === "object" && !Array.isArray(value) ? Object.entries(value) : []);
const countMap = (value) => Object.fromEntries(plainMap(value).filter(([, n]) => cleanCount(n) > 0).map(([bref, n]) => [bref, cleanCount(n)]));
const windowMap = (value) => Object.fromEntries(plainMap(value).filter(([, w]) => w && typeof w === "object"
  && Number.isFinite(w.year) && Number.isFinite(w.game) && w.game >= 0 && Number.isFinite(w.minutes) && w.minutes >= 0));

/** The saved locker-room state, normalised (a save without it reads as empty). */
export function lockerRoomState(career) {
  const raw = career?.management?.lockerRoom;
  // B322: null/junk promise entries are not promises; board and settle read
  // promise fields raw.
  const list = (value) => (Array.isArray(value) ? value : []).filter((entry) => entry && typeof entry === "object");
  return {
    talks: raw?.talks && typeof raw.talks === "object" && !Array.isArray(raw.talks) ? raw.talks : {},
    promises: list(raw?.promises),
    answers: list(raw?.answers),
    kept: cleanCount(raw?.kept),
    broken: cleanCount(raw?.broken),
    // B401 trust recovery (lockerRoom.js mendTrust): how many broken promises real minutes made up for, per man, and the start of his current window.
    forgiven: countMap(raw?.forgiven),
    mend: windowMap(raw?.mend),
  };
}

/** Everything the panel shows. Reads only; nothing is settled or saved here. */
export function lockerBoard(career) {
  const season = career?.season;
  const roster = rosterOf(career);
  const state = lockerRoomState(career);
  const byBref = new Map(roster.map((player) => [player.bref, player]));
  // One thing at a time per man: while he is short of minutes that is what he raises, the plan can wait.
  const minutes = concerns(season, roster, state);
  const plan = reinforceConcerns(season, roster, state).filter((concern) => !minutes.some((m) => m.bref === concern.bref));
  const asked = [...minutes, ...plan].map((concern) => {
    const player = byBref.get(concern.bref);
    return {
      ...concern,
      promisedMpg: concern.kind === "minutes" ? promisedMinutes(concern) : null,
      record: recordWith(state, concern.bref),
      // The same rule explainRole() applies, so the note by the button can never disagree with what the click does. null: he would take it (or no role to explain).
      explainRefusal: concern.kind === "minutes" ? explanationRefusal(player, recordWith(state, concern.bref)) : null,
      block: promiseBlock(season, state, concern),
      focus: playerNeeds(player, { overall: overall(player) }).focus,
    };
  });
  const promises = state.promises.map((promise) => {
    const player = byBref.get(promise.bref);
    const progress = promise.status === "open" && player ? promiseProgress(promise, season, roster) : null;
    // Due but not yet written down (it is written at the next talk or the offseason, whichever is first): show the outcome now.
    const due = progress && progress.status !== "open";
    return {
      ...promise,
      status: due ? progress.status : promise.status === "open" && !player ? "void" : promise.status,
      pending: Boolean(due || (promise.status === "open" && !player)),
      progress: due ? null : progress,
      here: Boolean(player),
    };
  });
  const pendingKept = promises.filter((promise) => promise.pending && promise.status === "fulfilled").length;
  const pendingBroken = promises.filter((promise) => promise.pending && promise.status === "broken").length;
  return {
    games: teamGames(season),
    remaining: gamesRemaining(season),
    asked,
    // The quiet stage before anyone asks: slipping, but not yet a talk. Nothing to answer; a manager who looks can act first.
    watching: watchList(season, roster, state),
    answers: state.answers.slice(-5).reverse(),
    open: promises.filter((promise) => promise.status === "open"),
    settled: promises.filter((promise) => promise.status !== "open").reverse(),
    record: { kept: state.kept + pendingKept, broken: state.broken + pendingBroken },
    // GM8: what the club has earned from what it really did (js/career/teamReputation.js); [] until there is enough behaviour to say anything.
    reputation: teamReputation({
      word: { kept: state.kept + pendingKept, broken: state.broken + pendingBroken, forgiven: state.forgiven },
      seasonHistory: career?.management?.seasonHistory,
    }),
    // The market refuses anything above a minimum deal once payroll reaches the soft cap (seasonMarket's own test: pay >= cap), which is
    // what a reinforcement promise would have to get around. Said on the card so nobody promises blind.
    // B322: payrollSummary reads team.players raw; hand it the cleaned roster.
    overCap: payrollSummary(
      season?.teams?.[season?.userTeamId] ? { ...season.teams[season.userTeamId], players: roster } : undefined,
      salaryLimits(season),
    ).space <= 0,
  };
}

function withLockerRoom(career, next) {
  return { ...career, management: { ...career.management, lockerRoom: next } };
}

function askedFor(career, bref) {
  const found = lockerBoard(career).asked.find((concern) => concern.bref === bref);
  if (!found) throw new Error("talk refused: he is not asking for anything right now");
  return found;
}

/** What answering this concern takes: whoever can keep the promise (minutes: the rotation; a reinforcement: trades and signings). */
export function requireToAnswer(career, concern) {
  if (concern?.kind === "reinforce") {
    requireCapability(career, "trade");
    requireCapability(career, "signFreeAgent");
  } else {
    requireCapability(career, "setRotation");
  }
}

/** The talks map after answering `concern`: his own cooldown, and (for the plan talk) the club's. */
function talked(career, state, concern) {
  const games = teamGames(career.season);
  return { ...state.talks, [concern.bref]: games, ...(concern.kind === "reinforce" ? { [PLAN_TALK]: games } : {}) };
}

/** The manager's side of the conversation, saved with the locker room (newest last, trimmed like the settled promises). */
function logged(career, state, player, kind, extra = {}) {
  const entry = { bref: player.bref, name: player.name || player.bref, kind, game: teamGames(career.season), year: career.season.year, ...extra };
  return [...state.answers, entry].slice(-LOCKER_RULE.keep);
}

/** Promise him what he asks (minutes, or a reinforcement). Returns a new career; throws on any refusal. */
export function makePromise(career, bref) {
  const state = lockerRoomState(career);
  const concern = askedFor(career, bref);
  requireToAnswer(career, concern);
  if (concern.block) throw new Error(`promise refused: ${concern.block}`);
  const player = rosterOf(career).find((entry) => entry.bref === bref);
  const promise = newPromise(career.season, player, concern);
  return withLockerRoom(career, {
    ...state,
    talks: talked(career, state, concern),
    promises: [...state.promises, promise].slice(-LOCKER_RULE.keep - LOCKER_RULE.maxOpen),
    answers: logged(career, state, player, "promise", { mpg: promise.check?.minMpg ?? null }),
  });
}

/** Turn him down: he will not raise it again for the cooldown. Returns a new career; throws on any refusal. */
export function declineTalk(career, bref) {
  const state = lockerRoomState(career);
  const concern = askedFor(career, bref);
  requireToAnswer(career, concern);
  const player = rosterOf(career).find((entry) => entry.bref === bref);
  return withLockerRoom(career, { ...state, talks: talked(career, state, concern), answers: logged(career, state, player, "decline") });
}

/**
 * Tell him honestly what his role is and why, and promise nothing (only the minutes talk: a plan talk has no role to explain). Whether he takes it is his
 * character and your word to him (takesExplanation), never a roll. Taken: he stops asking for a longer silence. Not taken: he is brushed off, a little
 * morale lost, and the old cooldown. Either way nothing about the games changes: the minutes are still what the rotation gives.
 */
export function explainRole(career, bref) {
  const state = lockerRoomState(career);
  const concern = askedFor(career, bref);
  if (concern.kind !== "minutes") throw new Error("explain refused: only a playing-time talk has a role to explain");
  requireToAnswer(career, concern);
  const working = structuredClone(career);
  const player = rosterOf(working).find((entry) => entry.bref === bref);
  const accepted = takesExplanation(player, recordWith(state, bref));
  const games = teamGames(working.season);
  const { silenceFactor, moraleRefused } = LOCKER_RULE.explain;
  if (!accepted) moveMorale(player, moraleRefused);
  // A stamp in the future is a longer silence: the cooldown counts team games since the stamp.
  const talks = { ...state.talks, [bref]: games + (accepted ? LOCKER_RULE.cooldownGames * (silenceFactor - 1) : 0) };
  return withLockerRoom(working, { ...state, talks, answers: logged(working, state, player, "explain", { accepted }) });
}

/**
 * Judge every open promise on the season's real minutes. Returns the same career when nothing is due, else a copy in which each due
 * promise is settled (kept / broken, or void when the man has left) and his morale moved. Safe to call at any time, any number of times.
 */
export function settleLockerRoom(career) {
  if (!career?.season || !career.management?.lockerRoom) return career;
  const state = lockerRoomState(career);
  const roster = rosterOf(career);
  const due = state.promises
    .filter((promise) => promise.status === "open")
    .map((promise) => {
      const player = roster.find((entry) => entry.bref === promise.bref);
      return { promise, status: player ? promiseProgress(promise, career.season, roster).status : "void" };
    })
    .filter((entry) => entry.status !== "open")
    // B322: a duplicated open promise id is one promise -- count and move
    // morale once (the settled map below already settles every copy).
    .filter((entry, index, all) =>
      all.findIndex((other) => (other.promise.id ?? other.promise) === (entry.promise.id ?? entry.promise)) === index);
  // Trust recovery rides the same hook: real minutes over a whole window make up for a broken promise (never a talk).
  const trust = mendTrust(career.season, roster, state);
  if (!due.length && !trust.changed) return career;
  const working = structuredClone(career);
  const settled = new Map(due.map((entry) => [entry.promise.id, entry.status]));
  let kept = state.kept;
  let broken = state.broken;
  for (const entry of due) {
    if (entry.status === "fulfilled") kept += 1;
    if (entry.status === "broken") broken += 1;
    const squad = working.season.teams?.[working.season.userTeamId]?.players;
    const card = (Array.isArray(squad) ? squad : []).find((player) => player?.bref === entry.promise.bref);
    if (card) moveMorale(card, moraleFor(entry.status));
  }
  const promises = state.promises.map((promise) => (settled.has(promise.id) ? { ...promise, status: settled.get(promise.id) } : promise));
  // Only the settled tail is trimmed; open promises and the totals are never lost.
  const open = promises.filter((promise) => promise.status === "open");
  const closed = promises.filter((promise) => promise.status !== "open").slice(-LOCKER_RULE.keep);
  return withLockerRoom(working, { ...state, promises: [...closed, ...open], kept, broken, forgiven: trust.forgiven, mend: trust.mend });
}
