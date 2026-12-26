/**
 * Root save -> plain view-models for the time-travel screen. Pure data in, plain data out (no DOM),
 * so the "what does this screen show" decisions are unit-testable in Node.
 */
import { ensureCoachProfile } from "../../career/coachProfile.js";
import { INITIAL_CONTRACT_YEARS } from "../../career/balance.js";
import { historicalSeason } from "../../data/historicalSeasons.js";
import { teamColors } from "../../data/teamColors.js";
import { TL } from "../../i18n.js";

// B445: corrupt-input guards. A forged/imported save must not throw the
// screen or fabricate a team/coach/contract fact: only real strings are
// ids/names, only finite real numbers are years/ratings/contract counts,
// and prototype keys ("constructor"/"__proto__") are never a team.
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const safe = (read, fallback) => { try { return read(); } catch { return fallback; } };
const finiteOr = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
const nonNegIntOr = (v, fallback) => (Number.isInteger(v) && v >= 0 ? v : fallback);
const realString = (v) => (typeof v === "string" && v ? v : null);

/** Roster code for a historical team (cards use `bref || id`), then its colours. */
export function teamColorsFor(year, teamId) {
  const meta = Number.isFinite(year)
    ? safe(() => historicalSeason(year)?.teams?.find((team) => isRecord(team) && team.id === teamId), undefined)
    : undefined;
  return teamColors(realString(safe(() => meta?.bref, undefined)) || realString(safe(() => meta?.id, undefined)) || teamId);
}

/** Top-N players of one historical team by overall, for the "core players" row on offer cards. */
export function teamCore(opts = {}) {
  const { players, overall, year, teamId, count = 3 } = isRecord(opts) ? safe(() => ({ ...opts }), {}) : {};
  if (!Array.isArray(players) || typeof overall !== "function" || !Number.isFinite(year)) return [];
  const meta = safe(() => historicalSeason(year)?.teams?.find((team) => isRecord(team) && team.id === teamId), undefined);
  const key = realString(safe(() => meta?.bref, undefined)) || realString(teamId);
  if (!key) return [];
  const limit = Math.min(nonNegIntOr(count, 3), 100);
  const rows = [];
  for (const player of players.slice(0, 20000)) {
    if (!isRecord(player)) continue;
    const season = safe(() => player.season, undefined);
    const team = safe(() => player.team, undefined);
    const name = safe(() => player.name, undefined);
    if (season !== year || team !== key || typeof name !== "string") continue;
    const ovr = safe(() => overall(player), undefined);
    if (!Number.isFinite(ovr)) continue;
    rows.push({ name, ovr: Math.round(ovr) });
  }
  return rows.sort((left, right) => right.ovr - left.ovr).slice(0, limit);
}

/**
 * Everything the HQ header + contract timeline need.
 * `report` is eventEngine.buildCareerReport(root) -- passed in so it is computed once per render.
 */
export function hqModel(root, report, lang = "zh") {
  const career = safe(() => root.leagueCareer, undefined);
  const story = safe(() => root.story, undefined);
  const season = safe(() => career?.season, undefined);
  const teamId = realString(safe(() => story?.employer, undefined))
    || realString(safe(() => season?.userTeamId, undefined)) || "";
  const employment = isRecord(safe(() => story?.employment, undefined)) ? story.employment : {};
  const contractYears = nonNegIntOr(safe(() => employment.contractYears, undefined), INITIAL_CONTRACT_YEARS);
  const tenureStart = nonNegIntOr(safe(() => employment.tenureStartSeasonCount, undefined), 0);
  const rep = isRecord(report) ? report : {};
  const seasons = Array.isArray(safe(() => rep.seasons, undefined)) ? rep.seasons : [];
  const contractSeasons = seasons.slice(Math.min(tenureStart, seasons.length));
  const lastSeason = seasons.at(-1);
  const status = safe(() => employment.status, undefined);
  const currentYear = finiteOr(safe(() => rep.currentYear, undefined));
  let label = "";
  if (status === "fired") label = TL(lang, "已被解雇", "Fired");
  else if (status === "departed") label = TL(lang, "已离任", "Departed");
  else if (status === "retired") label = TL(lang, "已退休", "Retired");
  else if (safe(() => story?.pendingDecision?.type, undefined) === "contract-renewal") label = TL(lang, "续约谈判中", "Renewal talks");
  const teams = safe(() => season?.teams, undefined);
  const teamRow = isRecord(teams) && teamId && Object.hasOwn(teams, teamId) ? safe(() => teams[teamId], undefined) : undefined;
  const lastRecord = safe(() => lastSeason?.record, undefined);
  return {
    labelTone: status === "retired" ? "gold" : "alert",
    teamId,
    teamName: realString(safe(() => teamRow?.name, undefined))
      || realString(safe(() => season?.userTeamName, undefined)) || teamId,
    year: currentYear,
    colors: teamColorsFor(currentYear, teamId),
    coach: (() => {
      const coach = safe(() => ensureCoachProfile(root), ensureCoachProfile(null));
      const fresh = ensureCoachProfile(null);
      const level = safe(() => coach.level, undefined);
      const age = safe(() => coach.age, undefined);
      return {
        level: Number.isInteger(level) && level >= 1 ? level : fresh.level,
        perkPoints: nonNegIntOr(safe(() => coach.perkPoints, undefined), 0),
        reputation: Math.round(finiteOr(safe(() => coach.reputation, undefined))),
        age: Number.isFinite(age) && age >= 0 ? age : fresh.age,
        mood: Math.round(finiteOr(safe(() => coach.mood, undefined))),
      };
    })(),
    contractYears,
    yearsPlayed: Math.min(contractYears, contractSeasons.length),
    currentContractSeasons: contractSeasons,
    startYear: finiteOr(safe(() => contractSeasons[0]?.year, undefined), currentYear),
    record: isRecord(lastRecord)
      ? { ...safe(() => ({ ...lastRecord }), {}), w: finiteOr(safe(() => lastRecord.w, undefined)), l: finiteOr(safe(() => lastRecord.l, undefined)) }
      : null,
    titles: nonNegIntOr(safe(() => rep.championships, undefined), 0),
    finished: safe(() => rep.finished, undefined) === true,
    label,
  };
}

/** The four numbers shown in the KPI HUD (+ cash). */
export function kpiModel(root) {
  const coach = safe(() => ensureCoachProfile(root), ensureCoachProfile(null));
  const story = safe(() => root.story, undefined);
  return {
    trust: finiteOr(safe(() => story?.frontOfficeTrust, undefined)),
    pressure: finiteOr(safe(() => story?.mediaPressure, undefined)),
    divergence: finiteOr(safe(() => story?.timelineDivergence, undefined)),
    knowledge: finiteOr(safe(() => story?.futureKnowledge, undefined)),
    cash: finiteOr(safe(() => coach.cash, undefined)),
  };
}

/** True when the most recent board-goal result was a miss: one more and the job is gone.
 * (careerPerformance().consecutiveMissedGoals is a boolean for "two in a row" -- by then the coach is
 * already fired, so it can't drive a warning; this reads the last single result instead.) */
export function onThinIce(root) {
  const log = safe(() => root?.story?.eventLog, undefined);
  if (!Array.isArray(log)) return false;
  for (let i = log.length - 1, scanned = 0; i >= 0 && scanned < 4096; i--, scanned++) {
    const entry = log[i];
    if (isRecord(entry) && safe(() => entry.type, undefined) === "season-goal-result") {
      return safe(() => entry.achieved, undefined) === false;
    }
  }
  return false;
}
