/**
 * Role-aware clutch delivery (M2b-1, R165).
 *
 * "Make X take the shot" must be delivered the way basketball would deliver it to THAT kind of player,
 * not by handing everyone the ball. The role is derived from attributes that already exist on the card
 * (handle / offDribble / catchShoot / threeTend / offenseStyle / pass) and the coach's current orders
 * (aggressionLevel) -- no new player data, no new probabilities, no accuracy bonus.
 *
 * Delivery modes (all reuse GameSim mechanics that already exist):
 *   on_ball  the pick may become the ball handler (hand-off gate) -- creators and playmakers.
 *            A playmaker keeps his normal low-appetite behaviour, so he can still distribute.
 *   off_ball the pick is NOT promoted to ball handler; the possession runs a kick-out to him
 *            (catch-and-shoot), using the existing forced-possession kick chance + kick weight.
 *   entry    like off_ball, and the post-player kick-out penalty is waived for the pick (entry pass).
 *
 * B414 corrupt-input guards: only a real record with real finite-number ratings
 * (and a real aggression dial in [0, 1], the aggressionLevel range) classifies;
 * coerced values and throwing getters read as the missing-value defaults, and
 * deliveryOf is an own-key lookup so prototype keys ("constructor", "__proto__")
 * fail safe to off_ball instead of returning a function/object. Valid cards
 * are unchanged.
 */
export const CLUTCH_ROLES = Object.freeze(["creator", "playmaker", "catch_shoot", "post", "role_player"]);

export const CLUTCH_DELIVERY = Object.freeze({
  creator: "on_ball",
  playmaker: "on_ball",
  catch_shoot: "off_ball",
  role_player: "off_ball",
  post: "entry",
});

const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const field = (o, k) => {
  try {
    return o[k];
  } catch {
    return undefined;
  }
};
const rating = (v, dflt) => (typeof v === "number" && Number.isFinite(v) ? v : dflt);

/** Thresholds are about "clearly this type", on the existing 0-100 card scale. */
export function classifyClutchRole(p, aggression = 0.55) {
  const card = record(p);
  if (!card) return "role_player";
  const threeTend = rating(field(card, "threeTend"), 30);
  if (field(card, "offenseStyle") === "post" || (rating(field(card, "paint"), 0) >= 80 && threeTend < 20)) return "post";
  if (rating(field(card, "handle"), 0) >= 80 && rating(field(card, "offDribble"), 0) >= 80) return "creator";
  const dial = typeof aggression === "number" && Number.isFinite(aggression) && aggression >= 0 && aggression <= 1 ? aggression : 0.55;
  if (dial <= 0.4 && rating(field(card, "pass"), 0) >= 70) return "playmaker"; // a real passer whose orders say: organise first
  if (rating(field(card, "catchShoot"), 0) >= 75 && threeTend >= 35) return "catch_shoot";
  return "role_player";
}

export const deliveryOf = (role) =>
  typeof role === "string" && Object.hasOwn(CLUTCH_DELIVERY, role) ? CLUTCH_DELIVERY[role] : "off_ball";
