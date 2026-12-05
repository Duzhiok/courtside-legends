// A My Team season carries fatigue and injuries from game day to game day (engine/workload.js). The hub says so before the player picks the next game:
// who is out and for how many games, and who walks in with heavy legs. Pure: the season in, an HTML string out; empty when there is nothing to say.
import { L } from "../i18n.js";
import { esc } from "../core/html.js";
import { fatigueResist } from "../engine/sim.js";
import { seasonHasWorkload } from "../engine/season.js";
import { startFatigue } from "../engine/workload.js";

/** From this much fatigue at the tip a man is worth a warning (a normal rhythm is 0; one night of back-to-back minutes is about 5-10). */
export const HEAVY_LEGS_AT = 8;

/** The user's men who are out, longest first, and who start the next game on heavy legs, most tired first. */
export function availability(st) {
  const empty = { injured: [], heavy: [] };
  if (!seasonHasWorkload(st) || (st.phase !== "regular" && st.phase !== "playoffs")) return empty;
  const day = st.phase === "regular" ? st.dayIndex : st.schedule.length;
  const players = st.teams?.[st.userTeamId]?.players || [];
  const name = (p) => L(p.name, p.nameEn || p.name);
  const injured = players
    .filter((p) => p.injuredGames > 0)
    .map((p) => ({ id: p.id, name: name(p), games: p.injuredGames }))
    .sort((a, b) => b.games - a.games);
  const heavy = players
    .filter((p) => !(p.injuredGames > 0))
    .map((p) => ({ id: p.id, name: name(p), fatigue: startFatigue(p.workload, day, { resist: fatigueResist(p), age: p.age }) }))
    .filter((p) => p.fatigue >= HEAVY_LEGS_AT)
    .sort((a, b) => b.fatigue - a.fatigue);
  return { injured, heavy };
}

export function availabilityHtml(st) {
  const { injured, heavy } = availability(st);
  if (!injured.length && !heavy.length) return "";
  const out = injured.length
    ? `<p class="avail-out"><b>${L("伤停", "Out")}</b> ${injured.map((p) => esc(L(`${p.name}（还缺 ${p.games} 场）`, `${p.name} (${p.games} more ${p.games === 1 ? "game" : "games"})`))).join(L("，", ", "))}</p>`
    : "";
  const tired = heavy.length
    ? `<p class="avail-heavy"><b>${L("腿沉", "Heavy legs")}</b> ${heavy.map((p) => esc(p.name)).join(L("，", ", "))} <span>${L("（连续高强度出场，开场体力已被消耗）", "(heavy minutes on a short rest: he starts already tired)")}</span></p>`
    : "";
  return `<div class="season-next-avail">${out}${tired}</div>`;
}
