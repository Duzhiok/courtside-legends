// One Reborn era, end to end. The gate every era passes before it is added to js/reborn/eras.js ("verify one, open one").
// For each kind of career (historical bench player, fictional rookie, custom player) it plays the real pipeline the screen uses:
// create -> 82-game season -> playoffs -> settle -> rollover -> a second season (20 games), and checks what an era bug would break:
//   A. the identity is a stable franchise id of that league, in the right season
//   B. the schedule only holds clubs of that year's league, and is (almost always) 82 games
//   C. every game is a real game: both teams score, the opposing cards are THAT season's, a full roster
//   D. the playoffs start with the era's own series lengths (first round bo5 through 2002, bo7 after) and the run ends cleanly
//   E. the rollover moves the year by one, the hero still has a card, and a fictional/custom hero is one year older
//   F. game ids are unique across the two seasons
//   G. what the player reads uses that season's club abbreviations (standings, bracket), never a stable id that differs (VAN in 2002, ...)
//   Charlotte/New Orleans heroes (a historical bench player of those clubs, when the era has them) are created and played for a few games.
// Usage: node scripts/qa/reborn-era.mjs <startYear> [seeds=1] [secondSeasonGames=20]
import { readFileSync } from "node:fs";
import { buildPlayerCard } from "../../js/reborn/identity.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { clubCode } from "../../js/reborn/clubLabel.js";
import { standingsHtml, playoffsPanelHtml } from "../../js/ui/reborn/playoffsView.js";
import { ERAS } from "../../js/reborn/eras.js";
import { leagueLayout } from "../../js/reborn/franchises.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { enterPlayoffs, playPlayoffGame } from "../../js/reborn/playoffFlow.js";
import { playoffFormat } from "../../js/reborn/playoffs.js";
import { settleContract, rolloverSeason } from "../../js/reborn/contract.js";
import { creationChoices, createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);   // the app builds it when the roster loads: without it every historical hero is "26 years old"
const START = Number(process.argv[2]);
const SEEDS = Number(process.argv[3]) || 1;
const SECOND = Number(process.argv[4]) || 20;
if (!Number.isInteger(START)) throw new Error("usage: reborn-era.mjs <startYear> [seeds] [secondSeasonGames]");
const takeover = ({ playerId }) => ({ shooterId: playerId, actionHint: "attack" });
let failed = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail !== "" ? ` — ${detail}` : ""}`);
};

async function playGames(reborn, season, count, problems, ids) {
  let state = reborn;
  for (let n = 0; n < count && season.index < season.games.length; n += 1) {
    const out = await playGame(state, season, ROWS, { onTakeover: takeover });
    if (!out) break;
    state = out.reborn;
    const r = out.report;
    ids.push(r.gameId);
    const real = r.score.home >= 20 && r.score.away >= 20 && (r.opponents || []).length >= 8 && (r.opponents || []).every((p) => p.id.includes(`-${season.year}-`));
    if (!real) problems.push(`${r.gameId} vs ${r.opp}: not a real game (${JSON.stringify(r.score)}, ${r.opponents?.length} cards)`);
  }
  return state;
}

/** A historical bench player of one franchise (by its abbreviation that season), or null when the era has none on the bench. */
function benchOf(pool, stableId) {
  const code = clubCode(stableId, START + 1);
  return pool.historical.find((c) => c.team === code) || null;
}
const CLUB_KINDS = { "historical-CHA": "CHA", "historical-CHH": "CHH" };   // the Charlotte expansion club, and the club that was Charlotte's first and later New Orleans'

function create(kind, seed) {
  const base = { seed, rows: ROWS };
  const pool = creationChoices(ROWS, seed, START);
  if (CLUB_KINDS[kind]) {
    const pick = benchOf(pool, CLUB_KINDS[kind]);
    return pick ? createRebornFromChoice({ ...base, choice: { startYear: START, destiny: "historical", bref: pick.bref } }) : null;
  }
  if (kind === "historical") return createRebornFromChoice({ ...base, choice: { startYear: START, destiny: "historical", bref: pool.historical[3].bref } });
  if (kind === "fictional") return createRebornFromChoice({ ...base, choice: { startYear: START, destiny: "fictional", bref: pool.fictional[0].bref } });
  return createRebornFromChoice({ ...base, choice: { startYear: START, destiny: "custom", spec: { ...newSpec({ origin: "rookie", archetype: "playmaker" }), name: "Era Tester" } } });
}

check(`era ${START} is a row of reborn/eras.js (or being verified before it is added)`, true, ERAS[START] ? "listed" : "NOT LISTED YET - add it when this run passes");
const firstYear = START + 1;
for (let s = 1; s <= SEEDS; s += 1) {
  for (const kind of ["historical", "historical-CHA", "historical-CHH", "fictional", "custom"]) {
    const seed = `era-${START}-${kind}-${s}`;
    const problems = [];
    const ids = [];
    let reborn;
    try {
      // seasonForStartYear gates unverified eras; the probe opens the gate only for the run being verified.
      reborn = create(kind, seed);
    } catch (e) {
      check(`[${kind}] create`, false, e.message);
      continue;
    }
    if (!reborn) {
      console.log(`SKIP [${kind}] no such bench player in ${firstYear}`);
      continue;
    }
    reborn.player.coachTrust = 80;
    const id = reborn.identity;
    check(`[${kind}] A. a franchise of that league, season ${firstYear}`, leagueLayout(firstYear).teamIds.includes(id.team) && id.season === firstYear, `${id.name} @ ${clubCode(id.team, firstYear)} (id ${id.team})`);
    const startCard = buildPlayerCard(id, ROWS, { growth: {}, season: firstYear });

    const opening = buildSeason(reborn, ROWS);
    const league = leagueLayout(firstYear);
    const clubs = new Set(opening.games.flatMap((g) => [g.homeId, g.awayId]));
    check(`[${kind}] B. the league has as many clubs as the history says (${historicalSeason(firstYear)?.teamCount})`, league.teamIds.length === historicalSeason(firstYear)?.teamCount, `${league.teamIds.length} clubs`);
    check(`[${kind}] B. schedule uses only that year's ${league.teamIds.length} clubs`, [...clubs].every((c) => league.teamIds.includes(c)), `${opening.games.length} games`);
    check(`[${kind}] B. a full 82-game schedule for his club`, opening.games.length === 82, `${opening.games.length}`);

    if (CLUB_KINDS[kind]) {
      // A club-specific hero is proven by being created onto a real club and playing real games; the full season is covered by the other kinds.
      reborn = await playGames(reborn, opening, 12, problems, ids);
      check(`[${kind}] C. twelve real games with a card on his club's real roster`, problems.length === 0 && ids.length === 12, problems.slice(0, 2).join(" | "));
      continue;
    }
    reborn = await playGames(reborn, opening, opening.games.length, problems, ids);
    reborn = await enterPlayoffs(reborn, ROWS, { year: firstYear });
    const format = playoffFormat(firstYear).bestOf;
    const firstRound = reborn.playoffs.series.find((x) => x.round === 1);
    check(`[${kind}] D. playoffs: ${reborn.playoffs.status}, first round best-of-${firstRound?.bestOf} as the era's rules say`, ["active", "missed"].includes(reborn.playoffs.status) && firstRound?.bestOf === format[0]);
    const shown = standingsHtml({ reborn, year: firstYear, lang: "en" }) + playoffsPanelHtml({ reborn, year: firstYear, lang: "en" });
    const leaks = league.teamIds.filter((tid) => clubCode(tid, firstYear) !== tid && new RegExp(`\\b${tid}\\b`).test(shown));
    check(`[${kind}] G. standings and bracket show that season's abbreviations`, shown.length > 200 && leaks.length === 0 && shown.includes(clubCode(reborn.player.teamId, firstYear)), leaks.length ? `leaked ${leaks.join(",")}` : `${clubCode(reborn.player.teamId, firstYear)} shown`);
    for (let guard = 0; guard < 28 && reborn.playoffs.status === "active"; guard += 1) {
      const out = await playPlayoffGame(reborn, ROWS, { onTakeover: takeover });
      if (!out) break;
      reborn = out.reborn;
      ids.push(out.report.gameId);
    }
    check(`[${kind}] D. the playoff run ends cleanly`, reborn.playoffs.status !== "active", reborn.playoffs.status);

    reborn = settleContract(reborn, { year: firstYear }).reborn;
    const rolled = rolloverSeason(reborn, { year: firstYear, players: ROWS });
    reborn = rolled.reborn;
    reborn.player.coachTrust = Math.max(reborn.player.coachTrust, 80);
    check(`[${kind}] E. rollover to ${firstYear + 1}, he still has a card`, reborn.player.seasonYear === firstYear + 1 && !!rolled.card, rolled.card ? `${rolled.card.name} age ${rolled.card.age ?? "?"}` : "no card");
    if (kind !== "historical") check(`[${kind}] E. a fictional or custom hero is one year older`, rolled.card.age === startCard.age + 1, `${startCard.age} -> ${rolled.card.age}`);

    const second = buildSeason(reborn, ROWS);
    check(`[${kind}] E. second season is ${firstYear + 1} and its schedule is of that league`, second.year === firstYear + 1 && second.games.every((g) => leagueLayout(second.year).teamIds.includes(g.homeId) && leagueLayout(second.year).teamIds.includes(g.awayId)));
    reborn = await playGames(reborn, second, SECOND, problems, ids);

    check(`[${kind}] C. every game real (both teams score, that season's full opposing rosters)`, problems.length === 0, problems.slice(0, 2).join(" | "));
    check(`[${kind}] F. game ids unique across the seasons`, new Set(ids).size === ids.length, `${ids.length} games`);
  }
}
console.log(failed ? `${failed} FAILED` : "ALL PASS");
process.exit(failed ? 1 : 0);
