/**
 * Reborn game report: what the hero's team actually ran tonight, counted by the engine (engine/tally.js): the pace, the offence it ran most, the doubles it sent.
 * It is the one place a coach's habits show in a game the player watched from inside one man's role. No claim about strength.
 * It also says the first man's minutes and how many men played 10+ (the box score's, once the report carries them). `[]` for a report saved before it was counted, or one with no possessions.
 */
import { sharesOf } from "../../engine/tally.js";
import { TACTICS } from "../../data/coaches.js";
import { styleLine } from "../styleLine.js";
import { esc } from "../../core/html.js";

const read = (obj, key) => { try { return obj[key]; } catch { return undefined; } };
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v) => typeof v === "number" && Number.isFinite(v);

// Corrupt tactics (B407, mirroring resultStyle B405): only known tactic ids with a real positive
// count reach sharesOf, so a corrupt entry can neither fabricate a tactic name nor poison shares.
function cleanTactics(raw) {
  const clean = {};
  if (!isRecord(raw)) return clean;
  let keys;
  try { keys = Object.keys(raw); } catch { return clean; }
  for (const id of keys) {
    if (!Object.hasOwn(TACTICS, id)) continue;
    const n = read(raw, id);
    if (finite(n) && n > 0) clean[id] = n;
  }
  return clean;
}

/** The fold's title: "Coach report", and whose when the report knows the coach (a report saved before that, or a coachless side, says only the first). */
export function teamStyleTitle(team, lang = "zh") {
  const base = lang === "en" ? "Coach report" : "教练战报";
  const coach = isRecord(team) ? read(team, "coach") : undefined;
  const name = isRecord(coach) ? read(coach, lang === "en" ? "en" : "zh") : undefined;
  return typeof name === "string" && name ? `${base} · ${esc(name)}` : base;
}

export function describeTeamStyle(team, lang = "zh") {
  // Corrupt counts (B407): a non-number pace is nothing counted ([]), matching styleOfSide's
  // poss>0 gate; corrupt doubles/core/deep drop their clause instead of coercing into a reading.
  if (!isRecord(team)) return [];
  const poss = read(team, "poss");
  if (!finite(poss) || poss <= 0) return [];
  const doubles = read(team, "doubles");
  const core = read(team, "core");
  const deep = read(team, "deep");
  const line = styleLine({
    pace: poss,
    doubles: finite(doubles) && doubles >= 0 ? doubles : 0,
    tactics: sharesOf(cleanTactics(read(team, "tactics"))),
    core: finite(core) && core > 0 ? core : undefined,
    deep: Number.isInteger(deep) && deep > 0 ? deep : undefined,
  }, { lang, perGame: false });
  return [esc(`${lang === "en" ? "How the team played: " : "球队今晚的打法："}${line}`)];
}
