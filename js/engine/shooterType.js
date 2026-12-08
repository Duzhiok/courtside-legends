/** A man the offence treats as a spacer: a real three-point shooter, a spot/stretch style, or one ordered to stand and shoot. */
export function isFloorShooter(p) {
  if (!p) return false;
  const threeTend = p.threeTend ?? 30;
  const three = p.three || 40;
  return (
    (threeTend >= 42 && three >= 65) ||
    p.offenseStyle === "spot" ||
    p.offenseStyle === "stretch" ||
    p.orders?.action === "spot" ||
    p.orders?.attack === "perimeter"
  );
}

/** A handler worth a pull-up: a real mid-range scorer. */
export function isMidHandler(p) {
  if (!p) return false;
  return (p.mid || 0) >= 70 || (p.midTend || 0) >= 55 || p.offenseStyle === "midiso";
}

/**
 * How much a kick-out pass is DISCOUNTED for a man who is not a shooter: a post player or a low-three-tendency big almost never gets the swing
 * (x0.18), a modest one gets it less (x0.45), a shooter's weight is untouched. One place, because the pick-and-roll plan (engine/pnrPlan.js) has to
 * take back exactly what kickToTeammate applied when the coach names a roll man.
 */
export function kickOutDamp(p) {
  const threeTend = p?.threeTend ?? 30;
  if (threeTend < 18 || p?.offenseStyle === "post") return 0.18;
  return threeTend < 30 ? 0.45 : 1;
}
