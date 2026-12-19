// Decided time: the part of a game where the result is no longer in doubt (4th quarter or overtime, a margin of 20 or more either way),
// tracked per possession for ONE player, so the part of his line that came there can be told apart from the rest.
//
// 20 is the engine's own garbage-time margin (GARBAGE_MARGIN), not a new number. For Reborn's games the engine is symmetric (both benches
// clear) and has a way out (back to 14), and this module asks the SIM, so what counts as decided time is exactly the stretch the engine
// treated as garbage time. A sim without the opt-in (a fake one, a live game) falls back to the plain margin. Game Score is linear in the counting stats, so a line can be split exactly, no minutes-share approximation needed.
import { gameScore } from "../engine/matchExplain.js";
import { GARBAGE_MARGIN } from "../engine/sim.js";
import { DECIDED_WEIGHT } from "./trust.js";

export const DECIDED_MARGIN = GARBAGE_MARGIN;
/** Under this many decided minutes the report does not bother saying anything about it. */
export const MIN_DECIDED_SHOWN = 2;

// Everything gameScore() reads, plus minutes.
const COUNTS = ["min", "pts", "fgm", "fga", "ftm", "fta", "oreb", "dreb", "stl", "ast", "blk", "pf", "tov"];
const ZONES = ["paint", "mid", "three"];
const round1 = (n) => Math.round(n * 10) / 10;

export const isDecided = (sim) => (sim.garbageTimeQuiet && typeof sim.isGarbageTime === "function"
  ? sim.isGarbageTime(sim.home)
  : sim.quarter >= 4 && Math.abs((sim.score?.home || 0) - (sim.score?.away || 0)) >= DECIDED_MARGIN);

/**
 * A decision asked once the game was decided is worth half, in trust and in autonomy alike: the coach does not hand out standing for a
 * read made with nothing at stake. Anything else about the grade is untouched, and a grade that is not one (null) stays null.
 */
export const weighDecided = (grade, takeover) => (grade && takeover?.decided
  ? { ...grade, trustDelta: grade.trustDelta * DECIDED_WEIGHT, autonomyDelta: grade.autonomyDelta * DECIDED_WEIGHT }
  : grade);

/**
 * Wrap each sim.step(): `before()` then the step then `after()`. A possession counts as decided when it STARTED decided, and only
 * what the player did during it is added. Stats gained outside the wrapped steps are simply not here (they count as ordinary time).
 */
export function createDecidedTracker(sim, playerId) {
  const me = () => (sim.youSide === "home" ? sim.home : sim.away).roster?.find((p) => p.id === playerId);
  const snapshot = () => {
    const p = me();
    const out = Object.fromEntries(COUNTS.map((k) => [k, Number(p?.stats?.[k]) || 0]));
    out.created = Number(p?.created?.a) || 0; // AS9: chances created (shots teammates took off his pass): the playmaker's key-game evidence
    for (const z of ZONES) {
      out[`${z}Sa`] = Number(p?.shotLog?.[z]?.sa) || 0; // self-created attempts / makes: what the key-game rules read
      out[`${z}Sm`] = Number(p?.shotLog?.[z]?.sm) || 0;
      out[`${z}A`] = Number(p?.shotLog?.[z]?.a) || 0; // all attempts / makes: fed = all - self-created (AS8, the catch-and-shoot evidence)
      out[`${z}M`] = Number(p?.shotLog?.[z]?.m) || 0;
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
      // The decided minutes are a part of his line, never more than it: the tracker sums raw
      // fractional minutes, but the finished line's minutes are whole (sim finish() rounds
      // stats.min), so a 3.18-minute night that was nearly all decided would otherwise report
      // 3.2 decided minutes of a 3-minute line. Cap at the line's own minutes as they stand.
      const minutes = Math.min(round1(decided.min), round1(Number(me()?.stats?.min) || 0));
      if (!(minutes > 0)) return null; // a sliver that rounds to nothing is not a stretch
      const counts = { blk: decided.blk, reb: decided.oreb + decided.dreb, ast: decided.ast, tov: decided.tov, createdAtt: decided.created };
      for (const z of ZONES) {
        counts[`${z}SelfAtt`] = decided[`${z}Sa`];
        counts[`${z}SelfMade`] = decided[`${z}Sm`];
        counts[`${z}CatchAtt`] = decided[`${z}A`] - decided[`${z}Sa`];
        counts[`${z}CatchMade`] = decided[`${z}M`] - decided[`${z}Sm`];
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
