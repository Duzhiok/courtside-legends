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
import { MIN_JUDGED_MINUTES, roleForTrust } from "./trust.js";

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
  if (build === "shooter" && totals.tpa >= 10 && totals.tpm / totals.tpa < 0.3) rate *= 0.5;
  return { build, role, trust, cap: ROLE_STATUS_CAP[role] ?? 0, games: window.length, min: Math.round(totals.min * 10) / 10, rate: Math.round(rate * 100) / 100, logLength: log.length };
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
