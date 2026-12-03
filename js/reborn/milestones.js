/**
 * Player Reborn — milestones (#13, first playable slice, ?exp=milestones).
 *
 * What a career MEANT, from the season log alone: firsts, single-game
 * marks, career totals and team achievements. The log is the only source —
 * an old save with a partial log honestly shows fewer milestones, nothing
 * is back-filled, and no milestone ever changes a rating, trust or a game.
 *
 * The shape mirrors honors.js (settlePlayoffSeason): `milestonesFor` is the
 * pure derive, `settleMilestones` is the idempotent append (one stored
 * record per milestone + one timeline event each), and the timeline, the
 * post-game report and the museum all read the same records.
 *
 * Thresholds are the owner's first-version numbers (2026-12-02 rulings):
 * scoring 5 / 10 / 15 / 20 / 30 / 40 / 50; rebounds 5 / 10 / 15 / 20;
 * assists 3 / 5 / 10 / 15; steals 2 / 3 / 5; blocks 2 / 3 / 5; career
 * games 10 / 50 / 100 / 250 / 500 / 1000; career points 100 / 500 / 1000 /
 * 2500 / 5000 / 10000 / 20000; team achievements — first win, first
 * playoffs, first series win, first title.
 *
 * NOT in this slice: the standing evaluation (a later slice, independent
 * of the coach's legacyScore), single-season marks, consecutive-games
 * streaks. A milestone record is `{ id, kind, ... }` where `kind` is
 * "first" | "game" | "career" | "team"; `game` is the season-game number
 * it happened in (with `year` + `opp`), `count` is how many games have
 * reached a single-game mark (repeats aggregate, the museum shows
 * "30+ 分 ×4" with the first game, not four lines).
 */
import { clubCode } from "./clubLabel.js";
import { appendLegacyEvent, legacyOf } from "../career/careerRelationships.js";

export const MILESTONE_POINTS = Object.freeze([5, 10, 15, 20, 30, 40, 50]);
export const MILESTONE_REBOUNDS = Object.freeze([5, 10, 15, 20]);
export const MILESTONE_ASSISTS = Object.freeze([3, 5, 10, 15]);
export const MILESTONE_STEALS = Object.freeze([2, 3, 5]);
export const MILESTONE_BLOCKS = Object.freeze([2, 3, 5]);
export const MILESTONE_GAMES = Object.freeze([10, 50, 100, 250, 500, 1000]);
export const MILESTONE_CAREER_POINTS = Object.freeze([100, 500, 1000, 2500, 5000, 10000, 20000]);

const GAME_MARKS = Object.freeze([
  ["pts", MILESTONE_POINTS],
  ["reb", MILESTONE_REBOUNDS],
  ["ast", MILESTONE_ASSISTS],
  ["stl", MILESTONE_STEALS],
  ["blk", MILESTONE_BLOCKS],
]);

const logOf = (reborn) => (Array.isArray(reborn?.player?.seasonLog) ? reborn.player.seasonLog : []);
/** The games he actually played in (a dressed-but-DNP line is a game on the roster, not a game played). */
const playedOf = (reborn) => logOf(reborn).filter((e) => (e.min || 0) > 0);
const num = (e, key) => (Number.isFinite(e[key]) ? e[key] : 0);

/** Career totals, a pure sum over the log (regular season + playoffs: a point is a point). */
export function careerTotals(reborn) {
  const log = logOf(reborn);
  const played = playedOf(reborn);
  const total = { games: played.length, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0 };
  for (const e of log) for (const k of ["pts", "reb", "ast", "stl", "blk"]) total[k] += num(e, k);
  return total;
}

/** Where it happened: the game number + opponent a milestone carries (null when no game on record). */
const where = (entry) => (entry ? { year: entry.year, game: entry.game, opp: entry.opp } : { year: null, game: null, opp: null });

/** The firsts: the scan hitting it, in log order. A first is the game it happened in. */
function firstsOf(log, played) {
  const first = (pred, list = log) => list.find(pred) || null;
  const dd = (e) => [num(e, "pts"), num(e, "reb"), num(e, "ast")].filter((v) => v >= 10).length;
  const out = [];
  const add = (id, entry) => { if (entry) out.push({ id, kind: "first", ...where(entry) }); };
  add("first-appearance", first((e) => (e.min || 0) > 0, played));
  add("first-points", first((e) => num(e, "pts") > 0));
  add("first-assist", first((e) => num(e, "ast") > 0));
  add("first-start", first((e) => e.started));
  add("first-win", first((e) => e.won));
  add("first-double-double", first((e) => dd(e) >= 2));
  add("first-triple-double", first((e) => dd(e) >= 3));
  add("first-playoff-game", first((e) => e.po && (e.min || 0) > 0, played));
  return out;
}

/** Single-game marks: each threshold, the first game that reached it, and how many games have reached it. */
function gameMarksOf(log) {
  const out = [];
  for (const [metric, thresholds] of GAME_MARKS) {
    for (const t of thresholds) {
      const reached = log.filter((e) => num(e, metric) >= t);
      if (!reached.length) continue;
      out.push({ id: `${metric}-${t}`, kind: "game", metric, threshold: t, count: reached.length, ...where(reached[0]) });
    }
  }
  return out;
}

/** Career totals: the game the running total first crossed each threshold (regular season + playoffs). */
function careerMarksOf(log) {
  const out = [];
  let games = 0;
  let pts = 0;
  const gamesHit = new Set();
  const ptsHit = new Set();
  for (const e of log) {
    if ((e.min || 0) > 0) games += 1;
    pts += num(e, "pts");
    for (const t of MILESTONE_GAMES) {
      if (games >= t && !gamesHit.has(t)) { gamesHit.add(t); out.push({ id: `games-${t}`, kind: "career", metric: "games", threshold: t, value: games, ...where(e) }); }
    }
    for (const t of MILESTONE_CAREER_POINTS) {
      if (pts >= t && !ptsHit.has(t)) { ptsHit.add(t); out.push({ id: `career-pts-${t}`, kind: "career", metric: "pts", threshold: t, value: pts, ...where(e) }); }
    }
  }
  return out;
}

/** Team achievements, the real derivable ones: first playoffs (first playoff game on the log), first series win, first title. */
function teamMarksOf(reborn, log) {
  const out = [];
  const firstPo = log.find((e) => e.po) || null;
  if (firstPo) out.push({ id: "first-playoffs", kind: "team", ...where(firstPo) });
  const po = reborn?.playoffs;
  const userId = po?.userId ?? reborn?.player?.teamId;
  const wonSeries = (po?.series || []).filter((s) => s && s.winner && s.winner === userId);
  // Earliest first: the bracket lists series in round order, so the first won series is the first series win.
  if (wonSeries.length) {
    const s = wonSeries[0];
    const clincher = [...log].reverse().find((e) => e.po && e.po.series === s.id) || null;
    out.push({ id: "first-series-win", kind: "team", series: s.id, round: s.round ?? null, ...where(clincher) });
  }
  const titles = (reborn?.honors || []).filter((h) => h.type === "champion").sort((a, b) => a.year - b.year);
  if (titles.length) {
    const h = titles[0];
    const clincher = (h.finals?.clinchedGameId && log.find((e) => e.gameId === h.finals.clinchedGameId)) || null;
    out.push({ id: "first-title", kind: "team", year: h.year, ...(clincher ? where(clincher) : { game: null, opp: null }) });
  }
  return out;
}

/**
 * Every milestone the log (plus the playoff bracket and the honours) supports, in a stable order: firsts, single-game marks,
 * career totals, team achievements. Pure: the same log always derives the same list.
 */
export function milestonesFor(reborn) {
  const log = logOf(reborn);
  if (!log.length) return [];
  const played = playedOf(reborn);
  return [...firstsOf(log, played), ...gameMarksOf(log), ...careerMarksOf(log), ...teamMarksOf(reborn, log)];
}

/** One timeline event for a milestone record (the display fields ride along, so the line renders without re-deriving). */
const timelineEventFor = (m) => ({
  year: m.year,
  event: "milestone",
  id: m.id,
  kind: m.kind,
  ...(m.metric ? { metric: m.metric } : {}),
  ...(m.threshold != null ? { threshold: m.threshold } : {}),
  ...(m.value != null ? { value: m.value } : {}),
  ...(m.count != null ? { count: m.count } : {}),
  ...(m.game != null ? { game: m.game } : {}),
  ...(m.opp ? { opp: m.opp } : {}),
  ...(m.series ? { series: m.series } : {}),
  ...(m.round != null ? { round: m.round } : {}),
});

/**
 * Settle milestones from the log: append newly-crossed records to `reborn.milestones` (idempotent by id) and one timeline event
 * each. Also heals a timeline event missing for a stored record (a save that kept the record but not the line). Returns a new
 * state, or the same object when there is nothing to do. Touches milestones and the timeline only — never trust, ratings or the log.
 */
export function settleMilestones(reborn) {
  if (!reborn || !Array.isArray(reborn?.player?.seasonLog)) return reborn;
  const derived = milestonesFor(reborn);
  const stored = Array.isArray(reborn.milestones) ? reborn.milestones : [];
  const have = new Set(stored.map((m) => m.id));
  const fresh = derived.filter((m) => !have.has(m.id));
  const events = reborn.timeline?.events || [];
  const haveEvent = new Set(events.filter((e) => e.event === "milestone").map((e) => e.id));
  const all = [...stored, ...fresh];
  const missingEvents = all.filter((m) => m.year != null && !haveEvent.has(m.id));
  if (!fresh.length && !missingEvents.length) return reborn;
  const next = structuredClone(reborn);
  next.milestones = all;
  next.timeline = { ...(next.timeline || {}), events: [...events, ...missingEvents.map(timelineEventFor)] };
  return next;
}

const MARK_NAME = {
  pts: ["分", "points"],
  reb: ["篮板", "rebounds"],
  ast: ["助攻", "assists"],
  stl: ["抢断", "steals"],
  blk: ["盖帽", "blocks"],
};

/** The name of one milestone (no game, no count): "首次首发", "单场 30 分", "生涯 1000 分", "首夺总冠军". */
export function milestoneName(m, lang = "zh") {
  const en = lang === "en";
  const mark = (metric, t) => (en ? `${t}-${MARK_NAME[metric][1]} game` : `单场 ${t} ${MARK_NAME[metric][0]}`);
  switch (m.id) {
    case "first-appearance": return en ? "First appearance" : "首次登场";
    case "first-points": return en ? "First points" : "首分";
    case "first-assist": return en ? "First assist" : "首次助攻";
    case "first-start": return en ? "First start" : "首次首发";
    case "first-win": return en ? "First win" : "首胜";
    case "first-double-double": return en ? "First double-double" : "首次两双";
    case "first-triple-double": return en ? "First triple-double" : "首次三双";
    case "first-playoff-game": return en ? "Playoff debut" : "季后赛首秀";
    case "first-playoffs": return en ? "First playoffs" : "首次打进季后赛";
    case "first-series-win": return en ? `First playoff series win${m.round != null ? ` (round ${m.round})` : ""}` : `季后赛系列赛首胜${m.round != null ? `（第 ${m.round} 轮）` : ""}`;
    case "first-title": return en ? "First championship" : "首夺总冠军";
    default:
      if (m.kind === "game" && m.metric && m.threshold != null) return mark(m.metric, m.threshold);
      if (m.kind === "career" && m.metric === "games") return en ? `${m.threshold} career games` : `生涯出战 ${m.threshold} 场`;
      if (m.kind === "career" && m.metric === "pts") return en ? `${m.threshold} career points` : `生涯 ${m.threshold} 分`;
      return m.id;
  }
}

/**
 * One milestone as one line: the name, the game it happened in, and the repeat count for a single-game mark.
 * "首次首发 · 第 3 场对 LAL" / "30-points game · Game 12 vs LAL · ×4". A record with no game on record names only itself.
 */
export function milestoneText(m, lang = "zh") {
  if (!m) return "";
  const en = lang === "en";
  const name = milestoneName(m, lang);
  const parts = [name];
  if (m.game != null) {
    const opp = m.opp ? clubCode(m.opp, m.year) : "";
    parts.push(en ? `Game ${m.game}${opp ? ` vs ${opp}` : ""}` : `第 ${m.game} 场${opp ? `对 ${opp}` : ""}`);
  }
  if (m.count != null && m.count > 1) parts.push(`×${m.count}`);
  return parts.join(en ? " · " : " · ");
}

/** The post-game lines for milestones that fired tonight ("" when none). */
export function describeMilestones(milestones, lang = "zh") {
  if (!Array.isArray(milestones) || !milestones.length) return [];
  return milestones.map((m) => (lang === "en" ? `Milestone: ${milestoneText(m, "en")}` : `里程碑：${milestoneText(m, "zh")}`));
}

/** One career-timeline line for a milestone event (consumed by careerTimelineHtml). */
export function milestoneTimelineLine({ event, lang = "zh" } = {}) {
  if (!event || event.event !== "milestone") return "";
  const year = event.year != null ? `${event.year} ${lang === "en" ? "season" : "赛季"}：` : "";
  return `<p>${year}${lang === "en" ? "Milestone — " : "里程碑 — "}${milestoneText(event, lang)}</p>`;
}

/** The account's legacy log gets an idempotent copy of the run's milestones (the run is the truth; deduped by id). */
export function mirrorMilestonesToAccount(account, reborn) {
  if (!account || !reborn) return 0;
  let added = 0;
  for (const m of reborn.milestones || []) {
    const before = legacyOf(account).length;
    appendLegacyEvent(account, {
      id: `milestone:${reborn.seed}:${m.id}`,
      type: "milestone",
      season: m.year,
      summary: milestoneText(m, "zh"),
      summaryEn: milestoneText(m, "en"),
      data: { milestoneId: m.id, kind: m.kind, year: m.year, game: m.game ?? null },
    });
    if (legacyOf(account).length > before) added += 1;
  }
  return added;
}
