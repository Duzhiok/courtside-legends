// What "continue from save" decides before it touches the page, as pure functions (B61 step 12). app.js (continueFromSave) keeps everything with
// a side effect: it reads the save, revives the career / legend / draft into `state`, then calls the one screen opener this module names.
//
// Moved out of app.js unchanged: same legacy fallbacks, same screen priority, same markup (i18n-phrases.js depends on the strings).
import { POS_SLOTS, franchiseName } from "../data/franchises.js";
import { esc } from "../core/html.js";

// B448: corrupt-input guards. A save is user data: only real types count,
// corrupt fields fall back to the existing defaults, and nothing here
// fabricates a switch, a finished game, a route, or markup.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const field = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };

/**
 * The app-level switches a save carries. A save from before the three-way auto toggles has one `managed` flag: it turns into all three.
 * (`timeoutTier` is normalised by the caller, which owns that rule.)
 */
export function resumeSettings(app) {
  // Pinned legacy coercion: a set 1/0 switch still counts; any other corrupt
  // value ("false", "true", objects) reads as unset, so the legacy flag applies.
  const legacyManaged = field(app, "managed") === true || field(app, "managed") === 1;
  const toggle = (key) => {
    const v = field(app, key);
    return v === true || v === 1 ? true : v === false || v === 0 ? false : legacyManaged;
  };
  const mode = typeof field(app, "mode") === "string" ? field(app, "mode") : undefined;
  const lastMode = typeof field(app, "lastMode") === "string" && field(app, "lastMode") ? field(app, "lastMode") : mode;
  const speed = field(app, "speed");
  return {
    mode,
    lastMode,
    speed: Number.isFinite(speed) && speed > 0 ? speed : 1,
    autoOffense: toggle("autoOffense"),
    autoDefense: toggle("autoDefense"),
    autoRotation: toggle("autoRotation"),
  };
}

/**
 * Which screen a save resumes into. A game in flight wins over everything; a screen name only counts when the state it needs was revived.
 * `loaded` = { draft, pendingMatch, legend, career, tournament } as revived from the save (only their truthiness matters).
 * Returns "game" | "draft" | "setup" | "legend" | "market" | "tournament" | "incomplete".
 */
/**
 * A saved sim that already reached its final buzzer (4th quarter or later, clock out, not tied). Older builds saved
 * the finished game as a live one; resuming it replayed the ending and settled (paid) the game a second time.
 */
export function isFinishedSimSave(sim) {
  if (!isRecord(sim)) return false;
  const quarter = field(sim, "quarter");
  const clock = field(sim, "clock");
  const home = field(field(sim, "score"), "home");
  const away = field(field(sim, "score"), "away");
  return (Number.isFinite(quarter) ? quarter : 1) >= 4
    && (Number.isFinite(clock) ? clock : 1) <= 0
    && Number.isFinite(home) && Number.isFinite(away) && home !== away;
}

export function resumeRoute(data, loaded) {
  const sim = isRecord(field(data, "sim")) ? field(data, "sim") : null;
  if (sim && !isFinishedSimSave(sim)) return "game";
  if (sim && field(loaded, "career")) return "market"; // its result is already settled: back to the run, not the replay
  const needs = { draft: field(loaded, "draft"), setup: field(loaded, "pendingMatch"), legend: field(loaded, "legend"), market: field(loaded, "career"), tournament: field(loaded, "tournament") };
  // A save is user data: only a real string that names one of these screens counts. ("constructor" / "toString" would pass an `in` test,
  // and ["draft"] coerces to the key "draft".)
  const screen = field(data, "screen");
  return typeof screen === "string" && Object.hasOwn(needs, screen) && needs[screen] ? screen : "incomplete";
}

/** The franchise chips of a legend run (the eight franchises that run is drawn from). */
export function legendChipsHtml(franchises, lang) {
  if (!Array.isArray(franchises)) return "";
  return franchises
    .slice(0, 64)
    .filter((f) => typeof field(f, "id") === "string" && field(f, "id"))
    .map((f) => {
      const id = field(f, "id");
      let name;
      try { name = franchiseName(f, lang); } catch { name = undefined; }
      return `<span class="franchise-chip" data-id="${esc(id)}">${esc(typeof name === "string" && name ? name : id)} <small>${esc(id)}</small></span>`;
    })
    .join("");
}

/** The position radios of a legend run, `checkedId` preselected. */
export function legendPosHtml(checkedId) {
  return POS_SLOTS.map(
    (s) => `<label><input type="radio" name="legend-pos" value="${s.id}" ${s.id === checkedId ? "checked" : ""}/> ${s.label}</label>`,
  ).join("");
}
