/**
 * Player Reborn C1 (B160): a real roster vacancy, from history.
 *
 * Reborn plays every game with `injuries: false`, so nobody in this world is hurt or traded. The only honest signal that a teammate
 * was not there is the data: a season row carries the games he really played for that team (`gp`), and a rotation player with far
 * fewer games than his team played really missed that time (an injury, or a mid-season trade). WHO and HOW LONG are real; WHEN is not
 * in the data, so it is one seeded contiguous window (an absence is a stretch, not a coin flip every night). Nothing is invented: a
 * team where everyone played every game never offers an opening, and the hero's own row never counts.
 *
 * A vacancy is not "any teammate is out" (measured: that is true in ~93% of games, i.e. every rookie one tier up forever). It is
 * the NEXT-MAN-UP rule, and it needs all three: (a) the team is genuinely short-handed: tonight's healthy rotation men are SHORT_BY or
 * more fewer than THIS team's usual (the sum of every rotation man's games-played share), so it holds for a 10-man 1960s rotation
 * and a churned roster alike (an absolute count did not: one rookie saw an opening in 48% of games, half saw none), (b) one of the missing is a real rotation
 * player (MIN_ABSENT_MPG) at a position the hero can cover (the line PG-SG-SF-PF-C, neighbours only), and (c) he really played more
 * minutes than the hero's current role gives him, so there are real minutes to take. Position only decides whose opening it is,
 * never whether the team is short: the data labels almost nobody PG, so a depth count per position gave PG rookies 5x the openings.
 * It lifts the hero ONE tier (roleForTrust's existing vacancy rule); trust is what keeps him there.
 *
 * An absence only changes a game when it is big enough to use the bench up (the same SHORT_BY line, for BOTH teams): a team
 * that still has plenty of rotation men plays exactly the roster it always did. Without that line every game of every team lost
 * ~1.5 players and the whole default path moved (the measured 93%); with it ~92% of games are untouched.
 *
 * Pure functions: no Math.random, no clock, nothing saved (the window is recomputed from the seed, so a reload agrees).
 */
import { seededStream, hashSeed } from "../core/seededRandom.js";
import { ROLE_LABEL, roleRank } from "./trust.js";

/** The lineup line: a player can cover a neighbour, not a stranger (a point guard does not replace a center). */
export const POSITION_LINE = ["PG", "SG", "SF", "PF", "C"];
/**
 * Windows are laid over a season this long at least. A custom short schedule (a QA run, a one-game test) is just its first games:
 * laid over its own length, "missed 38% of the year" became "missed the one game" for certain.
 */
export const NOMINAL_SCHEDULE = 82;
export const scheduleLengthFor = (gamesInSchedule) => Math.max(Number(gamesInSchedule) || 0, NOMINAL_SCHEDULE);

/** Under this many missed games it is a rest night, not a gap in the rotation. */
export const MIN_MISSED_GAMES = 5;
/** The missing teammate must be a real rotation player (this many minutes a game), not the end of the bench. */
export const MIN_ABSENT_MPG = 14;
/** A healthy teammate with this many minutes counts as a rotation man. */
export const ROTATION_MPG = 10;
/**
 * Short-handed = tonight's healthy rotation men are this many fewer than the team's usual. Measured over real team-seasons (windows from
 * the data's gp): ~4% of games in the 1950s-70s, ~7-10% in the 80s-90s, ~12-13% since 2000 (load management is real), a season's 90th
 * percentile 14-26 games, and a fifth to three quarters of team-seasons never.
 */
export const SHORT_BY = 2;
/** A team always dresses at least this many, however many real absences the window stacks up. */
export const MIN_DRESSED = 9;

/** Can a player at `pos` cover a player at `otherPos`? Unknown positions never match (no guessing). */
export function coversPosition(pos, otherPos) {
  const a = POSITION_LINE.indexOf(pos);
  const b = POSITION_LINE.indexOf(otherPos);
  return a >= 0 && b >= 0 && Math.abs(a - b) <= 1;
}

/** Games the team played that season: the most any of its players appeared in (a lockout year is shorter, and this follows it). */
export function teamGamesOf(rows) {
  return Math.max(0, ...rows.map((r) => Number(r.gp) || 0));
}

/**
 * When one teammate was out, as a window over the regular-season schedule: { from, len } (0-based game indexes), or null when he
 * missed too little to matter. `len` is the real share of the season he missed, scaled to this schedule.
 */
export function absenceWindow(row, teamGames, scheduleLength, { seed, year }) {
  const missed = teamGames - (Number(row?.gp) || 0);
  if (!(teamGames > 0) || missed < MIN_MISSED_GAMES) return null;
  const len = Math.max(1, Math.min(scheduleLength, Math.round((missed / teamGames) * scheduleLength)));
  const rng = seededStream(hashSeed(`${seed}|${year}|${row.id || row.bref}|out`));
  return { from: Math.floor(rng() * (scheduleLength - len + 1)), len };
}

/**
 * The rows of `rows` (one team's season) who are really out on game number `gameIndex`, or [] when it does not matter: the team's
 * healthy rotation men are not at least SHORT_BY fewer than its usual. `exceptId` (the hero) is never out and never counted as one of the
 * rotation men (he is the one stepping in). The team is never left with fewer than MIN_DRESSED: the longest-serving absentees
 * stay out first.
 */
export function absentRows(rows, { seed, year, gameIndex, scheduleLength, exceptId = null }) {
  const games = teamGamesOf(rows);
  const out = rows.filter((r) => {
    if (r.id === exceptId) return false;
    const w = absenceWindow(r, games, scheduleLength, { seed, year });
    return !!w && gameIndex >= w.from && gameIndex < w.from + w.len;
  });
  if (!out.length) return [];
  const outIds = new Set(out.map((r) => r.id));
  const rotation = rows.filter((r) => r.id !== exceptId && (r.mpg || 0) >= ROTATION_MPG);
  const usual = rotation.reduce((sum, r) => sum + Math.min(1, (Number(r.gp) || 0) / games), 0);
  const healthy = rotation.filter((r) => !outIds.has(r.id)).length;
  if (healthy > usual - SHORT_BY) return [];
  const room = Math.max(0, rows.length - MIN_DRESSED);
  return out.sort((a, b) => (b.mpg || 0) - (a.mpg || 0)).slice(0, room);
}

/**
 * Who is really out in the season's next game. The one place that asks, so the game and the rotation panel can never disagree.
 * `season.index` is the game about to be played.
 */
export function absentTonight(reborn, season, year, rows, exceptId) {
  return absentRows(rows, { seed: reborn.seed, year, gameIndex: season.index, scheduleLength: scheduleLengthFor(season.games.length), exceptId });
}

/**
 * Is there a real opening for the hero tonight? `absent` = who is really out tonight (absentRows already requires a short-handed
 * team), `roleMinutes` = what his current role gives him. Returns the absent teammates who open it ([] = no vacancy); the caller
 * bumps the role one tier.
 */
export function vacancyFor(heroPos, absent, roleMinutes) {
  return absent.filter((r) => coversPosition(r.pos, heroPos) && (r.mpg || 0) >= MIN_ABSENT_MPG && (r.mpg || 0) > roleMinutes);
}

/**
 * The opening that has just ended: the game after the last one of a run of openings. `log` = the season log BEFORE this game (its
 * last entries carry `open` and the role he was given for the next game), `standingNow` = the role his trust gives him now.
 * Null when the previous game was not an opening. `kept` is true when the coach still has him above where he started the stretch:
 * the trust he earned in the minutes he was handed, which is the only thing that keeps a role.
 */
export function openingEnded(log, standingNow, fallbackRole) {
  const entries = log || [];
  let games = 0;
  while (games < entries.length && entries[entries.length - 1 - games].open) games += 1;
  if (!games) return null;
  const from = entries[entries.length - 1 - games]?.role || fallbackRole;
  return { games, from, to: standingNow, kept: roleRank(standingNow) > roleRank(from) };
}

/** How many absent men a report line names before it counts the rest. */
const NAMED = 2;
const label = (role, lang) => ROLE_LABEL[role]?.[lang === "en" ? "en" : "zh"] || role;

/**
 * Report lines for the opening tonight (who was out and what it did to his role) and for one that has just ended (whether the
 * coach kept him up). Both are facts from the report; nothing here changes a number.
 */
export function describeVacancy(report, lang = "zh") {
  const en = lang === "en";
  const lines = [];
  const v = report?.vacancy;
  if (v) {
    // Two names at most (the ones who played most: they matter most), then a count: a stretch can have four men out and a line is not a roll call.
    const named = [...v.by].sort((a, b) => (b.mpg || 0) - (a.mpg || 0)).slice(0, NAMED);
    const rest = v.by.length - named.length;
    const names = named.map((b) => (en ? `${b.name} (${b.gp} games this season)` : `${b.name}（本赛季只出战 ${b.gp} 场）`)).join(en ? ", " : "、");
    const who = rest > 0 ? (en ? `${names} and ${rest} more` : `${names}等 ${rest} 人`) : names;
    lines.push(
      en
        ? `Opening: ${who} out, the team is short-handed, so the coach moved you up from ${label(v.baseRole, lang)} to ${label(v.role, lang)} for tonight. It is a loan, not a promotion: how you play with it decides whether it stays.`
        : `替补机会：${who}缺阵，球队人手吃紧，教练今晚把你从「${label(v.baseRole, lang)}」提到「${label(v.role, lang)}」。这是临时机会，不是升职：打得怎么样，决定档位能不能留下。`,
    );
  }
  const e = report?.vacancyEnded;
  if (e) {
    lines.push(
      e.kept
        ? en
          ? `The opening is over. You played ${e.games} game${e.games === 1 ? "" : "s"} with it and the coach now has you at ${label(e.to, lang)}, above where you started: that was earned, and the opening ending does not take it away.`
          : `机会期结束。你在这 ${e.games} 场里的表现，让教练现在把你放在「${label(e.to, lang)}」，比原来更高：这是你自己挣来的，空缺结束不会收回它。`
        : en
          ? `The opening is over after ${e.games} game${e.games === 1 ? "" : "s"} and you are back at ${label(e.to, lang)}. To keep a higher spot, the next chance has to count for more.`
          : `机会期结束（${e.games} 场），你回到「${label(e.to, lang)}」。想留住更高的档位，下一个机会就得打得更好。`,
    );
  }
  return lines;
}
