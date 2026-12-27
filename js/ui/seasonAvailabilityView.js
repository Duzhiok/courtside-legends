// A My Team season carries fatigue and injuries from game day to game day (engine/workload.js). The hub says so before the player picks the next game:
// who is out and for how many games, and who walks in with heavy legs. Pure: the season in, an HTML string out; empty when there is nothing to say.
import { L } from "../i18n.js";
import { esc } from "../core/html.js";
import { fatigueResist } from "../engine/sim.js";
import { seasonHasWorkload } from "../engine/season.js";
import { startFatigue } from "../engine/workload.js";

/** From this much fatigue at the tip a man is worth a warning (a normal rhythm is 0; one night of back-to-back minutes is about 5-10). */
export const HEAVY_LEGS_AT = 8;


// B452 corrupt-input guards: a corrupt season/player field degrades to the
// existing empty/no-warning shape instead of throwing or coercing a value
// ("3" games, a string load) into a fabricated absence or heavy legs.
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const UNREADABLE = Symbol("unreadable");
const read = (obj, key) => { try { return obj[key]; } catch { return UNREADABLE; } };
const realString = (v) => (typeof v === "string" && v ? v : null);
const finiteOrUndef = (v) => (Number.isFinite(v) ? v : undefined);

/** The fatigueResist inputs, cleaned: only finite ratings, real strings and a real skills array reach sim.js. */
function resistInput(p) {
  const clean = {};
  const stamina = finiteOrUndef(read(p, "stamina"));
  if (stamina !== undefined) clean.stamina = stamina;
  for (const key of ["intangibles", "raw"]) {
    const src = read(p, key);
    if (!isRecord(src)) continue;
    const sub = {};
    for (const k of key === "intangibles" ? ["motor", "toughness"] : ["spg", "apg"]) {
      const v = finiteOrUndef(read(src, k));
      if (v !== undefined) sub[k] = v;
    }
    clean[key] = sub;
  }
  for (const key of ["name", "nameEn", "bref"]) {
    const v = realString(read(p, key));
    if (v) clean[key] = v;
  }
  const skills = read(p, "skills");
  if (Array.isArray(skills)) {
    try { clean.skills = skills.slice(0, 64).filter((x) => typeof x === "string"); } catch { /* corrupt list: no skills */ }
  }
  return clean;
}

/** A cleaned workload, or null: only a finite non-negative load on a finite day counts. */
function cleanWorkload(p) {
  const w = read(p, "workload");
  if (!isRecord(w)) return null;
  const load = read(w, "load");
  const day = read(w, "day");
  if (!Number.isFinite(load) || load < 0) return null;
  if (day !== undefined && day !== null && !Number.isFinite(day)) return null;
  return day == null ? { load } : { load, day };
}

/** The user's men who are out, longest first, and who start the next game on heavy legs, most tired first. */
export function availability(st) {
  const empty = { injured: [], heavy: [] };
  if (!isRecord(st)) return empty;
  let carries = false;
  try { carries = seasonHasWorkload(st); } catch { return empty; }
  const phase = read(st, "phase");
  if (!carries || (phase !== "regular" && phase !== "playoffs")) return empty;
  // A corrupt day drops only the heavy-legs read; the injured still list.
  let day = null;
  if (phase === "regular") {
    const d = read(st, "dayIndex");
    if (Number.isSafeInteger(d) && d >= 0) day = d;
  } else {
    const schedule = read(st, "schedule");
    if (Array.isArray(schedule)) { try { day = schedule.length; } catch { day = null; } }
  }
  const teams = read(st, "teams");
  const userTeamId = realString(read(st, "userTeamId"));
  if (!isRecord(teams) || !userTeamId || !Object.hasOwn(teams, userTeamId)) return empty;
  const team = read(teams, userTeamId);
  const roster = isRecord(team) ? read(team, "players") : null;
  if (!Array.isArray(roster)) return empty;
  let players;
  try { players = roster.slice(0, 1000); } catch { return empty; }
  const injured = [];
  const heavy = [];
  const seen = new Set();
  for (const p of players) {
    if (!isRecord(p)) continue;
    const id = realString(read(p, "id"));
    const nameZh = realString(read(p, "name"));
    if (!id || !nameZh || seen.has(id)) continue;
    seen.add(id);
    const name = L(nameZh, realString(read(p, "nameEn")) || nameZh);
    const games = read(p, "injuredGames");
    if (Number.isSafeInteger(games) && games > 0) { injured.push({ id, name, games }); continue; }
    if (day === null) continue;
    const workload = cleanWorkload(p);
    if (!workload) continue;
    let fatigue;
    try { fatigue = startFatigue(workload, day, { resist: fatigueResist(resistInput(p)), age: finiteOrUndef(read(p, "age")) }); } catch { continue; }
    if (Number.isFinite(fatigue) && fatigue >= HEAVY_LEGS_AT) heavy.push({ id, name, fatigue });
  }
  injured.sort((a, b) => b.games - a.games);
  heavy.sort((a, b) => b.fatigue - a.fatigue);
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
