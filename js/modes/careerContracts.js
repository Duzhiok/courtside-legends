/**
 * GM4-S1 (B278): the contract side of a managed career -- what the panel shows, and the offseason that settles every deal that is running out.
 *
 * Only a career created with `?exp=contracts` on plays by this (its season carries the rule's name); for any other save every function here
 * answers "nothing to do". Saved state is `management.contracts = {year, notes}`: what happened to each expiring man at the LAST offseason, so the
 * panel can say who stayed at what price and who walked and why. Who is expiring and what he will answer is never stored: it is read off the real
 * season (contracts.js, the locker-room promises, the record) every time.
 *
 * Both the panel (during the season) and the offseason ask the same question of the same code, so what you were told is what happens.
 */
import { CONTRACT_TUNING, contractStance, renewedContract } from "../career/contracts.js";
import { CONTRACT_RULE, isExpiring, stampContracts } from "../engine/contractTerms.js";
import { recordWith, teamGames } from "../career/lockerRoom.js";
import { teamReputation } from "../career/teamReputation.js";
import { overall } from "../data/players.js";
import { winPcts } from "../career/freeAgency.js";
import { resolvedAge } from "../data/playerAge.js";
import { computeRenewalSalary, priorSalary } from "../engine/develop.js";
import { playerNeeds } from "../engine/playerNeeds.js";
import { SEASON_MIN_ROSTER, playerSalary, teamPayroll } from "../engine/seasonMarket.js";
import { salaryLimits } from "../engine/salaryRules.js";
import { payrollWalks } from "./cpuPayroll.js";
import { lockerBoard, lockerRoomState } from "./careerLockerRoom.js";

// B321: a corrupt roster (non-array players, null/junk entries) reads as the
// real men on it, never a filter/map throw or a phantom roster spot.
const asList = (value) => (Array.isArray(value) ? value : []);
const isCard = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const clubRoster = (season, teamId) => asList(season?.teams?.[teamId]?.players).filter(isCard);
const rosterOf = (career) => clubRoster(career?.season, career?.season?.userTeamId);

/** Is this career playing by the contract rules? Only one created with the experiment on is. */
export const contractsOn = (career) => career?.season?.contractRule === CONTRACT_RULE;

/** At creation: switch the rule on for the league this career starts with (in place: the season is the app's own object too). */
export const enableContracts = (season, careerId) => stampContracts(season, careerId, playerSalary);

/** Every promise as the locker-room board reads it: settled ones, and open ones (a due-but-unwritten promise already shows its outcome). */
const promisesOf = (career, roster) => {
  // lockerBoard reads the roster itself, raw: hand it the cleaned roster so a
  // corrupt players shape cannot throw there before answers() even runs.
  const season = career.season;
  const team = season?.teams?.[season?.userTeamId];
  const view = isCard(team)
    ? { ...career, season: { ...season, teams: { ...season.teams, [season.userTeamId]: { ...team, players: roster } } } }
    : career;
  const board = lockerBoard(view);
  return [...asList(board.settled), ...asList(board.open)];
};

/**
 * Every man on ONE club whose deal ends this season, best first, each with the answer he would give now. The rule reads "the club it is asked about"
 * off `season.userTeamId` (its record, its minutes lines), so for a CPU club the season is viewed as if that club were the user's; no promises were made
 * to its men, which is the same worst case contracts-leavers-by-era.mjs measures.
 */
function clubAnswers(season, teamId, promises = [], recordOf = null, clubWord = false) {
  const view = teamId === season.userTeamId ? season : { ...season, userTeamId: teamId };
  const roster = clubRoster(season, teamId);
  return roster
    .filter((player) => isExpiring(player, season.year))
    .map((player) => ({ player, stance: contractStance({ season: view, player, roster, promises, recordOf, clubWord }) }))
    .sort((a, b) => overall(b.player) - overall(a.player) || String(a.player.bref).localeCompare(String(b.player.bref)));
}

/**
 * The user's own men: they answer with the locker-room promises as the board shows them, and with their whole history with you (kept, broken, made up for
 * since: the same recordWith the talk and the free market read, over the same promises, so the panel and the offseason agree).
 */
const answers = (career) => {
  const promises = promisesOf(career, rosterOf(career));
  const { forgiven, kept, broken } = lockerRoomState(career);
  // GM8: has the club EARNED "keeps its word"? Only its name to men with no history of their own (contracts.js reputedDiscount); the CPU clubs have no book.
  const clubWord = teamReputation({ word: { kept, broken, forgiven } }).some((rep) => rep.id === "keepsWord");
  return clubAnswers(career.season, career.season.userTeamId, promises, (bref) => recordWith({ promises, forgiven }, bref), clubWord);
};

/**
 * The user's expiring men as the panel shows them AND as the rollover settles them (one function, so the two cannot disagree): their own answers, the
 * roster minimum, and then B459 slice 4: a re-signing may go over the SOFT cap but not past the HARD cap, so when the club's payroll would pass it the
 * same value-for-money rule the CPU uses lets the worst-value ones go. The five best men and a roster of 13 are never touched (so the cap is not absolute:
 * a club that is over it on its core alone stays over; it is the marginal men that the rule removes).
 */
function userEntries(career) {
  const entries = answers(career);
  holdMinimum(entries, rosterOf(career).length);
  const { season } = career;
  letPayrollWalk(season, season.userTeamId, entries, { line: salaryLimits(season).apron, priced: true });
  return entries;
}

/**
 * The roster may not fall under the minimum: if so many would walk that it does, the lowest-rated of them stay, grudgingly, at a price. The best men's
 * answers are never softened by this. Mutates the entries it is given.
 */
function holdMinimum(entries, rosterSize) {
  const leaving = entries.filter((entry) => !entry.stance.stays).sort((a, b) => overall(a.player) - overall(b.player));
  const short = SEASON_MIN_ROSTER - (rosterSize - leaving.length);
  for (const entry of leaving.slice(0, Math.max(0, short))) {
    entry.stance = { ...entry.stance, stays: true, markup: CONTRACT_TUNING.reluctantMarkup, tags: ["reluctant"] };
  }
}

/**
 * B459 slice 2: a CPU club's stayers are re-signed at market price, so a club already near its payroll line must let some of them go. Flips the
 * stance of the ones `payrollWalks` picks (a CPU stance only says whether he stays; his price is the market's either way). Mutates `entries`.
 *
 * B459 slice 4 (the renewal exception): the user's club is held to the HARD cap, and a man of the user's re-signs at the price his character asks
 * (`priced`), so the projection uses that price. `line` and `priced` default to the CPU's, so a CPU club behaves exactly as before.
 */
export function letPayrollWalk(season, teamId, entries, { line = salaryLimits(season).cpuLine, priced = false } = {}) {
  // B321: a club whose roster cannot be read has no payroll to hold to a line (and nobody to let go): leave its entries as they are.
  if (!Array.isArray(season?.teams?.[teamId]?.players)) return;
  const stats = (player) => season.playerSeason?.[`${teamId}:${player.id}`]?.stats ?? null;
  const stayers = entries
    .filter(({ stance }) => stance.stays)
    .map(({ player, stance }) => ({
      bref: player.bref,
      overall: overall(player),
      salary: playerSalary(player),
      ask: Math.round(computeRenewalSalary(player, { beforeOvr: overall(player), beforeSalary: priorSalary(player), stats: stats(player) }).salary * (priced && Number.isFinite(stance.markup) ? stance.markup : 1)),
    }));
  // The men who stay on the club: a man already leaving by his own character is not on it next season, so he neither counts toward the club's
  // minimum nor can be one of its five best.
  const leaving = new Set(entries.filter(({ stance }) => !stance.stays).map(({ player }) => player.bref));
  const roster = clubRoster(season, teamId)
    .filter((player) => !leaving.has(player.bref))
    .map((player) => ({ bref: player.bref, overall: overall(player), salary: playerSalary(player) }));
  const { walks } = payrollWalks({ payroll: teamPayroll(season.teams[teamId]), roster, stayers, line });
  for (const entry of entries) {
    if (walks.includes(entry.player.bref)) entry.stance = { ...entry.stance, stays: false, tags: [...(entry.stance.tags || []), "payroll"] };
  }
}

/**
 * Everything the panel shows, or null when this career does not play by the rule. Reads only. `ask` is an estimate on this season's numbers (the
 * real price is set when the season is over and he has aged a year); it is what the club's own renewal rule says today, moved by his character.
 */
export function contractBoard(career) {
  if (!contractsOn(career)) return null;
  const season = career.season;
  const entries = userEntries(career);
  const games = teamGames(season);
  return {
    year: season.year,
    hardCap: salaryLimits(season).apron,
    games,
    ready: games >= CONTRACT_TUNING.minTeamGames,
    needGames: CONTRACT_TUNING.minTeamGames,
    expiring: entries.map(({ player, stance }) => {
      const stats = season.playerSeason?.[`${season.userTeamId}:${player.id}`]?.stats ?? null;
      const estimate = computeRenewalSalary(player, { beforeOvr: overall(player), beforeSalary: priorSalary(player), stats }).salary;
      const salary = playerSalary(player);
      const ask = Math.round(estimate * stance.markup);
      return {
        bref: player.bref, id: player.id, name: player.name || player.bref, overall: overall(player), age: resolvedAge(player),
        // B321: a corrupt market estimate (e.g. a string salaryMult) made ask
        // NaN; fall back to the salary already on his card, never invent one.
        salary, ask: Number.isFinite(ask) && ask >= 0 ? ask : salary, years: stance.years, stance,
        focus: playerNeeds(player, { overall: overall(player) }).focus,
      };
    }),
    last: career.management?.contracts ?? null,
  };
}

/**
 * Begin the offseason's settling: decide every expiring man's answer from the real season NOW (before anything ages or resets), and return what
 * the development step needs: `settle(card, ctx)` (a new contract, or null when he walks), plus `leavers` and `notes` it fills as it goes.
 * The user's men answer by their locker room; since B400 every CPU club's men answer by the same rule (a title-minded man on a losing club, or a young
 * man who is not playing, walks) and the ones who walk are the free-agent market. A CPU club's stayers re-sign at the market price, as they always did.
 */
export function startRollover(career) {
  // B321: no rule (or no career) is "nothing to do", like contractBoard's
  // null: nobody answers, nobody is noted, and settle renews a man at his own
  // price the way a CPU club's does. A card that is not a card, or a signing
  // with no readable year, gets no deal rather than a fabricated one.
  const renew = (card, { year, seed } = {}) =>
    isCard(card) && year != null && Number.isFinite(Number(year))
      ? renewedContract(card, { year, seed, stance: null })
      : null;
  if (!contractsOn(career)) return { leavers: [], notes: [], settle: renew };
  const season = career.season;
  const userTeamId = season.userTeamId;
  // Best man first within a club, so on a duplicate bref the best man's answer stands (a weaker namesake does not overrule him).
  const decided = new Map();
  for (const teamId of Object.keys(isCard(season.teams) ? season.teams : {})) {
    let entries;
    if (teamId === userTeamId) entries = userEntries(career);
    else {
      entries = clubAnswers(season, teamId);
      holdMinimum(entries, clubRoster(season, teamId).length);
      letPayrollWalk(season, teamId, entries);
    }
    for (const { player, stance } of entries) {
      const key = `${teamId}|${player.bref}`;
      if (!decided.has(key)) decided.set(key, stance);
    }
  }
  const rollover = {
    leavers: [],
    notes: [],
    /** bref -> the club he walked out of (the CPU clubs do not bid for the man who just turned them down). */
    from: {},
    /** Each club's win share THIS season, read now: the standings reset with the new season, and the free agents choose on it. */
    records: winPcts(season.standings),
    settle(card, { teamId, year, seed } = {}) {
      if (!isCard(card) || year == null || !Number.isFinite(Number(year))) return null;
      const stance = decided.get(`${teamId}|${card.bref}`) ?? null;
      // A CPU club's man re-signs at his market price (his stance only says whether he stays); the user's man at the price his character asks.
      const priced = teamId === userTeamId || !stance?.stays ? stance : null;
      const contract = renewedContract(card, { year, seed, stance: priced });
      if (stance && teamId === userTeamId) {
        rollover.notes.push({
          bref: card.bref, name: card.name || card.bref, outcome: contract ? "resigned" : "left",
          salary: contract ? contract.salary : Math.max(0, Math.round(Number(card.salary) || 0)), years: contract ? contract.years : 0,
          tags: stance.tags, reasons: stance.reasons,
        });
      }
      if (!contract) rollover.from[card.bref] = teamId;
      return contract;
    },
  };
  return rollover;
}

/** A man who walked is a free agent: his deal is gone and the price he would have asked is his price. */
function asFreeAgent(card) {
  const free = { ...card };
  delete free.contract;
  return free;
}

/**
 * After the development step (and the free-agent pool's rebuild, which would otherwise erase them): put the men who walked into the pool and keep the
 * record of what happened. Mutates `working`, which is a clone the caller owns.
 */
export function finishRollover(working, rollover, year) {
  // B321: corrupt working/rollover shapes settle nothing rather than throw;
  // repeat leavers land in the pool once, junk entries never land at all.
  if (!isCard(working) || !isCard(working.season)) return working;
  const seen = new Set();
  const leavers = asList(rollover?.leavers).filter(isCard).filter((card) => {
    if (seen.has(card.bref)) return false;
    seen.add(card.bref);
    return true;
  });
  const pool = asList(working.season.freeAgents).filter(isCard).filter((card) => !seen.has(card.bref));
  working.season.freeAgents = [...leavers.map(asFreeAgent), ...pool];
  const management = isCard(working.management) ? working.management : {};
  working.management = { ...management, contracts: { year, notes: asList(rollover?.notes) } };
  return working;
}
