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
import { teamGames } from "../career/lockerRoom.js";
import { overall } from "../data/players.js";
import { resolvedAge } from "../data/playerAge.js";
import { computeRenewalSalary, priorSalary } from "../engine/develop.js";
import { playerNeeds } from "../engine/playerNeeds.js";
import { SEASON_MIN_ROSTER, playerSalary } from "../engine/seasonMarket.js";
import { lockerBoard } from "./careerLockerRoom.js";

const rosterOf = (career) => career?.season?.teams?.[career?.season?.userTeamId]?.players || [];

/** Is this career playing by the contract rules? Only one created with the experiment on is. */
export const contractsOn = (career) => career?.season?.contractRule === CONTRACT_RULE;

/** At creation: switch the rule on for the league this career starts with (in place: the season is the app's own object too). */
export const enableContracts = (season, careerId) => stampContracts(season, careerId, playerSalary);

/** Every promise as the locker-room board reads it: settled ones, and open ones (a due-but-unwritten promise already shows its outcome). */
const promisesOf = (career) => {
  const board = lockerBoard(career);
  return [...board.settled, ...board.open];
};

/** Every man on the user's club whose deal ends this season, best first, each with the answer he would give now. */
function answers(career) {
  const season = career.season;
  const roster = rosterOf(career);
  const promises = promisesOf(career);
  return roster
    .filter((player) => isExpiring(player, season.year))
    .map((player) => ({ player, stance: contractStance({ season, player, roster, promises }) }))
    .sort((a, b) => overall(b.player) - overall(a.player) || String(a.player.bref).localeCompare(String(b.player.bref)));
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
 * Everything the panel shows, or null when this career does not play by the rule. Reads only. `ask` is an estimate on this season's numbers (the
 * real price is set when the season is over and he has aged a year); it is what the club's own renewal rule says today, moved by his character.
 */
export function contractBoard(career) {
  if (!contractsOn(career)) return null;
  const season = career.season;
  const entries = answers(career);
  holdMinimum(entries, rosterOf(career).length);
  const games = teamGames(season);
  return {
    year: season.year,
    games,
    ready: games >= CONTRACT_TUNING.minTeamGames,
    needGames: CONTRACT_TUNING.minTeamGames,
    expiring: entries.map(({ player, stance }) => {
      const stats = season.playerSeason?.[`${season.userTeamId}:${player.id}`]?.stats ?? null;
      const estimate = computeRenewalSalary(player, { beforeOvr: overall(player), beforeSalary: priorSalary(player), stats }).salary;
      return {
        bref: player.bref, id: player.id, name: player.name || player.bref, overall: overall(player), age: resolvedAge(player),
        salary: playerSalary(player), ask: Math.round(estimate * stance.markup), years: stance.years, stance,
        focus: playerNeeds(player, { overall: overall(player) }).focus,
      };
    }),
    last: career.management?.contracts ?? null,
  };
}

/**
 * Begin the offseason's settling: decide every expiring man's answer from the real season NOW (before anything ages or resets), and return what
 * the development step needs: `settle(card, ctx)` (a new contract, or null when he walks), plus `leavers` and `notes` it fills as it goes.
 * The CPU clubs renew everyone into a real contract; the user's men answer.
 */
export function startRollover(career) {
  const userTeamId = career.season.userTeamId;
  const entries = answers(career);
  holdMinimum(entries, rosterOf(career).length);
  const decided = new Map(entries.map(({ player, stance }) => [player.bref, stance]));
  const rollover = {
    leavers: [],
    notes: [],
    settle(card, { teamId, year, seed }) {
      const stance = teamId === userTeamId ? decided.get(card.bref) ?? null : null;
      const contract = renewedContract(card, { year, seed, stance });
      if (stance) {
        rollover.notes.push({
          bref: card.bref, name: card.name || card.bref, outcome: contract ? "resigned" : "left",
          salary: contract ? contract.salary : Math.round(Number(card.salary) || 0), years: contract ? contract.years : 0,
          tags: stance.tags, reasons: stance.reasons,
        });
      }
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
  const walked = new Set(rollover.leavers.map((card) => card.bref));
  working.season.freeAgents = [...rollover.leavers.map(asFreeAgent), ...(working.season.freeAgents || []).filter((card) => !walked.has(card.bref))];
  working.management = { ...working.management, contracts: { year, notes: rollover.notes } };
  return working;
}
