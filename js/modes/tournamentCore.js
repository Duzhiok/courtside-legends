/**
 * Tournament core (T1): a single-elimination bracket as plain data + pure functions.
 *
 * No DOM, no GameSim, no clock. A match result comes in from the outside (a real game, or an injected CPU simulator),
 * and the bracket only does bookkeeping: who plays whom, who advances, who is champion. That keeps it
 *   - deterministic: same seed + same entrants -> same bracket; CPU results are seeded per match id
 *   - idempotent:    settling the same match twice is a no-op, a *different* result for a settled match is refused
 *   - save-safe:     restoreTournament() rebuilds the expected bracket from round 1 + the winners and rejects anything
 *                    that does not add up (hand-edited / half-written saves)
 *
 * Sizes are 2 / 4 / 8 / 16 (powers of two: no byes to invent). Entrants are { id, name, kind: "human" | "cpu" }.
 */
import { hashSeed, seededStream } from "../core/seededRandom.js";

export const SIZES = [2, 4, 8, 16];
const VERSION = 1;

const clone = (x) => JSON.parse(JSON.stringify(x));
const roundCount = (size) => Math.log2(size);

/** "Final", "Semi-final", "Quarter-final", "Round of 16". */
export function roundName(size, round, lang = "zh") {
  const left = roundCount(size) - round; // 0 = final
  const en = ["Final", "Semi-final", "Quarter-final", "Round of 16"][left];
  const zh = ["决赛", "半决赛", "四分之一决赛", "十六强"][left];
  return (lang === "en" ? en : zh) || "";
}

function emptyMatch(tid, round, slot) {
  return { id: `${tid}:r${round}:m${slot}`, round, slot, a: null, b: null, winner: null, score: null, gameId: null, how: null };
}

/**
 * @param {{ id: string, seed: string, entrants: {id:string,name:string,kind?:"human"|"cpu"}[], shuffle?: boolean }} o
 * @returns {object} a new tournament, or throws on an unusable setup
 */
export function createTournament({ id, seed, entrants, shuffle = true }) {
  if (!id || typeof id !== "string") throw new Error("tournament needs an id");
  if (!Array.isArray(entrants) || !SIZES.includes(entrants.length)) throw new Error(`tournament size must be one of ${SIZES.join("/")}`);
  // Uniqueness is judged on the converted string id: 1 and "1" (or two object ids) are one entrant, not two.
  if (entrants.some((e) => e?.id == null || e.id === "")) throw new Error("entrant ids must be unique and non-empty");
  const ids = new Set(entrants.map((e) => String(e.id)));
  if (ids.size !== entrants.length) throw new Error("entrant ids must be unique and non-empty");
  const clean = entrants.map((e) => ({ id: String(e.id), name: String(e.name ?? e.id), kind: e.kind === "human" ? "human" : "cpu" }));
  const seedStr = String(seed ?? id);
  // Deterministic "draw": order by a hash of seed + id (stable under input order, different per seed).
  const order = shuffle ? [...clean].sort((x, y) => hashSeed(`${seedStr}|${x.id}`) - hashSeed(`${seedStr}|${y.id}`) || (x.id < y.id ? -1 : 1)) : clean;
  const rounds = [];
  for (let r = 1; r <= roundCount(clean.length); r++) {
    const n = clean.length / 2 ** r;
    rounds.push(Array.from({ length: n }, (_, slot) => emptyMatch(id, r, slot)));
  }
  rounds[0].forEach((m, i) => { m.a = order[2 * i].id; m.b = order[2 * i + 1].id; });
  return { v: VERSION, id, seed: seedStr, size: clean.length, entrants: clean, rounds, withdrawn: [], status: "active", championId: null };
}

const allMatches = (t) => t.rounds.flat();
export const getMatch = (t, matchId) => allMatches(t).find((m) => m.id === matchId) || null;
export const entrantOf = (t, id) => t.entrants.find((e) => e.id === id) || null;
const ready = (m) => !m.winner && !!m.a && !!m.b;

/** First match that can be played right now (both sides known, no result). `pred` narrows it, e.g. "involves a human". */
export function nextMatch(t, pred = null) {
  return allMatches(t).find((m) => ready(m) && (!pred || pred(m))) || null;
}

/** Write a result and push the winner into the next round. Mutates `t` (callers clone first). */
function record(t, m, winnerId, { score = null, gameId = null, how = "played" } = {}) {
  m.winner = winnerId;
  m.score = score;
  m.gameId = gameId;
  m.how = how;
  const next = t.rounds[m.round]?.[Math.floor(m.slot / 2)];
  if (next) next[m.slot % 2 === 0 ? "a" : "b"] = winnerId;
  else {
    t.status = "complete";
    t.championId = winnerId;
  }
}

/** Walkovers: a match with a withdrawn side and a known opponent is decided; repeat until nothing moves. */
function advanceWalkovers(t) {
  const out = new Set(t.withdrawn);
  let moved = true;
  while (moved) {
    moved = false;
    for (const m of allMatches(t)) {
      if (!ready(m) || (!out.has(m.a) && !out.has(m.b))) continue;
      const winner = out.has(m.a) && !out.has(m.b) ? m.b : !out.has(m.a) && out.has(m.b) ? m.a : m.a; // both out: the top slot, deterministically
      record(t, m, winner, { how: "forfeit" });
      moved = true;
    }
  }
}

/**
 * Settle one match from a real result. Pure: returns a new state.
 * @returns {{ state: object, settled: boolean, reason: "ok"|"duplicate"|"conflict"|"invalid" }}
 */
export function settleMatch(t, matchId, { winnerId, score = null, gameId = null } = {}) {
  const m = getMatch(t, matchId);
  if (!m) return { state: t, settled: false, reason: "invalid" };
  if (m.winner) {
    const same = m.winner === winnerId && (gameId == null || m.gameId == null || m.gameId === gameId);
    return { state: t, settled: false, reason: same ? "duplicate" : "conflict" };
  }
  if (!ready(m) || (winnerId !== m.a && winnerId !== m.b)) return { state: t, settled: false, reason: "invalid" };
  const next = clone(t);
  // score/gameId are strings or null (the shape restoreTournament enforces): anything else --
  // a BigInt would make exportTournament's JSON clone throw, a function would be silently
  // dropped by it -- is dropped to null, never invented. The result itself still settles.
  record(next, getMatch(next, matchId), winnerId, {
    score: typeof score === "string" ? score : null,
    gameId: typeof gameId === "string" ? gameId : null,
  });
  advanceWalkovers(next);
  return { state: next, settled: true, reason: "ok" };
}

/** An entrant leaves (quit, disconnected, ran out of patience): every match of his is lost, now or when it comes up. */
export function forfeit(t, entrantId) {
  if (!entrantOf(t, entrantId) || t.withdrawn.includes(entrantId) || t.status === "complete") return t;
  const next = clone(t);
  next.withdrawn.push(entrantId);
  advanceWalkovers(next);
  return next;
}

/**
 * Play every ready match whose sides are both CPU, using an injected simulator.
 * `simulate({ match, a, b, rng }) -> { winnerId, score? }`. The rng is seeded from tournament seed + match id, so the
 * outcome does not depend on the order matches are resolved in. `round` stops the cascade at that round, for modes that
 * do something between rounds (the legacy cup lets everyone draft one more player before the next one is played).
 */
export function resolveCpu(t, simulate, { round = Infinity } = {}) {
  let cur = t;
  for (;;) {
    const m = nextMatch(cur, (x) => x.round <= round && entrantOf(cur, x.a)?.kind !== "human" && entrantOf(cur, x.b)?.kind !== "human");
    if (!m) return cur;
    const rng = seededStream(hashSeed(`${cur.seed}|${m.id}`));
    const res = simulate({ match: m, a: entrantOf(cur, m.a), b: entrantOf(cur, m.b), rng }) || {};
    const r = settleMatch(cur, m.id, { winnerId: res.winnerId, score: res.score ?? null, gameId: `${m.id}:cpu` });
    if (!r.settled) throw new Error(`simulator returned an unusable result for ${m.id}`);
    cur = r.state;
  }
}

/** Where an entrant stands: still in (and the round he plays), out (and in which round), or champion. */
export function standingOf(t, entrantId) {
  if (!entrantOf(t, entrantId)) return null;
  if (t.championId === entrantId) return { status: "champion", round: roundCount(t.size) };
  const lost = allMatches(t).find((m) => m.winner && (m.a === entrantId || m.b === entrantId) && m.winner !== entrantId);
  if (lost) return { status: "out", round: lost.round, name: roundName(t.size, lost.round) };
  const live = allMatches(t).find((m) => !m.winner && (m.a === entrantId || m.b === entrantId));
  return { status: "in", round: live ? live.round : 1, name: live ? roundName(t.size, live.round) : "" };
}

export const exportTournament = (t) => clone(t);

/**
 * Rebuild from a save. Returns null unless the whole bracket is internally consistent: right shape, real entrants,
 * every winner is one of the two sides of his match, and every later-round slot is exactly the winner of its feeder.
 */
export function restoreTournament(raw) {
  try {
    if (!raw || raw.v !== VERSION || !SIZES.includes(raw.size) || typeof raw.id !== "string") return null;
    const t = clone(raw);
    if (!Array.isArray(t.entrants) || t.entrants.length !== t.size || !Array.isArray(t.withdrawn)) return null;
    // Clean entrants/seed/withdrawn to the shapes createTournament writes, so the restored
    // bracket is internally consistent: ids are strings (entrantOf looks up by string),
    // kind is human only when it says so, name/seed fall back as in createTournament.
    if (t.entrants.some((e) => !e || typeof e !== "object" || e.id == null || e.id === "")) return null;
    t.entrants = t.entrants.map((e) => ({ id: String(e.id), name: String(e.name ?? e.id), kind: e.kind === "human" ? "human" : "cpu" }));
    t.seed = String(t.seed ?? t.id);
    const ids = new Set(t.entrants.map((e) => e.id));
    t.withdrawn = [...new Set(t.withdrawn.map((w) => String(w)))];
    if (ids.size !== t.size || t.withdrawn.some((w) => !ids.has(w))) return null;
    if (t.championId != null) t.championId = String(t.championId);
    if (t.championId != null && t.withdrawn.includes(t.championId)) return null;
    if (!Array.isArray(t.rounds) || t.rounds.length !== roundCount(t.size)) return null;
    const first = new Set();
    for (let r = 0; r < t.rounds.length; r++) {
      if (!Array.isArray(t.rounds[r]) || t.rounds[r].length !== t.size / 2 ** (r + 1)) return null;
      for (let s = 0; s < t.rounds[r].length; s++) {
        const m = t.rounds[r][s];
        if (!m || typeof m !== "object") return null;
        if (m.id !== `${t.id}:r${r + 1}:m${s}` || m.round !== r + 1 || m.slot !== s) return null;
        for (const k of ["a", "b", "winner"]) if (m[k] != null) m[k] = String(m[k]);
        // score is a "home-away" string, gameId a string: anything else is dropped, never invented.
        // `how` is exactly what record() writes -- played/forfeit settled, null otherwise -- so an
        // unknown value is an inconsistent save, not a third way a match can end.
        if (typeof m.score !== "string" || m.winner == null) m.score = null;
        if (typeof m.gameId !== "string" || m.winner == null) m.gameId = null;
        if (m.winner != null ? m.how !== "played" && m.how !== "forfeit" : m.how != null) return null;
        if (r === 0) {
          if (!ids.has(m.a) || !ids.has(m.b) || m.a === m.b || first.has(m.a) || first.has(m.b)) return null;
          first.add(m.a); first.add(m.b);
        } else {
          const fa = t.rounds[r - 1][2 * s].winner;
          const fb = t.rounds[r - 1][2 * s + 1].winner;
          if (m.a !== (fa ?? null) || m.b !== (fb ?? null)) return null;
        }
        if (m.winner != null && m.winner !== m.a && m.winner !== m.b) return null;
        if (m.winner != null && (!m.a || !m.b)) return null;
      }
    }
    const final = t.rounds[t.rounds.length - 1][0];
    if (t.status === "complete" ? t.championId !== final.winner || !final.winner : t.championId != null || final.winner) return null;
    if (t.status !== "complete" && t.status !== "active") return null;
    return t;
  } catch {
    return null;
  }
}
