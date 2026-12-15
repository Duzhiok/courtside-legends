/**
 * Hosted league (B47, ADR-008 §4): offline games settled when the player comes back. PURE and not wired to any
 * screen yet. The game itself is injected (`playGame`), so this file owns only the rules:
 *   - one calendar day = up to DAILY_GAMES games, settled the next time the player is back (never "today");
 *   - gold and XP taper by game index in the day (ADR-008 table); gold is priced at PRICE_SHARE of ranked;
 *   - a HARD weekly cap: after WEEKLY_PAID_GAMES paid games the week pays nothing (records are still kept);
 *   - the seed of every game is hash(account, day, index): reloading or settling late cannot reroll a result;
 *   - XP goes through trainingCamp.bankXp, so the tier budget is the only ceiling (no second growth route);
 *   - never ranked, never online bonuses, never trades/buys/pulls (it only touches gold, one card's XP bank, a log,
 *     and — B183 slice 5 — the squad's last-five highlight rows in its own state, information only).
 * Numbers are starting values from docs/implementation/b47-hosted-league-economy.md; change them here only.
 */
import { saveAccount } from "./account.js";
import { bankXp } from "./trainingCamp.js";
import { loadAt, settleLoad } from "../engine/workload.js";
import { sharesOf } from "../engine/tally.js";
import { cleanHighlights, recordTeamHighlights } from "../engine/highlights.js";

export const DAILY_GAMES = 20;
export const WEEKLY_PAID_GAMES = 25;
export const MAX_CATCH_UP_DAYS = 7;
export const PRICE_SHARE = 0.5; // of ranked's win 40 / loss 12 (js/data/account.js)
export const RANKED_PAY = { win: 40, loss: 12 };
export const HOSTED_XP_PER_GAME = 8;
/** ADR-008 §4 taper by 1-based game number in the day. */
export const TAPER = [
  { upTo: 5, gold: 1, xp: 1 },
  { upTo: 10, gold: 0.5, xp: 0.5 },
  { upTo: 20, gold: 0, xp: 0.25 },
];
const LOG_KEEP = 20;
/**
 * League days between two of the squad's games, on average (a gap of 1.5 alternates a back-to-back with a day off, the shape of a real schedule).
 * Measured (scripts/measure/hosted-usage-s0.mjs, 560 games a cell, gaps 2 / 1.5 / 1.25 / 1): at 2 the legs never matter (the engine/workload.js baseline is a
 * starter's ~34-42 minutes every other day); even at 1, every game a back-to-back, the busiest man gives up only 0.4-0.7 minutes and win% moves inside the noise.
 * So cross-game legs are a small nudge in this mode, not a lever: the injury path is what bit in My Team, and that is a separate audit.
 */
export const HOSTED_GAME_GAP = 1.5;
/** The league day of game `index` (1-based) of calendar day `day`: one unbroken count, so days spent away decay the legs exactly as rest days do. */
export const hostedGameDay = (day, index, gap = HOSTED_GAME_GAP) => Math.floor((day * DAILY_GAMES + index - 1) * gap);
const LOAD_KEEP = 0.5; // a load this small is rest: dropped from the save
/** Hand the thread back every this many games when settling asynchronously (~31 ms a game => ~150 ms chunks). */
export const YIELD_EVERY_GAMES = 5;

export const taperFor = (n) => TAPER.find((t) => n <= t.upTo) || { gold: 0, xp: 0 };

/** Local calendar day number and Monday-based week number (clock = the device's, like the Training Center). */
export const dayOf = (ms) => Math.floor((ms - new Date(ms).getTimezoneOffset() * 60000) / 86400000);
export const weekOf = (day) => Math.floor((day + 3) / 7); // 1970-01-01 was a Thursday

/** FNV-1a: a stable 32-bit seed from text. */
export function hostedSeed(accountId, day, index) {
  let h = 2166136261;
  for (const ch of `${accountId}|${day}|${index}`) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * The squad's last-five game highlights (B183 slice 5), keyed by card id: `{ [cardId]: rows }` in the
 * league's own account state, like `workload` — the squad is built from collection cards, and rows are
 * NEVER written onto a collection card or a base-library object. Information only: nothing here feeds
 * form, market, growth or the economy. Old accounts without the field read as empty; corrupt/foreign
 * rows are dropped by cleanHighlights, never thrown on, and a card left with no clean rows loses its key.
 */
const cleanHostedHighlights = (value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out = {};
  for (const [id, rows] of Object.entries(value)) {
    const clean = cleanHighlights(rows);
    if (clean.length) out[id] = clean;
  }
  return out;
};

export function hostedState(account) {
  const h = account?.hosted || {};
  return { plan: h.plan || null, settledDay: Number.isFinite(h.settledDay) ? h.settledDay : null, paidWeek: h.paidWeek || { week: -1, paid: 0 }, log: Array.isArray(h.log) ? h.log : [], workload: h.workload && typeof h.workload === "object" ? h.workload : {}, highlights: cleanHostedHighlights(h.highlights) };
}

/** Start (or change) the plan. Games begin counting the next day; changing the plan never re-settles old days. */
export function setHostedPlan(account, { playerId = null, attr = null } = {}, { now = Date.now(), save = saveAccount } = {}) {
  const state = hostedState(account);
  account.hosted = { ...state, plan: { playerId, attr }, settledDay: state.settledDay ?? dayOf(now) };
  save(account);
  return account.hosted.plan;
}

/**
 * Turn hosted league off. Forgets the settled day on purpose: turning it back on starts from that day, so the days it was
 * off are never played retroactively (setHostedPlan seeds `settledDay` from `now` when it is null).
 * The log, workload and highlights are kept, exactly as they are when the plan changes (setHostedPlan):
 * they are the squad's history, not the plan's, and turning the league back on appends to them — the
 * day:index gameIds only move forward, so kept rows can never collide with new ones.
 */
export function clearHostedPlan(account, { save = saveAccount } = {}) {
  account.hosted = { ...hostedState(account), plan: null, settledDay: null };
  save(account);
}

/** The game worth telling a story about: the biggest win, or - on a day with no win - the closest loss (highest margin). */
const keyGameOf = (res, index) => {
  const me = Number(res?.score?.me);
  const opponentScore = Number(res?.score?.opponent);
  if (!Number.isFinite(me) || !Number.isFinite(opponentScore)) return null;
  return { index, me, opponentScore, margin: me - opponentScore, opponent: String(res.opponent || "") };
};

/** Add one game's `[{ id, min, pts }]` into the day's `row.use` (`{ id: [minutes, points] }`). Games without usage (an older playGame) add nothing. */
const addUsage = (row, usage) => {
  if (!Array.isArray(usage)) return;
  const use = (row.use ||= {});
  for (const { id, min, pts } of usage) {
    const a = (use[id] ||= [0, 0]);
    a[0] += min;
    a[1] += pts;
  }
};
/** Add one game's `{ poss, tactics, doubles }` into the day's `row.sty` (`{ g, poss, dbl, tac: { id: possessions } }`). A game without it (an older playGame) adds nothing. */
const addStyle = (row, style) => {
  if (!style || !Number.isFinite(style.poss)) return;
  const sty = (row.sty ||= { g: 0, poss: 0, dbl: 0, tac: {} });
  sty.g += 1;
  sty.poss += style.poss;
  sty.dbl += style.doubles || 0;
  for (const [id, n] of Object.entries(style.tactics || {})) sty.tac[id] = (sty.tac[id] || 0) + n;
};
/** Every man who played adds his minutes to his league load on `gameDay` (the league's own state: never written onto the collection card). */
const settleUsage = (workload, gameDay, usage) => { for (const { id, min } of Array.isArray(usage) ? usage : []) workload[id] = settleLoad(workload[id], gameDay, min); };
/**
 * Record one settled game into the league's highlight rows (B183 slice 5), through the same pure recorder
 * slices 2–4 use — one classifier, one row shape. `result.box` is the home squad's lines
 * (`{ id, card, stats }`, stats null/absent = not in the box = a DNP row, as is min 0); the opponent is
 * never in it and never stored. The card is copied before recording, so nothing is written onto a
 * collection card or a base-library object — only the copy's rows are kept, under the card's id.
 * A playGame without `box` (an older one, a test fake) records nothing and settles exactly as before.
 * The gameId is `hosted:day:index` — the same (day, index) the seed is hashed from — so re-settling the
 * same days dedupes instead of duplicating, and 20 games a day means the last five are usually same-day.
 */
const recordHostedHighlights = (highlights, result, gameId) => {
  if (!Array.isArray(result?.box)) return;
  const entries = result.box.filter((b) => b?.id);
  const players = entries.map((b) => ({ ...b.card, id: b.id, highlights: highlights[b.id] }));
  const roster = entries.filter((b) => b.stats).map((b) => ({ id: b.id, stats: b.stats, qpts: b.qpts ?? null, sigMoments: b.sigMoments ?? null, goAhead: b.goAhead ?? null, makeStreak: b.makeStreak ?? null }));
  recordTeamHighlights(players, roster, { gameId, opp: result.opponent || null, won: !!result.won });
  for (const p of players) {
    if (p.highlights?.length) highlights[p.id] = p.highlights;
    else delete highlights[p.id];
  }
};
/** What is left of the loads at `gameDay`, small ones dropped. */
const prunedLoads = (workload, gameDay) => Object.fromEntries(Object.entries(workload).filter(([, w]) => loadAt(w, gameDay) >= LOAD_KEEP));
const roundUse = (row) => { for (const a of Object.values(row.use || {})) a[0] = Math.round(a[0] * 10) / 10; };

/** The days' usage as per-game figures, busiest first: `{ games, rows: [{ id, mpg, ppg }], deep }`; `deep` = men averaging 10+ minutes. Rows saved before usage existed give `games: 0`. */
export function usageSummary(days) {
  const total = {};
  let games = 0;
  for (const d of days || []) {
    if (!d.use) continue;
    games += d.games;
    for (const [id, [min, pts]] of Object.entries(d.use)) { const t = (total[id] ||= [0, 0]); t[0] += min; t[1] += pts; }
  }
  const rows = games ? Object.entries(total).map(([id, [min, pts]]) => ({ id, mpg: min / games, ppg: pts / games })).sort((a, b) => b.mpg - a.mpg) : [];
  return { games, rows, deep: rows.filter((r) => r.mpg >= 10).length };
}

/** How the squad played, per game, over the days that recorded it: `{ games, pace, doubles, tactics: [{ id, share }] }`, the most-used tactic first. `games: 0` for days saved before this was counted. */
export function styleSummary(days) {
  let games = 0, poss = 0, dbl = 0;
  const tac = {};
  for (const d of days || []) {
    if (!d.sty) continue;
    games += d.sty.g; poss += d.sty.poss; dbl += d.sty.dbl;
    for (const [id, n] of Object.entries(d.sty.tac)) tac[id] = (tac[id] || 0) + n;
  }
  return { games, pace: games ? poss / games : 0, doubles: games ? dbl / games : 0, tactics: sharesOf(tac) };
}

const addXpToCard = (account, plan, earned, pool) => {
  if (!plan?.playerId || !plan.attr || !(account.playerIds || []).includes(plan.playerId)) return 0;
  const { step, t } = bankXp(account, plan.playerId, plan.attr, earned, pool);
  const mods = account.cardMods || (account.cardMods = {});
  mods[plan.playerId] = { merges: 0, skills: [], ...mods[plan.playerId], training: { ...mods[plan.playerId]?.training, ...t } };
  return step.gained;
};

/**
 * Settle every finished day since the last settlement (at most MAX_CATCH_UP_DAYS), as a generator: it yields a progress
 * `{ done, total }` (games) every YIELD_EVERY_GAMES games and RETURNS the settlement. All the rules live here, once.
 * `settleHosted` runs it to the end (tests, scripts); `settleHostedAsync` hands the thread back between chunks (the UI),
 * because a 7-day catch-up is 140 sim games (~4 s) and must not freeze the page.
 * Nothing is written until the last day is done, so a page closed half way leaves the account untouched and the next
 * visit simply settles again.
 * `accountRef` is the account, or a function returning the CURRENT one. The games are played from the account as it was
 * when settling began, but the result is written onto whatever the account is at the END: settling can span many frames,
 * and the player may have started a training session (spending gold) in between - writing the old object back would erase it.
 */
function* settleSteps(accountRef, { now = Date.now(), playGame, pool, save = saveAccount, gameGap = HOSTED_GAME_GAP } = {}) {
  const resolve = () => (typeof accountRef === "function" ? accountRef() : accountRef);
  const account = resolve();
  if (!account) return { days: [], gold: 0, xp: 0, gained: 0 };
  const state = hostedState(account);
  if (!state.plan || state.settledDay === null) return { days: [], gold: 0, xp: 0, gained: 0 };
  const today = dayOf(now);
  const first = Math.max(state.settledDay + 1, today - MAX_CATCH_UP_DAYS);
  const total = Math.max(0, today - first) * DAILY_GAMES;
  const days = [];
  let paidWeek = { ...state.paidWeek };
  let goldTotal = 0;
  let xpTotal = 0;
  let gained = 0;
  let done = 0;
  const workload = { ...state.workload };
  const highlights = { ...state.highlights }; // rows are replaced, never mutated in place (appendHighlight is pure)
  let lastGameDay = 0;
  for (let day = first; day < today; day += 1) {
    if (weekOf(day) !== paidWeek.week) paidWeek = { week: weekOf(day), paid: 0 };
    const row = { day, games: 0, wins: 0, paid: 0, gold: 0, xp: 0 };
    for (let index = 1; index <= DAILY_GAMES; index += 1) {
      const gameDay = hostedGameDay(day, index, gameGap);
      const result = playGame({ seed: hostedSeed(account.id, day, index), day, index, gameDay, workload });
      settleUsage(workload, gameDay, result.usage);
      recordHostedHighlights(highlights, result, `hosted:${day}:${index}`);
      lastGameDay = gameDay;
      const won = !!result.won;
      const key = keyGameOf(result, index);
      if (key && (!row.key || key.margin > row.key.margin)) row.key = key;
      addUsage(row, result.usage);
      addStyle(row, result.style);
      row.games += 1;
      row.wins += won ? 1 : 0;
      done += 1;
      if (done % YIELD_EVERY_GAMES === 0 && done < total) yield { done, total };
      const tier = taperFor(index);
      const pays = (tier.gold > 0 || tier.xp > 0) && paidWeek.paid < WEEKLY_PAID_GAMES;
      if (!pays) continue;
      paidWeek.paid += 1;
      row.paid += 1;
      row.gold += Math.round((won ? RANKED_PAY.win : RANKED_PAY.loss) * PRICE_SHARE * tier.gold);
      row.xp += Math.round(HOSTED_XP_PER_GAME * tier.xp);
    }
    roundUse(row);
    goldTotal += row.gold;
    xpTotal += row.xp;
    days.push(row);
  }
  if (days.length) {
    const live = resolve();
    if (!live || live.id !== account.id) return { days: [], gold: 0, xp: 0, gained: 0 }; // account gone or switched: pay nothing, settle again next time
    const liveState = hostedState(live);
    live.gold = (live.gold || 0) + goldTotal;
    gained = addXpToCard(live, state.plan, xpTotal, pool);
    live.hosted = { ...liveState, settledDay: today - 1, paidWeek, log: [...days].reverse().concat(liveState.log).slice(0, LOG_KEEP), workload: prunedLoads(workload, lastGameDay), highlights };
    save(live);
  }
  return { days, gold: goldTotal, xp: xpTotal, gained };
}

/** Synchronous settlement: runs to the end without ever handing the thread back. `playGame({ seed, day, index })` returns `{ won, score?, opponent? }`. */
export function settleHosted(account, options) {
  const steps = settleSteps(account, options);
  for (let step = steps.next(); ; step = steps.next()) if (step.done) return step.value;
}

/**
 * Settlement that stays responsive: after every chunk of games it reports progress and waits `yieldFrame()` (default: the
 * next task; the UI passes "after the next paint"). Same result as settleHosted for the same inputs.
 */
export async function settleHostedAsync(account, { onProgress, yieldFrame = () => new Promise((resolve) => setTimeout(resolve, 0)), ...options } = {}) {
  const steps = settleSteps(account, options);
  for (let step = steps.next(); ; step = steps.next()) {
    if (step.done) return step.value;
    onProgress?.(step.value);
    await yieldFrame();
  }
}
