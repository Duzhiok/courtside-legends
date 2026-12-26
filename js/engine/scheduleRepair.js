/**
 * Complete a schedule so every team plays exactly `target` games.
 *
 * buildMatchupPairs pads each team's quota with random pairings and gives up when a single team is still short (nobody left to pair with):
 * measured, 59% of Reborn schedules and 37% of the default league's had a team stuck at 74-80 games.
 *
 * This runs AFTER the base schedule and only ever adds to its end, so a schedule that was already complete is returned unchanged and an in-progress save
 * (the schedule is regenerated from seed|year on every load) keeps every game it already had in the same night:
 *  - two or more teams short: the two with the largest gap play each other (Havel-Hakimi style for a multigraph, needs no randomness);
 *  - exactly one team short (by an even number): take back the LATEST game between two other teams, X-Y, and give the short team X-A and Y-A.
 *    X and Y still play the same number of games; only the short team gains.
 * The new games go into extra nights at the end, each team at most once a night, home to whoever has hosted fewer.
 *
 * Pure: the input nights are not mutated.
 *
 * Corrupt input (B417) never throws and never fabricates a game: a non-array `days` completes to
 * nothing, a corrupt `target` returns the nights untouched, duplicate/non-string team ids are
 * dropped (a duplicated id used to pair a team with itself), and corrupt nights/games are carried
 * through uncounted and are never taken back for rewiring. Only own-key team ids count, so a game
 * naming "toString" cannot borrow Object.prototype.
 */
function teamList(teamIds) {
  if (!Array.isArray(teamIds)) return null;
  const seen = new Set();
  const teams = [];
  for (let i = 0; i < teamIds.length; i += 1) {
    let id;
    try { id = teamIds[i]; } catch { continue; }
    if (typeof id !== "string" || seen.has(id)) continue;
    seen.add(id);
    teams.push(id);
  }
  return teams;
}

/** [homeId, awayId] of a game record, each a real string or null; null when not a record. */
function gameIds(g) {
  if (!g || typeof g !== "object" || Array.isArray(g)) return null;
  let homeId; let awayId;
  try { homeId = g.homeId; } catch { homeId = null; }
  try { awayId = g.awayId; } catch { awayId = null; }
  return [typeof homeId === "string" ? homeId : null, typeof awayId === "string" ? awayId : null];
}

export function completeSchedule(days, teamIds, target) {
  if (!Array.isArray(days)) return [];
  const teams = teamList(teamIds);
  const nights = days.map((night) => (Array.isArray(night) ? night.slice() : night));
  if (!teams || typeof target !== "number" || !Number.isFinite(target)) return nights;
  const quota = Math.floor(target);
  const count = Object.fromEntries(teams.map((id) => [id, 0]));
  const hosted = { ...count };
  for (const night of nights) {
    if (!Array.isArray(night)) continue;
    for (const g of night) {
      const ids = gameIds(g);
      if (!ids) continue;
      if (ids[0] !== null && Object.hasOwn(count, ids[0])) { count[ids[0]] += 1; hosted[ids[0]] += 1; }
      if (ids[1] !== null && Object.hasOwn(count, ids[1])) count[ids[1]] += 1;
    }
  }
  const short = () => teams.filter((id) => count[id] < quota).sort((a, b) => (count[a] - count[b]) || (teams.indexOf(a) - teams.indexOf(b)));
  const extra = []; // [a, b]
  for (let guard = 0; guard < 2000; guard += 1) {
    const hungry = short();
    if (!hungry.length) break;
    if (hungry.length >= 2) {
      const [a, b] = hungry;
      extra.push([a, b]); count[a] += 1; count[b] += 1;
      continue;
    }
    const a = hungry[0];
    const taken = takeBackLatestGameWithout(nights, a, count);
    if (!taken) break;                                  // nothing to rewire (a league too small to need it)
    hosted[taken.homeId] -= 1;
    extra.push([a, taken.homeId], [a, taken.awayId]);
    count[a] += 2;
  }
  return nights.concat(packIntoNights(extra, hosted));
}

/** Remove and return the latest game between two known teams that does not involve `teamId`. */
function takeBackLatestGameWithout(nights, teamId, count) {
  for (let n = nights.length - 1; n >= 0; n -= 1) {
    if (!Array.isArray(nights[n])) continue;
    for (let i = nights[n].length - 1; i >= 0; i -= 1) {
      const g = nights[n][i];
      const ids = gameIds(g);
      if (ids && ids[0] !== null && ids[1] !== null
        && Object.hasOwn(count, ids[0]) && Object.hasOwn(count, ids[1])
        && ids[0] !== teamId && ids[1] !== teamId) {
        nights[n] = nights[n].filter((_, k) => k !== i);
        return { homeId: ids[0], awayId: ids[1] };
      }
    }
  }
  return null;
}

function packIntoNights(pairs, hosted) {
  const out = [];
  let left = pairs;
  while (left.length) {
    const used = new Set();
    const night = [];
    const rest = [];
    for (const [a, b] of left) {
      if (used.has(a) || used.has(b)) { rest.push([a, b]); continue; }
      const [homeId, awayId] = hosted[a] > hosted[b] ? [b, a] : [a, b];
      hosted[homeId] = (hosted[homeId] || 0) + 1;
      used.add(a); used.add(b);
      night.push({ homeId, awayId, played: false, result: null });
    }
    out.push(night);
    left = rest;
  }
  return out;
}
