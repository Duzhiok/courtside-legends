/**
 * C6 of docs/CAREER_LIFE_ROADMAP.md: every game of a managed career comes with small goals. Meet
 * one and that game pays more XP; coach the game yourself and you get a second goal and x1.5.
 *
 * A goal is set BEFORE the game (the hub shows it) and judged from the box score AFTER it, so it has
 * to be remembered in between: `goalsForNextGame` draws it once and keeps it on the season (a few
 * dozen bytes, like `buzz`), so what the card promised is exactly what gets judged -- even if you
 * trade a player in between. The draw is seeded by (year, team, game number): reloading never
 * re-rolls it, and a bulk sim that never showed the goals still judges the same ones.
 *
 * Rewards are player XP and coach XP only: the two things in the game that something can actually
 * be done with. (Energy is reset every week boundary and future knowledge has nothing to buy yet --
 * both wait for stages D/E.) Pure apart from the two `st` helpers, which only touch `st.gameGoals`
 * and `st.gameSeq`.
 */
import { hashSeed, seededStream, shuffle } from "../core/seededRandom.js";
import { settleGame } from "./gameRewards.js";
import { resolvedAge } from "../data/playerAge.js";
import {
  GAME_GOALS_PER_GAME,
  GAME_GOAL_XP_BONUS,
  GOAL_ASSISTS,
  GOAL_DOUBLE_FIGURE_POINTS,
  GOAL_DOUBLE_FIGURE_SCORERS,
  GOAL_MARGIN,
  GOAL_MAX_TURNOVERS,
  GOAL_ROOKIE_MAX_AGE,
  GOAL_ROOKIE_MINUTES,
  GOAL_STAR_POINTS,
  GOAL_STEALS,
  HAND_PLAY_XP_MULTIPLIER,
} from "./balance.js";

// B350: a corrupt box-score line (null entry, "99", Infinity) reads as no
// production -- never a throw, never a coerced/infinite stat meeting a goal.
const linesOf = (report) => (Array.isArray(report?.lines) ? report.lines : []);
const stat = (line, key) => (Number.isFinite(line?.[key]) ? line[key] : 0);
const sum = (lines, key) => (Array.isArray(lines) ? lines : []).reduce((total, line) => total + stat(line, key), 0);
const most = (lines, key) => Math.max(0, ...(Array.isArray(lines) ? lines : []).map((line) => stat(line, key)));

/**
 * One entry per kind of goal. `draw(ctx, rng)` returns the goal's own numbers, or null when the
 * roster can't carry it (no young player). `met(report, goal)` reads a `settleGame` report.
 * `text` is [zh, en]; the stored goal keeps ids and numbers only, so the language can change.
 * `cur(report, goal)` is the number the goal is measured by right now, and `kind` says how it is judged:
 * "atLeast" (reached and it stays reached), "atMost" (a budget: once over, it is lost for good) or
 * "lead" (can come and go until the final buzzer). The live panel reads these; `met` stays the verdict.
 */
const DEFS = {
  margin: {
    kind: "lead",
    cur: (report) => (Number.isFinite(report?.margin) ? report.margin : 0),
    draw: () => ({ n: GOAL_MARGIN }),
    met: (report, goal) => report?.won === true && Number.isFinite(report.margin) && report.margin >= goal.n,
    text: (goal) => [`赢下 ${goal.n} 分以上`, `Win by ${goal.n}+`],
  },
  assists: {
    kind: "atLeast",
    cur: (report) => sum(report.lines, "ast"),
    draw: () => ({ n: GOAL_ASSISTS }),
    met: (report, goal) => sum(report.lines, "ast") >= goal.n,
    text: (goal) => [`全队 ${goal.n} 次助攻`, `${goal.n} team assists`],
  },
  steals: {
    kind: "atLeast",
    cur: (report) => sum(report.lines, "stl"),
    draw: () => ({ n: GOAL_STEALS }),
    met: (report, goal) => sum(report.lines, "stl") >= goal.n,
    text: (goal) => [`全队 ${goal.n} 次抢断`, `${goal.n} team steals`],
  },
  careful: {
    kind: "atMost",
    cur: (report) => sum(report.lines, "tov"),
    draw: () => ({ n: GOAL_MAX_TURNOVERS }),
    // A corrupt turnover line is unknown, not 0: it cannot meet the budget.
    met: (report, goal) => linesOf(report).every((line) => Number.isFinite(line?.tov))
      && sum(report.lines, "tov") <= goal.n,
    text: (goal) => [`失误不超过 ${goal.n} 次`, `No more than ${goal.n} turnovers`],
  },
  balance: {
    kind: "atLeast",
    cur: (report) => linesOf(report).filter((line) => stat(line, "pts") >= GOAL_DOUBLE_FIGURE_POINTS).length,
    draw: () => ({ n: GOAL_DOUBLE_FIGURE_SCORERS }),
    met: (report, goal) => linesOf(report).filter((line) => stat(line, "pts") >= GOAL_DOUBLE_FIGURE_POINTS).length >= goal.n,
    text: (goal) => [`${goal.n} 人得分上双`, `${goal.n} players in double figures`],
  },
  star: {
    kind: "atLeast",
    cur: (report) => most(report.lines, "pts"),
    draw: () => ({ n: GOAL_STAR_POINTS }),
    met: (report, goal) => most(report.lines, "pts") >= goal.n,
    text: (goal) => [`有人砍下 ${goal.n}+ 分`, `Someone scores ${goal.n}+`],
  },
  rookie: {
    kind: "atLeast",
    cur: (report, goal) => Math.floor(stat(linesOf(report).find((line) => line?.id === goal.playerId), "min")),
    draw({ players }, rng) {
      const young = players.filter((player) => resolvedAge(player) <= GOAL_ROOKIE_MAX_AGE);
      if (!young.length) return null;
      const pick = young[Math.floor(rng() * young.length)];
      return { n: GOAL_ROOKIE_MINUTES, playerId: pick.id, name: pick.cardName || pick.name };
    },
    // A player who never checked in has no line at all, which reads as 0 minutes -- exactly right.
    met: (report, goal) => linesOf(report).some((line) => line?.id === goal.playerId && stat(line, "min") >= goal.n),
    text: (goal) => [`${goal.name} 打满 ${goal.n} 分钟`, `${goal.name} plays ${goal.n}+ minutes`],
  },
};

/**
 * Own-key DEFS lookup only (B349): a corrupt goal id of "__proto__" /
 * "constructor" / "toString" must read as an unknown goal, not as an
 * inherited Object.prototype value whose missing text/cur/met then throws.
 */
const defOf = (id) => (Object.hasOwn(DEFS, id) ? DEFS[id] : undefined);

/** A goal as the language wants it, e.g. "赢下 10 分以上". */
export function goalText(goal, lang = "zh") {
  const def = defOf(goal?.id);
  // B350: a corrupt n/name must not print "undefined"/"NaN" as a promise.
  return def && isGoal(goal) ? def.text(goal)[lang === "en" ? 1 : 0] : "";
}

/**
 * Where one goal stands in a game that may still be going. `status`: "done" (reached, locked in),
 * "failed" (a budget already blown), "ahead" (a lead that is big enough right now but can still slip)
 * or "open". Read from the same `met` as the final verdict, so the panel and the result card never disagree.
 */
export function goalProgress(report, goal) {
  const def = defOf(goal?.id);
  if (!def || !report || typeof report !== "object" || !isGoal(goal)) return null;
  const cur = def.cur(report, goal);
  const met = Boolean(def.met(report, goal));
  let status = "open";
  if (def.kind === "atMost") status = cur > goal.n ? "failed" : "open";
  else if (met) status = def.kind === "lead" ? "ahead" : "done";
  return { goal, id: goal.id, kind: def.kind, cur, target: goal.n, status };
}

/** Progress of every goal against a live game snapshot (empty when it isn't a game snapshot). */
export function liveGoalProgress(snap, goals) {
  const report = settleGame(snap, snap?.youSide);
  if (!report) return [];
  return (Array.isArray(goals) ? goals : []).map((goal) => goalProgress(report, goal)).filter(Boolean);
}

/** A stored goal must be one we know with sane numbers: a save is not trusted. */
const isGoal = (goal) => Boolean(
  goal && defOf(goal.id) && Number.isFinite(goal.n) && goal.n > 0
  && (goal.id !== "rookie" || (typeof goal.playerId === "string" && typeof goal.name === "string")),
);

/**
 * Draw one game's goals. The same seed and roster always give the same goals; kinds never repeat.
 * Injured players aren't asked to play 20 minutes.
 */
export function drawGameGoals(seedText, players = []) {
  const rng = seededStream(hashSeed(seedText));
  const roster = Array.isArray(players) ? players : [];
  const ctx = {
    players: roster.filter((player) => player && typeof player === "object"
      && !(Number.isFinite(player.injuredGames) && player.injuredGames > 0)),
  };
  const goals = [];
  for (const id of shuffle(Object.keys(DEFS), rng)) {
    const own = DEFS[id].draw(ctx, rng);
    if (own) goals.push({ id, ...own });
    if (goals.length === GAME_GOALS_PER_GAME) break;
  }
  return goals;
}

/** How many of the season's games have had their goals settled: the "game number" the draw is seeded with. */
export const gameSeq = (st) => (Number.isFinite(st?.gameSeq) ? Math.max(0, Math.floor(st.gameSeq)) : 0);

/**
 * The goals for the user's next game, drawn once and remembered on the season. Anything stale or
 * damaged in `st.gameGoals` (another game number, an unknown kind, junk numbers) is simply redrawn.
 */
export function goalsForNextGame(st, players) {
  if (!st || typeof st !== "object") return drawGameGoals("corrupt|corrupt|0", players);
  const seq = gameSeq(st);
  const saved = st.gameGoals;
  if (saved?.seq === seq && Array.isArray(saved.goals) && saved.goals.length && saved.goals.every(isGoal)) return saved.goals;
  const goals = drawGameGoals(`${st.year}|${st.userTeamId}|${seq}`, players);
  st.gameGoals = { seq, goals };
  return goals;
}

/**
 * Player XP and coach XP are multiplied by this for the game: x1.5 for coaching it yourself, then
 * +25% for every goal met.
 */
export function rewardMultiplier(opts) {
  const { handPlayed = false, done = 0 } = opts ?? {};
  // B350: only a real boolean hand-play and a finite done count pay out;
  // "false"/NaN/Infinity must not fabricate the x1.5 or an infinite bonus.
  const counted = Number.isFinite(done) ? Math.min(GAME_GOALS_PER_GAME, Math.max(0, done)) : 0;
  return (handPlayed === true ? HAND_PLAY_XP_MULTIPLIER : 1) * (1 + GAME_GOAL_XP_BONUS * counted);
}

/**
 * Settle the goals of the game that just finished: judge them against its report, use the game up
 * (so the next one gets its own goals), and say what the XP multiplier is.
 * @returns {{ handPlayed: boolean, goals: Array<object>, done: number, multiplier: number }}
 */
export function settleGameGoals(st, players, report, opts) {
  const { handPlayed = false } = opts ?? {};
  const played = handPlayed === true;
  if (!st || typeof st !== "object") return { handPlayed: false, goals: [], done: 0, multiplier: 1 };
  const safeReport = report && typeof report === "object" ? report : {};
  // The second goal only exists when you coach the game: a sim is judged on the first alone.
  const judged = goalsForNextGame(st, players)
    .slice(0, played ? GAME_GOALS_PER_GAME : 1)
    .map((goal) => ({ ...goal, done: Boolean(DEFS[goal.id].met(safeReport, goal)) }));
  st.gameSeq = gameSeq(st) + 1;
  delete st.gameGoals;
  const done = judged.filter((goal) => goal.done).length;
  return { handPlayed: played, goals: judged, done, multiplier: rewardMultiplier({ handPlayed: played, done }) };
}
