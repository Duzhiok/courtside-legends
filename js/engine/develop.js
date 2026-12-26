/**
 * Offseason development: players age +1 and morph toward their next
 * historical season card (real career arc). Young PG 2012 → 2013 peak climb.
 */
import { careerPhase, estimateAge, PHASE_LABEL } from "../data/careerArc.js";
import { clonePlayer, overall, PLAYERS } from "../data/players.js";
import { playerPrice } from "../data/intangibles.js";
import { MAX_SKILL_SLOTS, pruneAgedSkills } from "../data/skills.js";
import { followRatings } from "../data/prospectCard.js";
import { AGING_CLASS, agingStep } from "../reborn/aging.js";
import { carriedDeltas, developmentModifier } from "./developmentRules.js";

const ATTR_KEYS = [
  "scoring",
  "three",
  "mid",
  "paint",
  "pass",
  "defense",
  "rebound",
  "steal",
  "block",
  "speed",
  "strength",
  "stamina",
  "iq",
  "clutch",
];

/** bref → season cards sorted ascending (built lazily; rebuilds when PLAYERS loads). */
let LADDER = null;
let LADDER_N = -1;

export function invalidateDevelopLadder() {
  LADDER = null;
  LADDER_N = -1;
}

function ensureLadder() {
  const n = PLAYERS?.length || 0;
  if (LADDER && LADDER_N === n && n > 0) return LADDER;
  const map = new Map();
  for (const p of PLAYERS || []) {
    const bref = p?.bref;
    if (!bref) continue;
    if (!map.has(bref)) map.set(bref, []);
    map.get(bref).push(p);
  }
  for (const arr of map.values()) {
    arr.sort((a, b) => Number(a.season) - Number(b.season) || overall(b) - overall(a));
  }
  LADDER = map;
  LADDER_N = n;
  return map;
}

export function historicalLadder(bref) {
  if (!bref) return [];
  return ensureLadder().get(bref) || [];
}

/**
 * Upside vs this card's place on the real career curve.
 * @returns {{ peak:number, peakSeason:number, delta:number, nextSeason:number|null, nextOvr:number|null }|null}
 */
function historicalUpside(player) {
  if (!player?.bref) return null;
  const ladder = historicalLadder(player.bref);
  if (ladder.length < 2) return null;
  const curSeason = Number(player.season) || 0;
  const curOvr = overall(player);
  let peak = curOvr;
  let peakSeason = curSeason;
  for (const c of ladder) {
    if (Number(c.season) < curSeason) continue;
    const o = overall(c);
    if (o > peak) {
      peak = o;
      peakSeason = Number(c.season);
    }
  }
  const next = ladder.find((c) => Number(c.season) > curSeason);
  const delta = peak - curOvr;
  return {
    peak,
    peakSeason,
    delta,
    nextSeason: next ? Number(next.season) : null,
    nextOvr: next ? overall(next) : null,
  };
}

export function historicalUpsideHint(player, lang = "zh") {
  const u = historicalUpside(player);
  if (!u || u.delta < 4) return "";
  const en = lang === "en";
  const nextBit =
    u.nextSeason && u.nextOvr != null
      ? en ? ` · next season's real OVR about ${u.nextOvr} (${u.nextSeason})` : ` · 下季史实约 OVR ${u.nextOvr}（${u.nextSeason}）`
      : "";
  return en
    ? `Peak OVR ${u.peak} (${u.peakSeason}, about +${u.delta})${nextBit}`
    : `潜力峰值 OVR ${u.peak}（${u.peakSeason}，约 +${u.delta}）${nextBit}`;
}

export function priorSalary(p) {
  if (p?._seasonFree) return 0;
  if (p?.salary != null && Number.isFinite(+p.salary)) return Math.max(0, Math.round(+p.salary));
  return playerPrice(p);
}

function seasonProduction(stats) {
  if (!stats?.gp || stats.gp < 8) return 0;
  const gp = stats.gp;
  return stats.pts / gp + (stats.reb || 0) / gp * 0.7 + (stats.ast || 0) / gp * 0.95;
}

/**
 * 休赛期续约报价：打出来 / 能力涨了就会更贵；表现差可略降。
 * @returns {{ salary:number, mult:number, reason:string, paidFromFree:boolean }}
 */
export function computeRenewalSalary(player, { beforeOvr, beforeSalary = 0, stats = null } = {}) {
  const afterOvr = overall(player);
  const base = playerPrice(player);
  const ovrGain = afterOvr - (beforeOvr ?? afterOvr);
  const prod = seasonProduction(stats);
  let mult = 1;
  const bits = [];

  if (ovrGain >= 15) {
    mult += 0.38;
    bits.push("暴涨");
  } else if (ovrGain >= 8) {
    mult += 0.24;
    bits.push("明显成长");
  } else if (ovrGain >= 3) {
    mult += 0.12;
    bits.push("成长");
  } else if (ovrGain > 0) {
    mult += 0.05;
  } else if (ovrGain <= -8) {
    mult -= 0.12;
    bits.push("下滑");
  } else if (ovrGain < 0) {
    mult -= 0.05;
  }

  if (prod >= 36) {
    mult += 0.3;
    bits.push("巨星级产出");
  } else if (prod >= 28) {
    mult += 0.2;
    bits.push("全明星产出");
  } else if (prod >= 20) {
    mult += 0.12;
    bits.push("首发级产出");
  } else if (prod >= 14) {
    mult += 0.06;
    bits.push("轮换打出");
  } else if (stats?.gp >= 40 && prod < 8) {
    mult -= 0.04;
  }

  let salary = Math.round(base * Math.max(0.7, mult));
  const paidFromFree = !!(player._seasonFree && (ovrGain >= 3 || prod >= 14));
  // 曾免费入队但打出来了：转正合同，至少中产起跳
  if (paidFromFree) {
    salary = Math.max(salary, Math.round(55 + afterOvr * 1.1));
    bits.push("免费转正");
  }
  // 续约不低于「旧薪 × 涨幅」，避免打出来了合同反而更便宜
  if (beforeSalary > 0 && (ovrGain > 0 || prod >= 14)) {
    const floorMult = 1 + Math.min(0.45, 0.06 + Math.max(0, ovrGain) * 0.018 + (prod >= 20 ? 0.08 : 0));
    salary = Math.max(salary, Math.round(beforeSalary * floorMult));
  }
  salary = Math.max(paidFromFree || !player._seasonFree ? 28 : 0, Math.min(520, salary));
  if (player._seasonFree && !paidFromFree) salary = 0;

  return {
    salary,
    mult: +mult.toFixed(2),
    reason: bits.length ? bits.join("·") : "平薪续约",
    paidFromFree,
  };
}

function applyRenewal(evolved, prev, stats) {
  const beforeOvr = overall(prev);
  const beforeSal = priorSalary(prev);
  const deal = computeRenewalSalary(evolved, {
    beforeOvr,
    beforeSalary: beforeSal,
    stats,
  });
  if (deal.paidFromFree) {
    evolved._seasonFree = false;
    evolved._seasonSkip = false;
  }
  if (evolved._seasonFree) {
    evolved.salary = 0;
  } else {
    evolved.salary = deal.salary;
  }
  evolved._renewal = {
    before: beforeSal,
    after: evolved.salary,
    mult: deal.mult,
    reason: deal.reason,
  };
  const salBit =
    evolved.salary !== beforeSal
      ? ` · 续约 ¤${beforeSal}→¤${evolved.salary}（${deal.reason}）`
      : ` · 续约 ¤${evolved.salary}`;
  evolved._developNote = `${evolved._developNote || ""}${salBit}`;
  return evolved;
}

function preserveSeasonFlags(target, source) {
  for (const key of ["_seasonFree", "_seasonSkip", "_seasonAuto"]) {
    if (source[key] === undefined) delete target[key];
    else target[key] = source[key];
  }
}

/**
 * B236-C: how a ceilinged card (a generated prospect; his ceilings are his potential, slice B) ages one summer.
 * The old arithmetic below grew every young man on the same fixed attribute set and declined every veteran the
 * same way, so an athletic guard and a skill big had identical trajectories and holes filled like strengths
 * (scripts/measure/prospect-ageing-c.mjs, before: athletic- vs skill-leaning terciles both kept 95% of peak OVR
 * by year 15). Here growth concentrates in the man's own specialisation (an attribute far above his own mean
 * grows fast, a hole barely moves — ceilings still cap it), athletic classes grow slower and peak earlier, and
 * from 25 the measured Reborn per-attribute ageing curves take over (js/reborn/aging.js: wind/engine/legs go
 * first and furthest, shooting/craft/mind hold into the thirties), with the late classes still filling their
 * ceilings until 29. Cards WITHOUT ceilings (historical players
 * past their real cards, old saves, already-drawn classes) never enter here and keep the old arithmetic
 * bit-for-bit (the golden test in tests/prospectPotential.test.js).
 */
const GROWTH_CLASS_FACTOR = { wind: 0.55, legs: 0.55, engine: 0.8, body: 1.0, skill: 1.0, craft: 1.05, mind: 1.05, shooting: 1.05 };
const LATE_CLASSES = new Set(["body", "craft", "mind", "shooting"]);

function typeAwareDelta(player, key, age0, ownMean, rng) {
  const klass = AGING_CLASS[key];
  if (age0 <= 24) {
    let taper = age0 <= 20 ? 1 : age0 === 21 ? 0.95 : age0 === 22 ? 0.9 : age0 === 23 ? 0.8 : 0.7;
    if (age0 >= 23 && (klass === "wind" || klass === "legs")) taper *= 0.5; // explosion peaks first
    const specialisation = Math.max(0.08, Math.min(1.7, 0.3 + (Number(player[key]) - ownMean) / 22));
    return (1.1 + rng() * 3.0) * specialisation * (GROWTH_CLASS_FACTOR[klass] ?? 1) * taper;
  }
  // The curves were measured on rotation players (ratings mostly 65-80); applied flat, a 45 speed would crater
  // like a 90. Scale by level instead: what a man built his game on is what he loses, and a hole floors out —
  // that is what makes an athletic man's late career fall faster than a skill man's, rather than both sliding
  // in parallel (flat curves measured 86% of peak kept for both terciles; level-scaled, they separate).
  const level = Math.max(0.3, Math.min(1.35, (Math.max(0, Number(player[key]) - 35) / 45) ** 1.3));
  const decline = agingStep(key, age0) * level * (0.75 + rng() * 0.5);
  // The late classes keep filling their ceilings to 29, weighted by the same specialisation: a skill man's
  // peak comes years after an athletic man's, whose classes stopped growing at 24 and start declining at 27.
  const specialisation = Math.max(0.08, Math.min(1.7, 0.3 + (Number(player[key]) - ownMean) / 22));
  const lateGrowth = age0 <= 29 && LATE_CLASSES.has(klass) ? (0.3 + rng() * 0.9) * specialisation : 0;
  return decline + lateGrowth;
}

function declineWithoutHistory(player, rng) {
  const p = clonePlayer(player);
  const asDrawn = { ...p };
  const age0 = Number(p.age) || estimateAge(p) || 28;
  const age = age0 + 1;
  p.age = age;
  p.season = (Number(p.season) || 0) + 1;
  p.careerPhase = careerPhase(age);
  p.careerPhaseLabel = PHASE_LABEL[p.careerPhase] || p.careerPhase;
  const phase = p.careerPhase;
  // B236-C: a card carrying ceilings ages by type (above); any other card keeps the arithmetic below exactly.
  const typeAware = ATTR_KEYS.some((k) => Number.isFinite(Number(p.ceilings?.[k])));
  const present = ATTR_KEYS.filter((k) => p[k] != null);
  const ownMean = present.length ? present.reduce((s, k) => s + Number(p[k]), 0) / present.length : 0;
  for (const k of ATTR_KEYS) {
    if (p[k] == null) continue;
    let d = 0;
    if (typeAware) {
      d = typeAwareDelta(p, k, age0, ownMean, rng);
    } else if (phase === "prospect" || phase === "ascending") {
      if (["scoring", "three", "mid", "paint", "defense", "iq", "pass"].includes(k)) d = 1 + rng() * 2;
      if (k === "speed" || k === "stamina") d = 0.5;
    } else if (phase === "prime") {
      d = (rng() - 0.45) * 1.5;
    } else if (phase === "veteran") {
      if (["speed", "stamina", "steal"].includes(k)) d = -2 - rng() * 2;
      if (["iq", "pass", "clutch", "mid"].includes(k)) d = 0.5 + rng();
    } else {
      if (["speed", "stamina", "steal", "paint", "scoring"].includes(k)) d = -3 - rng() * 2;
      if (["iq", "clutch"].includes(k)) d = 0.5;
    }
    let value = Math.max(10, Math.min(99, Math.round(Number(p[k]) + d)));
    // B236-B: a generated Career card carries per-attribute ceilings (his potential, stamped at generation); yearly
    // development never grows him past them. Decline is untouched, and a ceiling below where he already is (an old save,
    // a hand-edited card) never forces him down. Cards without ceilings keep the old arithmetic exactly.
    const ceiling = Number(p.ceilings?.[k]);
    if (Number.isFinite(ceiling)) value = Math.min(value, Math.max(Number(p[k]), ceiling));
    p[k] = value;
  }
  followRatings(p, asDrawn);   // the engine reads the percentages and sub-attributes: they age with the ratings
  p._developedFrom = player.season;
  p._developNote = "无后续史实赛季 · 按年龄曲线调整";
  preserveSeasonFlags(p, player);
  pruneAgedSkills(p);
  if (p.skillsLost?.length) {
    p._developNote += ` · 失去技能 ${p.skillsLost.slice(-3).join("/")}`;
  }
  return p;
}

/**
 * Advance one roster player by one year along historical career when possible.
 * Keeps free-agent / skip flags; merges award skills with next card's skills.
 */
export function advancePlayerOneYear(player, { rng = Math.random } = {}) {
  if (!player) return player;
  const ladder = historicalLadder(player.bref);
  const curSeason = Number(player.season) || 0;
  const nextCard = ladder.find((c) => Number(c.season) > curSeason);
  if (!nextCard) return declineWithoutHistory(player, rng);

  const evolved = clonePlayer(nextCard);
  const beforeOvr = overall(player);
  preserveSeasonFlags(evolved, player);
  if (player.contract && typeof player.contract === "object") {
    evolved.contract = structuredClone(player.contract);
    evolved.salary = evolved.contract.salary;
  }
  // 只保留下一年卡自带技能 + 上一年仍达标的非运动技能，避免老年卡被巅峰技能“粘回去”
  const merged = new Set([...(evolved.skills || [])]);
  for (const id of player.skills || []) {
    if (!merged.has(id)) merged.add(id);
  }
  // A card holds MAX_SKILL_SLOTS (this used to say 6: a full card silently lost its 7th skill every
  // rollover, and an in-game epiphany is exactly the kind of skill that lands last).
  evolved.skills = [...merged].slice(0, MAX_SKILL_SLOTS);
  pruneAgedSkills(evolved);
  evolved._developedFrom = player.season;
  evolved._developBeforeOvr = beforeOvr;
  evolved._developAfterOvr = overall(evolved);
  const lostBit =
    evolved.skillsLost?.length &&
    !(player.skills || []).every((s) => (evolved.skills || []).includes(s))
      ? ` · 衰老掉技 ${evolved.skillsLost.filter((s) => (player.skills || []).includes(s)).slice(0, 3).join("/")}`
      : "";
  evolved._developNote =
    (evolved._developAfterOvr >= beforeOvr
      ? `史实成长 ${player.season}→${evolved.season} · OVR ${beforeOvr}→${evolved._developAfterOvr}`
      : `史实曲线 ${player.season}→${evolved.season} · OVR ${beforeOvr}→${evolved._developAfterOvr}`) +
    lostBit;
  return evolved;
}

/**
 * Has he played his last season? A man whose real career goes on (a later card exists) never retires here; one whose real career is over is done at
 * 40, or at 36 once he is under 45. `evolved` is his new-season card, `prior` the card he had.
 */
export function retiresAfterYear(evolved, prior) {
  const hasFutureCard = historicalLadder(prior.bref).some((card) => Number(card.season) > Number(prior.season));
  return !hasFutureCard && (Number(evolved.age) >= 40 || (Number(evolved.age) >= 36 && overall(evolved) < 45));
}

/**
 * A year for a man who did not play (an unsigned free agent). Same clock as everyone (the real next card or the age curve), but no game and no
 * training backed it, so a year that would have made him better is not credited: each rating is the lower of last year's and this year's, and so are
 * his anchored rating and his box-score line. A year that keeps or lowers his rating goes exactly as the clock says. His percentages and sub-attributes follow.
 */
export function advanceFreeAgentOneYear(player, { rng = Math.random } = {}) {
  const evolved = advancePlayerOneYear(player, { rng });
  if (!evolved || evolved === player) return evolved;
  // Only a year that would have made him BETTER is held back. A year that keeps or lowers his rating goes exactly as the clock says (no extra decline).
  if (overall(evolved) <= overall(player)) return evolved;
  const asDrawn = { ...evolved };
  let held = 0;
  for (const key of ATTR_KEYS) {
    const before = Number(player[key]);
    const after = Number(evolved[key]);
    if (Number.isFinite(before) && Number.isFinite(after) && after > before) {
      evolved[key] = before;
      held += after - before;
    }
  }
  // A real card's overall() is its anchored 2K rating, not a formula of the ratings above: hold that too, or the held ratings change nothing he is rated.
  const before2k = Number(player.ovr2k);
  const after2k = Number(evolved.ovr2k);
  const holdsRating = Number.isFinite(before2k) && Number.isFinite(after2k) && after2k > before2k;
  if (holdsRating) {
    evolved.ovr2k = before2k;
    held += after2k - before2k;
  }
  // overall() also floors a card by its season's box-score line (`raw`). The new card's line is a season he did not play: his last real production is the old one.
  if (overall(evolved) > overall(player) && player.raw) {
    evolved.raw = { ...player.raw };
    held += 1;
  }
  if (held > 0) {
    followRatings(evolved, asDrawn);
    evolved._developAfterOvr = overall(evolved);
    evolved._developNote = `${evolved._developNote || ""} · 无出场，成长未兑现`;
  }
  return evolved;
}

/**
 * Develop every roster in the league; renews salaries (stars who played well cost more).
 * Returns change log for user team.
 *
 * `contracts` (GM4-S1, only a career built with the rule): `{ settle(card, ctx) -> new contract | null, leavers: [] }`. When a deal runs out the club's own
 * renewal prices the man as always, then `settle` decides: a new contract, or null and he walks (his new-season card is pushed to `leavers`). Left out,
 * this step is exactly what it was.
 */
export function developLeagueRosters(
  st,
  { rng = Math.random, developmentPlans = {}, growth = {}, contracts = null } = {},
) {
  if (
    !developmentPlans ||
    typeof developmentPlans !== "object" ||
    Array.isArray(developmentPlans)
  ) {
    throw new TypeError("developmentPlans must be an object");
  }
  if (!growth || typeof growth !== "object" || Array.isArray(growth)) {
    throw new TypeError("growth must be an object");
  }
  const userRoster = st?.teams?.[st.userTeamId]?.players || [];
  const rosterByBref = new Map(userRoster.map((player) => [player.bref, player]));
  const rosterBrefs = [...rosterByBref.keys()];
  for (const [bref, plan] of Object.entries(developmentPlans)) {
    if (typeof bref !== "string" || bref.trim() === "") {
      throw new TypeError("development plan bref must be a non-empty string");
    }
    developmentModifier(rosterByBref.get(bref) || {}, plan, {});
  }

  const log = [];
  const teams = st?.teams || {};
  for (const tid of Object.keys(teams)) {
    const team = teams[tid];
    if (!team?.players?.length) continue;
    const nextPlayers = [];
    for (const p of team.players) {
      if (Number(p.season) > Number(st.year)) {
        nextPlayers.push(p);
        continue;
      }
      const before = overall(p);
      const beforeSal = priorSalary(p);
      const statsKey = `${tid}:${p.id}`;
      const stats = st.playerSeason?.[statsKey]?.stats || null;
      let evolved = advancePlayerOneYear(p, { rng });
      if (Number(p._draftYear) < Number(st.year)) {
        delete evolved._rookie;
      }
      if (p.contract && typeof p.contract === "object") {
        evolved.contract = structuredClone(p.contract);
        const signedThisOffseason =
          Number.isInteger(evolved.contract.signedYear) &&
          evolved.contract.signedYear === Number(st.year);
        if (
          !signedThisOffseason &&
          Number.isFinite(evolved.contract.yearsRemaining) &&
          evolved.contract.yearsRemaining > 0
        ) {
          evolved.contract.yearsRemaining = Math.max(
            0,
            evolved.contract.yearsRemaining - 1,
          );
        }
        if (
          Number.isFinite(evolved.contract.yearsRemaining) &&
          evolved.contract.yearsRemaining === 0
        ) {
          evolved = applyRenewal(evolved, p, stats);
          evolved.contract.salary = evolved.salary;
          if (contracts) {
            const renewed = contracts.settle(evolved, { teamId: tid, year: st.year, seed: st.seed });
            if (renewed) Object.assign(evolved, { contract: renewed, salary: renewed.salary });
            else evolved._leaving = true;
          }
        } else if (Number.isFinite(evolved.contract.salary)) {
          evolved.salary = evolved.contract.salary;
        }
      } else {
        evolved = applyRenewal(evolved, p, stats);
      }
      delete evolved._developmentPlan;
      delete evolved._developmentEffects;
      // C2: part of this season's in-game growth survives into the new year's real card. Applies to
      // any team's player (a traded-away player keeps what he earned), only for this season's entries.
      const realCard = { ...evolved };   // as drawn: the carried growth and the plan below move ratings, followRatings moves what the engine reads
      for (const [attribute, amount] of Object.entries(carriedDeltas(growth[p.bref], st.year))) {
        evolved[attribute] = Math.min(99, Number(evolved[attribute] ?? 10) + amount);
      }
      let appliedPlan = null;
      let developmentEffects = null;
      if (tid === st.userTeamId && developmentPlans[p.bref]) {
        appliedPlan = structuredClone(developmentPlans[p.bref]);
        const mentor = appliedPlan.mentorBref
          ? rosterByBref.get(appliedPlan.mentorBref) || null
          : null;
        developmentEffects = developmentModifier(evolved, appliedPlan, {
          averageMinutes:
            stats?.gp > 0 && Number.isFinite(Number(stats.min))
              ? Number(stats.min) / Number(stats.gp)
              : 0,
          morale:
            p.morale !== null &&
            p.morale !== "" &&
            Number.isFinite(Number(p.morale))
              ? Number(p.morale)
              : 50,
          injured: Number(p.injuredGames) > 0 || Boolean(p.injuryStatus),
          roleStable:
            p._developmentPlan?.role === appliedPlan.role ||
            p.roleExpectation === appliedPlan.role,
          mentor,
          rosterBrefs,
        });
        for (const [attribute, delta] of Object.entries(
          developmentEffects.attributeDeltas,
        )) {
          evolved[attribute] = Math.max(
            10,
            Math.min(99, Number(evolved[attribute] ?? 10) + Number(delta)),
          );
        }
        evolved._developmentPlan = appliedPlan;
        evolved._developmentEffects = structuredClone(developmentEffects);
        if (appliedPlan.source === "manual" || !p._roleManual) {
          evolved.roleExpectation = appliedPlan.role;
        }
        const morale =
          p.morale !== null &&
          p.morale !== "" &&
          Number.isFinite(Number(p.morale))
            ? Number(p.morale)
            : 50;
        evolved.morale = Math.max(
          0,
          Math.min(100, morale + developmentEffects.moraleDelta),
        );
        evolved.intangibles = { ...(evolved.intangibles || {}) };
        const injuryRisk = Number(evolved.intangibles.injuryRisk);
        evolved.intangibles.injuryRisk = Math.max(
          0,
          Math.min(
            100,
            (Number.isFinite(injuryRisk) ? injuryRisk : 40)
              + developmentEffects.injuryRiskDelta,
          ),
        );
        evolved._developNote = `${evolved._developNote || ""} · 训练 +${developmentEffects.totalPoints}`;
      }
      followRatings(evolved, realCard);
      const after = overall(evolved);
      if (evolved._developAfterOvr !== undefined) {
        evolved._developAfterOvr = after;
        evolved._developNote = String(evolved._developNote || "").replace(
          /OVR (\d+)→(\d+)/,
          `OVR $1→${after}`,
        );
      }
      const retired = retiresAfterYear(evolved, p);
      const leaving = evolved._leaving === true;
      delete evolved._leaving;
      if (leaving && !retired) contracts.leavers.push(evolved);
      else if (!retired) nextPlayers.push(evolved);
      if (tid === st.userTeamId) {
        log.push({
          id: evolved.id,
          name: evolved.name,
          bref: evolved.bref,
          fromSeason: p.season,
          toSeason: evolved.season,
          before,
          after,
          delta: after - before,
          salaryBefore: beforeSal,
          salaryAfter: evolved.salary ?? 0,
          renewal: evolved._renewal?.reason || "",
          note: evolved._developNote || "",
          plan: appliedPlan,
          effects: developmentEffects,
          retired,
          ...(leaving ? { left: true } : {}),
        });
      }
    }
    team.players = nextPlayers;
  }
  log.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || b.salaryAfter - a.salaryAfter);
  return log;
}
