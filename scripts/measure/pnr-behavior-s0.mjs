// B229 (owner-approved differentiation): do roll / pop / slip / ghost change WHAT HAPPENS - who gets the ball, who shoots, where from - before we ask whether they change how well the team does?
// Real duos from the roster table, the SAME seeds for every arm, only the home team's pnr plan differs (the screener named, the after-screen choice varied; handler left to the engine).
// Every home player is on the "pnr" action. The engine still runs a pick and roll on only ~30% of the home possessions (measured: 741 of 2475, UTA 1996, and the same with only the handler set), so this is a realistic frequency, not an upper bound.
//   per game: kicks to the screener / kicks, the screener's and the handler's share of the team's shots, their zone mix (paint / mid / three), the team's zone mix; then pts, tov, margin, win.
// Differences to "no plan" are PAIRED by seed and reported +- one standard error. Exploration is N~300 a cell; a claim needs N>=1500 (the coach-fit rule).
// ARMS = none,roll,pop,slip,ghost (default: all).
// DEF = the away team's defensive tactic: none (the engine's own) | switch_all | zone_drop (engine/defenseCoverage.js: the two tactics that answer a pick and roll). `kept` in the header is how many of the away team's
// possessions were really run in that tactic (the CPU's own coaching could change it mid game: a number far from 1 means the arm did not test what it says).
// Usage: DUO=uta96 N=300 DEF=none node scripts/measure/pnr-behavior-s0.mjs      (DUO = all | uta96 | pho05 | dal02 | gsw16green | gsw16thompson | den23 | nop08)
import { readFileSync } from "node:fs";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { seasonToCard, PLAYERS } from "../../js/data/players.js";
import { buildCpuTeamForYear } from "../../js/engine/season.js";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream, hashSeed } from "../../js/core/seededRandom.js";
import { historicalSeason } from "../../js/data/historicalSeasons.js";

const N = +process.env.N || 300;
const DEF = process.env.DEF || "none";
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);

const DUOS = {
  uta96: { year: 1996, team: "UTA", handler: "stockjo01", screener: "malonka01", label: "Stockton + Malone (1996 UTA)" },
  pho05: { year: 2005, team: "PHO", handler: "nashst01", screener: "stoudam01", label: "Nash + Stoudemire (2005 PHO)" },
  dal02: { year: 2002, team: "DAL", handler: "nashst01", screener: "nowitdi01", label: "Nash + Nowitzki (2002 DAL)" },
  gsw16green: { year: 2016, team: "GSW", handler: "curryst01", screener: "greendr01", label: "Curry + Green (2016 GSW)" },
  den23: { year: 2023, team: "DEN", handler: "murraja01", screener: "jokicni01", label: "Murray + Jokic (2023 DEN)" },
  nop08: { year: 2008, team: "NOH", handler: "paulch01", screener: "westda01", label: "Paul + West (2008 NOH)" },
  gsw16thompson: { year: 2016, team: "GSW", handler: "curryst01", screener: "thompkl01", label: "Curry + Thompson (2016 GSW)" },
};
const ALL_PLANS = [["none", null], ["roll", { afterScreen: "roll" }], ["pop", { afterScreen: "pop" }], ["slip", { afterScreen: "slip" }], ["ghost", { afterScreen: "ghost" }]];
// ARMS=none,ghost limits the arms (a tuning loop only needs the one it is tuning against "none", which is always run).
const PLANS = ALL_PLANS.filter(([k]) => k === "none" || !process.env.ARMS || process.env.ARMS.split(",").includes(k));

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)); };
const sgn = (x, d = 3) => (x >= 0 ? "+" : "") + x.toFixed(d);
const zonesOf = (p) => ({ paint: p?.shotLog?.paint?.a || 0, mid: p?.shotLog?.mid?.a || 0, three: p?.shotLog?.three?.a || 0 });
const share = (z) => { const t = z.paint + z.mid + z.three; return t ? { paint: z.paint / t, mid: z.mid / t, three: z.three / t } : null; };

function ready(year) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
}

/** One game: the duo's team at home, a random other team of that year away, plan `plan` on the screener. Everything but the plan is a function of (duo, g). */
function play(duo, g, plan) {
  const teams = historicalSeason(duo.year).teams;
  const mine = teams.find((t) => t.id === duo.team);
  const rng = seededStream(hashSeed(`pnr-behavior|${duo.team}${duo.year}|${g}`));
  let opp = teams[Math.floor(rng() * teams.length)];
  if (opp === mine) opp = teams[(teams.indexOf(mine) + 1) % teams.length];
  Math.random = seededStream(hashSeed(`pnr-behavior-global|${duo.team}${duo.year}|${g}`));
  const home = buildCpuTeamForYear(duo.year, mine, new Set());
  const away = buildCpuTeamForYear(duo.year, opp, new Set());
  const handlerCard = home.players.find((p) => p.bref === duo.handler);
  const screenerCard = home.players.find((p) => p.bref === duo.screener);
  if (!handlerCard || !screenerCard) throw new Error(`${duo.label}: a player is missing from the built team`);
  for (const p of home.players) p.orders = { ...(p.orders || {}), action: "pnr" };
  if (plan) home.gameplan = { ...(home.gameplan || {}), pnr: { screenerId: screenerCard.id, ...plan } };
  const homeIds = new Set(home.players.map((p) => p.id));
  let kicks = 0, toScreener = 0, toHandler = 0;
  const sim = new GameSim({
    home, away, youSide: "home", injuries: false, speed: 3, rng,
    onEvent: (e) => {
      const pass = e.meta?.pass;
      if (pass?.kind !== "kick" || !homeIds.has(pass.passerId)) return;
      kicks += 1;
      if (pass.receiverId === screenerCard.id) toScreener += 1;
      if (pass.receiverId === handlerCard.id) toHandler += 1;
    },
    onTick() {}, onEnd() {},
  });
  if (DEF !== "none") sim.setTactic(DEF, "away");
  sim.running = true; // step the game: runFast is quiet and emits no events
  for (let n = 0; sim.running && n < 2000; n += 1) { sim.step(); if (sim.paused) sim.setPaused(false); }
  const side = sim.home.roster;
  const me = (c) => side.find((p) => p.id === c.id);
  const team = side.reduce((a, p) => { const z = zonesOf(p); return { paint: a.paint + z.paint, mid: a.mid + z.mid, three: a.three + z.three, fga: a.fga + (p.stats.fga || 0) }; }, { paint: 0, mid: 0, three: 0, fga: 0 });
  const sZ = zonesOf(me(screenerCard)), hZ = zonesOf(me(handlerCard));
  return {
    kicks, toScreener, toHandler,
    sFga: me(screenerCard).stats.fga || 0, hFga: me(handlerCard).stats.fga || 0, teamFga: team.fga,
    sZ, hZ, tZ: { paint: team.paint, mid: team.mid, three: team.three },
    pts: sim.score.home, tov: side.reduce((s, p) => s + (p.stats.tov || 0), 0),
    kept: DEF === "none" ? 1 : (sim.tally.away.tactics[DEF] || 0) / Math.max(1, sim.tally.away.poss),
    margin: sim.score.home - sim.score.away, win: sim.score.home > sim.score.away ? 1 : sim.score.home < sim.score.away ? 0 : 0.5,
  };
}

// Per-game numbers that are ratios are pooled (sum / sum) over the games of an arm; the +- of a difference is the paired per-game difference's SE.
const METRICS = [
  ["kicks to screener / kick-outs", (r) => (r.kicks ? r.toScreener / r.kicks : null)],
  ["screener share of team shots", (r) => (r.teamFga ? r.sFga / r.teamFga : null)],
  ["handler share of team shots", (r) => (r.teamFga ? r.hFga / r.teamFga : null)],
  ["screener shots in the paint", (r) => share(r.sZ)?.paint ?? null],
  ["screener shots from mid", (r) => share(r.sZ)?.mid ?? null],
  ["screener shots from three", (r) => share(r.sZ)?.three ?? null],
  ["handler shots from three", (r) => share(r.hZ)?.three ?? null],
  ["team shots in the paint", (r) => share(r.tZ)?.paint ?? null],
  ["team shots from three", (r) => share(r.tZ)?.three ?? null],
  ["screener shots a game", (r) => r.sFga],
  ["handler shots a game", (r) => r.hFga],
  ["team points", (r) => r.pts], ["team turnovers", (r) => r.tov], ["margin", (r) => r.margin], ["win", (r) => r.win],
];

function runDuo(key) {
  const duo = DUOS[key];
  ready(duo.year);
  const rows = Object.fromEntries(PLANS.map(([k]) => [k, []]));
  const t0 = Date.now();
  for (let g = 0; g < N; g += 1) {
    for (const [k, plan] of PLANS) rows[k].push(play(duo, g, plan));
    if (g % 50 === 49) process.stderr.write(`${key} ${g + 1}/${N} (${((Date.now() - t0) / 1000).toFixed(0)}s)\n`);
  }
  console.log(`\n== ${duo.label}, away defence ${DEF}${DEF === "none" ? "" : ` (kept ${mean(rows.none.map((r) => r.kept)).toFixed(2)} of its possessions)`}: ${N} games an arm, same seeds, paired differences to "none" (+- one standard error)`);
  console.log(`${"".padEnd(32)}${"none".padStart(9)}${PLANS.slice(1).map(([k]) => k.padStart(18)).join("")}`);
  for (const [name, f] of METRICS) {
    const val = (k) => rows[k].map(f);
    const base = val("none").filter((v) => v !== null);
    let line = `${name.padEnd(32)}${mean(base).toFixed(3).padStart(9)}`;
    for (const [k] of PLANS.slice(1)) {
      const d = rows[k].map((r, i) => { const a = f(r), b = f(rows.none[i]); return a === null || b === null ? null : a - b; }).filter((v) => v !== null);
      line += `${(sgn(mean(d)) + "±" + (sd(d) / Math.sqrt(d.length)).toFixed(3)).padStart(18)}`;
    }
    console.log(line);
  }
}

for (const key of (process.env.DUO || "all") === "all" ? Object.keys(DUOS) : [process.env.DUO]) runDuo(key);
