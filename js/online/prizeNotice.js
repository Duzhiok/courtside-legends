// What to tell the winner after a duel. The server says how much it paid and, when that was less than a full
// prize, why (`limited`): the player should never be left wondering where the gold went.

// Corrupt amounts (Infinity/negative/fractional) sanitize to a non-negative
// integer instead of displaying raw, and only a known "daily" limit may
// claim the daily cap was reached (B301).
function sanitizeAmount(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

/** @param {{ gold?: number, prize?: number, limited?: null | "pair" | "daily" }} msg an "economy" message */
export function prizeNotice(msg) {
  const gold = sanitizeAmount(msg?.gold);
  const prize = sanitizeAmount(msg?.prize);
  if (prize > 0 && msg?.limited === "daily") return `奖金 +${prize}（已达今日上限），现有金币 ${gold}`;
  if (prize > 0) return `对局奖金 +${prize}，现有金币 ${gold}`;
  if (msg?.limited === "pair") return `本局没有奖金：今天和这位对手的奖金次数已用完。现有金币 ${gold}`;
  if (msg?.limited === "daily") return `本局没有奖金：今日奖金已封顶。现有金币 ${gold}`;
  return `现有金币 ${gold}`;
}
