/**
 * T6 P2 local win/loss record (browser localStorage).
 *
 * P2 keeps records local: the server has no accounts yet (P3). The
 * storage object is injected so the logic is unit-testable in Node;
 * the browser client passes window.localStorage. A draw, a spectator
 * view, or a missing winner leaves the record unchanged.
 *
 * Corrupt counts (Infinity from a hand-edited 1e999, negatives,
 * fractions, non-numbers) sanitize per field to a non-negative
 * integer, and null/missing inputs never throw (B301).
 */

const RECORD_KEY = "courtside-online-record";

function sanitizeCount(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

function sanitizeRecord(record) {
  return {
    wins: sanitizeCount(record?.wins),
    losses: sanitizeCount(record?.losses),
  };
}

export function loadRecord(storage) {
  try {
    const raw = storage.getItem(RECORD_KEY);
    if (!raw) return { wins: 0, losses: 0 };
    return sanitizeRecord(JSON.parse(raw));
  } catch {
    return { wins: 0, losses: 0 };
  }
}

export function saveRecord(storage, record) {
  try {
    storage.setItem(RECORD_KEY, JSON.stringify(sanitizeRecord(record)));
  } catch {
    /* private mode etc: record just doesn't persist */
  }
}

export function recordGame(record, game) {
  const base = sanitizeRecord(record);
  const { side, winner } = game ?? {};
  if (side !== "home" && side !== "away") return base;
  if (winner !== "home" && winner !== "away") return base;
  return winner === side
    ? { wins: base.wins + 1, losses: base.losses }
    : { wins: base.wins, losses: base.losses + 1 };
}

export function formatRecord(record) {
  const { wins, losses } = sanitizeRecord(record);
  return `${wins} 胜 ${losses} 负`;
}
