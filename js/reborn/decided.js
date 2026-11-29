// Decided time: the part of a game where the result is no longer in doubt (4th quarter or overtime, a margin of 20 or more either way),
// tracked per possession for ONE player, so the part of his line that came there can be told apart from the rest.
//
// 20 is the engine's own garbage-time margin (sim.isGarbageTime), not a new number. The engine only benches the LEADING team's
// starters; this module is symmetric (a team losing by 24 is just as decided), because "the game is over" does not depend on which side
// you are on. Game Score is linear in the counting stats, so a line can be split exactly, no minutes-share approximation needed.
import { gameScore } from "../engine/matchExplain.js";

export const DECIDED_MARGIN = 20;
/** Under this many decided minutes the report does not bother saying anything about it. */
export const MIN_DECIDED_SHOWN = 2;

// Everything gameScore() reads, plus minutes.
const COUNTS = ["min", "pts", "fgm", "fga", "ftm", "fta", "oreb", "dreb", "stl", "ast", "blk", "pf", "tov"];
const ZONES = ["paint", "mid", "three"];
const round1 = (n) => Math.round(n * 10) / 10;

export const isDecided = (sim) => sim.quarter >= 4 && Math.abs((sim.score?.home || 0) - (sim.score?.away || 0)) >= DECIDED_MARGIN;

/**
 * Wrap each sim.step(): `before()` then the step then `after()`. A possession counts as decided when it STARTED decided, and only
 * what the player did during it is added. Stats gained outside the wrapped steps are simply not here (they count as ordinary time).
 */
export function createDecidedTracker(sim, playerId) {
  const me = () => (sim.youSide === "home" ? sim.home : sim.away).roster?.find((p) => p.id === playerId);
  const snapshot = () => {
    const p = me();
    const out = Object.fromEntries(COUNTS.map((k) => [k, Number(p?.stats?.[k]) || 0]));
    for (const z of ZONES) {
      out[`${z}Sa`] = Number(p?.shotLog?.[z]?.sa) || 0; // self-created attempts / makes: what the key-game rules read
      out[`${z}Sm`] = Number(p?.shotLog?.[z]?.sm) || 0;
    }
    return out;
  };
  const decided = snapshot();
  for (const k of Object.keys(decided)) decided[k] = 0;
  let flagged = false;
  let start = null;
  return {
    before() {
      flagged = isDecided(sim);
      start = flagged ? snapshot() : null;
    },
    after() {
      if (!flagged || !start) return;
      const now = snapshot();
      for (const k of Object.keys(decided)) decided[k] += now[k] - start[k];
    },
    /** `{ minutes, gameScore, counts }` of the decided part, or null when he was not on the floor for any of it. */
    result() {
      const minutes = round1(decided.min);
      if (!(minutes > 0)) return null; // a sliver that rounds to nothing is not a stretch
      const counts = { blk: decided.blk, reb: decided.oreb + decided.dreb, ast: decided.ast, tov: decided.tov };
      for (const z of ZONES) {
        counts[`${z}SelfAtt`] = decided[`${z}Sa`];
        counts[`${z}SelfMade`] = decided[`${z}Sm`];
      }
      return { minutes, gameScore: round1(gameScore(decided)), counts };
    },
  };
}

/** The post-game line: it is a chance, what counts and what does not, and how to really earn a place. [] when it was not a real stretch. */
export function describeDecided(report, lang = "zh") {
  const d = report?.decided;
  if (!d || !(d.minutes >= MIN_DECIDED_SHOWN)) return [];
  const m = Math.round(d.minutes);
  return [
    lang === "en"
      ? `Garbage time: the game was decided (20+ in the 4th quarter) and you played ${m} minutes of it. It is a chance to earn a place in the rotation: it all counts toward your stats and growth, but only half toward the coach's trust, and not at all toward key-game evidence. To really get into the rotation, prove it in games that are still in doubt.`
      : `垃圾时间：比赛已经分出胜负（第四节分差 20 分以上），你在场上打了 ${m} 分钟。这是争取轮换位置的机会：表现照常记入你的数据和成长，但对教练信任只算一半，也不算关键比赛的证据——想真正挤进轮换，要在悬念还没结束的比赛里证明自己。`,
  ];
}
