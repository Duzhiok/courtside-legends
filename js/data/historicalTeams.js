/**
 * Historical-team lookups, shared by the story and UI layers.
 *
 * These are pure reads over the generated `historicalSeasons.js` data (that
 * file is auto-generated — do not add hand-written helpers to it). They used
 * to live in `js/ui/timeTravel/viewModel.js`, which forced `js/story/` to
 * import from `js/ui/` (A-P2-3); the view model now imports from here instead.
 * `teamColorsFor`/`teamCore` still live in the view model for now — same
 * lookup family, separate scheduling.
 */
import { historicalSeason } from "./historicalSeasons.js";

/** Display name for a team in a given historical year (stints only store the id). */
export function teamNameFor(year, teamId) {
  // B402: only an integer year + string id can name a team. A coerced year
  // ("1991"/[1991]/toString) must not fabricate a historical name, a throwing
  // toString must not propagate, and a corrupt id falls back to "" — never the
  // corrupt value itself.
  // B455: the unknown-id fallback only echoes a 1-16 char word token (every real
  // id is 3 letters; prototype keys / lowercase stay readable unknowns). An
  // unbounded, HTML, whitespace-padded or control-char id fabricates no name.
  if (typeof teamId !== "string" || !/^\w{1,16}$/.test(teamId)) return "";
  if (!Number.isInteger(year)) return teamId;
  const meta = historicalSeason(year)?.teams?.find((team) => team?.id === teamId);
  return typeof meta?.name === "string" && meta.name ? meta.name : teamId;
}
