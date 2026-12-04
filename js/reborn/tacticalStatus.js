/**
 * Tactical status (#8, ?exp=status) — the third ladder. Trust buys minutes, autonomy buys permission,
 * status buys how the team uses you. Owner rulings 2026-12-02 (docs/implementation/tactical-status-design.md):
 * five rungs with names that fit non-scorers, Build-aware meaning, a rolling performance window judged by
 * role/Build, decay without cliffing (a short slump never costs long-term status at once), a real tactical
 * tilt (not the held focus that survived only 2/80 S0 games), a moderate teammate-acceptance effect, and
 * independence from trust — status never changes minutes, the role, or the contract.
 *
 * Shape (mirrors ask.js): statusFacts -> assessStatus -> the driver records player.tacticalStatus and arms
 * the tilt (sim.applyStatusTilt). Pure, no dice: the only randomness in the room is the games already played.
 */
import { MIN_JUDGED_MINUTES, ROLE_LABEL, roleForTrust } from "./trust.js";

/** The five rungs, 0-4. Names fit non-scorers: Rodman can be a 球队核心 without being the first scoring option. */
export const STATUS_RUNGS = Object.freeze(["role", "rotation", "hub", "core", "teamcore"]);
export const RUNG_LABEL = Object.freeze({
  role: { zh: "角色球员", en: "Role player" },
  rotation: { zh: "轮换支柱", en: "Rotation pillar" },
  hub: { zh: "战术支点", en: "Tactical hub" },
  core: { zh: "战术核心", en: "Tactical core" },
  teamcore: { zh: "球队核心", en: "Team core" },
});

/** What high status means, by Build (owner table). */
export const BUILDS = Object.freeze(["scorer", "organizer", "shooter", "defender", "rebounder", "allround"]);
export const BUILD_LABEL = Object.freeze({
  scorer: { zh: "得分手", en: "Scorer" },
  organizer: { zh: "组织者", en: "Organizer" },
  shooter: { zh: "无球射手", en: "Off-ball shooter" },
  defender: { zh: "防守专家", en: "Defensive specialist" },
  rebounder: { zh: "篮板专家", en: "Rebound specialist" },
  allround: { zh: "全能核心", en: "All-around core" },
});

/** What the rung buys, by Build — the words the card and the tactics panel use (honest: a tilt, not a promise). */
export const BUILD_EFFECT = Object.freeze({
  scorer: { zh: "更多终结机会：球队更常把球交给你完成进攻", en: "More finishing chances: the team looks for you to finish" },
  organizer: { zh: "更多持球组织、挡拆与传球机会", en: "More on-ball organizing, pick-and-roll and passing chances" },
  shooter: { zh: "更多为你创造的接球投篮机会", en: "More catch-and-shoot chances created for you" },
  defender: { zh: "更多关键防守对位", en: "More key defensive assignments" },
  rebounder: { zh: "更明确的篮板与内线任务", en: "Clearer rebounding and interior duties" },
  allround: { zh: "更灵活的战术参与", en: "More flexible tactical involvement" },
});

/** The rolling window: the last N judged games. A short slump barely moves a 10-game rate — that is the no-cliffing. */
export const STATUS_WINDOW = 10;
/** Fewer judged games than this and there is nothing to assess yet. */
export const STATUS_MIN_GAMES = 3;
/** A rung falls only after this many consecutive below-the-floor assessments. One bad game never costs a rung. */
export const STATUS_SLUMP_LIMIT = 2;
/** Teammate acceptance per rung (teamplay.js): +2.5pp a rung, +10pp at the top — moderate, never a guarantee. */
export const STATUS_ACCEPTANCE_PER_RUNG = 0.025;

/** The highest rung a role may climb to. The cap blocks promotion only: a benched core keeps his rung (he cannot
 * lose touches he never had) and cannot climb from the bench either — no minutes, no evidence. */
export const ROLE_STATUS_CAP = Object.freeze({ dnp: 0, garbage: 1, bench: 2, rotation: 3, starter: 4 });

const n = (v, d = 50) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** How strong his case is for each Build, from his own ratings (cf. takeoverKind kindScores). */
export function buildScores(card) {
  const c = card || {};
  return {
    scorer: n(c.scoring, Math.max(n(c.three), n(c.mid), n(c.paint))),
    organizer: 0.6 * n(c.pass) + 0.25 * n(c.iq) + 0.15 * n(c.handle),
    shooter: 0.75 * n(c.three) + 0.25 * (Number.isFinite(Number(c.threeTend)) ? Number(c.threeTend) : 30),
    defender: Math.max(n(c.defense), 0.6 * n(c.steal) + 0.4 * n(c.perimDef), 0.65 * n(c.block) + 0.35 * n(c.interiorDef)),
    rebounder: n(c.rebound) - 8, // every big has the glass: only the one who does little else is a rebounder
  };
}

/**
 * His Build: the strongest specialty, but scoring is the default identity — a specialist has to beat his scoring
 * by 10 to be one (the takeoverKind rule), and two specialties neck-and-neck means he is an all-rounder, not either.
 * Nothing stands out (top specialty under 70) is an all-rounder too.
 */
export function buildOf(card) {
  const s = buildScores(card);
  const specs = ["organizer", "shooter", "defender", "rebounder"].map((k) => [k, s[k]]).sort((a, b) => b[1] - a[1]);
  const [topKind, topScore] = specs[0];
  const second = specs[1][1];
  if (topScore < 70 && s.scorer < 70) return "allround"; // nothing stands out, not even the scoring
  if (topScore - s.scorer < 10) return "scorer";
  if (topScore - second < 5) return "allround";
  return topKind;
}

/** The per-36 rate a Build is judged on, and the thresholds to climb (UP) and to hold (DOWN) each rung. */
const BUILD_EVIDENCE = Object.freeze({
  scorer: { rate: (g) => (g.pts / g.min) * 36, up: [10, 14, 18, 22], down: [8, 12, 16, 20] },
  organizer: { rate: (g) => (g.ast / g.min) * 36, up: [4, 6, 8, 10], down: [3, 5, 7, 9] },
  shooter: { rate: (g) => (g.tpm / g.min) * 36, up: [1.0, 1.5, 2.0, 2.5], down: [0.7, 1.1, 1.6, 2.1] },
  defender: { rate: (g) => ((g.stl + g.blk) / g.min) * 36, up: [1.5, 2.0, 2.5, 3.0], down: [1.1, 1.6, 2.1, 2.6] },
  rebounder: { rate: (g) => (g.reb / g.min) * 36, up: [8, 10, 12, 14], down: [7, 9, 11, 13] },
  allround: { rate: (g) => (g.gs / g.min) * 36, up: [6, 9, 12, 15], down: [4.5, 7.5, 10.5, 13.5] },
});

/** No field on an old save: a role player, nothing retro-granted. */
export function defaultStatus() {
  return { rung: 0, build: "allround", since: 0, slump: 0 };
}

/** The stored record, or the default for a run that never earned one. Never mutates the input. */
export function statusOf(reborn) {
  const s = reborn?.player?.tacticalStatus;
  if (!s || !Number.isFinite(Number(s.rung))) return defaultStatus();
  return { rung: Math.max(0, Math.min(4, Math.round(Number(s.rung)))), build: BUILDS.includes(s.build) ? s.build : "allround", since: Number(s.since) || 0, slump: Number(s.slump) || 0 };
}

/**
 * Everything the assessment reads, from the run: the trailing window in the season log, his Build from the card,
 * and the trust floor (a garbage-time hero cannot climb past rung 1 no matter how hot one week was). Pure.
 */
export function statusFacts(reborn, { card = null } = {}) {
  const log = reborn?.player?.seasonLog || [];
  const trust = reborn?.player?.coachTrust ?? 25;
  const role = roleForTrust(trust);
  const build = buildOf(card);
  const window = log.slice(-STATUS_WINDOW).filter((g) => (g.min ?? 0) >= MIN_JUDGED_MINUTES);
  const totals = window.reduce(
    (t, g) => ({
      min: t.min + (g.min || 0), pts: t.pts + (g.pts || 0), ast: t.ast + (g.ast || 0),
      tpm: t.tpm + (g.tpm || 0), tpa: t.tpa + (g.tpa || 0), stl: t.stl + (g.stl || 0),
      blk: t.blk + (g.blk || 0), reb: t.reb + (g.reb || 0), gs: t.gs + (g.gs || 0),
    }),
    { min: 0, pts: 0, ast: 0, tpm: 0, tpa: 0, stl: 0, blk: 0, reb: 0, gs: 0 },
  );
  const ev = BUILD_EVIDENCE[build];
  // A shooter bricking his threes is not earning status: under 30% from three the rate counts half.
  let rate = totals.min > 0 ? ev.rate(totals) : 0;
  const halved = build === "shooter" && totals.tpa >= 10 && totals.tpm / totals.tpa < 0.3;
  if (halved) rate *= 0.5;
  return { build, role, trust, cap: ROLE_STATUS_CAP[role] ?? 0, halved, games: window.length, min: Math.round(totals.min * 10) / 10, rate: Math.round(rate * 100) / 100, logLength: log.length };
}

/**
 * The rung after this game. Pure, no dice, never mutates its inputs, and never touches minutes, the role, or
 * the contract — it only returns the new record. At most one rung a game, up or down; a fall needs
 * STATUS_SLUMP_LIMIT consecutive below-the-floor windows, so one bad game costs nothing.
 */
export function assessStatus(facts, prev = null) {
  const before = statusOf({ player: { tacticalStatus: prev } });
  const ev = BUILD_EVIDENCE[facts.build];
  const score = facts.rate;
  let { rung, slump } = before;
  let changed = 0;
  let since = before.since;
  if (facts.games >= STATUS_MIN_GAMES) {
    if (rung < 4 && rung + 1 <= facts.cap && score >= ev.up[rung]) {
      rung += 1;
      slump = 0;
      changed = 1;
      since = facts.logLength;
    } else if (rung > 0 && score < ev.down[rung - 1]) {
      slump += 1;
      if (slump >= STATUS_SLUMP_LIMIT) {
        rung -= 1;
        slump = 0;
        changed = -1;
        since = facts.logLength;
      }
    } else {
      slump = 0;
    }
  }
  return { rung, build: facts.build, since, slump, changed, score, games: facts.games, rate: facts.rate, role: facts.role, cap: facts.cap };
}

/** The rung's name in the UI language. */
export const rungLabel = (rung, lang = "zh") => RUNG_LABEL[STATUS_RUNGS[Math.max(0, Math.min(4, Math.round(rung || 0)))]]?.[lang === "en" ? "en" : "zh"] ?? "";
/** The Build's name in the UI language. */
export const buildLabel = (build, lang = "zh") => BUILD_LABEL[build]?.[lang === "en" ? "en" : "zh"] ?? "";
/** What this rung buys, for this Build — the honest line on the card and the tactics panel. */
export const effectLabel = (build, lang = "zh") => BUILD_EFFECT[build]?.[lang === "en" ? "en" : "zh"] ?? "";

/**
 * The status line for the career card: rung, Build, and what it buys (rung 0-1 buys nothing yet, and says so).
 * "这是机会，不是保证" — the tilt is real, the shots still have to fall.
 */
export function describeStatus(reborn, { card = null, lang = "zh" } = {}) {
  const s = statusOf(reborn);
  const build = s.build === "allround" && card ? buildOf(card) : s.build;
  const rung = RUNG_LABEL[STATUS_RUNGS[s.rung]][lang === "en" ? "en" : "zh"];
  const b = BUILD_LABEL[build][lang === "en" ? "en" : "zh"];
  if (s.rung < 2) {
    return lang === "en"
      ? `Tactical status: ${rung} · ${b} — no standing tilt yet. Play your game well over the last ${STATUS_WINDOW} games and the team will start to run through you.`
      : `战术地位：${rung} · ${b}——还没有固定的战术倾斜。按你的打法打好最近 ${STATUS_WINDOW} 场，球队会开始围绕你打球。`;
  }
  return lang === "en"
    ? `Tactical status: ${rung} · ${b} — ${BUILD_EFFECT[build].en}.`
    : `战术地位：${rung} · ${b}——${BUILD_EFFECT[build].zh}。`;
}

/** The post-game line when the rung moved tonight, "" when it did not. */
export function describeStatusChange(reportStatus, lang = "zh") {
  if (!reportStatus || !reportStatus.changed) return "";
  const rung = RUNG_LABEL[STATUS_RUNGS[reportStatus.rung]][lang === "en" ? "en" : "zh"];
  return reportStatus.changed > 0
    ? lang === "en"
      ? `Tactical status rose to ${rung} — the team will use you this way from the next game.`
      : `战术地位升至「${rung}」，从下一场起球队会按这个方式用你。`
    : lang === "en"
      ? `Tactical status fell to ${rung} — the team leans on you less until the window turns.`
      : `战术地位降至「${rung}」，球队暂时没那么倚重你，等最近的表现回暖再说。`;
}

/** What each Build's rate is called in plain words, and its unit (the technical name stays in the detail line). */
export const RATE_NAME = Object.freeze({
  scorer: { zh: "每 36 分钟得分", en: "points per 36 minutes" },
  organizer: { zh: "每 36 分钟助攻", en: "assists per 36 minutes" },
  shooter: { zh: "每 36 分钟三分命中", en: "threes made per 36 minutes" },
  defender: { zh: "每 36 分钟抢断+盖帽", en: "steals + blocks per 36 minutes" },
  rebounder: { zh: "每 36 分钟篮板", en: "rebounds per 36 minutes" },
  allround: { zh: "每 36 分钟综合比赛贡献", en: "all-round game contribution per 36 minutes" },
});
export const RATE_UNIT = Object.freeze({
  scorer: { zh: "分/36分钟", en: "pts/36" },
  organizer: { zh: "助攻/36分钟", en: "ast/36" },
  shooter: { zh: "三分命中/36分钟", en: "3PM/36" },
  defender: { zh: "抢断+盖帽/36分钟", en: "stl+blk/36" },
  rebounder: { zh: "篮板/36分钟", en: "reb/36" },
  allround: { zh: "效率值 Game Score/36", en: "Game Score/36" },
});

const round2 = (v) => Math.round(v * 100) / 100;

/**
 * Where he stands against the rules assessStatus really applies, as numbers (pure; reads the run, changes nothing): the bar for the next rung
 * and the gap to it, the other conditions a climb needs (a minimum of judged games; the rung his CURRENT role allows), and the line he must hold
 * (a rung falls only after STATUS_SLUMP_LIMIT consecutive assessments below it). A card is needed for his Build; without one it is the all-round reading.
 */
export function statusProgress(reborn, { card = null } = {}) {
  const s = statusOf(reborn);
  const facts = statusFacts(reborn, { card });
  const ev = BUILD_EVIDENCE[facts.build];
  const rung = s.rung;
  const need = rung < 4 ? ev.up[rung] : null;
  return {
    rung, build: facts.build, role: facts.role, rate: facts.rate, games: facts.games, minGames: STATUS_MIN_GAMES, halved: facts.halved,
    next: rung < 4 ? rung + 1 : null, need, gap: need == null ? 0 : Math.max(0, round2(need - facts.rate)),
    cap: facts.cap, capBlocks: rung < 4 && rung + 1 > facts.cap,
    hold: rung > 0 ? ev.down[rung - 1] : null, slump: s.slump, slumpLimit: STATUS_SLUMP_LIMIT,
  };
}

const num = (v) => Number(v).toFixed(2);

/**
 * The panel's words, from statusProgress: what the coach sees now, the next rung, the performance against its bar, every condition (met or not), one piece of
 * advice from the FIRST unmet condition (never a promise: "meeting the bar" alone does not climb), the line to hold, and the technical name last.
 */
export function describeProgress(p, lang = "zh") {
  const en = lang === "en";
  const t = (zh, e) => (en ? e : zh);
  const label = (i) => RUNG_LABEL[STATUS_RUNGS[i]][en ? "en" : "zh"];
  const name = RATE_NAME[p.build][en ? "en" : "zh"];
  const unit = RATE_UNIT[p.build][en ? "en" : "zh"];
  const roleName = ROLE_LABEL[p.role]?.[en ? "en" : "zh"] ?? p.role;
  const out = { now: `${label(p.rung)} · ${BUILD_LABEL[p.build][en ? "en" : "zh"]}`, effect: null, next: null, performance: null, conditions: [], advice: null, hold: null, notes: [], detail: null };
  out.detail = t(`统计口径：${name}（${unit}），取最近 ${STATUS_WINDOW} 场里有评分的比赛。`, `Measured as: ${name} (${unit}), over the last ${STATUS_WINDOW} games you were judged in.`);
  out.effect = p.rung >= 2
    ? t(`球队现在这样用你：${BUILD_EFFECT[p.build].zh}。`, `How the team uses you now: ${BUILD_EFFECT[p.build].en}.`)
    : t("还没有固定的战术倾斜。", "No standing tilt yet.");
  if (p.halved) out.notes.push(t("三分命中率低于 30% 时，这一项只按一半计。", "Under 30% from three, this counts at half."));
  if (p.rung > 0) {
    out.hold = t(
      `保级线 ${num(p.hold)}：连续 ${p.slumpLimit} 次评估低于它才会降到「${label(p.rung - 1)}」（现在已有 ${p.slump}/${p.slumpLimit} 次）。一场糟糕的比赛不会让你掉档。`,
      `Line to hold: ${num(p.hold)}. Only ${p.slumpLimit} assessments in a row below it drop you to ${label(p.rung - 1)} (${p.slump}/${p.slumpLimit} so far). One bad game never costs a rung.`,
    );
  }
  if (p.next == null) {
    out.next = t("已是最高档。", "Already the top rung.");
    out.advice = t("保持稳定的比赛贡献，就能留住球队核心的地位。", "Keep the contribution steady and the team-core status stays.");
    out.performance = t(`近期表现 ${num(p.rate)}`, `Recent form ${num(p.rate)}`);
    return out;
  }
  out.next = t(`下一阶段：${label(p.next)}`, `Next: ${label(p.next)}`);
  out.performance = p.games === 0
    ? t(`还没有评分的比赛。下一档的表现要求是 ${num(p.need)}（${name}）。`, `No judged games yet. The bar for the next rung is ${num(p.need)} (${name}).`)
    : t(
    `近期表现 ${num(p.rate)} / ${num(p.need)}${p.gap > 0 ? `，距离下一档的表现要求还差 ${num(p.gap)}` : "，表现要求已达到"}。`,
    `Recent form ${num(p.rate)} / ${num(p.need)}${p.gap > 0 ? `, ${num(p.gap)} short of the bar for the next rung` : ", the bar for the next rung is met"}.`,
  );
  const capName = label(Math.max(0, p.cap));
  out.conditions = [
    { met: p.gap === 0, text: t(`表现达到 ${num(p.need)}（现在 ${num(p.rate)}）`, `Form reaches ${num(p.need)} (now ${num(p.rate)})`) },
    { met: p.games >= p.minGames, text: t(`至少 ${p.minGames} 场有评分的比赛（现在 ${p.games} 场）`, `At least ${p.minGames} judged games (now ${p.games})`) },
    { met: !p.capBlocks, text: t(`出场角色允许（现在是「${roleName}」，最高可到「${capName}」）`, `Your role allows it (now ${roleName}; it tops out at ${capName})`) },
  ];
  if (p.capBlocks) {
    out.advice = t(`你现在的出场角色（${roleName}）最高只能到「${capName}」。表现再好也要先争取教练信任和更多出场，才能继续往上走。`, `Your role (${roleName}) tops out at ${capName}. Even great numbers need more of the coach's trust and minutes before the next rung opens.`);
  } else if (p.games < p.minGames) {
    out.advice = t(`再打 ${p.minGames - p.games} 场有评分的比赛，评估才会开始。`, `Play ${p.minGames - p.games} more judged game${p.minGames - p.games === 1 ? "" : "s"} and the assessment starts.`);
  } else if (p.gap > 0) {
    out.advice = t(`继续做你这类球员该做的事：把「${name}」提高 ${num(p.gap)}。`, `Keep doing what your kind of player does: raise ${name} by ${num(p.gap)}.`);
  } else {
    out.advice = t("条件都已满足，下一场评估时升档。", "Every condition is met: the next assessment moves you up.");
  }
  return out;
}

