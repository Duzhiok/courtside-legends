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
