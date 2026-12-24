/**
 * T6 P1 frame deltas — shared by the Node server and the browser client.
 *
 * A full online frame is < 8KB, but at 300ms/tick most of it is unchanged:
 * only the clock, the scorer's line and a few stamina/mood numbers move
 * per possession. diffFrame() emits just the changes; applyFrameDelta()
 * rebuilds the full frame on the client. The first frame a connection
 * sees is always full (server-side needsFull flag); a delta arriving
 * before any full frame is ignored by the caller.
 *
 * Patch shape:
 *   { type: "frame_delta", tick, <changed scalars...>,
 *     home: { <changed team scalars...>, onCourt: [ids]?, bench: [ids]?,
 *             players: { id: {partial player} }? },
 *     away: { ... } }
 * onCourt/bench id lists appear only when membership changed; players
 * entries carry only changed fields (a player with no previous entry
 * carries its full framePlayer). diffFrame returns null when nothing
 * changed (caller may skip the send).
 */

function diffScalars(prev, next, keys, out) {
  for (const k of keys) {
    if (prev[k] !== next[k]) out[k] = next[k];
  }
}

function diffNested(prev, next, keys, out, key) {
  const sub = {};
  diffScalars(prev, next, keys, sub);
  if (Object.keys(sub).length) out[key] = sub;
}

const STAT_KEYS = [
  "pts", "reb", "ast", "stl", "blk", "tov", "pf",
  "fgm", "fga", "tpm", "tpa", "ftm", "fta", "min",
];

function diffPlayer(prev, next) {
  if (!prev) return { ...next, stats: { ...next.stats } };
  const out = { id: next.id };
  diffScalars(prev, next, ["playPos", "fatigue", "hot", "mood", "injuredGames", "injuryStatus"], out);
  diffNested(prev.stats || {}, next.stats || {}, STAT_KEYS, out, "stats");
  return Object.keys(out).length > 1 ? out : null;
}

function sameIdList(a, b) {
  return a.length === b.length && a.every((p, i) => p.id === b[i].id);
}

function diffTeam(prev, next) {
  // Malformed sides (missing team, non-array lineups) are skipped rather
  // than throwing or inventing membership; valid teams diff as before.
  if (!isPlainObject(prev) || !isPlainObject(next)) return null;
  const lists = [prev.onCourt, prev.bench, next.onCourt, next.bench];
  if (!lists.every(Array.isArray)) return null;
  const [prevOnCourt, prevBench, nextOnCourt, nextBench] = lists.map((l) => l.filter(isPlainObject));
  const out = {};
  diffScalars(prev, next, ["name", "chem", "fit", "morale", "focusId"], out);
  const prevTactic = prev.tactic?.id ?? null;
  const nextTactic = next.tactic?.id ?? null;
  if (prevTactic !== nextTactic) out.tactic = next.tactic;
  const prevById = new Map([...prevOnCourt, ...prevBench].map((p) => [p.id, p]));
  const players = {};
  for (const p of [...nextOnCourt, ...nextBench]) {
    const d = diffPlayer(prevById.get(p.id), p);
    if (d) players[p.id] = d;
  }
  if (Object.keys(players).length) out.players = players;
  if (!sameIdList(prevOnCourt, nextOnCourt)) out.onCourt = nextOnCourt.map((p) => p.id);
  if (!sameIdList(prevBench, nextBench)) out.bench = nextBench.map((p) => p.id);
  return Object.keys(out).length ? out : null;
}

export function diffFrame(prev, next) {
  if (!isPlainObject(prev) || !isPlainObject(next)) return null;
  const patch = { type: "frame_delta", tick: next.tick };
  diffScalars(prev, next, ["quarter", "clock", "possession", "paused", "breakReason"], patch);
  diffNested(prev.score || {}, next.score || {}, ["home", "away"], patch, "score");
  diffNested(prev.timeouts || {}, next.timeouts || {}, ["home", "away"], patch, "timeouts");
  diffNested(prev.momentum || {}, next.momentum || {}, ["side", "points", "streak"], patch, "momentum");
  for (const side of ["home", "away"]) {
    const d = diffTeam(prev[side], next[side]);
    if (d) patch[side] = d;
  }
  return Object.keys(patch).length > 2 ? patch : null;
}

// Patches arrive over the wire: a malformed one (buggy/hostile server) must
// neither throw in the client's message handler nor corrupt the last frame.
// Non-object pieces are ignored; valid patches apply exactly as before.
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function applyTeam(prevTeam, patchTeam) {
  const prev = isPlainObject(prevTeam) ? prevTeam : {};
  const team = { ...prev };
  const patch = isPlainObject(patchTeam) ? patchTeam : {};
  for (const k of ["name", "chem", "fit", "morale", "focusId", "tactic"]) {
    if (k in patch) team[k] = patch[k];
  }
  const prevOnCourt = Array.isArray(prev.onCourt) ? prev.onCourt : [];
  const prevBench = Array.isArray(prev.bench) ? prev.bench : [];
  const byId = new Map(
    [...prevOnCourt, ...prevBench]
      .filter((p) => isPlainObject(p))
      .map((p) => [p.id, { ...p, stats: { ...(isPlainObject(p.stats) ? p.stats : {}) } }])
  );
  for (const [id, partial] of Object.entries(isPlainObject(patch.players) ? patch.players : {})) {
    if (!isPlainObject(partial)) continue;
    const stats = isPlainObject(partial.stats) ? partial.stats : {};
    const base = byId.get(id);
    if (base) {
      byId.set(id, { ...base, ...partial, stats: { ...base.stats, ...stats } });
    } else {
      byId.set(id, { ...partial, stats: { ...stats } });
    }
  }
  if (Array.isArray(patch.onCourt)) team.onCourt = patch.onCourt.map((id) => byId.get(id)).filter(Boolean);
  else team.onCourt = prevOnCourt.map((p) => (isPlainObject(p) ? byId.get(p.id) || p : p));
  if (Array.isArray(patch.bench)) team.bench = patch.bench.map((id) => byId.get(id)).filter(Boolean);
  else team.bench = prevBench.map((p) => (isPlainObject(p) ? byId.get(p.id) || p : p));
  return team;
}

export function applyFrameDelta(prev, patch) {
  if (!isPlainObject(prev) || !isPlainObject(patch) || patch.type !== "frame_delta") return null;
  const frame = JSON.parse(JSON.stringify(prev));
  frame.type = "frame";
  frame.tick = patch.tick;
  for (const k of ["quarter", "clock", "possession", "paused", "breakReason"]) {
    if (k in patch) frame[k] = patch[k];
  }
  for (const k of ["score", "timeouts", "momentum"]) {
    if (isPlainObject(patch[k])) frame[k] = { ...(isPlainObject(frame[k]) ? frame[k] : {}), ...patch[k] };
  }
  for (const side of ["home", "away"]) {
    if (side in patch) frame[side] = applyTeam(frame[side], patch[side]);
  }
  return frame;
}
