/**
 * Player Voice context: which screen the player was on when they opened feedback, and the module that screen most
 * likely means. It only PRE-FILLS the module picker; the player can always change it, and it is never stored as truth.
 * Keys are the real <main id> values in index.html.
 */
const BY_SCREEN = Object.freeze({
  "screen-account": "account",
  "screen-onboard": "account",
  "screen-collection": "account",
  "screen-draw": "account",
  "screen-my-team-lineup": "myteam",
  "screen-sandbox": "custom",
  "screen-custom-hub": "custom",
  "screen-family-duel": "custom",
  "screen-draft": "custom",
  "screen-legend": "custom",
  "screen-tournament": "custom",
  "screen-time-travel": "career",
  "screen-my-home": "world",
  "screen-market": "career",
  "screen-clutch": "gameplay",
  "screen-clutch-play": "gameplay",
  "screen-clutch-result": "gameplay",
  "screen-clutch-3d": "gameplay",
  "screen-setup": "gameplay",
  "screen-game": "gameplay",
  "screen-result": "gameplay",
});
const BY_HOME_TAB = Object.freeze({ world: "world", players: "myteam", career: "career", custom: "custom" });

const own = (table, key) => (Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null);

/**
 * screenId: id of the active screen. hint: the active home tab (on the home screen) or the current game mode
 * (on screen-season, which both the career and My Team seasons use). Unknown -> "game" (the whole game).
 * Only real strings name a screen or hint, and lookups are own-key: a corrupt id/hint (array, toString
 * object, Symbol, "constructor"/"__proto__") fabricates no module and falls back to the unknown shape.
 */
export function moduleForScreen(screenId, hint = "") {
  const id = typeof screenId === "string" ? screenId : "";
  const tab = typeof hint === "string" ? hint : "";
  if (id === "screen-home") return own(BY_HOME_TAB, tab) || "game";
  if (id === "screen-season") return /my.?team/i.test(tab) ? "myteam" : "career";
  return own(BY_SCREEN, id) || "game";
}
