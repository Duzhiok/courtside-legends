/**
 * Pure guards for inbound online messages (B300).
 *
 * The wire is untrusted: a buggy or hostile server can send JSON-valid
 * non-objects (`null`, `42`, `"frame"`) that used to crash the client's
 * message handler, and a `game_over` without a usable score used to throw
 * before the local record/XP were written. These helpers are DOM-free so
 * they unit-test under plain node; the client passes parsed messages in.
 */

/** Only a plain object can carry a message type worth dispatching on. */
export function isInboundMessage(msg) {
  return typeof msg === "object" && msg !== null && !Array.isArray(msg);
}

/**
 * The final score of a game_over message, or null when it is missing or
 * malformed. A null score means "unknown": the client shows the game as
 * over but records no win/loss and pays no XP rather than fabricating a
 * result from a winner field it cannot corroborate.
 */
export function gameOverScore(msg) {
  const score = isInboundMessage(msg) ? msg.score : null;
  if (!isInboundMessage(score)) return null;
  if (!Number.isFinite(score.home) || !Number.isFinite(score.away)) return null;
  return { home: score.home, away: score.away };
}

/** Array entries that are plain objects; anything else degrades to []. */
function objectList(value) {
  return Array.isArray(value) ? value.filter(isInboundMessage) : [];
}

/**
 * The market roster of a market message (B302): [] when missing/non-array,
 * null/non-object entries skipped. renderMarket used to throw on all of
 * those; well-formed rosters pass through entry-for-entry.
 */
export function marketRoster(msg) {
  return isInboundMessage(msg) ? objectList(msg.roster) : [];
}

/**
 * The market listings of a market message (B302): [] when missing/
 * non-array, and listings without a plain-object card are skipped instead
 * of throwing on `listing.card.name`. Well-formed listings pass through.
 */
export function marketListings(msg) {
  if (!isInboundMessage(msg)) return [];
  return objectList(msg.listings).filter((l) => isInboundMessage(l.card));
}

/** One joined team: empty name/roster when missing or malformed. */
function joinedTeam(team) {
  if (!isInboundMessage(team)) return { name: "", roster: [] };
  const roster = objectList(team.roster);
  // Well-formed teams pass through untouched (same object, same roster).
  if (typeof team.name === "string" && roster.length === (Array.isArray(team.roster) ? team.roster.length : -1)) {
    return team;
  }
  return { ...team, name: typeof team.name === "string" ? team.name : "", roster };
}

/**
 * The home/away teams of a joined message (B302): the handler used to
 * throw reading `team.roster` / `msg.home.name` when a side was missing.
 * Missing sides degrade to an empty team; no players are fabricated.
 */
export function joinedTeams(msg) {
  const m = isInboundMessage(msg) ? msg : {};
  return { home: joinedTeam(m.home), away: joinedTeam(m.away) };
}

/** A display value: finite numbers and strings pass, the rest is blank. */
function displayValue(value) {
  return typeof value === "string" || Number.isFinite(value) ? value : "";
}

/** A {home, away} pair (score/timeouts): blank, never invented, when bad. */
function displayPair(pair) {
  const p = isInboundMessage(pair) ? pair : {};
  return { home: displayValue(p.home), away: displayValue(p.away) };
}

/** One frame side: empty lineup and blank labels when missing/malformed. */
function frameSide(team) {
  if (!isInboundMessage(team)) {
    return { name: "", chem: "", morale: "", fit: "", onCourt: [], bench: [] };
  }
  return {
    ...team,
    name: displayValue(team.name),
    chem: displayValue(team.chem),
    morale: displayValue(team.morale),
    fit: displayValue(team.fit),
    onCourt: objectList(team.onCourt),
    bench: objectList(team.bench),
  };
}

/**
 * A frame safe to render (B302), or null when it is not an object at all.
 * renderFrame used to throw on missing score/timeouts/onCourt (and on
 * null players); those now render blank/empty — a missing score shows
 * blank rather than a fabricated 0. Well-formed frames keep every render
 * value identical.
 */
export function normalizeFrame(frame) {
  if (!isInboundMessage(frame)) return null;
  return {
    ...frame,
    home: frameSide(frame.home),
    away: frameSide(frame.away),
    score: displayPair(frame.score),
    timeouts: displayPair(frame.timeouts),
  };
}

/**
 * Generation guard for reconnects (B303): connect() closes the old socket
 * and opens a new one, but the old socket's close/message events can still
 * fire afterwards — a stale close used to report a disconnect (and show
 * the reconnect button) on a healthy new connection, and stale messages
 * were processed as current. adopt() returns an isCurrent() probe bound
 * to that socket; once a newer socket is adopted, older probes read
 * false and their handlers bail. A single connection is always current,
 * so its behavior is unchanged.
 */
export function createConnectionGuard() {
  let current = null;
  return {
    adopt(socket) {
      current = socket;
      return () => current === socket;
    },
    isCurrent(socket) {
      return current !== null && current === socket;
    },
  };
}
