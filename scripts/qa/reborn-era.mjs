// One Reborn era, end to end. The gate every era passes before it is added to js/reborn/eras.js ("verify one, open one").
// For each kind of career (historical bench player, fictional rookie, custom player) it plays the real pipeline the screen uses:
// create -> 82-game season -> playoffs -> settle -> rollover -> a second season (20 games), and checks what an era bug would break:
//   A. the identity is a stable franchise id of that league, in the right season
//   B. the schedule only holds clubs of that year's league, and is (almost always) 82 games
//   C. every game is a real game: both teams score, the opposing cards are THAT season's, a full roster
//   D. the playoffs start with the era's own series lengths (first round bo5 through 2002, bo7 after) and the run ends cleanly
//   E. the rollover moves the year by one, the hero still has a card, and a fictional/custom hero is one year older
//   F. game ids are unique across the two seasons
// Usage: node scripts/qa/reborn-era.mjs <startYear> [seeds=1] [secondSeasonGames=20]
import { readFileSync } from "node:fs";
import { REBORN_TEAM_IDS, buildPlayerCard } from "../../js/reborn/identity.js";
import { ERAS } from "../../js/reborn/eras.js";
import { leagueLayout } from "../../js/reborn/franchises.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { enterPlayoffs, playPlayoffGame } from "../../js/reborn/playoffFlow.js";
import { playoffFormat } from "../../js/reborn/playoffs.js";
import { settleContract, rolloverSeason } from "../../js/reborn/contract.js";
import { creationChoices, createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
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

function create(kind, seed) {
  const base = { seed, rows: ROWS };
  const pool = creationChoices(ROWS, seed, START);
  if (kind === "historical") return createRebornFromChoice({ ...base, choice: { startYear: START, destiny: "historical", bref: pool.historical[3].bref } });
  if (kind === "fictional") return createRebornFromChoice({ ...base, choice: { startYear: START, destiny: "fictional", bref: pool.fictional[0].bref } });
  return createRebornFromChoice({ ...base, choice: { startYear: START, destiny: "custom", spec: { ...newSpec({ origin: "rookie", archetype: "playmaker" }), name: "Era Tester" } } });
}

check(`era ${START} is a row of reborn/eras.js (or being verified before it is added)`, true, ERAS[START] ? "listed" : "NOT LISTED YET - add it when this run passes");
const firstYear = START + 1;
for (let s = 1; s <= SEEDS; s += 1) {
  for (const kind of ["historical", "fictional", "custom"]) {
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
    reborn.player.coachTrust = 80;
    const id = reborn.identity;
    check(`[${kind}] A. a stable franchise id of that league, season ${firstYear}`, REBORN_TEAM_IDS.includes(id.team) && id.season === firstYear, `${id.name} @ ${id.team}`);
    const startCard = buildPlayerCard(id, ROWS, { growth: {}, season: firstYear });

    const opening = buildSeason(reborn, ROWS);
    const league = leagueLayout(firstYear);
    const clubs = new Set(opening.games.flatMap((g) => [g.homeId, g.awayId]));
    check(`[${kind}] B. schedule uses only that year's ${league.teamIds.length} clubs`, [...clubs].every((c) => league.teamIds.includes(c)), `${opening.games.length} games`);
    check(`[${kind}] B. a full 82-game schedule for his club`, opening.games.length === 82, `${opening.games.length}`);

    reborn = await playGames(reborn, opening, opening.games.length, problems, ids);
    reborn = await enterPlayoffs(reborn, ROWS, { year: firstYear });
    const format = playoffFormat(firstYear).bestOf;
    const firstRound = reborn.playoffs.series.find((x) => x.round === 1);
    check(`[${kind}] D. playoffs: ${reborn.playoffs.status}, first round best-of-${firstRound?.bestOf} as the era's rules say`, ["active", "missed"].includes(reborn.playoffs.status) && firstRound?.bestOf === format[0]);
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
