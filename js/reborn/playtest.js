/**
 * Playtest bookkeeping (PRODUCT-REVIEW P0-2, GAMEPLAY-EXPLORATION-PLAN §6): for every question a game asks the player and every experiment a
 * game is played with, how often was it offered, taken or ignored. The answer to "is this feature any good" starts with "did anybody use it".
 *
 *   reborn.playtest = { version, counts: { "<key>": n } }       additive; an old save without it reads as empty
 *
 * Keys (the mode prefix keeps a person's clicks apart from the autopilot's: `h` a human was asked, `a` the hero's own answer):
 *   games                      games played
 *   exp.<name>.games           games played with that experiment on (the names of js/core/experiments.js)
 *   <h|a>.asks                 questions asked          <h|a>.ignored  asked and not answered (a dismissed dialog, a bubble that timed out)
 *   <h|a>.offered.<option>     times an option was on the table     <h|a>.taken.<option>  times it was chosen
 *
 * Pure: nothing here reads a clock, a global or the page, and no input is mutated. It never feeds back into the game (nothing in a rule reads it).
 */
export const PLAYTEST_VERSION = 1;

const bump = (counts, key, n = 1) => { counts[key] = (counts[key] || 0) + n; };

/** One game's tally while it is being driven. */
export const emptyTally = () => ({ counts: {} });

/**
 * A question was asked. `context` is the decision context (null for the classic clutch ask, whose one option is the shot itself), `asked` what
 * `attemptTakeover` returned (null: not answered), `auto` whether the hero answered for himself.
 */
export function noteAsk(tally, context, asked, auto = false) {
  const mode = auto ? "a" : "h";
  const options = Array.isArray(context?.options) && context.options.length ? context.options : ["clutch"];
  bump(tally.counts, `${mode}.asks`);
  for (const option of options) bump(tally.counts, `${mode}.offered.${option}`);
  if (!asked) { bump(tally.counts, `${mode}.ignored`); return; }
  if (asked.accepted !== false) bump(tally.counts, `${mode}.taken.${asked.choiceId || asked.kind || "clutch"}`);
}

/** The Star Surge question (its own gate, not a decision context): `answer` is "surge" or "hold". */
export function noteSurge(tally, answer, auto = false) {
  const mode = auto ? "a" : "h";
  bump(tally.counts, `${mode}.offered.surge`);
  if (answer === "surge") bump(tally.counts, `${mode}.taken.surge`);
}

/** The experiments a game was played with: `{ surge: true, askills: false, ... }` -> the names that are on. */
const switchedOn = (flags = {}) => Object.keys(flags).filter((k) => flags[k]);

/** Fold one finished game into the save's ledger: the next `reborn.playtest` (the input is untouched). */
export function foldPlaytest(previous, tally, flags = {}) {
  const counts = { ...(previous?.counts || {}) };
  bump(counts, "games");
  for (const name of switchedOn(flags)) bump(counts, `exp.${name}.games`);
  for (const [key, n] of Object.entries(tally?.counts || {})) bump(counts, key, n);
  return { version: PLAYTEST_VERSION, counts };
}

export const countsOf = (reborn) => (reborn?.playtest && typeof reborn.playtest.counts === "object" && reborn.playtest.counts) || {};

/**
 * What the ledger says about one option, both modes together: how often it was on the table, how often it was chosen, and the share.
 * `rate` is null when it was never offered (an unknown, not a zero).
 */
export function optionStats(counts, option) {
  const sum = (kind) => (counts[`h.${kind}.${option}`] || 0) + (counts[`a.${kind}.${option}`] || 0);
  const offered = sum("offered");
  const taken = sum("taken");
  return { option, offered, taken, rate: offered ? taken / offered : null };
}

/** Every option that was ever offered, most offered first (the lab page's table). */
export function optionTable(counts) {
  const options = new Set();
  for (const key of Object.keys(counts)) { const m = /^[ha]\.offered\.(.+)$/.exec(key); if (m) options.add(m[1]); }
  return [...options].map((o) => optionStats(counts, o)).sort((a, b) => b.offered - a.offered || a.option.localeCompare(b.option));
}

/** Games played with each experiment on: `{ name: n }`. */
export function experimentGames(counts) {
  const out = {};
  for (const [key, n] of Object.entries(counts)) { const m = /^exp\.(.+)\.games$/.exec(key); if (m) out[m[1]] = n; }
  return out;
}
