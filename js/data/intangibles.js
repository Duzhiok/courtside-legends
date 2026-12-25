/**
 * 能力值体现不出的「暗属性」——不进 OVR，但强烈影响模拟。
 * 同一张赛季卡用 bref+season 稳定随机，保证可复现。
 */
import { careerArcIntangibleBias, estimateAge } from "./careerArc.js";
import { rand } from "../core/rng.js";
import { clamp } from "../core/seededRandom.js";
import { memoize } from "../core/memo.js";

// Corrupt-input guards (B374/B375): only records, strings, arrays and
// finite numbers are read; anything else falls back to the existing
// defaults instead of coercing ("100"/Infinity/true, substring
// preferred/needs/skills, throwing-toString name/style, prototype-key
// bref lookups) into a fabricated fit/score/bonus/price/result.
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const finiteOr = (v, d) => (Number.isFinite(v) ? v : d);
const strOr = (v) => (typeof v === "string" ? v : "");
/** Existing `field || d` default semantics, finite numbers only (0 still defaults). */
const statOr = (v, d) => finiteOr(v, 0) || d;
const rawOf = (player) => (isRecord(player.raw) ? player.raw : {});
const personalityOf = (player) => (isRecord(player.personality) ? player.personality : {});
const hasSkill = (player, skill) => Array.isArray(player.skills) && player.skills.includes(skill);
/** Own-key bump lookup: a prototype-key bref ("constructor") reads as no bump. */
const bumpOf = (table, bref) => (bref && Object.hasOwn(table, bref) ? table[bref] : 0);
const nameOf = (player) => `${strOr(player.nameEn)} ${strOr(player.name)}`.toLowerCase();

const INTANGIBLE_DEFS = {
  gravity: { name: "引力", desc: "吸引协防，给队友创造空位" },
  shotCreation: { name: "自主造投", desc: "强干扰下仍能挤出出手" },
  toughness: { name: "硬气", desc: "高疲劳时仍能维持效率" },
  leadership: { name: "领袖气场", desc: "在场抬升全队士气与专注" },
  motor: { name: "马达", desc: "二次争抢、回防更积极" },
  composure: { name: "抗压冷静", desc: "关键回合降低失误" },
  killerInstinct: { name: "杀手本能", desc: "分差胶着/末节命中加成" },
  switchability: { name: "换防弹性", desc: "防错位不至于崩盘" },
  chemistryMagnet: { name: "化学反应核", desc: "在场显著提升阵容化学反应" },
  clutchVision: { name: "决胜视野", desc: "关键球更容易找到最优选择" },
  /** 越高越容易在晋级赛中受伤缺阵（波尔津吉斯类） */
  injuryRisk: { name: "伤病风险", desc: "晋级赛连续作战时更容易受伤缺席" },
  /** 真实比赛影响力——纸面数据体现不出；妖人高、高薪低能低 */
  winningImpact: { name: "致胜成色", desc: "关键球与体系贡献，决定贵不贵是否好用" },
  /** 隐藏上限——纸面巨星若此项低，会被拖成「看起来强、打起来一般」；对的体系可部分解锁 */
  ceiling: { name: "隐藏上限", desc: "限制纸面→效率；高薪低能在对口体系/教练下可解锁接近身价" },
  /** 持球依赖——越高越需要球权才能发挥（威少类）；可把另一人设无球化解 */
  ballNeed: {
    name: "持球依赖",
    desc: "需要控球发动才有效；双核同场可把一人设成无球定点，不必硬冲突",
  },
  /** 无球能力——越高越能在旁观者角色里开火（汤普森/科沃尔类） */
  offBall: {
    name: "无球能力",
    desc: "离球跑位、接球就投、空切；有大核时吃香。无球能力差时设无球仍可共存，但火力会被间接削弱",
  },
  /** 体系适配——妖人普遍高；高薪低能偏低，更挑教练与战术 */
  systemAdapt: { name: "体系适配", desc: "换体系仍能贡献的能力；吉诺比利类高，恩比德类更挑体系" },
};

/** 持球大核 / 球权饥渴 */
export const BALL_HOG_BREF = {
  westbru01: 28, // Westbrook
  doncilu01: 26, // Doncic
  hardeja01: 24, // Harden
  irvinky01: 18,
  iversal01: 22,
  paulch01: 16,
  foxde01: 17,
  moranja01: 15,
  youngtr01: 20,
  lillada01: 17,
  walljo01: 16,
  rosede01: 18,
  bryanko01: 14,
  jordami01: 12,
  onealsh01: 10,
};

/** 无球射手 / 体系齿轮 */
export const OFF_BALL_BREF = {
  thompkl01: 22, // Klay
  korveky01: 24,
  redicjj01: 20,
  bowenbr01: 18,
  allenra02: 16,
  millspa01: 10,
  greendr01: 8, // Dray more connector but off-ball gravity
  horfoal01: 12,
  ginobem01: 14,
  belinma01: 16,
  batumni01: 12,
  harrito02: 11,
  duranke01: 18, // KD: catch-and-shoot / size spacer — true plug-and-play
  jamesle01: 6, // can play off-ball but prefers creation
  antetgi01: 5,
};

/**
 * Approximate league-average salary by season (USD, nominal).
 * Used only as a relative scale for market pricing — not real payroll data.
 */
const LEAGUE_AVG_SALARY = [
  [1955, 8000],
  [1965, 18000],
  [1975, 90000],
  [1985, 350000],
  [1990, 750000],
  [1995, 1800000],
  [2000, 3200000],
  [2005, 4500000],
  [2010, 5300000],
  [2015, 5000000],
  [2017, 7100000],
  [2019, 8300000],
  [2021, 9100000],
  [2023, 11000000],
  [2025, 12500000],
];

/** 妖人候选加成：只有够高才会进「妖人」档（其余只是略便宜的好轮换） */
export const BARGAIN_BREF = {
  ginobem01: 22, // Manu
  bowenbr01: 18,
  battish01: 16,
  korveky01: 15,
  parketo01: 15, // Tony Parker
  belinma01: 14,
  millspa01: 13,
  arizatr01: 13,
  lowryky01: 12,
  crowdja01: 11,
  fishede01: 10,
  conlemi01: 10,
  dragigo01: 9,
  millspa02: 9,
  hilarne01: 9,
  billuro01: 8,
  ibakase01: 8,
  greenege02: 8,
  nashst01: 7,
  allenra02: 6,
};

/** 高薪低能 / 纸面强上限低：恩比德、Fox 等 */
export const OVERPAID_BREF = {
  embiijo01: 20,
  foxde01: 22, // De'Aaron Fox
  westbru01: 16,
  walljo01: 14,
  simmobe01: 18,
  aytonde01: 17,
  wisemja01: 19,
  fultzma01: 18,
  wiggian01: 12, // early max years
  irvinky01: 10,
  russeda01: 11,
  ballla01: 12,
  smithja08: 10, // Jabari late?
  porzikr01: 8, // also glass — expensive when healthy on paper
  bambamo01: 14,
};

/** Known fragile / load-managed stars — bref id → risk bump */
export const GLASS_CANNON_BREF = {
  porzikr01: 32, // Kristaps Porzingis
  embiijo01: 24, // Joel Embiid — 每赛季十几场缺席，玻璃人证据最慢性的之一
  davisan02: 16,
  rosede01: 26,
  griffbl01: 17,
  walljo01: 20,
  bargnan01: 14,
  mingya01: 22,
  willizi01: 19, // Zion
  wembavi01: 15,
  leonaka01: 14, // Kawhi load management
  duranke01: 12,
  ilyaser01: 16,
  gasolpa01: 10,
  cityge01: 12,
  boshch01: 14,
  oquinky01: 13,
  bolbo01: 18,
  livinsh01: 11,
};

for (const table of [BALL_HOG_BREF, OFF_BALL_BREF, BARGAIN_BREF, OVERPAID_BREF, GLASS_CANNON_BREF]) {
  Object.freeze(table);
}
for (const def of Object.values(INTANGIBLE_DEFS)) Object.freeze(def);
Object.freeze(INTANGIBLE_DEFS);

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rnd(seed, i) {
  let x = (seed + i * 9973) >>> 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return (x >>> 0) / 4294967296;
}

/** Attach intangibles object (0–99) onto a player card. */
export function attachIntangibles(player) {
  if (!isRecord(player)) return player;
  const bref = strOr(player.bref);
  // Seed parts keep the historical template shape for valid/missing
  // identity fields ("undefined" for an absent id/season/name) so valid
  // cards stay byte-identical; only corrupt objects read as empty.
  const seedPart = (v, ok) => (ok ? v : v == null ? String(v) : "");
  const id = seedPart(player.id, typeof player.id === "string" || Number.isFinite(player.id));
  const season = seedPart(player.season, Number.isFinite(player.season));
  const seedName = seedPart(player.name, typeof player.name === "string");
  const seed = hashSeed(`${bref || id}|${season}|${seedName}`);
  const base = (key, bias = 50) => clamp(Math.round(bias + (rnd(seed, key.length + bias) - 0.5) * 40), 15, 96);
  const raw = rawOf(player);
  const personality = personalityOf(player);
  const age = finiteOr(player.age, finiteOr(estimateAge({ bref, season: finiteOr(player.season, undefined) }), 26));
  const arcBias = careerArcIntangibleBias(age);

  // Injury risk: low stamina / sparse GP seasons / known glass bodies.
  // A low-GP season means fragility when you're young; after 35 it mostly
  // means role decline / farewell (Iguodala 2023: 8 games at 38 is not a
  // glass body — 15 prior seasons of 62+ games).
  const gp = finiteOr(raw.gp, 70);
  const mpg = finiteOr(raw.mpg, 20);
  const glassBump = glassBumpFor(player);
  const gpTerm = gp < 50 ? (50 - gp) * 0.35 * (age >= 35 ? 0.25 : 1) : 0;
  let injuryBias =
    38 +
    (100 - statOr(player.stamina, 50)) * 0.25 +
    (100 - statOr(player.strength, 50)) * 0.08 +
    gpTerm +
    (mpg > 34 && gp < 60 ? 12 : 0) +
    glassBump;

  const bargainBump = bargainBumpFor(player);
  const overpaidBump = overpaidBumpFor(player);
  const ppg = finiteOr(raw.ppg, 0);
  const apg = finiteOr(raw.apg, 0);
  const tpg = finiteOr(raw.tpg, 2);
  // Efficiency proxy: scoring + playmaking per turnover / minutes
  const eff =
    (ppg + apg * 1.2 + statOr(raw.spg, 0) * 1.5 + statOr(raw.bpg, 0) * 1.2) /
    Math.max(mpg / 36, 0.35);

  // Winning impact: not the same as box-score OVR
  let impactBias =
    42 +
    eff * 4.5 +
    statOr(player.iq, 50) * 0.12 +
    statOr(personality.team, 50) * 0.1 -
    tpg * 2.5 -
    glassBump * 0.25 +
    bargainBump * 0.9 -
    overpaidBump * 0.85;

  // Ceiling: paper stars with drama/availability/ego get capped
  let ceilingBias =
    55 +
    statOr(player.iq, 50) * 0.15 +
    statOr(player.stamina, 50) * 0.12 +
    bargainBump * 0.35 -
    overpaidBump * 1.1 -
    glassBump * 0.35 -
    Math.max(0, statOr(personality.ego, 50) - 70) * 0.35;

  const intangibles = {
    gravity: base("gravity", 40 + statOr(player.scoring, 50) * 0.25 + statOr(player.three, 40) * 0.15),
    shotCreation: base("shot", 35 + statOr(player.scoring, 50) * 0.35 + statOr(player.mid, 50) * 0.1),
    toughness: base("tough", 45 + statOr(player.strength, 50) * 0.2 + statOr(player.stamina, 50) * 0.15),
    leadership: base("lead", 40 + statOr(personality.team, 50) * 0.25 + statOr(player.iq, 50) * 0.15),
    motor: base("motor", 45 + statOr(player.steal, 40) * 0.15 + statOr(player.rebound, 50) * 0.15),
    composure: base("comp", 40 + statOr(personality.calm, 50) * 0.35 + statOr(player.iq, 50) * 0.1),
    killerInstinct: base("kill", 40 + statOr(player.clutch, 50) * 0.4),
    switchability: base("sw", 40 + statOr(player.defense, 50) * 0.2 + statOr(player.speed, 50) * 0.2),
    chemistryMagnet: base("chem", 40 + statOr(player.pass, 50) * 0.2 + statOr(personality.team, 50) * 0.25),
    clutchVision: base("vision", 40 + statOr(player.pass, 50) * 0.25 + statOr(player.iq, 50) * 0.25),
    injuryRisk: base("inj", injuryBias),
    winningImpact: base("win", impactBias),
    ceiling: base("ceil", ceilingBias),
    // Tighter RNG for role attrs — too much noise breaks dual-core clash detection
    ballNeed: clamp(Math.round(ballNeedBiasFor(player, ppg, apg, tpg, mpg) + (rnd(seed, 11) - 0.5) * 12), 15, 96),
    offBall: clamp(Math.round(offBallBiasFor(player, ppg, apg) + (rnd(seed, 13) - 0.5) * 12), 15, 96),
    systemAdapt: clamp(
      Math.round(systemAdaptBiasFor(player, bargainBump, overpaidBump) + (rnd(seed, 17) - 0.5) * 10),
      15,
      96
    ),
  };

  // Career age: rookies = motor; vets = leadership / composure / killer instinct
  for (const [k, delta] of Object.entries(arcBias || {})) {
    if (intangibles[k] == null || !Number.isFinite(delta) || !delta) continue;
    intangibles[k] = clamp(intangibles[k] + delta, 15, 99);
  }

  // Archetype flavor bumps
  const arch = strOr(player.archetype);
  if (arch.includes("shooter") || arch.includes("spacing")) {
    intangibles.gravity = clamp(intangibles.gravity + 8, 15, 99);
    intangibles.offBall = clamp(intangibles.offBall + 12, 20, 99);
    intangibles.ballNeed = clamp(intangibles.ballNeed - 8, 15, 90);
  }
  // KD-type: on-ball or off-ball, size mismatch, high system fit (mercenary / plug-and-play)
  if (arch.includes("versatile_scorer")) {
    intangibles.gravity = clamp(intangibles.gravity + 10, 15, 99);
    intangibles.shotCreation = clamp(intangibles.shotCreation + 12, 15, 99);
    intangibles.offBall = clamp(intangibles.offBall + 14, 40, 99);
    intangibles.ballNeed = clamp(intangibles.ballNeed - 6, 28, 68);
    intangibles.systemAdapt = clamp(intangibles.systemAdapt + 16, 55, 99);
    intangibles.switchability = clamp(intangibles.switchability + 10, 40, 99);
    intangibles.winningImpact = clamp(intangibles.winningImpact + 8, 55, 99);
    intangibles.ceiling = clamp(intangibles.ceiling + 12, 60, 99);
    intangibles.killerInstinct = clamp(intangibles.killerInstinct + 6, 40, 99);
  }
  if (arch.includes("iso") || arch.includes("mamba") || arch.includes("goat")) {
    intangibles.shotCreation = clamp(intangibles.shotCreation + 10, 15, 99);
    intangibles.killerInstinct = clamp(intangibles.killerInstinct + 8, 15, 99);
    intangibles.ballNeed = clamp(intangibles.ballNeed + 14, 25, 99);
    intangibles.offBall = clamp(intangibles.offBall - 10, 15, 90);
  }
  if (arch.includes("connector") || arch.includes("floor_general") || arch.includes("playmaking")) {
    intangibles.chemistryMagnet = clamp(intangibles.chemistryMagnet + 10, 15, 99);
    intangibles.clutchVision = clamp(intangibles.clutchVision + 8, 15, 99);
    intangibles.winningImpact = clamp(intangibles.winningImpact + 6, 15, 99);
  }
  if (arch.includes("floor_general") || arch.includes("iso_creator") || arch.includes("engine")) {
    intangibles.ballNeed = clamp(intangibles.ballNeed + 10, 25, 99);
  }
  if (arch.includes("pest") || arch.includes("two_way")) {
    intangibles.motor = clamp(intangibles.motor + 8, 15, 99);
    intangibles.switchability = clamp(intangibles.switchability + 10, 15, 99);
  }

  // 全能换防核（詹姆斯等）：换防弹性拉满
  if (hasSkill(player, "positionless") || bref.toLowerCase() === "jamesle01") {
    intangibles.switchability = clamp(Math.max(intangibles.switchability, 92), 88, 99);
    intangibles.systemAdapt = clamp(intangibles.systemAdapt + 10, 55, 99);
  }

  // Named fingerprints
  const hog = ballHogBumpFor(player);
  const spacer = offBallBumpFor(player);
  if (hog) {
    // Ball-dominant stars (Westbrook / Luka): high need, poor off-ball
    intangibles.ballNeed = clamp(intangibles.ballNeed + hog, 72, 99);
    intangibles.offBall = clamp(intangibles.offBall - hog * 0.85, 12, 48);
  }
  if (spacer) {
    intangibles.offBall = clamp(intangibles.offBall + spacer, 55, 99);
    intangibles.ballNeed = clamp(intangibles.ballNeed - spacer * 0.35, 12, 75);
  }
  // Stat-driven: usage monsters without catch-shoot profile stay ball-hungry
  if (ppg >= 22 && apg >= 7 && statOr(player.three, 0) < 78) {
    intangibles.ballNeed = clamp(Math.max(intangibles.ballNeed, 78), 78, 99);
    intangibles.offBall = clamp(Math.min(intangibles.offBall, 52), 12, 52);
  }
  // Bigs with high minutes historically wear down
  if (["C", "PF"].includes(player.pos) && mpg >= 32) {
    intangibles.injuryRisk = clamp(intangibles.injuryRisk + 6, 15, 99);
  }

  // Force archetype fingerprints so paper stars can still be "不好用"
  if (overpaidBump >= 14) {
    intangibles.winningImpact = clamp(intangibles.winningImpact - overpaidBump * 1.35, 28, 66);
    intangibles.ceiling = clamp(intangibles.ceiling - overpaidBump * 1.5, 22, 58);
    intangibles.composure = clamp(intangibles.composure - 8, 20, 90);
    // Still talented — just picky. Low adapt, unlocked by the right coach/tactic.
    intangibles.systemAdapt = clamp(intangibles.systemAdapt - overpaidBump * 0.55, 18, 58);
  }
  // Only strong named bargains get fingerprint lifts (Manu-tier, not every depth guy)
  if (bargainBump >= 16) {
    intangibles.winningImpact = clamp(intangibles.winningImpact + bargainBump * 0.7, 68, 99);
    intangibles.ceiling = clamp(intangibles.ceiling + 10, 62, 99);
    intangibles.chemistryMagnet = clamp(intangibles.chemistryMagnet + 6, 20, 99);
    intangibles.systemAdapt = clamp(intangibles.systemAdapt + bargainBump * 0.9, 70, 99);
  }

  // Market salary vs league average (relative contract size)
  const market = estimateMarketContract(player, intangibles);
  const tags = new Set(Array.isArray(player.tags) ? player.tags.filter((t) => typeof t === "string") : []);
  // 玻璃人 is an identity, not just a high noisy number: it needs fragility
  // evidence — a named glass body, a young/mid-career player missing most of
  // a season, or a high-minute star who still misses games. A durable vet's
  // farewell low-GP season (Iguodala 2023) is none of those.
  const fragileEvidence = glassBump > 0 || (gp < 50 && age < 35) || (mpg > 34 && gp < 60);
  if (glassBump >= 20 || (intangibles.injuryRisk >= 68 && fragileEvidence)) tags.add("玻璃人");
  else if (intangibles.injuryRisk <= 32) tags.add("铁人");

  // Value archetype from salary multiple vs true impact
  const value = classifyValueArchetype(
    market.salaryMult,
    intangibles.winningImpact,
    intangibles.ceiling,
    { overpaidBump, bargainBump },
    intangibles.systemAdapt
  );
  // 「妖人」是隐藏发现项，不写入可见 tags；高薪低能仍可标注
  if (value.tag && value.id !== "bargain") tags.add(value.tag);
  tags.delete("妖人");
  try {
    player.market = market;
    player.intangibles = intangibles;
    player.valueArchetype = value.id;
    player.tags = [...tags].slice(0, 4);
  } catch {
    // Frozen / getter-only card: leave it untouched rather than throw
    // through roster loading or fake an attached result.
  }
  return player;
}

function leagueAvgSalary(season) {
  const y = finiteOr(season, 0) || 2000;
  const table = LEAGUE_AVG_SALARY;
  if (y <= table[0][0]) return table[0][1];
  if (y >= table[table.length - 1][0]) return table[table.length - 1][1];
  for (let i = 0; i < table.length - 1; i++) {
    const [y0, s0] = table[i];
    const [y1, s1] = table[i + 1];
    if (y >= y0 && y <= y1) {
      const t = (y - y0) / Math.max(1, y1 - y0);
      return Math.round(s0 + (s1 - s0) * t);
    }
  }
  return 5000000;
}

/**
 * Estimate that season's contract as a multiple of league-average salary.
 * Stars / high-usage → higher mult; role bargains stay near or below 1.0.
 */
function estimateMarketContract(player, intangibles = isRecord(player.intangibles) ? player.intangibles : {}) {
  if (!isRecord(intangibles)) intangibles = {};
  const season = finiteOr(player.season, 0) || 2000;
  const avg = leagueAvgSalary(season);
  const raw = rawOf(player);
  const ppg = finiteOr(raw.ppg, 0);
  const mpg = finiteOr(raw.mpg, 20);
  const gp = finiteOr(raw.gp, 60);
  const tier = strOr(player.hiddenTier) || "bench";

  let mult = 0.55;
  if (tier === "water_cooler" || tier === "undrafted_gleague") mult = 0.35;
  else if (tier === "bench") mult = 0.55;
  else if (tier === "starter") mult = 0.95;
  else if (tier === "star") mult = 1.55;
  else if (tier === "allstar") mult = 2.35;
  else if (tier === "superstar" || tier === "hof" || tier === "nba50") mult = 3.25;

  // Usage / scoring inflation (Fox-type scoring PG gets paid)
  mult += Math.max(0, ppg - 12) * 0.055;
  mult += Math.max(0, mpg - 28) * 0.025;
  if (ppg >= 22 && ["PG", "SG"].includes(strOr(player.pos))) mult += 0.35; // lead-guard max deals
  if (ppg >= 27) mult += 0.45; // franchise scorer tax
  if (gp < 50) mult *= 0.92; // shorter deals / injury years slightly cheaper on market average

  const over = overpaidBumpFor(player);
  const bargain = bargainBumpFor(player);
  // Overpaid names: market loves the brand → salary ahead of impact
  mult *= 1 + over * 0.028;
  // Bargains: sixth-man deals / team-friendly — market underprices them
  mult *= 1 - bargain * 0.016;

  // Paper aura (leadership/gravity) slightly lifts asking price without guaranteeing impact
  const aura = (statOr(intangibles.gravity, 50) + statOr(intangibles.leadership, 50)) / 200;
  mult *= 0.92 + aura * 0.2;

  mult = clamp(mult, 0.2, 4.8);
  const salaryEst = Math.round(avg * mult);
  return {
    leagueAvg: avg,
    salaryEst,
    salaryMult: Math.round(mult * 100) / 100,
    season,
  };
}

function classifyValueArchetype(salaryMult, winningImpact, ceiling, bumps = {}, systemAdapt = 50) {
  salaryMult = finiteOr(salaryMult, 1);
  const impact = finiteOr(winningImpact, 50);
  const ceil = finiteOr(ceiling, 50);
  const adapt = finiteOr(systemAdapt, 50);
  const overpaidBump = finiteOr(isRecord(bumps) ? bumps.overpaidBump : undefined, 0);
  const bargainBump = finiteOr(isRecord(bumps) ? bumps.bargainBump : undefined, 0);
  // 妖人：稀有。必须同时便宜 + 成色/上限/体系适配明显超出身价（吉诺比利级）
  if (bargainBump >= 18 && salaryMult <= 1.25 && impact >= 78 && ceil >= 72 && adapt >= 72) {
    return { id: "bargain", tag: "妖人", label: "性价比妖人" };
  }
  if (bargainBump >= 14 && salaryMult <= 1.1 && impact >= 82 && ceil >= 76 && adapt >= 74) {
    return { id: "bargain", tag: "妖人", label: "性价比妖人" };
  }
  // 无名单加成：极苛刻的纯统计路径（以前 impact≥62 太松）
  if (
    bargainBump === 0 &&
    salaryMult <= 0.92 &&
    impact >= 86 &&
    ceil >= 80 &&
    adapt >= 76
  ) {
    return { id: "bargain", tag: "妖人", label: "性价比妖人" };
  }
  // True impact monsters (Finals KD / MVP) are never "高薪低能"
  if (impact >= 88 && ceil >= 62) {
    return { id: "fair_plus", tag: null, label: "报价合理偏强" };
  }
  // 高薪低能：贵、纸面可以，但成色/上限拖后腿
  if (overpaidBump >= 16 && salaryMult >= 1.7 && impact < 80) {
    return { id: "overpaid", tag: "高薪低能", label: "高薪低能" };
  }
  if (salaryMult >= 2.0 && impact <= 62 && ceil <= 58) {
    return { id: "overpaid", tag: "高薪低能", label: "高薪低能" };
  }
  if (salaryMult >= 1.7 && impact <= 55) {
    return { id: "overpaid", tag: "高薪低能", label: "高薪低能" };
  }
  if (salaryMult >= 1.4 && impact >= 70 && ceil >= 65) {
    return { id: "fair_plus", tag: null, label: "报价合理偏强" };
  }
  return { id: "fair", tag: null, label: "市场公允" };
}

/** Memo key for the name-based bumps below: the bref identifies the player (same name every season); without a bref, fall back to the name itself so two bref-less players never collide. */
const bumpKey = (player) => {
  const bref = strOr(player.bref).toLowerCase();
  return bref || `n:${nameOf(player)}`;
};

function glassBumpForUncached(player) {
  const bump = bumpOf(GLASS_CANNON_BREF, strOr(player.bref).toLowerCase());
  if (bump) return bump;
  const name = nameOf(player);
  if (/porzingis|波尔津吉斯|porzingis/.test(name)) return 28;
  if (/derrick rose|德里克.?罗斯/.test(name)) return 24;
  if (/yao ming|姚明/.test(name)) return 22;
  if (/zion|锡安/.test(name)) return 18;
  if (/embiid|恩比德/.test(name)) return 16;
  if (/anthony davis|浓眉|安东尼.?戴维斯/.test(name)) return 15;
  if (/kawhi|伦纳德/.test(name)) return 14;
  if (/blake griffin|格里芬/.test(name)) return 16;
  if (/wemby|文班亚马|wembanyama/.test(name)) return 15;
  if (/bol bol/.test(name)) return 18;
  return 0;
}

/** Memoized: the answer depends only on (bref, name). */
const glassBumpFor = memoize(glassBumpForUncached, bumpKey);

function ballNeedBiasFor(player, ppg, apg, tpg, mpg) {
  // High usage + assists + turnovers ⇒ ball-dominant profile (guards/creators)
  const guard = player.pos === "PG" || player.pos === "SG";
  const wing = player.pos === "SF";
  let bias =
    28 +
    ppg * (guard ? 0.85 : wing ? 0.45 : 0.2) +
    apg * 2.8 +
    tpg * (guard ? 3.2 : 1.2) +
    Math.max(0, mpg - 30) * (guard ? 0.7 : 0.25) -
    statOr(player.three, 50) * 0.1;
  if (guard && apg >= 6) bias += 10;
  if (guard && apg >= 8 && ppg >= 20) bias += 8;
  // Post scorers / rim protectors do not "need the rock" like Westbrook
  if (["C", "PF"].includes(player.pos) && apg < 6) bias = Math.min(bias, 58);
  if (["C", "PF"].includes(player.pos) && apg < 4) bias = Math.min(bias, 48);
  return clamp(bias, 18, 92);
}

function offBallBiasFor(player, ppg, apg) {
  // Catch-shoot / low-assist scorers thrive off ball
  let bias =
    38 +
    statOr(player.three, 50) * 0.35 +
    Math.max(0, 8 - apg) * 2.5 +
    statOr(personalityOf(player).team, 50) * 0.12 -
    ppg * 0.15;
  if (apg <= 3 && statOr(player.three, 0) >= 70) bias += 12;
  return clamp(bias, 18, 92);
}

function ballHogBumpForUncached(player) {
  const bump = bumpOf(BALL_HOG_BREF, strOr(player.bref).toLowerCase());
  if (bump) return bump;
  const name = nameOf(player);
  if (/westbrook|威斯布鲁克|威少/.test(name)) return 28;
  if (/donci|dončić|东契奇/.test(name)) return 26; // not bare "luka": Šamanić and Garza are different people
  if (/harden|哈登/.test(name)) return 24;
  if (/iverson|艾弗森/.test(name)) return 22;
  if (/trae young|特雷.?杨/.test(name)) return 20;
  if (/kyrie|欧文/.test(name)) return 18;
  return 0;
}

/** Memoized: the answer depends only on (bref, name). */
const ballHogBumpFor = memoize(ballHogBumpForUncached, bumpKey);

function offBallBumpForUncached(player) {
  const bump = bumpOf(OFF_BALL_BREF, strOr(player.bref).toLowerCase());
  if (bump) return bump;
  const name = nameOf(player);
  if (/klay|汤普森/.test(name)) return 22;
  if (/korver|科沃尔/.test(name)) return 24;
  if (/redick|雷迪克/.test(name)) return 20;
  if (/ginob|吉诺比利/.test(name)) return 14;
  if (/durant|杜兰特/.test(name)) return 18;
  return 0;
}

/** Memoized: the answer depends only on (bref, name). */
const offBallBumpFor = memoize(offBallBumpForUncached, bumpKey);

/** True primary ball-handler (not a post scorer with inflated usage). */
function isBallHandlerCore(p) {
  if (!isRecord(p)) return false;
  const need = finiteOr(isRecord(p.intangibles) ? p.intangibles.ballNeed : undefined, 50);
  if (need < 68) return false;
  const guard = p.pos === "PG" || p.pos === "SG";
  const wing = p.pos === "SF";
  const apg = finiteOr(rawOf(p).apg, 0);
  const pass = finiteOr(p.pass, 50);
  if (guard && need >= 68) return true;
  if (wing && need >= 72 && (pass >= 70 || apg >= 5)) return true;
  // Playmaking big / point-center (Jokic), not Duncan-style post scorers
  if (["C", "PF"].includes(p.pos) && need >= 70 && (pass >= 72 || apg >= 6)) return true;
  return false;
}

/** Coach ordered this player into an off-ball / low-usage role. */
function isOrderedOffBall(p) {
  const o = isRecord(p?.orders) ? p.orders : {};
  return (
    o.action === "spot" ||
    o.action === "crash" ||
    o.usage === "defend" ||
    o.usage === "hustle" ||
    o.attack === "putback" ||
    o.aggression === "lock_d" ||
    o.aggression === "low"
  );
}

/** Coach still pushing this player as an on-ball creator. */
function isOrderedOnBall(p) {
  const o = isRecord(p?.orders) ? p.orders : {};
  return (
    o.action === "iso" ||
    o.action === "pnr" ||
    o.action === "drive_kick" ||
    o.action === "post" ||
    o.usage === "score" ||
    o.usage === "organize" ||
    o.usage === "balanced" ||
    o.aggression === "high"
  );
}

/**
 * Still fighting for the rock after orders + off-ball talent.
 * 设成无球定点 / 有足够无球能力 → 不坚持抢球，不算持球冲突。
 * primaryId：教练指定的持球发起人——其他人默认让球（除非也被明确设成持球打法）。
 */
function isInsistingOnBall(p, { primaryId = null } = {}) {
  if (!isBallHandlerCore(p)) return false;
  if (isOrderedOffBall(p)) return false;
  if (primaryId) {
    // 教练已点名持球人：只有他算发起点，其余人让球（无球能力差则火力软削）
    if (p.id === primaryId) return !isOrderedOffBall(p);
    return false;
  }
  if (isOrderedOnBall(p)) return true;
  const need = finiteOr(isRecord(p.intangibles) ? p.intangibles.ballNeed : undefined, 50);
  const off = finiteOr(isRecord(p.intangibles) ? p.intangibles.offBall : undefined, 50);
  // 自动：无球够用就能让球，不必冲突
  if (off >= 60) return false;
  if (off >= 52 && need < 82) return false;
  return true;
}

/** Lineup ball-sharing: clash only when 2+ still insist on the rock. */
export function ballSharingFit(players, optsIn = {}) {
  const list = Array.isArray(players) ? players.filter(isRecord) : [];
  if (!list.length) return { fitDelta: 0, chemDelta: 0, note: "" };
  const primaryId = isRecord(optsIn) ? optsIn.primaryId || null : null;
  const opts = { primaryId };
  const cores = list
    .map((p) => ({
      p,
      need: finiteOr(isRecord(p.intangibles) ? p.intangibles.ballNeed : undefined, 50),
      off: finiteOr(isRecord(p.intangibles) ? p.intangibles.offBall : undefined, 50),
      handler: isBallHandlerCore(p),
      insist: isInsistingOnBall(p, opts),
    }))
    .sort((a, b) => b.need - a.need);
  const high = cores.filter((c) => c.handler);
  const insisting = high.filter((c) => c.insist);
  const yielding = high.filter((c) => !c.insist);
  const spacers = cores.filter((c) => c.off >= 68 && c.need < 62 && !c.handler);
  let fitDelta = 0;
  let chemDelta = 0;
  let note = "";

  if (insisting.length >= 2) {
    // 真冲突：两人都还在抢球（未设无球 / 无球能力不够）
    const clash = insisting.length - 1;
    const topNeed = insisting[0].need + insisting[1].need;
    fitDelta -= 9 * clash + Math.max(0, topNeed - 150) * 0.15;
    chemDelta -= 5 * clash;
    const names = insisting
      .slice(0, 3)
      .map((c) => strOr(c.p.name))
      .join(" / ");
    note = `持球冲突：${names}`;
  } else if (high.length >= 2 && insisting.length <= 1) {
    // 双核同场，但有人让球 / 教练指定持球人 / 有无球能力 → 可共存
    const weakOff = yielding.filter((c) => c.off < 52);
    const primary =
      (primaryId && high.find((c) => c.p.id === primaryId)) || insisting[0] || high[0];
    const support = yielding.length ? yielding : high.filter((c) => c.p.id !== primary.p.id);
    if (weakOff.length) {
      // 无球偏弱：不打冲突标签，只轻扣适配；火力削弱在 ballRolePlayFactor
      fitDelta -= 1.5 * weakOff.length;
      note = `无球偏弱：${weakOff.map((c) => strOr(c.p.name)).join(" / ")}（可共存，火力略削）`;
    } else {
      fitDelta += 4 + Math.min(4, support.length * 2);
      chemDelta += 2;
      const offNames = support.map((c) => strOr(c.p.name)).join(" / ");
      note = primaryId
        ? `指定持球：${strOr(primary.p.name)} · ${offNames} 无球配合`
        : `双核分工：${strOr(primary.p.name)} 持球 · ${offNames} 无球`;
    }
  } else if (high.length === 1 && spacers.length >= 2) {
    fitDelta += 7 + Math.min(6, spacers.length * 2);
    chemDelta += 3;
    note = `持球核 ${strOr(high[0].p.name)} + ${spacers.length} 名无球点`;
  } else if (high.length === 0 && spacers.length >= 3) {
    fitDelta -= 4; // 没人组织
    note = "缺少持球发起点";
  } else if (high.length === 1 || (primaryId && insisting.length === 1)) {
    fitDelta += 2;
    if (primaryId && insisting[0]) note = `指定持球：${strOr(insisting[0].p.name)}`;
  }

  return {
    fitDelta: clamp(fitDelta, -28, 18),
    chemDelta: clamp(chemDelta, -18, 10),
    note,
    // 战术适配看「仍在坚持持球」的人数，而非纸面持球核人数
    highNeedCount: insisting.length || (high.length === 1 ? 1 : 0),
    spacerCount: spacers.length + yielding.filter((c) => c.off >= 55).length,
    handlerCount: high.length,
  };
}

/**
 * Per-possession multiplier from ball role fit on current lineup.
 * 真抢球才重罚；让球且无球能力够 → 正常/加成；无球弱 → 间接削火力。
 */
export function ballRolePlayFactor(player, onCourt, optsIn = {}) {
  if (!isRecord(player) || !Array.isArray(onCourt) || !onCourt.length) return 1;
  const need = finiteOr(isRecord(player.intangibles) ? player.intangibles.ballNeed : undefined, 50);
  const off = finiteOr(isRecord(player.intangibles) ? player.intangibles.offBall : undefined, 50);
  const opts = { primaryId: isRecord(optsIn) ? optsIn.primaryId || null : null };
  const meCore = isBallHandlerCore(player);
  const meInsist = isInsistingOnBall(player, opts);
  const others = onCourt.filter((p) => isRecord(p) && p.id !== player.id);
  const rivalCores = others.filter(isBallHandlerCore).length;
  const rivalInsist = others.filter((p) => isInsistingOnBall(p, opts)).length;
  const hasPrimary = rivalInsist >= 1 || meInsist || (meCore && rivalCores === 0);

  let f = 1;
  if (meCore && rivalCores >= 1) {
    if (meInsist && rivalInsist >= 1) {
      // 双方都抢球
      f -= 0.05 + rivalInsist * 0.04 + (need - 70) * 0.0015;
    } else if (!meInsist) {
      // 自己让球：无球能力决定火力是否被间接削弱
      if (off >= 68) f += 0.025 + (off - 68) * 0.0006;
      else if (off >= 55) f += 0.005;
      else if (off >= 45) f -= 0.025 + (52 - off) * 0.001;
      else f -= 0.05 + (45 - off) * 0.0012;
    } else if (meInsist && rivalInsist === 0) {
      // 自己持球，队友已让开
      f += 0.025;
    }
  } else if (meCore && rivalCores === 0) {
    f += 0.03;
  }
  if (off >= 68 && need < 60 && hasPrimary && rivalInsist <= 1) {
    f += 0.035 + (off - 68) * 0.0008;
  }
  // Pure off-ball forced into creation
  if (off >= 72 && need <= 42 && rivalInsist === 0 && rivalCores === 0 && statOr(player.pass, 50) < 58) {
    f -= 0.04;
  }
  return clamp(f, 0.78, 1.1);
}

function bargainBumpForUncached(player) {
  const bump = bumpOf(BARGAIN_BREF, strOr(player.bref).toLowerCase());
  if (bump) return bump;
  const name = nameOf(player);
  if (/ginob|吉诺比利|马努/.test(name)) return 22;
  if (/tony parker|帕克/.test(name)) return 14;
  if (/bruce bowen|鲍文/.test(name)) return 18;
  if (/korver|科沃尔/.test(name)) return 13;
  if (/kyle lowry|洛瑞/.test(name)) return 11;
  return 0;
}

/** Memoized: the answer depends only on (bref, name). */
const bargainBumpFor = memoize(bargainBumpForUncached, bumpKey);

function overpaidBumpForUncached(player) {
  const bump = bumpOf(OVERPAID_BREF, strOr(player.bref).toLowerCase());
  if (bump) return bump;
  const name = nameOf(player);
  if (/embiid|恩比德/.test(name)) return 20;
  if (/de'?aaron fox/.test(name)) return 22; // not bare "fox": Jim, Harold and Rick Fox are different people
  if (/westbrook|威少|威斯布鲁克/.test(name)) return 16;
  if (/ben simmons|西蒙斯/.test(name)) return 18;
  if (/deandre ayton|艾顿/.test(name)) return 16;
  return 0;
}

/** Memoized: the answer depends only on (bref, name). */
const overpaidBumpFor = memoize(overpaidBumpForUncached, bumpKey);

export function topIntangibles(player, n = 3) {
  if (!isRecord(player)) return [];
  const intangibles = isRecord(player.intangibles) ? player.intangibles : {};
  const entries = Object.entries(intangibles).filter(([, v]) => Number.isFinite(v));
  const risk = finiteOr(intangibles.injuryRisk, undefined);
  const ceil = finiteOr(intangibles.ceiling, undefined);
  const need = finiteOr(intangibles.ballNeed, undefined);
  const off = finiteOr(intangibles.offBall, undefined);
  const adapt = finiteOr(intangibles.systemAdapt, undefined);
  let sorted = entries.sort((a, b) => b[1] - a[1]);
  const pin = [];
  if (risk >= 68) pin.push(["injuryRisk", risk]);
  // Do not pin bargain fingerprints — players should discover「妖人」themselves
  if (player.valueArchetype === "overpaid" && ceil != null) pin.push(["ceiling", ceil]);
  if (player.valueArchetype === "overpaid" && adapt != null) pin.push(["systemAdapt", adapt]);
  // Surface ball role so dual-core clashes are readable in draft/setup
  if (need >= 70) pin.push(["ballNeed", need]);
  else if (off >= 72 && (need ?? 50) < 55) pin.push(["offBall", off]);
  if (pin.length) {
    const keys = new Set(pin.map(([k]) => k));
    sorted = [...pin, ...sorted.filter(([k]) => !keys.has(k))];
  }
  return sorted
    .slice(0, finiteOr(n, 3))
    .map(([k, v]) => ({
      key: k,
      value: v,
      ...(Object.hasOwn(INTANGIBLE_DEFS, k) ? INTANGIBLE_DEFS[k] : { name: k, desc: "" }),
    }));
}

function systemAdaptBiasFor(player, bargainBump, overpaidBump) {
  let bias = 48 + statOr(personalityOf(player).team, 50) * 0.12 + statOr(player.iq, 50) * 0.08;
  bias += bargainBump * 1.1;
  bias -= overpaidBump * 0.9;
  // Connectors / sixth-man profiles travel better across schemes
  const arch = strOr(player.archetype);
  if (/connector|shooter|spacing|pest|fundamentals|versatile_scorer/.test(arch)) bias += 10;
  if (/iso_|mamba|goat|engine|creator|dominant/.test(arch)) bias -= 6;
  if (/versatile_scorer/.test(arch)) bias += 8;
  return clamp(bias, 22, 88);
}

/**
 * Position + lineup context can raise (or lower) hidden attrs.
 * Example: Kyrie drafted as PG, moved to SG beside a floor general → off-ball / adapt / ceiling up.
 * Returns deltas (can be negative). Does not mutate player.
 */
function positionContextBoosts(player, lineup = []) {
  if (!isRecord(player)) return {};
  const natural = strOr(player.pos);
  const slot = strOr(player.playPos) || natural;
  const pass = statOr(player.pass, 50);
  const iq = statOr(player.iq, 50);
  const three = statOr(player.three, 50);
  const others = (Array.isArray(lineup) ? lineup : []).filter((p) => isRecord(p) && p.id !== player.id);
  const boosts = {
    systemAdapt: 0,
    chemistryMagnet: 0,
    clutchVision: 0,
    offBall: 0,
    ballNeed: 0,
    winningImpact: 0,
    ceiling: 0,
    leadership: 0,
  };

  const orgAtPg = others.find((p) => {
    if ((strOr(p.playPos) || strOr(p.pos)) !== "PG") return false;
    const pass = statOr(p.pass, 0);
    const apg = statOr(rawOf(p).apg, 0);
    const iq = statOr(p.iq, 0);
    return (pass >= 65 || apg >= 7.5) && iq >= 55;
  });
  const scoringMate = others.find((p) => statOr(p.scoring, 0) >= 88);

  // True organizer at the 1: lifts whole-unit glue when they run point
  if (slot === "PG" && pass >= 72) {
    boosts.chemistryMagnet += 6 + Math.min(6, Math.round((pass - 72) * 0.25));
    boosts.clutchVision += 5;
    boosts.leadership += 4;
    boosts.systemAdapt += 3;
  }
  // Scoring guard / Kyrie-type: natural PG parked at 2 next to an organizer
  if (slot === "SG" && (natural === "PG" || natural === "SG")) {
    if (orgAtPg) {
      boosts.offBall += 12;
      boosts.systemAdapt += 10;
      boosts.ceiling += 8;
      boosts.ballNeed -= 10;
      boosts.winningImpact += 5;
    } else if (natural === "PG" && pass < 78) {
      // Forced to create without a true PG — adapt still OK if scorer, but less glue
      boosts.offBall += 3;
      boosts.systemAdapt += 2;
    }
  }
  // Pure PG stuck at SG without help → slight misfit
  if (slot === "SG" && natural === "PG" && pass >= 82 && !orgAtPg && !scoringMate) {
    boosts.systemAdapt -= 4;
    boosts.chemistryMagnet -= 3;
  }
  // Wing scorer at natural / adjacent with space
  if ((slot === "SF" || slot === "PF") && three >= 78 && statOr(player.scoring, 0) >= 88) {
    boosts.offBall += 6;
    boosts.systemAdapt += 5;
    if (orgAtPg) boosts.ceiling += 4;
  }
  // Versatile / plug-and-play archetype loves any coherent slot
  if (strOr(player.archetype).includes("versatile")) {
    boosts.systemAdapt += 4;
    if (positionAdjacent(natural, slot)) boosts.ceiling += 3;
  }
  // 全能：打任何位置都不算错位
  if (hasSkill(player, "positionless") || strOr(player.bref).toLowerCase() === "jamesle01") {
    boosts.systemAdapt += 8;
    boosts.winningImpact += 4;
    if (slot !== natural) boosts.ceiling += 5;
    if (slot === "PG" && pass >= 68) {
      boosts.chemistryMagnet += 4;
      boosts.clutchVision += 3;
    }
  }
  // IQ connectors gain vision when running secondary creation at 2/3
  if ((slot === "SG" || slot === "SF") && iq >= 80 && pass >= 65) {
    boosts.clutchVision += 4;
    boosts.chemistryMagnet += 3;
  }

  return boosts;
}

function positionAdjacent(a, b) {
  const order = ["PG", "SG", "SF", "PF", "C"];
  const i = order.indexOf(a);
  const j = order.indexOf(b);
  if (i < 0 || j < 0) return false;
  return Math.abs(i - j) <= 1;
}

/**
 * Bake lineup/position boosts into player.intangibles (keeps _baseIntangibles).
 * Call after any playPos change. Returns short human notes for UI.
 */
export function applyLineupPositionEffects(players) {
  const list = Array.isArray(players) ? players : [];
  const notes = [];
  for (const p of list) {
    if (!isRecord(p) || !isRecord(p.intangibles)) continue;
    const storedBase = isRecord(p._baseIntangibles) ? p._baseIntangibles : p.intangibles;
    // Corrupt base entries are dropped, never coerced into a boosted value.
    const base = Object.fromEntries(
      Object.entries(storedBase).filter(([, v]) => Number.isFinite(v))
    );
    const boosts = positionContextBoosts(p, list);
    const next = { ...base };
    const raised = [];
    for (const [k, d] of Object.entries(boosts)) {
      if (!d) continue;
      next[k] = clamp(finiteOr(base[k], 50) + d, 10, 99);
      if (d >= 5) {
        const label = Object.hasOwn(INTANGIBLE_DEFS, k) ? INTANGIBLE_DEFS[k].name : k;
        raised.push(`${label}+${d}`);
      }
    }
    try {
      if (!isRecord(p._baseIntangibles)) p._baseIntangibles = { ...p.intangibles };
      p.intangibles = next;
      p._posBoostNote = raised.length ? raised.join(" · ") : "";
    } catch {
      continue; // frozen card: no fake note for an effect that did not land
    }
    if (raised.length) notes.push(`${strOr(p.name)}（${strOr(p.playPos) || strOr(p.pos)}）：${p._posBoostNote}`);
  }
  return notes;
}

/**
 * How well this player's skills unlock under current coach + tactic (0–100).
 * Bargains (Manu) keep a high floor; overpaid stars (Embiid) swing hard with scheme.
 */
export function systemFitScore(player, coach = null, tactic = null) {
  if (!isRecord(player)) return 50;
  const arch = strOr(player.archetype);
  const adapt = finiteOr(isRecord(player.intangibles) ? player.intangibles.systemAdapt : undefined, 50);
  const value = player.valueArchetype || "fair";
  let score = 36 + adapt * 0.28;

  if (arch && Array.isArray(coach?.preferred) && coach.preferred.includes(arch)) score += 18;
  if (arch && Array.isArray(tactic?.needs) && tactic.needs.includes(arch)) score += 16;

  // Named / positional scheme hints (Embiid loves post iso / grind, hates pure smallball)
  score += schemeHintBonus(player, coach, tactic);

  // Philosophy alignment
  const buffs = isRecord(coach?.buffs) ? coach.buffs : {};
  const offB = finiteOr(buffs.offense, 5);
  const defB = finiteOr(buffs.defense, 5);
  if (["iso_scorer", "iso_creator", "mamba", "creator", "dominant_big", "engine"].includes(arch)) {
    if (offB >= 11) score += 7;
    if (offB <= 4) score -= 6;
  }
  if (["pest", "two_way_wing", "two_way_star", "versatile_big"].includes(arch)) {
    if (defB >= 11) score += 7;
    if (defB <= 4) score -= 5;
  }

  if (value === "bargain") {
    // 妖人：换体系仍能贡献，上限略抬、地板很高
    score = Math.max(score, 58 + adapt * 0.12);
    score += 4;
  } else if (value === "overpaid") {
    // 高薪低能：更挑体系——适配差时更惨，对口时能打出身价
    const schemeLean = score - 50;
    score = 28 + adapt * 0.2 + schemeLean * 1.15;
  }

  return clamp(Math.round(score), 8, 96);
}

function schemeHintBonus(player, coach, tactic) {
  const tid = strOr(tactic?.id);
  const style = `${strOr(coach?.style)} ${strOr(coach?.note)}`.toLowerCase();
  const name = `${strOr(player.nameEn)} ${strOr(player.name)}`.toLowerCase();
  const arch = strOr(player.archetype);
  const pos = strOr(player.playPos) || strOr(player.pos);
  let b = 0;

  // Embiid / post stars — need the rock + paint touches to earn the max
  if (
    /embiid|恩比德/.test(name) ||
    (["C", "PF"].includes(strOr(player.pos)) &&
      finiteOr(isRecord(player.raw) ? player.raw.ppg : undefined, 0) >= 25 &&
      finiteOr(player.paint, 0) >= 80)
  ) {
    if (tid === "iso_heavy" || tid === "grind" || tid === "triangle") b += 22;
    if (tid === "balanced" || tid === "motion") b += 6;
    if (tid === "smallball" || tid === "pace_space") b -= 14;
    if (style.includes("魔球") || style.includes("小球")) b -= 8;
    if (style.includes("铁血") || style.includes("防守") || style.includes("三角") || style.includes("体系")) b += 6;
  }
  // Fox / speed scoring guards
  if (/de'?aaron fox/.test(name)) {
    if (tid === "pace_space" || tid === "iso_heavy" || tid === "motion") b += 12;
    if (tid === "grind" || tid === "triangle") b -= 8;
  }
  // Westbrook
  if (/westbrook|威少|威斯布鲁克/.test(name)) {
    if (tid === "iso_heavy" || tid === "pace_space") b += 10;
    if (tid === "motion" || tid === "triangle") b -= 6;
  }
  // Ben Simmons
  if (/ben simmons/.test(name)) {
    if (tid === "motion" || tid === "grind") b += 10;
    if (tid === "pace_space" || tid === "iso_heavy") b -= 10;
  }
  // Generic big in smallball
  if (["C", "PF"].includes(pos) && finiteOr(player.three, 0) < 60 && tid === "smallball") b -= 6;
  // Catch-shoot wings love space
  if ((arch.includes("shooter") || arch.includes("spacing")) && (tid === "smallball" || tid === "pace_space" || tid === "motion")) {
    b += 8;
  }
  return b;
}

/** Short UI line: whether this star is unlocked or wasted in current staff/scheme. */
export function systemFitNote(player, coach, tactic, lang = "zh") {
  if (!isRecord(player)) return "";
  const name = strOr(player.name);
  const en = lang === "en";
  const fit = systemFitScore(player, coach, tactic);
  const value = player.valueArchetype;
  if (value === "overpaid") {
    if (fit >= 72) return en ? `${name}: system fit — plays up to his paper value` : `${name}：体系对口，纸面身价能打出来`;
    if (fit >= 55) return en ? `${name}: decent fit, above-average efficiency` : `${name}：体系尚可，效率一般偏上`;
    if (fit >= 40) return en ? `${name}: average fit, big salary not fully earned` : `${name}：体系一般，高薪未完全兑现`;
    return en ? `${name}: poor fit — strong on paper, held back in practice` : `${name}：体系不合，纸面强但效率受阻`;
  }
  if (value === "bargain") {
    // Keep wording neutral — never say「妖人」in UI
    if (fit >= 70) return en ? `${name}: fits most systems` : `${name}：与多数体系都合拍`;
    return en ? `${name}: still contributes in any system` : `${name}：换体系仍能贡献`;
  }
  if (fit >= 75) return en ? `${name}: fits the current scheme very well` : `${name}：与当前方针很合拍`;
  if (fit <= 35) return en ? `${name}: clashes with the current scheme` : `${name}：与当前方针较拧`;
  return "";
}

/**
 * Effective on-court multiplier from hidden ceiling + winning impact.
 * ctx: { coach, tactic } — right system can unlock overpaid paper stars.
 */
export function hiddenPlayFactor(player, ctx = {}) {
  if (!isRecord(player)) return 1;
  const intangibles = isRecord(player.intangibles) ? player.intangibles : {};
  const impact = finiteOr(intangibles.winningImpact, 50);
  const ceil = finiteOr(intangibles.ceiling, 55);
  const fit = systemFitScore(player, isRecord(ctx) ? ctx.coach : null, isRecord(ctx) ? ctx.tactic : null);
  // unlock ≈ -0.3 .. 1.0
  const unlock = clamp((fit - 42) / 50, -0.35, 1);

  let f = 0.86 + impact * 0.0022 + ceil * 0.001;
  const value = player.valueArchetype;

  if (value === "bargain") {
    // 吉诺比利类：地板高、不太挑体系；对口时再小幅拔高
    f += 0.035 + Math.max(0, unlock) * 0.035;
  } else if (value === "overpaid") {
    // 恩比德类：错体系重税；对口体系可打出接近（甚至略超公允）的身价
    // unlock -0.35 → tax ~0.12; unlock 0 → tax 0.06; unlock 1 → bonus ~0.07
    const tax = 0.06 - unlock * 0.13;
    f -= tax;
    if (unlock > 0.22) {
      // Partial paper unlock: scoring / paint / iq bleed through ceiling cap
      const paper =
        ((finiteOr(player.scoring, 0) || 50) +
          (finiteOr(player.paint, 0) || finiteOr(player.mid, 0) || 50) +
          (finiteOr(player.iq, 0) || 50)) / 3;
      f += (paper - 66) * 0.0014 * Math.max(0, unlock);
      // Soften the baked-in low ceiling when scheme fits
      f += Math.max(0, 58 - ceil) * 0.0016 * Math.max(0, unlock);
    }
  } else {
    f += unlock * 0.028;
  }
  return clamp(f, 0.76, 1.15);
}

/**
 * Per-possession in-game injury chance (晋级/淘汰赛 only). Checked up to ~100x per
 * team per game, so this must stay small: below risk 60 it is always 0, and even
 * a fully fatigued, very fragile player is capped at 2% per check.
 */
export function inGameInjuryChance(risk, optsIn = {}) {
  const opts = isRecord(optsIn) ? optsIn : {};
  const safeRisk = finiteOr(risk, 60);
  const effectiveRisk = opts.ironBody === true ? Math.max(12, safeRisk - 24) : safeRisk;
  const fatigueBump = statOr(opts.fatigue, 0) * 0.00006;
  return clamp((effectiveRisk - 60) * 0.00014 + fatigueBump, 0, 0.02);
}

/**
 * Roll post-game / between-round injuries for advancement modes.
 * This runs IN ADDITION to the in-game injury check (sim.js `maybeInGameInjury`),
 * so its chance has to stay modest — otherwise a short bracket roster (the
 * player's own 8-man team) gets shredded within a handful of games.
 * Below risk 55 the chance is 0; even the most fragile player in the deepest
 * round is capped at 16% per game, not per round.
 */
export function rollAdvancementInjuries(players, optsIn = {}) {
  const opts = isRecord(optsIn) ? optsIn : {};
  const round = finiteOr(opts.round, 1);
  const intensity = finiteOr(opts.intensity, 1);
  const reports = [];
  for (const p of Array.isArray(players) ? players : []) {
    if (!isRecord(p)) continue;
    const injuredGames = finiteOr(p.injuredGames, 0);
    if (injuredGames > 0) {
      const remaining = injuredGames - 1;
      try {
        if (remaining <= 0) {
          p.injuredGames = 0;
          p.injuryStatus = null;
        } else {
          p.injuredGames = remaining;
        }
      } catch {
        continue; // frozen card: do not report a recovery that did not land
      }
      if (remaining <= 0) {
        reports.push({ player: p, type: "recover", text: `${strOr(p.name)} 伤愈归队` });
      } else {
        reports.push({
          player: p,
          type: "out",
          text: `${strOr(p.name)} 仍在养伤（还需 ${remaining} 场）`,
        });
      }
      continue;
    }
    let risk = finiteOr(isRecord(p.intangibles) ? p.intangibles.injuryRisk : undefined, 40);
    // 铁人技能：显著降低有效伤病风险
    if (hasSkill(p, "iron_body")) risk = Math.max(12, risk - 24);
    // Base chance scales with risk; deeper rounds / finals wear teams down
    const chance = clamp((risk - 55) * 0.0025 * intensity + round * 0.006, 0, 0.16);
    if (rand() > chance) continue;
    const gamesOut = risk >= 80 ? 1 + (rand() < 0.3 ? 1 : 0) : risk >= 65 ? 1 + (rand() < 0.18 ? 1 : 0) : 1;
    const injuryStatus = risk >= 80 ? "严重伤病" : "伤停";
    try {
      p.injuredGames = gamesOut;
      p.injuryStatus = injuryStatus;
    } catch {
      continue;
    }
    reports.push({
      player: p,
      type: "injury",
      text: `${strOr(p.name)} ${injuryStatus}！预计缺席 ${gamesOut} 场（伤病风险 ${risk}）`,
    });
  }
  return reports;
}

export function isPlayerAvailable(p) {
  return isRecord(p) && !(finiteOr(p.injuredGames, 0) > 0);
}

/**
 * Market price in gold — driven by estimated salary vs that year's league average,
 * NOT by true on-court impact. So 妖人 stay cheap; 高薪低能 stay expensive.
 */
export function playerPrice(pIn) {
  const p = isRecord(pIn) ? pIn : {};
  const market = isRecord(p.market)
    ? p.market
    : estimateMarketContract(p, isRecord(p.intangibles) ? p.intangibles : {});
  // B376: a present-but-corrupt salaryMult ("x"/"4"/Infinity/true) makes
  // the player unpriceable -- NaN is the refusal shape downstream guards
  // already rely on (familyDuel buy/auto-fill reject, contractBoard ask
  // falls back to the card salary). Defaulting it to 1 (B375) fabricated
  // a price and let corrupt-priced players be bought at an invented cost.
  // Missing/falsy salaryMult keeps the historical `|| 1` default.
  if (market.salaryMult && !Number.isFinite(market.salaryMult)) return NaN;
  const mult = statOr(market.salaryMult, 1);
  // Anchor: 1.0× league-avg salary ≈ ¤120 in-game
  let price = 55 + mult * 115;
  // Mild paper-stat tax so empty min contracts aren't weirdly expensive
  const ovr =
    (statOr(p.scoring, 50) + statOr(p.defense, 50) + statOr(p.pass, 50) + statOr(p.rebound, 50)) / 4;
  price += (ovr - 60) * 0.45;
  // Era soft-cap: very old seasons use smaller gold numbers
  const season = finiteOr(p.season, 0) || 2000;
  if (season < 1980) price *= 0.72;
  else if (season < 1995) price *= 0.85;
  else if (season >= 2018) price *= 1.06;

  if (p.valueArchetype === "bargain") price *= 0.88; // still a steal even after market
  if (p.valueArchetype === "overpaid") price *= 1.12; // brand tax

  return Math.max(35, Math.round(price));
}

/**
 * Short label for UI chips.
 * 「妖人」默认隐藏；买球探包后可通过 scoutLabel 揭示。
 * 「高薪低能」可直接标注。
 */
export function valueLabel(p, lang = "zh") {
  if (isRecord(p) && p.valueArchetype === "overpaid") return lang === "en" ? "Overpaid" : "高薪低能";
  return null;
}

/**
 * 板凳匪徒：身价不高、出场不多，但致胜成色/效率够狠——默认隐藏，球探可挖出。
 * 门槛刻意偏严，避免球探一刷一片标。
 */
function isBenchBandit(p) {
  if (!isRecord(p) || p.valueArchetype === "bargain") return false;
  const intangibles = isRecord(p.intangibles) ? p.intangibles : {};
  const impact = finiteOr(intangibles.winningImpact, 50);
  const adapt = finiteOr(intangibles.systemAdapt, 50);
  const ceil = finiteOr(intangibles.ceiling, 50);
  const mult = finiteOr(isRecord(p.market) ? p.market.salaryMult : undefined, 1);
  const mpg = finiteOr(rawOf(p).mpg, 20);
  const ppg = finiteOr(rawOf(p).ppg, 0);
  const tier = strOr(p.hiddenTier);
  const roleOk =
    tier === "bench" ||
    tier === "sixth" ||
    tier === "water_cooler" ||
    (tier === "starter" && mpg <= 24) ||
    mpg <= 24;
  return (
    roleOk &&
    impact >= 74 &&
    adapt >= 68 &&
    ceil >= 66 &&
    mult <= 1.25 &&
    ppg >= 9 &&
    statOr(p.scoring, 50) + statOr(p.defense, 50) >= 145
  );
}

/**
 * Scout-only reveals: 妖人 / 板凳匪徒. Never call unless scout pack is active.
 */
export function scoutLabel(p, lang = "zh") {
  if (!isRecord(p)) return null;
  if (p.valueArchetype === "bargain") return lang === "en" ? "Gem" : "妖人";
  if (isBenchBandit(p)) return lang === "en" ? "Bench bandit" : "板凳匪徒";
  return null;
}

export function isHiddenGem(p) {
  return (isRecord(p) && p.valueArchetype === "bargain") || isBenchBandit(p);
}

/** Human-readable salary context for tooltips / meta lines. */
export function marketMeta(pIn, lang = "zh") {
  const p = isRecord(pIn) ? pIn : {};
  const m = isRecord(p.market)
    ? p.market
    : estimateMarketContract(p, isRecord(p.intangibles) ? p.intangibles : {});
  const salaryEst = finiteOr(m.salaryEst, 0);
  const leagueAvg = finiteOr(m.leagueAvg, 0);
  // B376: a string salaryMult is save-controlled display text, shown
  // verbatim (B93: still shown, escaped by the view) -- sanitizing it to
  // 1 (B375) silently hid it. Other corrupt shapes keep the 1 default;
  // every HTML caller escapes this line.
  const salaryMult =
    typeof m.salaryMult === "string" && m.salaryMult ? m.salaryMult : statOr(m.salaryMult, 1);
  const mil = salaryEst >= 1e6 ? `${(salaryEst / 1e6).toFixed(1)}M` : `${Math.round(salaryEst / 1e3)}K`;
  const avgMil =
    leagueAvg >= 1e6 ? `${(leagueAvg / 1e6).toFixed(1)}M` : `${Math.round(leagueAvg / 1e3)}K`;
  return lang === "en"
    ? `Est. salary ${mil} (league avg ${avgMil} · ${salaryMult}×)`
    : `估年薪 ${mil}（当季均薪 ${avgMil} · ${salaryMult}×）`;
}
