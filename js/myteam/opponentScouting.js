/**
 * Opponent scouting (Team Intelligence v4). Pure and deterministic: reads the opponent's real cards + coach,
 * invents nothing. Every threat names the attributes it was read from (`from`) so the UI can show its source.
 * Limits, stated honestly: card attributes describe a player's tendencies, not what he will do tonight, and the
 * opponent's on-court rotation is not exposed before the game -- so "starters" are his saved five or his top five by overall.
 */
import { coachTactics } from "../data/coaches.js";
import { ovr } from "./playerRoleFit.js";
import { clamp99 } from "../core/seededRandom.js";

const a = (p, k, d = 50) => (Number.isFinite(p?.[k]) ? p[k] : d);
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

/** 0-99 scores for what ONE player is dangerous at. */
function playerThreat(p) {
  const big = ["C", "PF"].includes(p.playPos || p.pos);
  const interior = clamp99(0.55 * a(p, "paint") + 0.25 * a(p, "strength") + 0.2 * a(p, "scoring") + (big ? 0 : -8));
  const perimeter = clamp99(0.4 * Math.max(a(p, "three"), a(p, "mid")) + 0.25 * a(p, "handle") + 0.2 * a(p, "scoring") + 0.15 * a(p, "offDribble", a(p, "handle")));
  const boards = clamp99(a(p, "rebound"));
  return { interior, perimeter, boards, offense: Math.max(interior, perimeter) };
}

const threatTier = (s) => (s >= 88 ? "extreme" : s >= 78 ? "high" : s >= 65 ? "medium" : "low");

/**
 * The five a club is assumed to start: its saved five when all five are healthy and on the roster, else the top
 * five healthy players by overall. CPU clubs never have a saved five (the engine picks it at tip-off), so for them
 * this is always the top five -- the rule GameSim's wrapTeam applies, as an approximation rather than a copy:
 * wrapTeam ranks per-game copies of the players, whose overall can move by a point or two, so players that close at
 * the 5th/6th spot (rarely the 4th/5th) may swap. Measured on real My Team seasons (30 seasons x 31 CPU clubs per
 * league tier, seeded; scripts/measure/assumed-starters-vs-engine.mjs) this names the engine's five, as a set, for
 * 930/930 clubs in the default "legends" tier, 929/930 in "professional" and 920/930 in "development"; every one of
 * the 11 misses is within 2 overall. Where a saved five has an injured starter, wrapTeam keeps the healthy four and
 * fills the gap by overall; this falls back to the top five instead.
 */
export function assumedStarters(players, starterIds = []) {
  const seenHealthy = new Set();
  const healthy = (Array.isArray(players) ? players : []).filter((p) => p && typeof p === "object" && !(p.injuredGames > 0) && !seenHealthy.has(p.id) && seenHealthy.add(p.id));
  // Duplicate saved ids dedupe keeping first occurrence; a deduped saved
  // five under five distinct players falls through to the existing
  // healthy-top-five fallback below -- never the same player twice.
  const seen = new Set();
  const saved = (Array.isArray(starterIds) ? starterIds : [])
    .map((id) => healthy.find((p) => p.id === id))
    .filter((p) => p && !seen.has(p.id) && seen.add(p.id));
  return saved.length >= 5 ? saved.slice(0, 5) : [...healthy].sort((x, y) => ovr(y) - ovr(x)).slice(0, 5);
}

/**
 * @param {{players: object[], starterIds?: string[], coach?: object, name?: string}} team
 * @returns {null|{name, starters, threats, profile, weakDefenders, bench, identity}}
 */
export function scoutOpponent(team) {
  const seenAll = new Set();
  const all = (Array.isArray(team?.players) ? team.players : []).filter((p) => p && typeof p === "object" && !(p.injuredGames > 0) && !seenAll.has(p.id) && seenAll.add(p.id));
  if (all.length < 5) return null;
  const byOvr = [...all].sort((x, y) => ovr(y) - ovr(x));
  const starters = assumedStarters(all, team.starterIds);
  const bench = byOvr.filter((p) => !starters.includes(p));
  const core = byOvr.slice(0, 8); // the people who really play

  const threats = core
    .map((p) => ({ p, t: playerThreat(p) }))
    .sort((x, y) => 0.5 * ovr(y.p) + 0.5 * y.t.offense - (0.5 * ovr(x.p) + 0.5 * x.t.offense))
    .slice(0, 2)
    .map(({ p, t }) => {
      const kind = t.interior >= t.perimeter ? "interior" : "perimeter";
      return {
        id: p.id, name: p.name, pos: p.playPos || p.pos, ovr: ovr(p), kind, level: threatTier(t[kind]), scores: t,
        athleticism: clamp99((a(p, "speed") + a(p, "stamina")) / 2), perimDef: a(p, "perimDef", a(p, "defense")),
        from: kind === "interior" ? `paint ${a(p, "paint")} · strength ${a(p, "strength")} · scoring ${a(p, "scoring")}` : `three ${a(p, "three")} · handle ${a(p, "handle")} · scoring ${a(p, "scoring")}`,
      };
    });

  const top = (f, n = 1) => mean([...core.map(f)].sort((x, y) => y - x).slice(0, n));
  const profile = {
    interiorThreat: clamp99(top((p) => playerThreat(p).interior)),
    perimeterThreat: clamp99(top((p) => playerThreat(p).perimeter)),
    reboundThreat: clamp99(top((p) => a(p, "rebound"), 2)),
    rimProtection: clamp99(top((p) => a(p, "interiorDef", a(p, "defense")))),
    perimeterDefense: clamp99(mean(starters.map((p) => a(p, "perimDef", a(p, "defense"))))),
    shooters: starters.filter((p) => a(p, "catchShoot", a(p, "three")) >= 68).length,
    stamina: clamp99(mean(starters.map((p) => a(p, "stamina")))),
  };
  const weakDefenders = [...starters]
    .map((p) => ({ id: p.id, name: p.name, pos: p.playPos || p.pos, perimDef: a(p, "perimDef", a(p, "defense")), interiorDef: a(p, "interiorDef", a(p, "defense")) }))
    .sort((x, y) => x.perimDef - y.perimDef).slice(0, 2).filter((d) => d.perimDef < 65);
  const tac = team.coach ? coachTactics(team.coach)[0] : null;
  return {
    name: team.name || "?",
    starters: starters.map((p) => p.id),
    threats,
    profile,
    weakDefenders,
    bench: { depth: clamp99(mean(bench.slice(0, 4).map(ovr))), leaderId: [...bench].sort((x, y) => playerThreat(y).offense - playerThreat(x).offense)[0]?.id || null },
    identity: { tacticId: tac?.id || "balanced", fiveOut: profile.shooters >= 4 },
    limits: "card tendencies, not tonight's rotation",
  };
}
