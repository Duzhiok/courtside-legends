// Star Surge (experimental, ?exp=surge; docs/implementation/GAMEPLAY-EXPLORATION-PLAN.md step 1). A personal meter that FILLS from what the hero really does in
// the game (he scores, he creates, he steals, he blocks; a turnover or a miss drains it) and, when full, lets him take the game over for a few possessions:
// the ball is his on every one of his team's possessions, his own shots get a small lift (never above the engine's normal caps), and each possession
// costs him fatigue, which the engine already turns into worse play. It is a trade, not a gift: more of the ball and a shot at a hot stretch against
// a tired star and a team that stopped moving the ball. GameSim still decides every shot; the only thing this module touches in it is `sim.surge`.
//
// The meter starts empty every game (it is earned in this game), nothing here rolls dice, and with the experiment off none of this exists.
// Pure rules + a per-step tracker in the pattern of decided.js (`before()`, the step, `after()`).
import { clamp } from "../core/seededRandom.js";
import { isDecided } from "./decided.js";
import { CHARGE_BY_KIND, KIND_WORDS, STRETCH } from "./takeoverKind.js";

/** Full is 12 because the heroes this game makes are quiet (a starter's median night charges 11): measured, 38% / 30% (starter / rotation) of games fill it at 10, 25% / 28% at 14, 15% / 18% at 20. */
export const SURGE_FULL = 12;
/** His team's possessions the surge lasts. */
export const SURGE_POSSESSIONS = 5;
/** Added to the make probability of HIS shots in a surge possession (before the engine's own caps; a signature proc, by contrast, lifts the caps). */
export const SURGE_MAKE_BOOST = 0.06; // measured: with 0 the team LOSES a little when he takes over (-0.26 pts a surge), with 0.06 it breaks even (+0.07); most of the effect is the ball itself, +3.3 shots
/** Fatigue added to him at the start of each surge possession. */
export const SURGE_FATIGUE = 4;
/** Steps (a step is one possession of either side) after a "not yet" before he is asked again. */
export const SURGE_REASK_STEPS = 12;
/** What the hero's own line charges (per counting stat). Misses and turnovers drain, so chucking does not fill it. */
export const CHARGE = CHARGE_BY_KIND.scoring; // AS7: the other kinds charge from their own evidence (takeoverKind.js); a scorer's is this, unchanged

const COUNTS = ["pts", "fgm", "fga", "ast", "stl", "blk", "tov", "reb"];
const round1 = (n) => Math.round(n * 10) / 10;

/** The charge a stretch of his line is worth (can be negative). `d` holds the counting-stat differences. */
export function chargeOf(d, kind = "scoring") {
  const w = CHARGE_BY_KIND[kind] || CHARGE;
  return d.pts * w.pts + d.ast * w.ast + d.stl * w.stl + d.blk * w.blk + (d.reb || 0) * w.reb + d.tov * w.tov + Math.max(0, d.fga - d.fgm) * w.miss;
}

/** Automatic mode: he uses it once it is full, unless the game is already decided, and not before the game has had a chance to matter. */
export const wantsSurge = (sim) => !isDecided(sim) && (sim.quarter >= 3 || Math.abs((sim.score?.home || 0) - (sim.score?.away || 0)) <= 12);

/** `tuning` overrides the constants above for ONE meter: for measurement sweeps and tests, never set by the game. */
export function createSurgeMeter(sim, playerId, { startLevel = 0, tuning = {}, kind = "scoring", rivalry = null } = {}) {
  if (!STRETCH[kind] && kind !== "scoring") kind = "scoring"; // an unknown kind is the Surge as it has always been
  // #6 S2 (?exp=rivalry, inside ?exp=surge): `rivalry` = { rivalIds } — the sim ids of tonight's rivals. While one of them is on the
  // floor, the meter charges double from what the hero really does. It is his own kind's charge table (a defender's steals still
  // build a defender's stretch, never a scorer's), and the full-slot threshold, the effects and the engine rules are untouched.
  const rivalIds = Array.isArray(rivalry?.rivalIds) ? rivalry.rivalIds.filter(Boolean) : [];
  const oppSide = () => (sim.youSide === "home" ? sim.away : sim.home);
  const rivalOnCourt = () => rivalIds.length > 0 && (oppSide().onCourt || []).some((p) => rivalIds.includes(p.id));
  const T = { full: SURGE_FULL, makeBoost: SURGE_MAKE_BOOST, fatigue: SURGE_FATIGUE, possessions: STRETCH[kind]?.possessions ?? SURGE_POSSESSIONS, ...tuning };
  // AS7: a scorer's stretch is `sim.surge` (the engine gives him the ball); every other kind is `sim.stretch`, driven from the outside (takeoverKind.js).
  const live_ = () => (kind === "scoring" ? sim.surge : sim.stretch);
  const side = () => (sim.youSide === "home" ? sim.home : sim.away);
  const me = () => side().roster?.find((p) => p.id === playerId);
  const snapshot = () => Object.fromEntries(COUNTS.map((k) => [k, Number(me()?.stats?.[k]) || 0]));
  const diff = (a, b) => Object.fromEntries(COUNTS.map((k) => [k, a[k] - b[k]]));
  const surging = () => !!live_() && live_().left > 0;
  let level = clamp(startLevel, 0, T.full);
  let charged = 0; // what the game paid in, before the cap (a measurement of the pace, not a rule)
  let before = null;
  let wasSurging = false;
  let cooldown = 0;
  let live = null; // the surge in progress: where and from what it started
  let lastLeft = T.possessions; // how many it still had when we last saw it (the engine drops it when he leaves the floor)
  const uses = [];

  const close = () => {
    const played = T.possessions - lastLeft;
    // The engine took him off before one of its possessions was his (a sub at the start of the step): nothing was spent, so the meter is given back.
    if (played <= 0) level = T.full;
    else {
      const d = diff(snapshot(), live.start);
      uses.push({ quarter: live.quarter, clock: live.clock, possessions: played, pts: d.pts, fgm: d.fgm, fga: d.fga, tov: d.tov, ...(kind === "scoring" ? {} : { kind, ast: d.ast, stl: d.stl, blk: d.blk, reb: d.reb }) }); // a scorer's record is what it always was
    }
    live = null;
  };

  return {
    before() {
      before = snapshot();
      wasSurging = surging();
    },
    after() {
      if (before && !wasSurging) {
        const c = chargeOf(diff(snapshot(), before), kind);
        // #6 S2: a rivalry game charges double from real play while the rival is on the floor — the same charge, both ways,
        // so a miss or a turnover against him drains double too. Off the floor, or without a rival, the charge is what it was.
        const chargedNow = rivalOnCourt() ? c * 2 : c;
        if (chargedNow > 0) charged += chargedNow;
        level = clamp(level + chargedNow, 0, T.full);
      }
      if (cooldown > 0) cooldown -= 1;
      if (live && live_()) lastLeft = live_().left;
      if (live && !surging()) close();
    },
    level: () => level,
    surging,
    /** Full, not already running, he is on the floor, and the game is not decided. (The driver adds: it is his team's possession.) */
    ready: () => level >= T.full && !surging() && cooldown === 0 && !isDecided(sim) && !!side().onCourt?.some((p) => p.id === playerId),
    /** "Not yet": he keeps the full meter and is asked again a few possessions later. */
    declined: () => { cooldown = SURGE_REASK_STEPS; },
    activate() {
      if (kind === "scoring") sim.surge = { playerId, left: T.possessions, makeBoost: T.makeBoost, fatigue: T.fatigue };
      else sim.stretch = { kind, playerId, left: T.possessions, fatigue: T.fatigue, armed: false };
      level = 0;
      lastLeft = T.possessions;
      live = { quarter: sim.quarter, clock: Math.round(Number(sim.clock) || 0), start: snapshot() };
    },
    /** What the report needs: each surge with what he did in it, where the meter ended, and what the game paid in. */
    tuning: T,
    kind,
    result: () => ({ ...(kind === "scoring" ? {} : { kind }), uses: [...uses], level: Math.round(level), full: T.full, charged: round1(charged) }),
  };
}

/** The post-game lines for the card: what he did with it, or that it was full and he never used it. [] when nothing happened worth saying. */
export function describeSurge(surge, lang = "zh") {
  if (!surge) return [];
  const en = lang === "en";
  const lines = surge.uses.map((u) => {
    const q = u.quarter <= 4 ? `Q${u.quarter}` : `OT${u.quarter - 4}`;
    const k = u.kind || "scoring";
    if (k === "scoring") {
      const shots = `${u.fgm}/${u.fga}`;
      return en
        ? `Star Surge: you took the game over in ${q} — ${u.possessions} possessions, ${u.pts} points on ${shots} shooting${u.tov ? `, ${u.tov} turnover${u.tov > 1 ? "s" : ""}` : ""}.`
        : `球星爆发：${q}你接管了比赛——${u.possessions} 个回合，${shots} 命中拿下 ${u.pts} 分${u.tov ? `，${u.tov} 次失误` : ""}。`;
    }
    const name = KIND_WORDS[k]?.[en ? "en" : "zh"] || k;
    const got = {
      playmaking: en ? `${u.ast || 0} assists` : `${u.ast || 0} 次助攻`,
      perimeter: en ? `${u.stl || 0} steals` : `${u.stl || 0} 次抢断`,
      rim: en ? `${u.blk || 0} blocks, ${u.reb || 0} rebounds` : `${u.blk || 0} 次盖帽、${u.reb || 0} 个篮板`,
      glass: en ? `${u.reb || 0} rebounds` : `${u.reb || 0} 个篮板`,
    }[k];
    return en ? `${name}: ${q}, ${u.possessions} possessions of it — ${got}.` : `${name}：${q}，持续 ${u.possessions} 个回合——${got}。`;
  });
  if (surge.level >= (surge.full ?? SURGE_FULL)) {
    const name = KIND_WORDS[surge.kind || "scoring"]?.[en ? "en" : "zh"] || "";
    lines.push(en ? `${surge.kind && surge.kind !== "scoring" ? name : "Star Surge"} was full at the final buzzer: you never used it.` : `终场哨响时${surge.kind && surge.kind !== "scoring" ? name : "球星爆发"}已经充满：你没有用它。`);
  }
  return lines;
}
