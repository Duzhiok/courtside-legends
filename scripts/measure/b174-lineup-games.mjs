// B174 V1/V4 GameSim measurement (owner 2026-12-15: measure Baseline / V1 / V4 / V1+V4 on the six lineup kinds, separately,
// with the combo kind topped up and standard errors; no production change in this script).
//
// What differs between arms is ONLY js/engine/chemistry.js of the checkout the script runs in (scratch worktrees, see
// scripts/measure/b174-arms.sh); the script itself is identical, every seed is identical, so arm-vs-baseline deltas are chemistry.
//
// PART A  league seasons (real teams, as shipped): league PPG / APG / FG% / TOV drift, parity (sd of team wins), start-five chem.
// PART B  lineup games: for each of six lineup kinds, N lineups play G games each against a seeded real team-season
//         (home/away alternating); the same lineup+opponent+seed in every arm.
//           real       a real team-season (top 10 as it was)
//           real+star  real team's top 4 + the best other-team player of that year (bench: the team's own)
//           allstar    a year's league-wide top 5 / 6-10 / 11-15 (bench: role-player filler)
//           franchise  one club's best five across eras (bench: filler)
//           mixed      random five from the best 40% of player-seasons (bench: filler)
//           combo      one DUO_COMBOS pair (random seasons of both players, cross-era allowed) + three random players (bench: filler)
//         plus the DUO SWAP: each combo lineup again with the second pair member replaced by the nearest-OVR same-position
//         non-pair player; combo - swap is the effect of the pair, and V1 may only remove its chemistry copy, not skills.js.
//
// Usage:
//   node scripts/measure/b174-lineup-games.mjs arm <name> [lineups=300] [games=6] [seasonSeeds=2]
//   node scripts/measure/b174-lineup-games.mjs aggregate <dir> baseline <arm...>
// Output JSON goes to $B174_OUT (default /tmp/b174-v1v4).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { overall, seasonToCard } from "../../js/data/players.js";
import { teamChemistry } from "../../js/engine/chemistry.js";
import { GameSim } from "../../js/engine/sim.js";
import { activeDuoIds, DUO_COMBOS } from "../../js/data/skills.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { leagueSchedule, simLeagueGame } from "../../js/reborn/league.js";
import { leagueLayout } from "../../js/reborn/franchises.js";
import { autoCoach, bestFive, rosterCards } from "../../js/reborn/rosters.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const OUT = process.env.B174_OUT || "/tmp/b174-v1v4";
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const sd = (xs) => { const m = avg(xs); return Math.sqrt(avg(xs.map((x) => (x - m) ** 2))); };
const se = (xs) => (xs.length > 1 ? sd(xs) * Math.sqrt(xs.length / (xs.length - 1)) / Math.sqrt(xs.length) : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const sgn = (v) => (v >= 0 ? "+" : "") + f2(v);

const cards = ROWS.map((r) => ({ card: seasonToCard(r), row: r }));
const ovrDesc = (xs) => [...xs].sort((a, b) => overall(b.card) - overall(a.card));
const distinct = (xs, n) => { const seen = new Set(); const out = []; for (const c of xs) { if (seen.has(c.row.bref)) continue; seen.add(c.row.bref); out.push(c); if (out.length === n) break; } return out; };
const byTeamYear = new Map();
for (const c of cards) { const k = `${c.row.team}|${c.row.season}`; if (!byTeamYear.has(k)) byTeamYear.set(k, []); byTeamYear.get(k).push(c); }
const teamYears = [...byTeamYear].filter(([, l]) => l.length >= 10).sort((a, b) => (a[0] < b[0] ? -1 : 1));
const byYear = new Map();
for (const c of cards) { if (!byYear.has(c.row.season)) byYear.set(c.row.season, []); byYear.get(c.row.season).push(c); }
const ranked = ovrDesc(cards);
const top40 = ranked.slice(0, Math.floor(ranked.length * 0.4));
const fillerPool = ranked.slice(Math.floor(ranked.length * 0.4), Math.floor(ranked.length * 0.7));
const pick = (rng, xs) => xs[Math.floor(rng() * xs.length)];
const shuffled = (rng, xs) => xs.map((x) => [rng(), x]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);

function fillers(rng, n, used) {
  const out = [];
  while (out.length < n) { const c = pick(rng, fillerPool); if (!used.has(c.row.bref)) { used.add(c.row.bref); out.push(c.card); } }
  return out;
}
const sample = (rng, xs, n) => shuffled(rng, xs).slice(0, n);

/** Lineup sets: [{ five:[card x5], bench:[card x5], id }] */
function buildSets(n) {
  const rng = seededStream(hashSeed("b174-v1v4-sets"));
  const sets = { real: [], "real+star": [], allstar: [], franchise: [], mixed: [], combo: [] };
  const mk = (five, bench) => ({ five, bench });
  for (const [, list] of sample(rng, teamYears, n)) {
    const team = ovrDesc(list);
    sets.real.push(mk(team.slice(0, 5).map((c) => c.card), team.slice(5, 10).map((c) => c.card)));
  }
  for (const [k, list] of sample(rng, teamYears, n)) {
    const team = ovrDesc(list); const year = Number(k.split("|")[1]);
    const star = ovrDesc(byYear.get(year)).find((c) => c.row.team !== team[0].row.team && !team.slice(0, 4).some((m) => m.row.bref === c.row.bref));
    if (star) sets["real+star"].push(mk([...team.slice(0, 4), star].map((c) => c.card), team.slice(4, 9).map((c) => c.card)));
  }
  const allstar = [];
  for (const [, list] of [...byYear].sort((a, b) => a[0] - b[0])) { const top = distinct(ovrDesc(list), 15); for (let i = 0; i + 5 <= top.length; i += 5) allstar.push(top.slice(i, i + 5)); }
  for (const five of sample(rng, allstar, n)) sets.allstar.push(mk(five.map((c) => c.card), fillers(rng, 5, new Set(five.map((c) => c.row.bref)))));
  const byFr = new Map();
  for (const c of cards) { const k = c.card.franchiseId || c.row.team; if (!byFr.has(k)) byFr.set(k, []); byFr.get(k).push(c); }
  for (const [, list] of [...byFr].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
    const five = distinct(ovrDesc(list), 5);
    if (new Set(list.map((c) => Math.floor(c.row.season / 10))).size >= 2 && five.length === 5) sets.franchise.push(mk(five.map((c) => c.card), fillers(rng, 5, new Set(five.map((c) => c.row.bref)))));
  }
  for (let i = 0; i < n; i++) {
    const five = []; const seen = new Set();
    while (five.length < 5) { const c = pick(rng, top40); if (!seen.has(c.row.bref)) { seen.add(c.row.bref); five.push(c); } }
    sets.mixed.push(mk(five.map((c) => c.card), fillers(rng, 5, seen)));
  }
  const seasonsOf = new Map();
  for (const c of cards) { if (!seasonsOf.has(c.row.bref)) seasonsOf.set(c.row.bref, []); seasonsOf.get(c.row.bref).push(c); }
  const pairs = DUO_COMBOS.flatMap((d) => (d.pairs || []).map((p) => p)).filter(([a, b]) => seasonsOf.has(a) && seasonsOf.has(b));
  const swaps = [];
  for (let i = 0; i < n && pairs.length; i++) {
    const [a, b] = pick(rng, pairs);
    const A = pick(rng, seasonsOf.get(a)); const B = pick(rng, seasonsOf.get(b));
    const seen = new Set([a, b]); const rest = [];
    while (rest.length < 3) { const c = pick(rng, top40); if (!seen.has(c.row.bref)) { seen.add(c.row.bref); rest.push(c); } }
    const five = [A.card, B.card, ...rest.map((c) => c.card)];
    if (!activeDuoIds(five).length) continue;
    const bench = fillers(rng, 5, seen);
    sets.combo.push(mk(five, bench));
    const twin = ovrDesc(cards.filter((c) => c.card.pos === B.card.pos && !seen.has(c.row.bref))).reduce((best, c) => (Math.abs(overall(c.card) - overall(B.card)) < Math.abs(overall(best.card) - overall(B.card)) ? c : best));
    const swapFive = [A.card, twin.card, ...rest.map((c) => c.card)];
    swaps.push(activeDuoIds(swapFive).length ? null : mk(swapFive, bench));
  }
  return { sets, swaps };
}

function play(five, bench, opp, seed, home) {
  const mine = [...five, ...bench];
  const theirs = opp.slice(0, 10).map((c) => c.card);
  const a = { name: "A", players: mine, starterIds: bestFive(mine) };
  const b = { name: "B", players: theirs, starterIds: bestFive(theirs) };
  const sim = autoCoach(new GameSim({ home: home ? a : b, away: home ? b : a, youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(seed)), onEvent: () => {}, onTick: () => {}, onEnd: () => {} }));
  const snap = sim.runFast();
  const [mf, ma] = home ? [snap.score.home, snap.score.away] : [snap.score.away, snap.score.home];
  return [mf, ma];
}

function runLineups(set, kind, games, tag) {
  const rng = seededStream(hashSeed(`b174-v1v4-opp-${kind}`));
  const rows = [];
  set.forEach((l, i) => {
    const opp = pick(rng, teamYears)[1]; // drawn before the null check so combo and swap see the same opponent
    if (!l) { rows.push(null); return; }
    const oppSorted = ovrDesc(opp);
    const g = [];
    for (let k = 0; k < games; k++) g.push(play(l.five, l.bench, oppSorted, `${tag}|${kind}|${i}|${k}`, k % 2 === 0));
    rows.push({ chem: teamChemistry(l.five), g });
  });
  return rows;
}

function runSeason(year, seed) {
  const cardsOf = new Map();
  const cardsFor = (id) => (cardsOf.has(id) ? cardsOf.get(id) : cardsOf.set(id, rosterCards(ROWS, id, year)).get(id));
  const { games } = leagueSchedule(seed, year);
  const wins = {}; let pts = 0, ast = 0, fgm = 0, fga = 0, tov = 0, tg = 0;
  for (const g of games) {
    const r = simLeagueGame({ cards: cardsFor, game: g, seed, year });
    const snap = r.sim.snapshot();
    for (const [side, score, opp] of [[snap.home, r.home, r.away], [snap.away, r.away, r.home]]) {
      for (const p of side.roster) { const s = p.stats || {}; pts += s.pts || 0; ast += s.ast || 0; fgm += s.fgm || 0; fga += s.fga || 0; tov += s.tov || 0; }
      tg += 1; if (score > opp) wins[side.name] = (wins[side.name] || 0) + 1;
    }
  }
  const startChem = leagueLayout(year).teamIds.map((id) => { const c = cardsFor(id); const ids = new Set(bestFive(c)); return teamChemistry(c.filter((x) => ids.has(x.id))); });
  return { year, seed, ppg: pts / tg, apg: ast / tg, fgpct: fga ? fgm / fga : 0, tov: tov / tg, winsSd: sd(Object.values(wins)), startChem: avg(startChem) };
}

function arm(name, n, games, seasons) {
  const { sets, swaps } = buildSets(n);
  const out = { name, n, games, kinds: {}, swap: null, seasons: [] };
  const only = process.env.B174_ONLY ? process.env.B174_ONLY.split(",") : null; // e.g. B174_ONLY=combo: top up one kind with a big n
  for (const [kind, set] of Object.entries(sets)) if (!only || only.includes(kind)) out.kinds[kind] = runLineups(set, kind, games, "kind");
  out.swap = !only || only.includes("combo") ? runLineups(swaps, "combo", games, "kind") : []; // same opponent + game seeds as the combo it twins
  for (const year of [1996, 2022]) for (let s = 0; s < seasons; s++) out.seasons.push(runSeason(year, `b174-v1v4-${s}`));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify(out));
  console.log(`arm ${name}: ${Object.entries(out.kinds).map(([k, v]) => `${k}=${v.length}`).join(" ")} swap=${out.swap.length} seasons=${out.seasons.length}`);
}

function aggregate(dir, baseName, armNames) {
  const read = (n) => JSON.parse(readFileSync(join(dir, `${n}.json`), "utf8"));
  const base = read(baseName);
  const margin = (row) => avg(row.g.map(([f, a]) => f - a));
  for (const name of armNames) {
    const a = read(name);
    console.log(`\n=== ${name} vs ${baseName} (paired: same lineup, opponent, game seeds)`);
    console.log("kind        n   lineups' start chem (base -> arm)   d margin  (SE)    d points for  d points against  d win%   margin vs real (SE)");
    const dRow = {};
    for (const kind of Object.keys(base.kinds)) {
      const pairs = base.kinds[kind].map((r, i) => [r, a.kinds[kind][i]]);
      const dm = pairs.map(([r, s]) => margin(s) - margin(r));
      const dpf = pairs.map(([r, s]) => avg(s.g.map((x) => x[0])) - avg(r.g.map((x) => x[0])));
      const dpa = pairs.map(([r, s]) => avg(s.g.map((x) => x[1])) - avg(r.g.map((x) => x[1])));
      const win = (row) => avg(row.g.map(([f, o]) => (f > o ? 1 : 0)));
      const dw = pairs.map(([r, s]) => win(s) - win(r));
      dRow[kind] = { dm, se: se(dm) };
      const relSe = kind === "real" || !dRow.real ? 0 : Math.hypot(se(dm), dRow.real.se);
      const rel = kind === "real" || !dRow.real ? 0 : avg(dm) - avg(dRow.real.dm);
      console.log(`${kind.padEnd(10)} ${String(pairs.length).padStart(4)}   ${f1(avg(base.kinds[kind].map((r) => r.chem)))} -> ${f1(avg(a.kinds[kind].map((r) => r.chem)))}   ${sgn(avg(dm))} (${f2(se(dm))})   ${sgn(avg(dpf))}   ${sgn(avg(dpa))}   ${sgn(avg(dw) * 100)}%   ${kind === "real" || !dRow.real ? "-" : `${sgn(rel)} (${f2(relSe)})`}`);
    }
    // duo swap: effect of the pair itself in this arm vs baseline
    const idx = base.swap.map((s, i) => (s && base.kinds.combo[i] ? i : -1)).filter((i) => i >= 0);
    const pairEffect = (arm_) => idx.map((i) => margin(arm_.kinds.combo[i]) - margin(arm_.swap[i]));
    const be = pairEffect(base), ae = pairEffect(a);
    const dpe = ae.map((v, i) => v - be[i]);
    console.log(`duo pair effect (combo minus swap, ${idx.length} lineups): baseline ${sgn(avg(be))} (${f2(se(be))}) -> ${name} ${sgn(avg(ae))} (${f2(se(ae))}); change ${sgn(avg(dpe))} (${f2(se(dpe))})`);
    const m = (arm_, k) => avg(arm_.seasons.map((s) => s[k]));
    if (a.seasons.length) console.log(`league seasons (${a.seasons.length}): PPG ${f2(m(base, "ppg"))} -> ${f2(m(a, "ppg"))}  APG ${f2(m(base, "apg"))} -> ${f2(m(a, "apg"))}  FG% ${f2(m(base, "fgpct") * 100)} -> ${f2(m(a, "fgpct") * 100)}  TOV ${f2(m(base, "tov"))} -> ${f2(m(a, "tov"))}  wins sd ${f2(m(base, "winsSd"))} -> ${f2(m(a, "winsSd"))}  start-five chem ${f1(m(base, "startChem"))} -> ${f1(m(a, "startChem"))}`);
  }
}

const [mode, ...args] = process.argv.slice(2);
if (mode === "arm") arm(args[0], Number(args[1] || 300), Number(args[2] || 6), Number(args[3] || 2));
else if (mode === "aggregate") aggregate(args[0], args[1], args.slice(2));
else console.log("usage: arm <name> [lineups] [games] [seasonSeeds] | aggregate <dir> <baseline> <arm...>");
