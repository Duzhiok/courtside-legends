/**
 * B414 corrupt-input guards: only a real record with real finite-number
 * ratings counts. A coerced rating ("42", [42], {valueOf}) or a throwing
 * getter reads as the missing-value default, never as a fabricated shooter,
 * handler or kick-out discount. Valid cards are unchanged.
 */
const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const field = (o, k) => {
  try {
    return o[k];
  } catch {
    return undefined;
  }
};
const rating = (v, dflt) => (typeof v === "number" && Number.isFinite(v) ? v : dflt);

/** A man the offence treats as a spacer: a real three-point shooter, a spot/stretch style, or one ordered to stand and shoot. */
export function isFloorShooter(p) {
  const card = record(p);
  if (!card) return false;
  const threeTend = rating(field(card, "threeTend"), 30);
  const three = rating(field(card, "three"), 40) || 40;
  const style = field(card, "offenseStyle");
  const orders = record(field(card, "orders"));
  return (
    (threeTend >= 42 && three >= 65) ||
    style === "spot" ||
    style === "stretch" ||
    (orders !== null && field(orders, "action") === "spot") ||
    (orders !== null && field(orders, "attack") === "perimeter")
  );
}

/** A handler worth a pull-up: a real mid-range scorer. */
export function isMidHandler(p) {
  const card = record(p);
  if (!card) return false;
  return rating(field(card, "mid"), 0) >= 70 || rating(field(card, "midTend"), 0) >= 55 || field(card, "offenseStyle") === "midiso";
}

/**
 * How much a kick-out pass is DISCOUNTED for a man who is not a shooter: a post player or a low-three-tendency big almost never gets the swing
 * (x0.18), a modest one gets it less (x0.45), a shooter's weight is untouched. One place, because the pick-and-roll plan (engine/pnrPlan.js) has to
 * take back exactly what kickToTeammate applied when the coach names a roll man.
 */
export function kickOutDamp(p) {
  const card = record(p);
  const threeTend = card ? rating(field(card, "threeTend"), 30) : 30;
  if (threeTend < 18 || (card && field(card, "offenseStyle") === "post")) return 0.18;
  return threeTend < 30 ? 0.45 : 1;
}
