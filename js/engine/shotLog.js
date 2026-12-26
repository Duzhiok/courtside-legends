/**
 * Shot-zone and signature-move tallies (Skills M1a). Pure bookkeeping: no RNG, no game rule reads it.
 *
 * Lives on `player.shotLog`, NOT on `player.stats` (stats are spread, summed key by key and shown in box scores; a nested object
 * there would break them). The log is created on a player's first tallied shot, so a player who never shot, and every old save,
 * simply has none: "no log" means unknown or none, never a fabricated zero.
 *
 *   shotLog = { paint|mid|three: { a, m, sa, sm }, sig: { [skillId]: { u, m } } }
 *     a / m    field-goal attempts / makes in that zone (same rule as `stats.fga`: a miss that draws a shooting foul is not an attempt)
 *     sa / sm  the same, only when the shot was SELF-CREATED: nobody fed him a kick-out / hand-off / pick-and-roll pass this possession
 *     u / m    times the signature move fired / times that shot went in
 *
 * Honest limit: the engine records no shot TYPE (no stepback, no post-up). "Self-created" is the real fact that separates an
 * off-the-dribble three from a catch-and-shoot one, and a driven or posted paint shot from a fed finish. It is a proxy for the
 * move, not proof of it, and the awakening text must say so.
 */
export const SHOT_ZONES = Object.freeze(["paint", "mid", "three"]);

/*
 * B447 corrupt-input guards: a player/log/counter that is not the plain
 * record shape above tallies nothing and is never overwritten, reset or
 * string-concatenated; flags count only as real `true` ("false" is not a
 * make); signature ids are real non-prototype strings. Valid logs tally
 * exactly as before.
 */
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;
const slot = () => ({ a: 0, m: 0, sa: 0, sm: 0 });
const isSlot = (z) => isRecord(z) && isCount(z.a) && isCount(z.m) && isCount(z.sa) && isCount(z.sm);
const isSigRow = (r) => isRecord(r) && isCount(r.u) && isCount(r.m);

/**
 * The player's log, created on first use. Missing zones/sig on an existing
 * record log are filled (existing zones preserved); a present-but-corrupt
 * log returns null so the tally is skipped, never replaced.
 */
function logOf(p) {
  try {
    if (!isRecord(p)) return null;
    if (p.shotLog === undefined || p.shotLog === null) {
      p.shotLog = { paint: slot(), mid: slot(), three: slot(), sig: {} };
    }
    const log = p.shotLog;
    if (!isRecord(log)) return null;
    for (const zone of SHOT_ZONES) if (log[zone] === undefined) log[zone] = slot();
    if (log.sig === undefined) log.sig = {};
    return log;
  } catch {
    return null;
  }
}

function readOpts(opts) {
  if (opts === undefined) return {};
  return isRecord(opts) ? opts : null;
}

/** One resolved field-goal attempt. `sigId`: the signature move that fired on this shot, if any. */
export function tallyShot(p, zone, opts = {}) {
  const o = readOpts(opts);
  if (!o || !SHOT_ZONES.includes(zone)) return;
  let made;
  let selfCreated;
  let sigId;
  let creator;
  try {
    made = o.made === true;
    selfCreated = o.selfCreated === true;
    sigId = o.sigId ?? null;
    creator = o.creator ?? null;
  } catch {
    return;
  }
  const log = logOf(p);
  if (!log || !isSlot(log[zone])) return;
  if (creator && creator !== p) tallyCreated(creator, { made });
  const z = log[zone];
  try {
    z.a += 1;
    if (selfCreated) z.sa += 1;
    if (made) {
      z.m += 1;
      if (selfCreated) z.sm += 1;
    }
  } catch {
    return;
  }
  if (made && sigId) tallySignature(p, sigId, { made: true });
}

/**
 * AS9: a teammate took a shot off the kick-out / hand-off / pick-and-roll pass THIS player ran: `p.created = { a, m }` (attempts / makes). The real fact behind "he creates
 * chances" - unlike an assist (which this engine decides on its own roll, independent of the kick-out) it does not depend on whether the teammate then made it.
 * Kept apart from the shot log on purpose: a passer who never shot must still have NO shot log (missing = unknown, a zero line would be a claim), and this counter exists
 * only for a man who really set something up (no counter = none seen).
 */
export function tallyCreated(p, opts = {}) {
  const o = readOpts(opts);
  if (!o || !isRecord(p)) return;
  let made;
  try {
    made = o.made === true;
    if (p.created === undefined || p.created === null) p.created = { a: 0, m: 0 };
  } catch {
    return;
  }
  const c = p.created;
  if (!isRecord(c) || !isCount(c.a) || !isCount(c.m)) return;
  try {
    c.a += 1;
    if (made) c.m += 1;
  } catch {
    /* frozen counter: tally nothing rather than throw into the sim */
  }
}

/** A plain-data copy of what a player created this game, or null when he set nothing up. */
export function createdOf(p) {
  try {
    if (!isRecord(p) || !isRecord(p.created)) return null;
    const { a, m } = p.created;
    return isCount(a) && isCount(m) ? { a, m } : null;
  } catch {
    return null;
  }
}

/** A signature move fired (`made` false) or its shot went in (`made` true). */
export function tallySignature(p, id, opts = {}) {
  const o = readOpts(opts);
  if (!o || typeof id !== "string" || !id) return;
  if (id === "__proto__" || id === "constructor" || id === "prototype") return;
  let made;
  try {
    made = o.made === true;
  } catch {
    return;
  }
  const log = logOf(p);
  if (!log || !isRecord(log.sig)) return;
  try {
    if (!Object.hasOwn(log.sig, id)) log.sig[id] = { u: 0, m: 0 };
    const row = log.sig[id];
    if (!isSigRow(row)) return;
    if (made) row.m += 1;
    else row.u += 1;
  } catch {
    /* frozen log: tally nothing rather than throw into the sim */
  }
}

/** A plain-data copy for a game report, or null when the player never shot. */
export function shotLogOf(p) {
  try {
    if (!isRecord(p) || !isRecord(p.shotLog)) return null;
    const { paint, mid, three, sig } = p.shotLog;
    if (!isSlot(paint) || !isSlot(mid) || !isSlot(three) || !isRecord(sig)) return null;
    const rows = [];
    for (const [k, v] of Object.entries(sig).slice(0, 1024)) {
      try {
        if (isSigRow(v)) rows.push([k, { u: v.u, m: v.m }]);
      } catch {
        /* one corrupt row does not break the report */
      }
    }
    const zone = (z) => ({ a: z.a, m: z.m, sa: z.sa, sm: z.sm });
    return { paint: zone(paint), mid: zone(mid), three: zone(three), sig: Object.fromEntries(rows) };
  } catch {
    return null;
  }
}
