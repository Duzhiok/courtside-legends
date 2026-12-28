/**
 * B459 slice 2: a CPU club that would re-sign men past its own payroll line lets the worst value-for-money ones walk instead.
 *
 * Before this, every CPU man who "stays" re-signed at the market price whatever the club's payroll was; the only thing that ever cut a CPU
 * payroll was a man's own character (a title-minded man on a losing club leaves). This is the lever a club needs before any limit can be
 * put on what it signs (slice 3). Pure: it reads numbers and returns the brefs that walk; the caller flips their stances.
 *
 * Who goes: never one of the club's five best (the core), never below `minKeep` men on the roster; among the rest, the man with the lowest
 * rating per unit of salary asked, until the projected payroll is back under the line.
 */

/** A club does not gut itself to save money: it keeps at least this many men (the league minimum, 8, would be a team of starters and nobody). */
export const CPU_PAYROLL_MIN_KEEP = 13;

/** Core men a club never lets go for money. */
export const CPU_PAYROLL_CORE = 5;

/**
 * @param {object} input
 * @param {number} input.payroll       the club's payroll today (players + staff)
 * @param {Array<{bref:string, overall:number, salary:number}>} input.roster   every man on the club, with his current salary
 * @param {Array<{bref:string, overall:number, salary:number, ask:number}>} input.stayers   the expiring men who would stay, with the price they re-sign at
 * @param {number} input.line          the payroll the club will not re-sign past
 * @param {number} [input.minKeep]
 * @returns {{ walks: string[], projected: number }} brefs that walk (worst value first) and the payroll projected after the walks
 */
export function payrollWalks({ payroll, roster, stayers, line, minKeep = CPU_PAYROLL_MIN_KEEP }) {
  const rosterSize = roster.length;
  // Today's payroll, with each stayer's old salary swapped for what he re-signs at.
  let projected = payroll + stayers.reduce((sum, man) => sum + (man.ask - man.salary), 0);
  const core = new Set([...roster].sort((a, b) => b.overall - a.overall).slice(0, CPU_PAYROLL_CORE).map((man) => man.bref));
  const candidates = stayers
    .filter((man) => !core.has(man.bref) && man.ask > 0)
    .sort((a, b) => a.overall / a.ask - b.overall / b.ask || a.bref.localeCompare(b.bref));
  const walks = [];
  for (const man of candidates) {
    if (projected <= line || rosterSize - walks.length <= minKeep) break;
    walks.push(man.bref);
    // He is not re-signed, and his old salary was already off the books the day his deal ends.
    projected -= man.ask;
  }
  return { walks, projected };
}
