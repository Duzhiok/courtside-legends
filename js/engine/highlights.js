/**
 * Player game highlights (B183 / B3 first slice, design docs/implementation/player-highlights-design.md): after a game a player has one main story and up to two
 * secondary ones, kept for the last five team games, DNP included. INFORMATION ONLY: nothing here feeds back into play, trust, growth or the market.
 *
 * A highlight is `type + facts`, never a sentence: the view renders it per language, so switching language re-renders every old row. It is built on the
 * same classifier the form system already uses (formRating.js `gameType`, the one with the thresholds), so there is one opinion of a night's play, not two.
 * Only what a box score can prove has a type. Slice 9 added the first engine counter (per-quarter points on the sim player, pure recording), so a
 * fourth-quarter burst is provable when the split is present and sums to the points; slice 10 added the second (signature-skill firings), so a
 * signature night is provable when the count is present; slice 11 added the third (Q4/OT go-ahead baskets), so "the go-ahead three" is provable
 * the same way; slice 12 added the fourth (the longest run of consecutive made field goals), so a takeover stretch is provable too.
 *
 * Pure, and DERIVED where the rows already exist: for a Reborn hero the per-game rows are in `seasonLog`, so a highlight is computed when it is read and
 * nothing new is saved (idempotent by construction, and a log row from before the line was complete is shown as the line it has, never as a made-up zero).
 * Where no per-game row is kept (slice 2: a My Team season roster), the same `type + facts` row is stored on the player's season/save copy instead —
 * see `appendHighlight` / `recordTeamHighlights` below. Either way the classifier and the row shape are the one above.
 */
import { gameType, rateGame } from "./formRating.js";

export const HIGHLIGHT_GAMES = 5;
const NEEDS = ["stl", "blk", "tov", "fgm", "fga"];

/** Whether a log row carries the whole line the classifier reads (older rows lack steals, blocks, turnovers, field goals: unknown, not zero). */
export const hasFullLine = (row) => NEEDS.every((k) => Number.isFinite(row?.[k]));

/** Which numbers of the night to put in front of the type's name (facts first, never a grade). */
const FACTS = Object.freeze({
  all_round: ["pts", "reb", "ast"], scoring_hot: ["pts", "fg"], offense_only: ["pts", "fg"], efficient: ["pts", "fg"], volume_inefficient: ["pts", "fg"], cold: ["pts", "fg"],
  orchestrator: ["ast", "tov"], connector: ["ast", "tov"], sloppy: ["ast", "tov"], glass: ["reb"], rim: ["blk", "reb"], lockdown: ["stl"],
  defense_only: ["stl", "blk"], defensive_duty: ["stl", "blk"], steady: ["pts", "reb", "ast"], poor: ["pts", "fg"], limited: ["min"], dnp: [],
  q4_burst: ["q4pts", "pts"], // slice 9; an overtime figure is inserted between the two when he scored in OT
  sig_moment: ["sig", "pts"], // slice 10: signature firings first, then the night's points for context
  go_ahead: ["goahead", "pts"], // slice 11: late go-ahead baskets first, then the night's points
  takeover: ["streak", "pts"], // slice 12: the straight makes first, then the night's points
});
/**
 * Slice 9: a fourth-quarter burst is 10+ points in Q4 alone (OT is its own figure, never folded in).
 * Measured (`scripts/measure/highlight-q4.mjs`, 80 seeded 2016 games, 1920 player-games): Q4 >= 10 is
 * 1.61% of men who played (~0.4 a game, both teams) — the same rarity class as scoring_hot (1.9% in
 * the slice-0 measurement); >= 12 would be 0.68%, a story a roster sees a few times a season.
 */
export const Q4_BURST_PTS = 10;

/**
 * The quarter split [Q1, Q2, Q3, Q4, OT] a row carries, or null when it is unknown: no counter (an old
 * save, a mode whose box lacks it), a corrupt shape, or a split that does not sum to the points (a game
 * resumed from a save written before the counter existed). Unknown is never read as "no burst".
 */
export function quarterSplitOf(row) {
  const q = row?.qpts;
  if (!Array.isArray(q) || q.length !== 5 || !Number.isFinite(row?.pts)) return null;
  if (!q.every((v) => Number.isInteger(v) && v >= 0 && v <= 100)) return null;
  return q.reduce((a, b) => a + b, 0) === row.pts ? q : null;
}

/**
 * Slice 10: a signature night is 3+ signature-skill firings (offensive proc or player-fired move,
 * signature block, signature steal — the engine's three real firing points).
 * Measured (`scripts/measure/highlight-signature.mjs`, the same 80 seeded 2016 games as slice 9,
 * 1920 player-games): 93.9% fire none, >= 2 is 3.80% of men who played, >= 3 is 2.45%
 * (~0.6 a game, both teams), >= 4 is 1.56%. Three sits in the scoring_hot / q4_burst rarity class
 * and above the 2-a-game active-signature budget, so merely spending that budget cannot manufacture
 * the highlight — one more real firing has to happen.
 */
export const SIG_MOMENT_COUNT = 3;

/**
 * The signature-firing count a row carries, or null when it is unknown: no counter (an old save, a
 * mode whose box lacks it, a game resumed from a save written before the counter existed — the sim
 * keeps that count unknown rather than tallying a partial one) or a corrupt shape. Unlike the quarter
 * split there is no sum to check it against, so only a plausible non-negative integer is trusted.
 * Unknown is never read as "no signature moment".
 */
export function signatureCountOf(row) {
  const n = row?.sigMoments;
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

/**
 * Slice 11: a go-ahead night is 1+ late go-ahead baskets — a made field goal or free throw in Q4 or
 * overtime that takes his team from tied-or-trailing to leading (each basket judged on its own: in a
 * free-throw sequence or an and-one only the crossing basket counts, a basket that only ties does not).
 * Measured (`scripts/measure/highlight-goahead.mjs`, the same 80 seeded 2016 games as slices 9-10,
 * 1920 player-games, the production counter cross-checked against a possession-by-possession
 * reconstruction): a single Q4/OT go-ahead is already 1.46% of men who played (~0.35 a game, both
 * teams) — the q4_burst (1.61%) / scoring_hot (1.9%) rarity class, so one is the threshold and two
 * (0.16%) would be a story a roster almost never sees. The variants measured beside it: any-quarter
 * go-aheads need 3+ for the same rarity (2.40%) but those are mostly early lead swaps, opening basket
 * included; last-2-minutes (0.26%) and the final go-ahead of the game in Q4/OT (0.63%) are far rarer
 * in this sample, and the final one would need end-of-game crediting instead of a plain counter.
 */
export const GO_AHEAD_COUNT = 1;

/**
 * The late go-ahead count a row carries, or null when it is unknown: no counter (an old save, a mode
 * whose box lacks it, a game resumed from a save written before the counter existed — the sim keeps
 * that count unknown rather than tallying a partial one) or a corrupt shape. Like the signature count
 * there is no sum to check it against, so only a plausible non-negative integer is trusted.
 * Unknown is never read as "no go-ahead basket".
 */
export function goAheadCountOf(row) {
  const n = row?.goAhead;
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

/**
 * Slice 12: a takeover night is a longest run of 6+ consecutive made field goals (a missed attempt,
 * blocked included, ends the run; a fouled miss is no attempt and free throws neither extend nor
 * end it — the box line's own attempt semantics). The named takeover surfaces were audited and
 * cannot be this counter: the match-event card asks only your top-2 hot stars in a live game, and
 * the Star Surge / takeover-kind stretch is an experimental meter for the Reborn hero alone, so in
 * most settlement modes those mechanisms never run and their count would read unknown almost
 * everywhere. The engine's hot state is no substitute either (measured: 41.8% of men who played
 * reach hot >= 2, 27.5% reach the nuclear 3). A made-shot streak is a real event for every man on
 * both teams in every mode.
 * Measured (`scripts/measure/highlight-takeover.mjs`, the same 80 seeded 2016 games as slices 9-11,
 * 1920 player-games, the production counter cross-checked against a possession-by-possession
 * reconstruction): a longest streak of 5+ is 3.49% of men who played — too common for this class —
 * and 6+ is 1.30% (~0.31 a game, both teams), the go-ahead (1.46%) / q4_burst (1.61%) rarity class;
 * 7+ would be 0.42%. Distribution: 398 none, 663 one, 469 two, 230 three, 93 four, 42 five, 17 six,
 * 4 seven, 4 eight or more. The 5-with-12-streak-points (1.98%) and 5-in-the-second-half (2.29%)
 * variants land in the band too, but a takeover in the first quarter is still a takeover, and the
 * plain streak is the one fact a reader needs.
 */
export const TAKEOVER_STREAK = 6;

/**
 * The longest made-shot streak a row carries, or null when it is unknown: no counter (an old save,
 * a mode whose box lacks it, a game resumed from a save written before the counter existed — the
 * sim keeps it unknown rather than tallying a partial streak) or a corrupt shape. A streak longer
 * than his made field goals cannot be real, so that shape is unknown too. Unknown is never read as
 * "no takeover".
 */
export function makeStreakOf(row) {
  const n = row?.makeStreak;
  if (!Number.isInteger(n) || n < 0 || n > 100) return null;
  return Number.isFinite(row?.fgm) && n > row.fgm ? null : n;
}
/**
 * Headline standout performances (B239 correction): the only highlight types that can earn a
 * challenge soul chance. These are the classifier's top band — all-around (total >= 10 with
 * scoring + a second channel), scoring burst (scoring >= 8), orchestration (playmaking >= 8),
 * glass/rim (rebounding + rim protection >= 5), lockdown (perimeter >= 4), and the four rich
 * moments whose thresholds were each measured in the same ~1.3-2.5% rarity class. Ordinary good
 * nights deliberately do not qualify: efficient (scoring >= 4), connector (playmaking >= 4),
 * defensive_duty (defense >= 3), and the mixed offense_only/defense_only labels are real
 * contributions, not a headline performance. Category secondaries use those same lower bars, so
 * they do not qualify either; only rich-moment secondaries do, even on an otherwise quiet night.
 */
export const STANDOUT_HIGHLIGHT_TYPES = Object.freeze([
  "all_round", "scoring_hot", "orchestrator", "glass", "rim", "lockdown",
  "takeover", "go_ahead", "q4_burst", "sig_moment",
]);
const STANDOUT_MAIN = new Set(STANDOUT_HIGHLIGHT_TYPES);
const STANDOUT_SECONDARY = Object.freeze({
  streak: "takeover",
  goahead: "go_ahead",
  q4burst: "q4_burst",
  sigmoment: "sig_moment",
});

/** Qualifying standout types carried by one highlight row (main + rich secondaries), deduped. */
export function standoutTypesOfHighlight(row) {
  if (!row?.played) return [];
  const out = [];
  if (STANDOUT_MAIN.has(row.type)) out.push(row.type);
  for (const id of row.secondary || []) {
    const type = STANDOUT_SECONDARY[id];
    if (type && !out.includes(type)) out.push(type);
  }
  return out;
}

export const isStandoutHighlight = (row) => standoutTypesOfHighlight(row).length > 0;

/** A second story, from the categories of the same rating: [rating key, threshold, id]. A type already told as the main story is not repeated. */
const SECONDARY = Object.freeze([["scoring", 4, "scoring"], ["playmaking", 4, "playmaking"], ["rebounding", 3, "glass"], ["rimProtection", 2, "rim"], ["perimeter", 3, "lockdown"]]);
const MAIN_COVERS = Object.freeze({ scoring_hot: "scoring", efficient: "scoring", all_round: "scoring", offense_only: "scoring", orchestrator: "playmaking", connector: "playmaking", glass: "glass", rim: "rim", lockdown: "lockdown", q4_burst: "scoring", takeover: "scoring" });
const QUIET = new Set(["steady", "limited", "dnp", "poor", "cold", "sloppy"]);

const factOf = (key, row) => (key === "fg" ? { k: "fg", v: `${row.fgm}/${row.fga}` }
  : key === "q4pts" ? { k: key, v: row.qpts[3] }
  : key === "otpts" ? { k: key, v: row.qpts[4] }
  : key === "sig" ? { k: key, v: row.sigMoments }
  : key === "goahead" ? { k: key, v: row.goAhead }
  : key === "streak" ? { k: key, v: row.makeStreak }
  : { k: key, v: row[key] });

/**
 * One game's highlight from a box line (a `seasonLog` row) and the player's card.
 * @returns {{ gameId, game, opp, won, played, min, type, facts, secondary }} `type` is null when the row is too old to classify (facts are then the line it has).
 */
export function highlightOf(card, row) {
  const base = { gameId: row?.gameId ?? null, game: row?.game ?? null, opp: row?.opp ?? null, won: !!row?.won, min: Number(row?.min) || 0, played: Number(row?.min) > 0 };
  if (!row) return { ...base, type: null, facts: [], secondary: [] };
  if (!base.played) return { ...base, type: "dnp", facts: [], secondary: [] };
  if (!hasFullLine(row)) {
    const known = ["pts", "reb", "ast"].filter((k) => Number.isFinite(row[k]));
    return { ...base, type: null, facts: known.map((k) => factOf(k, row)), secondary: [] };
  }
  const r = rateGame(card, row);
  const rated = gameType(r);
  // Slices 9-12: the stories the box line alone cannot tell, in precedence order — rarest story
  // first (measured: takeover streak 1.30%, go-ahead 1.46%, fourth-quarter burst 1.61%, signature
  // night 2.45% of men who played). On a quiet night the first of them IS the story (it takes the
  // headline, facts first) and the rest take the secondary slots; next to a real main story they
  // are the secondaries, ahead of the category stories. Either way a told story carries its figure
  // in the facts; the cap stays two secondaries, so beside a main story the richer stories past
  // the second are not told and their figures do not ride along unexplained.
  const split = quarterSplitOf(row);
  const goCount = goAheadCountOf(row);
  const sigCount = signatureCountOf(row);
  const streak = makeStreakOf(row);
  const rich = [
    { present: streak !== null && streak >= TAKEOVER_STREAK, type: "takeover", secondary: "streak", figure: "streak" },
    { present: goCount !== null && goCount >= GO_AHEAD_COUNT, type: "go_ahead", secondary: "goahead", figure: "goahead" },
    { present: !!split && split[3] >= Q4_BURST_PTS, type: "q4_burst", secondary: "q4burst", figure: "q4pts" },
    { present: sigCount !== null && sigCount >= SIG_MOMENT_COUNT, type: "sig_moment", secondary: "sigmoment", figure: "sig" },
  ].filter((s) => s.present);
  const category = (covered) => SECONDARY.filter(([key, min, id]) => r[key] >= min && id !== covered).map(([, , id]) => id);
  if (rich.length && QUIET.has(rated)) {
    const [head, ...rest] = rich;
    const keys = head.type === "q4_burst" && split[4] > 0 ? ["q4pts", "otpts", "pts"] : FACTS[head.type];
    const secondary = [...rest.map((s) => s.secondary), ...category(MAIN_COVERS[head.type])].slice(0, 2);
    const facts = [...keys.map((k) => factOf(k, row)),
      ...rest.filter((s) => secondary.includes(s.secondary)).map((s) => factOf(s.figure, row))];
    return { ...base, type: head.type, facts, secondary };
  }
  const secondary = QUIET.has(rated) ? [] : [...rich.map((s) => s.secondary), ...category(MAIN_COVERS[rated])].slice(0, 2);
  const facts = [...FACTS[rated].map((k) => factOf(k, row)),
    ...rich.filter((s) => secondary.includes(s.secondary)).map((s) => factOf(s.figure, row))];
  return { ...base, type: rated, facts, secondary };
}

/** The last `n` team games of a log, oldest first (DNP rows included: sitting is a game too). */
export const recentHighlights = (card, log, n = HIGHLIGHT_GAMES) => (log || []).slice(-n).map((row) => highlightOf(card, row));

/**
 * Stored highlights (B183 slice 2, My Team first): players whose per-game rows are NOT kept anywhere (a My Team
 * season roster) carry their last five rows on their season/save copy of the card — never on the shared base
 * player library, and never in `recentGames` (that is the form system's input; this is information only).
 * A stored row is exactly what `highlightOf` returns: `type + facts`, no prose, so a language switch re-renders it.
 */
const STORED_TYPES = new Set(Object.keys(FACTS));
const SECONDARY_IDS = new Set([...SECONDARY.map(([, , id]) => id), "q4burst", "sigmoment", "goahead", "streak"]); // slices 9-12's second stories
const FACT_KEYS = new Set(["pts", "reb", "ast", "stl", "blk", "tov", "fg", "min", "q4pts", "otpts", "sig", "goahead", "streak"]);

/** One stored row, rebuilt from known fields only — or null when it is corrupt/foreign (dropped, never thrown on). */
function cleanHighlightRow(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const gameId = typeof row.gameId === "string" && row.gameId ? row.gameId.slice(0, 80)
    : Number.isFinite(row.gameId) ? String(row.gameId) : null;
  if (!gameId || !STORED_TYPES.has(row.type)) return null;
  const min = Number(row.min);
  if (!Number.isFinite(min) || min < 0) return null;
  const played = min > 0;
  if (played === (row.type === "dnp")) return null; // a DNP row has no minutes; a played row is never "dnp"
  if (!Array.isArray(row.facts) || row.facts.length > 5) return null; // 5 since slice 10: a 3-fact main story + two richer second stories' figures; slices 11-12's further richer stories are capped out, figures included
  const facts = [];
  for (const f of row.facts) {
    if (!f || !FACT_KEYS.has(f.k)) return null;
    if (f.k === "fg") {
      if (typeof f.v !== "string" || !/^\d{1,3}\/\d{1,3}$/.test(f.v)) return null;
    } else if (!Number.isFinite(f.v) || f.v < 0 || f.v > 200) return null;
    facts.push({ k: f.k, v: f.v });
  }
  const secondary = Array.isArray(row.secondary)
    ? [...new Set(row.secondary.filter((id) => SECONDARY_IDS.has(id)))].slice(0, 2)
    : [];
  return {
    gameId,
    opp: typeof row.opp === "string" && row.opp ? row.opp.slice(0, 40) : null,
    won: !!row.won,
    played,
    min,
    type: row.type,
    facts: played ? facts : [],
    secondary: played ? secondary : [],
  };
}

/** The stored last-five of a card (or a raw value): old saves without the field read as empty; corrupt rows are dropped. */
export function cleanHighlights(value) {
  const rows = Array.isArray(value) ? value : value?.highlights;
  if (!Array.isArray(rows)) return [];
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const clean = cleanHighlightRow(row);
    if (!clean || seen.has(clean.gameId)) continue;
    seen.add(clean.gameId);
    out.push(clean);
  }
  return out.slice(-HIGHLIGHT_GAMES);
}

/**
 * Append one game's highlight row, keeping the last five. Pure: returns a new array, mutates nothing.
 * Idempotent per gameId — re-settling the same game (reload, double click) does not duplicate or replace the row.
 */
export function appendHighlight(existing, row) {
  const rows = cleanHighlights(existing);
  const clean = cleanHighlightRow(row);
  if (!clean || rows.some((r) => r.gameId === clean.gameId)) return rows;
  return [...rows, clean].slice(-HIGHLIGHT_GAMES);
}

/**
 * Record one settled team game onto the season/save copies in `players` (the ONLY mutation here: each player's
 * own `highlights`). `roster` is the sim snapshot side (id + stats); a player missing from it, or with min 0,
 * gets a DNP row — sitting is a team game too. Touches nothing else: not `recentGames`, form, market or growth.
 * @returns how many players got a new row (0 when this gameId was already recorded for everyone).
 */
export function recordTeamHighlights(players, roster, { gameId, opp = null, won = false } = {}) {
  if (!Array.isArray(players) || !gameId) return 0;
  const byId = new Map((roster || []).map((p) => [p?.id, p]));
  let added = 0;
  for (const player of players) {
    if (!player?.id) continue;
    const entry = byId.get(player.id);
    const stats = entry?.stats || {};
    const had = cleanHighlights(player).some((r) => r.gameId === String(gameId));
    // Slices 9-12: the quarter split and the signature / go-ahead / takeover-streak counts ride
    // beside the box line (final snapshot / live roster / hosted box); a roster entry without them
    // records exactly as before — unknown, never a fabricated no-burst or no-takeover.
    player.highlights = appendHighlight(player.highlights, highlightOf(player, { ...stats, qpts: entry?.qpts ?? stats.qpts, sigMoments: entry?.sigMoments ?? stats.sigMoments, goAhead: entry?.goAhead ?? stats.goAhead, makeStreak: entry?.makeStreak ?? stats.makeStreak, gameId, opp, won }));
    if (!had && player.highlights.some((r) => r.gameId === String(gameId))) added += 1;
  }
  return added;
}

/**
 * The counter block a managed Career GM season carries so its settled games get stable ids (B183 slice 4). Same shape as the
 * My Team block (`seasonId` + `highlightsSeq`) on purpose: one settlement point reads either. A season WITHOUT this block
 * (a plain season, an old save) records nothing, exactly as before.
 */
export function newGameMemory() {
  return { seasonId: `gm-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, highlightsSeq: 0 };
}

/** The block that keeps this season's highlight counter: My Team's own, else a Career GM's `gameMemory`, else none. */
export const gameMemoryOf = (st) => st?.myTeam || (typeof st?.gameMemory?.seasonId === "string" && st.gameMemory.seasonId ? st.gameMemory : null);
