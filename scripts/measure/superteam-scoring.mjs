/**
 * Super-team scoring audit. READ ONLY: nothing here changes the engine.
 *
 * Question: the My Team league builds every CPU club out of its franchise's all-era top player-seasons (season.js buildCpuTeam), and a Finals
 * showed 181/175/167-point games. Is that a stack of stars the engine lets pile up, or just an extreme night?
 * It plays the SAME path the season uses (liveTeam -> new GameSim(...).runFast()) over five groups and reports, per group, what the game is made of:
 * pace (possessions), points per 100 possessions, shot volume and quality, free throws, offensive rebounds, turnovers -- so "too many
 * possessions" and "too efficient a possession" can be told apart. It also checks the books: player points must add up to the score and each team's
 * minutes to ~240 (+-8: the engine rounds per possession; a double-count would show here).
 *
 * Usage: node scripts/measure/superteam-scoring.mjs [gamesPerGroup=16] [leagueSeed=1] [pace=current|A|B]
 *   pace A/B only PRESET the engine's lazy per-side pace factor for the experiment (the engine file is not touched):
 *   A = roster shots per 240 roster-minutes, refitted so real teams keep their factor; B = 1.0 for every roster.
 */
import { readFileSync } from "node:fs";
import { PLAYERS, seasonToCard } from "../../js/data/players.js";
import { realTeam } from "../../tests/helpers/realGame.js";
import { GameSim, realPaceFactor } from "../../js/engine/sim.js";
import { createSeason, liveTeam } from "../../js/engine/season.js";
import { autoFillTeam } from "../../js/engine/draft.js";
import { overall } from "../../js/data/players.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";

// In Node the library is not built for us (the browser backfills it): build the full all-era library, as the browser has after boot.
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
if (!PLAYERS.length) PLAYERS.push(...ROWS.map(seasonToCard));
const N = Number(process.argv[2]) || 16;
const LEAGUE_SEED = Number(process.argv[3]) || 1;
const PACE = process.argv[4] || "current";
const K = ["pts", "fga", "fgm", "tpa", "tpm", "fta", "ftm", "reb", "oreb", "ast", "tov", "stl", "blk", "min"];
const f = (n, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : "-");

/** One fixed-seed game; returns each side's totals + the book checks. */
const usable = (players) => (players || []).filter((p) => p?.raw?.gp > 0 && p.raw.fga >= 0 && p.raw.mpg > 0);
const shotsPer240 = (players) => { const rows = usable(players); return (rows.reduce((s, p) => s + p.raw.fga * p.raw.gp, 0) / rows.reduce((s, p) => s + p.raw.mpg * p.raw.gp, 0)) * 240; };
let DIV_A = 87; // refitted below from the real teams, before any game is played
const candidate = (players) => (PACE === "B" ? 1 : usable(players).length < 5 ? 1 : Math.min(1.25, Math.max(0.85, shotsPer240(players) / DIV_A)));
function play(home, away, tag) {
  const sim = new GameSim({ home: structuredClone(home), away: structuredClone(away), youSide: "home", injuries: false, speed: 3, lang: "en", rng: seededStream(hashSeed(tag)), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  if (PACE !== "current") for (const side of [sim.home, sim.away]) side._realPace = candidate(side.roster);
  const snap = sim.runFast();
  const sides = [sim.home, sim.away].map((side) => {
    const ps = [...side.onCourt, ...side.bench];
    const t = Object.fromEntries(K.map((k) => [k, ps.reduce((s, p) => s + (p.stats[k] || 0), 0)]));
    t.poss = t.fga + 0.44 * t.fta - t.oreb + t.tov;
    return t;
  });
  const books = [snap.score.home === sides[0].pts, snap.score.away === sides[1].pts, Math.abs(sides[0].min - 240) < 8, Math.abs(sides[1].min - 240) < 8];
  return { score: [snap.score.home, snap.score.away], sides, tacticPace: [sim.home.tactic?.pace ?? 1, sim.away.tactic?.pace ?? 1], realPace: [sim.home._realPace ?? realPaceFactor(sim.home.roster), sim.away._realPace ?? realPaceFactor(sim.away.roster)], booksOk: books.every(Boolean), booksWhy: books };
}

const groups = [];
const addGroup = (name, games) => groups.push({ name, games });

// 1 + 2: real historical teams (the calibration eras): middle-of-the-league clubs, and the real finalists
const MID = [["DEN", "MIL", 1996], ["DEN", "LAC", 2001], ["NYK", "MIN", 2008], ["PHI", "MIL", 2014], ["HOU", "ORL", 2022], ["ATL", "IND", 1986]];
const FIN = [["CHI", "SEA", 1996], ["LAL", "PHI", 2001], ["BOS", "LAL", 2008], ["SAS", "MIA", 2014], ["GSW", "BOS", 2022], ["BOS", "LAL", 1986]];
{
  const real = [...MID, ...FIN].flatMap(([a, b, y]) => [realTeam(a, y), realTeam(b, y)]).filter((t) => t.players.length >= 8);
  const meanShots = real.reduce((s, t) => s + shotsPer240(t.players), 0) / real.length;
  const meanFactor = real.reduce((s, t) => s + realPaceFactor(t.players), 0) / real.length;
  DIV_A = meanShots / meanFactor; // so a real team keeps (on average) the factor it has today
}
const hist = (pairs, label) => {
  const out = [];
  for (const [a, b, y] of pairs) {
    const A = realTeam(a, y), B = realTeam(b, y);
    if (A.players.length < 8 || B.players.length < 8) continue;
    for (let i = 0; i < Math.ceil(N / pairs.length); i += 1) out.push({ ...play(i % 2 ? A : B, i % 2 ? B : A, `${label}|${a}${b}${y}|${i}`), meta: `${a}/${b} ${y}` });
  }
  return out;
};
addGroup("1 real mid-table clubs", hist(MID, "mid"));
addGroup("2 real finalists/champions", hist(FIN, "fin"));

// 3-5: the My Team league, built exactly as createSeason builds it (Math.random pinned so the league is reproducible)
const realRandom = Math.random;
Math.random = seededStream(hashSeed(`league|${LEAGUE_SEED}`));
const user = autoFillTeam("User", 12, {});
const st = createSeason({ userTeamId: "LAS", userTeamName: "User", userTeam: { players: user.players, coach: user.coach }, mode: "modern", year: 2024, seed: LEAGUE_SEED });
Math.random = realRandom;
const strength = (t) => t.players.map((p) => overall(p)).sort((a, b) => b - a).slice(0, 8).reduce((s, v) => s + v, 0) / 8;
const ids = Object.keys(st.teams).filter((id) => id !== st.userTeamId).sort((a, b) => strength(st.teams[b]) - strength(st.teams[a]));
const top = ids.slice(0, 3), bottom = ids.slice(-3);
const meet = (A, B, label, n) => Array.from({ length: n }, (_, i) => {
  const a = A[i % A.length], b = B[(i >> 1) % B.length];
  const [h, w] = i % 2 ? [a, b] : [b, a];
  return { ...play(liveTeam(st, h), liveTeam(st, w), `${label}|${h}${w}|${i}`), meta: `${h}(${f(strength(st.teams[h]), 0)}) v ${w}(${f(strength(st.teams[w]), 0)})` };
});
const rnd = seededStream(hashSeed("pairs"));
const randomPairs = Array.from({ length: N }, (_, i) => { const a = ids[Math.floor(rnd() * ids.length)]; let b = ids[Math.floor(rnd() * ids.length)]; if (b === a) b = ids[(ids.indexOf(a) + 1) % ids.length]; return { ...play(liveTeam(st, a), liveTeam(st, b), `rnd|${a}${b}|${i}`), meta: `${a} v ${b}` }; });
addGroup("3 league: random pairs (baseline)", randomPairs);
addGroup("4 league: top 3 v bottom 3", meet(top, bottom, "tb", N));
addGroup("5 league: top 3 v top 3", meet(top, top.slice().reverse(), "tt", N).filter((g) => g.meta));

console.log(`pace mode: ${PACE}${PACE === "A" ? ` (divisor refitted to ${f(DIV_A, 1)})` : ""}`);
console.log(`league strength (mean of each club's best 8 OVR): top ${top.map((id) => `${id} ${f(strength(st.teams[id]))}`).join(", ")} | bottom ${bottom.map((id) => `${id} ${f(strength(st.teams[id]))}`).join(", ")} | median ${f(strength(st.teams[ids[Math.floor(ids.length / 2)]]))}\n`);
const row = (g) => {
  const sides = g.games.flatMap((x) => x.sides), pts = g.games.flatMap((x) => x.score).sort((a, b) => a - b);
  const avg = (k) => sides.reduce((s, t) => s + t[k], 0) / sides.length;
  const poss = avg("poss"), fga = avg("fga"), fta = avg("fta"), tpa = avg("tpa");
  return `${g.name.padEnd(36)} n=${String(g.games.length).padStart(2)} | pts ${f(avg("pts"))} (min ${pts[0]} max ${pts[pts.length - 1]}, >=150: ${pts.filter((p) => p >= 150).length}) | poss ${f(poss)} ortg ${f((avg("pts") / poss) * 100)} | fga ${f(fga)} fg% ${f((avg("fgm") / fga) * 100)} 3pa ${f(tpa)} 3p% ${f((avg("tpm") / tpa) * 100)} | fta ${f(fta)} oreb ${f(avg("oreb"))} tov ${f(avg("tov"))} ast ${f(avg("ast"))} | tactic pace ${f(g.games.flatMap((x) => x.tacticPace).reduce((a, b) => a + b, 0) / (2 * g.games.length), 2)} x roster pace ${f(g.games.flatMap((x) => x.realPace).reduce((a, b) => a + b, 0) / (2 * g.games.length), 2)} | books ${g.games.filter((x) => x.booksOk).length}/${g.games.length}`;
};
for (const g of groups) console.log(row(g));
const all = groups.flatMap((g) => g.games.map((x) => ({ ...x, group: g.name })));
console.log("\nhighest-scoring teams:");
for (const x of all.flatMap((g) => g.score.map((s, i) => ({ s, i, g }))).sort((a, b) => b.s - a.s).slice(0, 6)) {
  const t = x.g.sides[x.i], o = x.g.sides[1 - x.i];
  console.log(`  ${x.s} (${x.g.group.slice(0, 22)}; ${x.g.meta}) poss ${f(t.poss, 0)} fga ${t.fga} fg ${t.fgm} 3p ${t.tpm}/${t.tpa} ft ${t.ftm}/${t.fta} oreb ${t.oreb} tov ${t.tov} | opp scored ${x.g.score[1 - x.i]} on poss ${f(o.poss, 0)}`);
}
const bad = all.filter((x) => !x.booksOk);
console.log(`\nbooks: ${all.length - bad.length}/${all.length} games balance (player pts = score, minutes = 240 +-8)${bad.length ? ` | first off: ${bad[0].group} ${bad[0].meta} ${JSON.stringify(bad[0].booksWhy)}` : ""}`);

// Diagnosis: realPaceFactor sums every rostered player's real shots-per-game x games and divides by the team's games. For one real team that IS the team's
// shots, and its players' minutes add to ~240. For a roster of stars from different eras the same sum counts far more than 240 minutes of shooting.
const diag = (label, teams) => {
  const rows = teams.map((t) => {
    const ps = t.players.filter((p) => p?.raw?.gp > 0 && p.raw.mpg > 0), games = Math.max(...ps.map((p) => p.raw.gp));
    return { factor: realPaceFactor(t.players), fga: ps.reduce((s, p) => s + p.raw.fga * p.raw.gp, 0) / games, min: ps.reduce((s, p) => s + p.raw.mpg * p.raw.gp, 0) / games };
  });
  const avg = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
  console.log(`  ${label.padEnd(34)} teams ${String(rows.length).padStart(2)} | pace factor ${f(avg("factor"), 2)} (min ${f(Math.min(...rows.map((r) => r.factor)), 2)} max ${f(Math.max(...rows.map((r) => r.factor)), 2)}, at the 1.25 cap: ${rows.filter((r) => r.factor >= 1.2499).length}) | roster shots/g ${f(avg("fga"), 0)} | roster minutes/g ${f(avg("min"), 0)}`);
};
console.log("\npace factor inputs (a real team's roster minutes should add to ~240):");
diag("real mid-table clubs", MID.flatMap(([a, b, y]) => [realTeam(a, y), realTeam(b, y)]).filter((t) => t.players.length >= 8));
diag("real finalists/champions", FIN.flatMap(([a, b, y]) => [realTeam(a, y), realTeam(b, y)]).filter((t) => t.players.length >= 8));
diag("My Team league CPU clubs", ids.map((id) => st.teams[id]));
diag("league: the user's own roster", [st.teams[st.userTeamId]]);
