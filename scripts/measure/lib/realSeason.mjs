// A real league season for measurements (GM2): the real player pool, the engine's own schedule and rotation, one pool-built "user" club.
// Shared by the locker-room measurements so they stay on the same footing and do not each carry a copy of this set-up.
import { readFileSync } from "node:fs";
import { PLAYERS, seasonToCard } from "../../../js/data/players.js";
import { buildCareerSpanIndex } from "../../../js/data/careerArc.js";
import { buildCpuTeamForYear, createSeason } from "../../../js/engine/season.js";

let loaded = false;

/** Load the real player pool once (the engine reads it synchronously). */
export function loadRealPlayers() {
  if (loaded) return;
  const rows = JSON.parse(readFileSync(new URL("../../../js/data/roster.json", import.meta.url), "utf8")).players;
  buildCareerSpanIndex(rows);
  PLAYERS.push(...rows.map(seasonToCard));
  loaded = true;
}

/** A fresh real season of `year`; the user club ("USR") is built from the pool like any other club. */
export function realSeason(year, seed) {
  loadRealPlayers();
  const meta = { id: "USR", name: "User", city: "U", conf: "W" };
  return createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed });
}
