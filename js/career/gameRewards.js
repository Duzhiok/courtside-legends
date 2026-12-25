/**
 * C1 of docs/CAREER_LIFE_ROADMAP.md: per-game settlement for a season/career game.
 *
 * `settleGame` turns one finished game snapshot into a small report (the facts of the night plus
 * EMPTY reward slots that C2-C6 fill: player XP, highlights + market buzz, epiphanies, coach XP, the game goal).
 * `foldBatch` folds many reports into one "this stretch" summary, so a bulk sim shows one card
 * instead of 40.
 *
 * Pure and snapshot-driven: nothing here is saved (principle 7: aggregates only, never per-game
 * logs -- the localStorage quota is the reason), and no number is invented -- every figure comes
 * from the box score that is already on screen.
 */
import { gameScore } from "../engine/matchExplain.js";

export const STAR_COUNT = 3;

/** The reward slots later steps fill. Rendering skips any that are empty. */
export const emptyRewards = () => ({ playerXp: [], epiphanies: [], heat: [], highlights: [], hot: [], insights: [], coachXp: null, goal: null });

// Non-finite is not a stat: Number(Infinity) || 0 stayed Infinity, so a
// corrupt score fabricated a win with an infinite margin (B336). A string
// number is not a stat either ("101" coerced to a fabricated win, B337):
// only a finite number counts, everything else takes the existing 0 fallback.
const num = (value) => (Number.isFinite(value) ? value : 0);
const isRecord = (value) => value != null && typeof value === "object" && !Array.isArray(value);
const asArray = (value) => (Array.isArray(value) ? value : []);
const line = (player) => {
  const s = isRecord(player.stats) ? player.stats : {};
  // gameScore coerces raw stats, so hand it num()-cleaned values only: a
  // corrupt string/Infinity stat must not carry a fabricated score into
  // sorting/foldBatch totals even with num() on the displayed fields.
  const rawScore = gameScore(Object.fromEntries(Object.entries(s).map(([key, value]) => [key, num(value)])));
  return {
    id: player.id,
    // When the same player is on BOTH teams the engine renames its copies for the play-by-play
    // ("DEN·Nikola Jokić"). This card only lists your side, so it shows the card's own name.
    name: player.cardName || player.name,
    min: num(s.min),
    pts: num(s.pts),
    reb: num(s.reb),
    ast: num(s.ast),
    stl: num(s.stl),
    blk: num(s.blk),
    tov: num(s.tov),
    // Not shown on the card; the epiphany streak rules count threes and twos.
    fgm: num(s.fgm),
    tpm: num(s.tpm),
    score: Number.isFinite(rawScore) ? Math.round(rawScore * 10) / 10 : 0,
  };
};

/**
 * "Played" is any trace in the box score, not just `min > 0`: the snapshot rounds minutes, so a
 * player who checked in for 20 seconds and hit a shot reads as 0 min -- and his points must still
 * be in the lines or the totals stop adding up.
 */
const TRACE_KEYS = ["min", "fga", "fta", "pts", "reb", "ast", "stl", "blk", "tov", "pf"];
const played = (player) => isRecord(player) && TRACE_KEYS.some((key) => num(player.stats?.[key]) > 0);

/** Your players who actually played, best box-score night first (ties: more points). */
const playedLines = (roster) => asArray(roster)
  .filter(played)
  .map(line)
  .sort((a, b) => b.score - a.score || b.pts - a.pts);

/**
 * @param snap a completed game snapshot ({ home, away, score, ... })
 * @param youSide "home" | "away" -- which side is the user
 * @returns the report, or null when the snapshot isn't a finished game
 */
export function settleGame(snap, youSide) {
  const side = youSide === "away" ? "away" : "home";
  const other = side === "home" ? "away" : "home";
  if (!isRecord(snap?.score) || !Array.isArray(snap[side]?.roster) || !isRecord(snap[other])) return null;
  const you = num(snap.score[side]);
  const opp = num(snap.score[other]);
  const lines = playedLines(snap[side].roster);
  return {
    youSide: side,
    won: you > opp,
    tied: you === opp,
    score: { you, opp },
    margin: you - opp,
    teamName: typeof snap[side].name === "string" ? snap[side].name : "",
    opponentName: typeof snap[other].name === "string" ? snap[other].name : "",
    stars: lines.slice(0, STAR_COUNT),
    // Everyone who played (best night first): `foldBatch` needs the whole rotation, not just the top
    // three, or a bench player's one good night would average out as a season-long star.
    lines,
    rewards: emptyRewards(),
  };
}

/** C5 over a stretch: XP and level-ups add up; level, bar and points are as of the last paid game. */
function foldCoachXp(games) {
  const paid = games.map((report) => report.rewards?.coachXp).filter(isRecord);
  if (!paid.length) return null;
  const last = paid.at(-1);
  return {
    xp: paid.reduce((sum, entry) => sum + num(entry.xp), 0),
    games: paid.length,
    upsets: paid.filter((entry) => asArray(entry.parts).some((part) => part?.id === "upset")).length,
    leveledUp: paid.reduce((sum, entry) => sum + num(entry.leveledUp), 0),
    level: last.level,
    progress: last.progress,
    perkPoints: last.perkPoints,
  };
}

/** C6 over a stretch: how many of the goals that were judged were met. Null when none were judged. */
function foldGoals(games) {
  const judged = games.map((report) => report.rewards?.goal).filter((goal) => isRecord(goal) && asArray(goal.goals).length);
  if (!judged.length) return null;
  return {
    games: judged.length,
    done: judged.reduce((sum, goal) => sum + num(goal.done), 0),
    total: judged.reduce((sum, goal) => sum + goal.goals.length, 0),
  };
}

/**
 * One summary for a stretch of games. `leaders` rank by TOTAL box-score contribution over the
 * stretch (so a single 40-point night can't outrank a month of 25s), shown as per-game averages;
 * `best` is the single best night, with its game attached.
 */
export function foldBatch(reports) {
  // Reports should only come from settleGame; a corrupt entry without a
  // score record is skipped, never counted as a fabricated win/tie (B337).
  const games = asArray(reports).filter((report) => isRecord(report) && isRecord(report.score));
  const out = { games: games.length, wins: 0, losses: 0, pointDiff: 0, log: [], leaders: [], best: null, growth: [], epiphanies: [], heat: [], highlights: [], hot: [] };
  const byPlayer = new Map();
  const growthBy = new Map();
  const highlightsBy = new Map();
  for (const report of games) {
    if (!report.tied) out[report.won ? "wins" : "losses"] += 1;
    out.pointDiff += num(report.margin);
    // One line per game, in order: the stretch card shows every result, not just the last box score.
    const star = asArray(report.stars)[0];
    out.log.push({
      n: out.log.length + 1,
      won: report.won,
      tied: report.tied,
      you: num(report.score.you),
      opp: num(report.score.opp),
      opponentName: typeof report.opponentName === "string" ? report.opponentName : "",
      star: isRecord(star) ? { name: star.name, pts: num(star.pts), reb: num(star.reb), ast: num(star.ast) } : null,
    });
    // Every epiphany of the stretch counts; "heating up" is only meaningful as of the LAST game.
    out.epiphanies.push(...asArray(report.rewards?.epiphanies));
    out.heat = asArray(report.rewards?.heat);
    // Same for the market: every highlight of the stretch is kept, who is hot is read after the last game.
    out.hot = asArray(report.rewards?.hot);
    for (const entry of asArray(report.rewards?.highlights)) {
      if (!isRecord(entry)) continue;
      const acc = highlightsBy.get(entry.id) || { id: entry.id, name: entry.name, tags: [], gain: 0 };
      acc.tags.push(...asArray(entry.tags));
      acc.gain += num(entry.gain);
      highlightsBy.set(entry.id, acc);
    }
    for (const entry of asArray(report.rewards?.playerXp)) {
      if (!isRecord(entry)) continue;
      const acc = growthBy.get(entry.id) || { id: entry.id, name: entry.name, xp: 0, leveled: new Map() };
      acc.xp += num(entry.xp);
      Object.assign(acc, { total: entry.total, progress: entry.progress, capped: entry.capped });
      // Level-ups of the same attribute across the stretch read as one gain: 72 -> 74, not two lines.
      for (const up of asArray(entry.leveled)) {
        if (!isRecord(up)) continue;
        const seen = acc.leveled.get(up.attribute);
        acc.leveled.set(up.attribute, { attribute: up.attribute, from: seen ? seen.from : up.from, to: up.to });
      }
      growthBy.set(entry.id, acc);
    }
    for (const player of asArray(report.lines)) {
      if (!isRecord(player)) continue;
      const acc = byPlayer.get(player.id) || { id: player.id, name: player.name, games: 0, pts: 0, reb: 0, ast: 0, total: 0 };
      acc.games += 1;
      acc.pts += num(player.pts);
      acc.reb += num(player.reb);
      acc.ast += num(player.ast);
      acc.total += num(player.score);
      byPlayer.set(player.id, acc);
      if (!out.best || num(player.score) > out.best.score) {
        out.best = { ...player, pts: num(player.pts), reb: num(player.reb), ast: num(player.ast), score: num(player.score), opponentName: typeof report.opponentName === "string" ? report.opponentName : "", won: report.won, game: { you: num(report.score.you), opp: num(report.score.opp) } };
      }
    }
  }
  out.leaders = [...byPlayer.values()]
    .sort((a, b) => b.total - a.total)
    .slice(0, STAR_COUNT)
    .map((acc) => ({
      id: acc.id,
      name: acc.name,
      games: acc.games,
      ppg: acc.pts / acc.games,
      rpg: acc.reb / acc.games,
      apg: acc.ast / acc.games,
      total: Math.round(acc.total * 10) / 10,
    }));
  out.coachXp = foldCoachXp(games);
  out.goals = foldGoals(games);
  out.highlights = [...highlightsBy.values()].sort((a, b) => b.gain - a.gain);
  out.growth = [...growthBy.values()]
    .map((acc) => ({ ...acc, leveled: [...acc.leveled.values()] }))
    .sort((a, b) => b.leveled.length - a.leveled.length || b.xp - a.xp);
  return out;
}
