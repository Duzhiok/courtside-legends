// B160 C4a rules (pure; no sim): when a tryout is offered, what he is judged on, and what a passed one is worth. Kept apart from
// tryout.js (which plays the game and imports season.js) so season.js can read the boost without importing a module that imports it.
import { MIN_JUDGED_MINUTES } from "./trust.js";

/** Games in a row with under MIN_JUDGED_MINUTES (the coach's own "too little to judge") before a tryout is offered. */
export const STREAK_NEEDED = 3;
/** The trust a passed tryout is worth: about one step (DNP -> the garbage tier is 15 trust), once a week at most. */
export const TRYOUT_TRUST = 5;
/** And the next games he is dressed for are played one tier up (the minutes to show it are what a recovery needs; trust alone is not). */
export const TRYOUT_BOOST_GAMES = 2;
/** The coach starts him, so he plays real minutes (about a starter's share of a 48-minute game). */
export const TRYOUT_MINUTES = 28;
/** Goals he must meet to pass: this many of the three. */
export const GOALS_NEEDED = 2;

/** How many of his latest games, back to back, were too short to be judged (any season: a new year does not reset a cold bench). */
export function unplayedStreak(log) {
  let n = 0;
  for (let i = (log || []).length - 1; i >= 0 && (log[i].min ?? 0) < MIN_JUDGED_MINUTES; i--) n++;
  return n;
}

/**
 * How many separate cold-bench stretches he has been through: back-to-back runs of games too short to be judged that reached STREAK_NEEDED games (the length
 * the recovery card shows from). B221: the first one opens the card in full, a later one shows its summary (the same words, one tap away). Derived from the
 * season log, so nothing new is saved and an old save answers the same way.
 */
export function unplayedEpisodes(log) {
  let episodes = 0;
  let run = 0;
  for (const g of log || []) {
    if ((g.min ?? 0) < MIN_JUDGED_MINUTES) {
      run += 1;
      if (run === STREAK_NEEDED) episodes += 1;
    } else run = 0;
  }
  return episodes;
}

/** The coach arranged this week's tryout when he was asked (C5a): it needs no DNP streak. */
export const tryoutOffered = (reborn, year, week) => {
  const w = reborn?.player?.ask?.tryoutWeek;
  return !!w && w.year === year && w.week === week;
};

/**
 * What a passed tryout pays in trust: TRYOUT_TRUST to a hero who really is on a cold bench (the DNP streak it was made for), nothing to one
 * the coach arranged it for after an ask (C5a) while he plays: that tryout is a chance (the lift), not a weekly +5 anyone can ask for.
 * (Measured: with +5 for both, a diligent hero took 12 tryouts a season and about +30 trust from them, as much as the training.)
 */
export const tryoutTrust = (reborn) => (unplayedStreak(reborn?.player?.seasonLog) >= STREAK_NEEDED ? TRYOUT_TRUST : 0);

/** Why a tryout cannot be taken now (null when it can): there is nothing to recover from, or this week's is used. */
export function tryoutBlocker(reborn, { year, week }) {
  if (unplayedStreak(reborn?.player?.seasonLog) < STREAK_NEEDED && !tryoutOffered(reborn, year, week)) return "no-streak";
  const last = reborn?.player?.tryout;
  if (last && last.year === year && last.week === week) return "used";
  return null;
}

/** What kind of player he is, from his own ratings: bigs are judged on the glass and the rim, and a defender is not asked to score. */
export function tryoutType(card) {
  const n = (k) => Number(card?.[k]) || 0;
  if (card?.pos === "PF" || card?.pos === "C") return "big";
  const offense = Math.max(n("scoring"), (n("three") + n("mid") + n("paint")) / 3);
  const play = (n("pass") + n("handle")) / 2;
  const defense = (n("defense") + Math.max(n("perimDef"), n("interiorDef")) + Math.max(n("steal"), n("block"))) / 3;
  if (defense >= Math.max(offense, play) - 10) return "defender"; // defence is within 10 of his best other side
  if (play >= offense + 2) return "playmaker";
  return "scorer";
}

const g = (id, zh, en, test) => ({ id, zh, en, test });
export const TRYOUT_GOALS = {
  scorer: [
    g("pts", "得分 8 分以上", "8+ points", (l) => l.pts >= 8),
    g("eff", "投篮 3 中以上且命中率 40% 以上", "3+ made shots at 40% or better", (l) => l.fgm >= 3 && l.fga > 0 && l.fgm / l.fga >= 0.4),
    g("gs", "综合表现 6 分以上", "an overall line of 6+", (l) => l.gs >= 6),
  ],
  playmaker: [
    g("ast", "助攻 3 次以上", "3+ assists", (l) => l.ast >= 3),
    g("tov", "失误不超过 2 次", "no more than 2 turnovers", (l) => l.tov <= 2),
    g("gs", "综合表现 6 分以上", "an overall line of 6+", (l) => l.gs >= 6),
  ],
  defender: [
    g("stocks", "抢断加盖帽 2 次以上", "2+ steals and blocks", (l) => l.stl + l.blk >= 2),
    g("clean", "犯规不超过 3 次、失误不超过 2 次", "no more than 3 fouls and 2 turnovers", (l) => l.pf <= 3 && l.tov <= 2),
    g("reb", "篮板 4 个以上", "4+ rebounds", (l) => l.reb >= 4),
  ],
  big: [
    g("reb", "篮板 6 个以上", "6+ rebounds", (l) => l.reb >= 6),
    g("rim", "盖帽加抢断 2 次以上", "2+ blocks and steals", (l) => l.blk + l.stl >= 2),
    g("pts", "得分 6 分以上", "6+ points", (l) => l.pts >= 6),
  ],
};

/** The goals for him, with whether a line meets each (pass = GOALS_NEEDED of the three). */
export function evaluateTryout(type, line) {
  const goals = (TRYOUT_GOALS[type] || TRYOUT_GOALS.scorer).map((goal) => ({ id: goal.id, zh: goal.zh, en: goal.en, met: !!goal.test(line) }));
  return { type, goals, passed: goals.filter((x) => x.met).length >= GOALS_NEEDED };
}


/** How many more games he is to be dressed for one tier up after a passed tryout (0 when none). */
export const tryoutBoostLeft = (reborn) => Math.max(0, Number(reborn?.player?.tryout?.boostLeft) || 0);

/** The same, for a chance the coach granted when he was asked (C5a) or a passed start review earned (C5b). */
export const askBoostLeft = (reborn) => Math.max(0, Number(reborn?.player?.ask?.boostLeft) || 0);

/** Games still to be played one tier up, from either source (the lift never stacks, so it is the larger of the two). */
export const chanceLeftOf = (reborn) => Math.max(tryoutBoostLeft(reborn), askBoostLeft(reborn));
