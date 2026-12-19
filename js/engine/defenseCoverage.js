/**
 * What `switch_all` and `zone_drop` DO against a pick and roll (docs/implementation/b25-defense-behaviour-design.md).
 *
 * Before this file both tactics were one flat defense multiplier, so they hurt an isolation more than a pick and roll (measured, §1 of the design).
 * Here the tactic is a coverage that answers the action it faces. Every function is pure and draws no random number; sim.js only adds the deltas it
 * returns to values it already computes. A defense that is not `switch_all` / `zone_drop`, or a possession that is not a pick and roll,
 * returns the identity (0 / 1) and the possession plays exactly as it did.
 *
 *   switch  - the screen is cancelled: the bonuses that exist BECAUSE of a screen shrink. A slip or a ghost never relied on one, so they keep theirs
 *             (that is what makes them an answer to a switch), and the switched bodies are mismatched: bigs on guards, guards on the roll man.
 *   drop    - the big sinks: the rim is protected, the pull-up and the kick-out three are given up.
 *   hedge   - AC7: the screener's man shows and recovers. The screen advantage is delayed (keep < 1) and the
 *             handler is pressured, but the show is paid for: the screener's roll/pop and the kick-out catch
 *             the recovering big, so a kicked-out look is more open, a kicked paint finish makes more, and
 *             the recovering big blocks less. Bounded, through the same open/keep/block channels only.
 *   blitz   - AC7: both defenders jump the handler. Its lever is NOT here: sim.js prices it with the exact
 *             double-team cost model (target open/make down, every other shooter leaks open/make scaled by
 *             his offence), so a blitz is never a free double. This file returns the identity for it.
 *
 * Numbers are first guesses to be tuned by scripts/measure/defense-tactic-vs-action.mjs; the structure is the decision.
 */
export const COVERAGE_BY_TACTIC = Object.freeze({ switch_all: "switch", zone_drop: "drop" });

export const COVERAGE_TUNING = Object.freeze({
  switchScreenKeep: 0.5, // a real screen keeps this share of its open / make bonuses against a switch
  switchGhostOpen: 0.06, // the defenders switched onto a screen that never came: the same man left behind as a slip (PNR_TUNING.slipOpen is 0.06)
  switchBigOnGuard: 1.6, // x the existing `bigMismatch` (a big defending a jump shooter) while switching
  switchGuardOnBigPaint: 0.03, // a guard switched onto the roll man at the rim
  dropMidOpen: 0.05, // the handler's pull-up is given up
  dropKickThreeOpen: 0.03, // the corner / kick-out three is given up
  dropPaintMake: 0.03, // the rim is protected (smaller than pack_paint's 0.07: they are not stacked on purpose)
  dropBlockMult: 1.1,
  hedgeScreenKeep: 0.7, // show-and-recover delays the screen: between a switch (0.5) and no coverage (1)
  hedgeHandlerOpen: 0.04, // the show pressures the handler's own look
  hedgeKickOpen: 0.045, // the price: roll/pop/kick-out catches the big recovering
  hedgeRollPaintMake: 0.02, // a kicked paint finish against the recovering big
  hedgeKickBlockMult: 0.92, // the recovering big blocks less at the rim
  hedgeHandlerBlockMult: 1.05, // ...but he is up at the level for the handler's own drive
});

/** "switch" | "drop" | null for a tactic object or id. */
export function coverageOf(tactic) {
  const id = typeof tactic === "string" ? tactic : tactic?.id;
  return COVERAGE_BY_TACTIC[id] || null;
}

/** The part of the possession a coverage cares about, read once from sim.js's `sideCtx`. */
export function coverageCtx(sideCtx) {
  const pnr = sideCtx?.pnr || null;
  return {
    scheme: sideCtx?.scheme || null,
    kickedOut: !!sideCtx?.kickedOut,
    screenReal: !pnr || pnr.realScreen !== false, // no plan means the automatic screen, which is real
    ghost: !!pnr?.ghost,
  };
}

const isPnr = (c) => c?.scheme === "pnr";
const isPnrOrDrive = (c) => c?.scheme === "pnr" || c?.scheme === "drive_kick";
const isBig = (p) => ["C", "PF"].includes(p?.playPos || p?.pos);

/** Multiplier for the bonuses a screen creates (open and make). 1 unless a switch/hedge meets a real screen. */
export function screenKeep(coverage, ctx) {
  if (!isPnr(ctx) || !ctx.screenReal) return 1;
  if (coverage === "switch") return COVERAGE_TUNING.switchScreenKeep;
  if (coverage === "hedge") return COVERAGE_TUNING.hedgeScreenKeep;
  return 1;
}

/** Added to `open` by the coverage itself. */
export function coverageOpen(coverage, ctx, { zone = null } = {}) {
  if (!ctx) return 0;
  if (coverage === "switch" && ctx.ghost) return COVERAGE_TUNING.switchGhostOpen;
  if (coverage === "hedge" && isPnr(ctx) && ctx.screenReal) {
    return ctx.kickedOut ? COVERAGE_TUNING.hedgeKickOpen : -COVERAGE_TUNING.hedgeHandlerOpen;
  }
  if (coverage === "drop" && isPnrOrDrive(ctx)) {
    if (zone === "mid" && !ctx.kickedOut) return COVERAGE_TUNING.dropMidOpen;
    if (zone === "three" && ctx.kickedOut) return COVERAGE_TUNING.dropKickThreeOpen;
  }
  return 0;
}

/** Added to the make probability by the coverage itself. */
export function coverageMake(coverage, ctx, { zone = null, baller = null, defender = null } = {}) {
  if (!ctx || zone !== "paint") return 0;
  if (coverage === "hedge" && isPnr(ctx) && ctx.screenReal && ctx.kickedOut) return COVERAGE_TUNING.hedgeRollPaintMake;
  if (coverage === "drop" && isPnrOrDrive(ctx)) return -COVERAGE_TUNING.dropPaintMake;
  if (coverage === "switch" && isPnr(ctx) && ctx.kickedOut && isBig(baller) && !isBig(defender)) return COVERAGE_TUNING.switchGuardOnBigPaint;
  return 0;
}

/** x the engine's `bigMismatch` term. */
export function bigMismatchMult(coverage, ctx) {
  return coverage === "switch" && isPnr(ctx) ? COVERAGE_TUNING.switchBigOnGuard : 1;
}

/** x the paint block chance. */
export function blockMult(coverage, ctx, zone) {
  if (zone !== "paint") return 1;
  if (coverage === "drop" && isPnrOrDrive(ctx)) return COVERAGE_TUNING.dropBlockMult;
  if (coverage === "hedge" && isPnr(ctx) && ctx.screenReal) {
    return ctx.kickedOut ? COVERAGE_TUNING.hedgeKickBlockMult : COVERAGE_TUNING.hedgeHandlerBlockMult;
  }
  return 1;
}
