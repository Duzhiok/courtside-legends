// B174 paired-season GameSim measurement for chemistry candidates V1 and V4
// (chemistry-design.md §11's stated next step; read-only measurement, no
// production code or parameter changed).
//
// Candidates (§11, offline slope estimates at 0.06 pts per chem point):
//   V1  drop the DUO_COMBOS chemistry term (skills.js already pays the same
//       combo directly). Offline: real 0.00 pts, mixed 0.00, combo -0.31.
//   V4  soft lever above 75: effective = raw if raw <= 75, else
//       75 + 0.5 * (raw - 75), no hard 95 cap, no rounding (exactly the §11
//       definition). Offline: real -0.40, mixed -0.24, combo -0.38 pts;
//       real lineups at the cap 67% -> 1%.
//   V0  today: clamp(round(raw), 15, 95).
//
// INJECTION POINT (no production seam exists): GameSim recomputes side.chem
// from teamChemistry(onCourt, ballOpts) inside refreshMeters() at the start
// of every step(), and again in substitute() and the coach-action methods.
// There is no constructor option or parameter for chemistry. So this script
// wraps those prototype methods IN THIS PROCESS ONLY: after the original
// method runs, it recomputes each in-scope side's chem from a term-by-term
// restatement of teamChemistry (chemTerms below, same construction as
// b174-six-lineups.mjs, plus the primaryId the game actually passes) under
// the variant rule, and writes it to side.chem — the field every chem read
// in sim.js consumes (steal, turnover, assist, shot quality, make
// multiplier, personalityOnPlay). Production files are never edited; the
// wrap dies with the process.
//
// Fidelity limits, stated plainly:
//   * `check` mode proves the V0 wrap is a no-op: 60 league games wrapped
//     in V0 score identically to unwrapped, and chemTerms == teamChemistry
//     on every focal starter lineup. If either fails the script aborts.
//   * talk() (+3 chem, clamped to 100) is NOT wrapped: it is only called
//     from the UI / coaching challenge, never in CPU league or focal games
//     here (grep-verified), so it cannot leak production chem into a run.
//     If a future harness calls talk(), the +3 would survive unwrapped and
//     this note must be revisited.
//   * The initial wrapTeam chem (before the first step) is production V0,
//     but step() calls refreshMeters() before resolving any possession, so
//     no possession is ever resolved on the unwrapped value.
//   * V4 is applied unrounded with no floor, per §11's definition; a
//     production implementation might round or floor at 15 — that choice is
//     part of what the owner still has to decide, and at raw values seen in
//     games (almost all > 60) it cannot move the numbers materially.
//
// DESIGN (paired seeds everywhere; same seed string across V0/V1/V4):
//   league  2022 (the §9 most-saturated season), 30 teams, 1230 games per
//           season, coaches on, seeds `b174-balance-0..5` (the §9 seeds, so
//           V0 is directly comparable to the §9 baseline). Variant applied
//           to BOTH sides — the symmetric level shift a real change would
//           cause. Paired unit: team-game (seed x ordinal x side).
//   focal   one focal team (home) vs a fixed real 2022 opponent (the team
//           with the median best-five overall sum; same coach both sides),
//           variant applied to the FOCAL side only, isolating "what does
//           this lineup kind gain/lose" — the estimand behind the §11
//           offline numbers (chem reads in sim.js are all offensive-side,
//           so the opponent's chem does not enter focal scoring directly).
//           Kinds as in §11: real (2022 teams' real rosters, best-five
//           starters, opponent excluded: 29 lineups x 46 seeds), mixed
//           (random 12 from the top-40% pool, first five start: 90 x 15),
//           combo (same, starters contain an active DUO combo: 90 x 15).
//           ~1350 paired games per kind per variant.
//   Paired differences are chaotic (a chem change flips early events and
//   trajectories decorrelate; per team-game diff sd is ~13-15 pts), so SEs
//   are reported from the paired diffs themselves, sd/sqrt(n).
//
// Usage (each mode is one process so arms can run in parallel):
//   node scripts/measure/b174-paired-v1v4.mjs check
//   node scripts/measure/b174-paired-v1v4.mjs league <V0|V1|V4> <seedIdx 0..5> [outDir]
//   node scripts/measure/b174-paired-v1v4.mjs focal <real|mixed|combo> <V0|V1|V4> [outDir]
//   node scripts/measure/b174-paired-v1v4.mjs aggregate [outDir]
// Results land as JSON in outDir (default $B174_PAIRED_OUT or
// /tmp/b174-paired-v1v4). Deterministic: same args, same JSON; run the
// whole batch twice into two dirs and diff the aggregates to confirm.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { overall, seasonToCard } from "../../js/data/players.js";
import { teamChemistry } from "../../js/engine/chemistry.js";
import { positionFitScore } from "../../js/data/franchises.js";
import { familyChemistryBonus } from "../../js/data/family.js";
import { ballSharingFit } from "../../js/data/intangibles.js";
import { activeDuoIds } from "../../js/data/skills.js";
import { GameSim } from "../../js/engine/sim.js";
import { leagueSchedule, simLeagueGame } from "../../js/reborn/league.js";
import { leagueLayout } from "../../js/reborn/franchises.js";
import { autoCoach, bestFive, rosterCards } from "../../js/reborn/rosters.js";
import { coachResolver } from "../../js/reborn/agency.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const YEAR = 2022;
const LEAGUE_SEEDS = 6;
const FOCAL = { real: { seeds: 46 }, mixed: { lineups: 90, seeds: 15 }, combo: { lineups: 90, seeds: 15 } };
const OFFLINE = { // §11 points estimates (0.06 slope), for the comparison table
  V1: { real: 0.0, mixed: 0.0, combo: -0.31 },
  V4: { real: -0.4, mixed: -0.24, combo: -0.38 },
};
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const sd = (xs) => { const m = avg(xs); return Math.sqrt(avg(xs.map((x) => (x - m) ** 2))); };
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const f3 = (v) => (Math.round(v * 1000) / 1000).toFixed(3);
const signed = (v, d = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(d)}`;

// ---- teamChemistry restated term by term (keep in step with chemistry.js) --
const effPos = (p) => p.playPos || p.pos;
const countBy = (xs, f) => xs.reduce((o, x) => ((o[f(x)] = (o[f(x)] || 0) + 1), o), {});
function chemTerms(players, primaryId = null) {
  const t = { base: 45, team: 0, ego: 0, creators: 0, ball: 0, sameTeam: 0, sameEra: 0, fiery: 0, magnet: 0, lead: 0, pos: 0, pgOrg: 0, pgMagnet: 0, guards: 0, duo: 0, family: 0 };
  if (!players.length) return t;
  const egos = players.map((p) => p.personality?.ego ?? 50);
  const teams = players.map((p) => p.personality?.team ?? 50);
  const avgTeam = avg(teams);
  t.team = avgTeam * 0.35;
  t.ego = -sd(egos) * 0.45;
  const creators = players.filter((p) => ["iso_scorer", "iso_creator", "mamba", "creator", "engine", "goat"].includes(p.archetype)).length;
  if (creators >= 3) t.creators -= 12;
  if (creators >= 4) t.creators -= 10;
  t.ball = ballSharingFit(players, { primaryId }).chemDelta;
  if (Math.max(...Object.values(countBy(players, (p) => p.franchiseId || p.team))) >= 3) t.sameTeam = 8;
  if (Math.max(...Object.values(countBy(players.map((p) => Math.floor((p.season || 2000) / 10)), (x) => x))) >= 3) t.sameEra = 5;
  if (avg(players.map((p) => p.personality?.fiery ?? 50)) > 70 && avgTeam < 60) t.fiery = -8;
  t.magnet = (avg(players.map((p) => p.intangibles?.chemistryMagnet ?? 50)) - 50) * 0.22;
  t.lead = (avg(players.map((p) => p.intangibles?.leadership ?? 50)) - 50) * 0.1;
  t.pos = (avg(players.map((p) => positionFitScore(p.pos, p.playPos || p.pos, p))) - 80) * 0.15;
  const point = players.find((p) => effPos(p) === "PG") || players.find((p) => effPos(p) === "SG");
  const pointOrg = point ? Math.max(point.pass || 0, (point.raw?.apg || 0) * 8) : 0;
  if (point && pointOrg >= 72) {
    t.pgOrg = 3 + Math.min(5, Math.round((pointOrg - 72) * 0.2));
    t.pgMagnet = ((point.intangibles?.chemistryMagnet ?? 50) - 50) * 0.08;
  }
  const guards = players.filter((p) => ["PG", "SG"].includes(effPos(p)));
  if (guards.length >= 2) {
    const passAvg = avg(guards.map((p) => p.pass || 50));
    t.guards = passAvg >= 70 ? 4 : passAvg < 55 ? -3 : 0;
  }
  const duos = activeDuoIds(players);
  if (duos.length) t.duo = Math.min(14, 5 + duos.length * 3);
  t.family = familyChemistryBonus(players);
  return t;
}
const rawOf = (t) => Object.values(t).reduce((s, v) => s + v, 0);
const clampChem = (x) => Math.max(15, Math.min(95, Math.round(x)));
const VARIANTS = {
  V0: (t) => clampChem(rawOf(t)),
  V1: (t) => clampChem(rawOf(t) - t.duo),
  V4: (t) => { const r = rawOf(t); return r <= 75 ? r : 75 + 0.5 * (r - 75); },
};

// ---- in-process injection: wrap every GameSim method that writes chem -----
let active = null; // { variant, sides: "both" | "home" }
let chemStats = null; // { n, variantSum, v0Sum } over transformed sides
const WRAPPED = ["refreshMeters", "substitute", "setOffenseFocus", "setPlayerOrders", "applyLineupPack", "setPlayPos", "setTactic"];
for (const m of WRAPPED) {
  const orig = GameSim.prototype[m];
  if (typeof orig !== "function") { console.error(`FIDELITY FAIL: GameSim.${m} missing`); process.exit(1); }
  GameSim.prototype[m] = function (...args) {
    const r = orig.apply(this, args);
    if (active) {
      for (const side of [this.home, this.away]) {
        if (active.sides === "home" && side !== this.home) continue;
        if (!side?.onCourt?.length) continue;
        const terms = chemTerms(side.onCourt, this.ballOpts(side).primaryId);
        side.chem = VARIANTS[active.variant](terms);
        if (chemStats) {
          chemStats.n += 1;
          chemStats.variantSum += side.chem;
          chemStats.v0Sum += VARIANTS.V0(terms);
        }
      }
    }
    return r;
  };
}
const freshChemStats = () => ({ n: 0, variantSum: 0, v0Sum: 0 });
const chemSummary = (s) => ({
  samples: s.n,
  variantMean: s.n ? s.variantSum / s.n : 0,
  v0Mean: s.n ? s.v0Sum / s.n : 0,
});

// ---- focal lineup construction (deterministic; §11 constructions) ----------
function opponentTeam() {
  const scored = leagueLayout(YEAR).teamIds.map((id) => {
    const cards = rosterCards(ROWS, id, YEAR);
    const ids = new Set(bestFive(cards));
    return { id, cards, sum: cards.filter((c) => ids.has(c.id)).reduce((s, c) => s + overall(c), 0) };
  }).sort((a, b) => a.sum - b.sum);
  return scored[Math.floor(scored.length / 2)];
}
function focalLineups(kind) {
  if (kind === "real") {
    const opp = opponentTeam();
    return leagueLayout(YEAR).teamIds.filter((id) => id !== opp.id).map((id) => {
      const cards = rosterCards(ROWS, id, YEAR);
      return { name: id, players: cards, starterIds: bestFive(cards) };
    });
  }
  const cards = ROWS.map((r) => ({ card: seasonToCard(r), row: r }));
  const pool = [...cards].sort((a, b) => overall(b.card) - overall(a.card)).slice(0, Math.floor(cards.length * 0.4));
  const rng = seededStream(hashSeed("b174-paired-focal"));
  const drawN = (n, seen = new Set()) => {
    const out = [];
    while (out.length < n) {
      const c = pool[Math.floor(rng() * pool.length)];
      if (!seen.has(c.row.bref)) { seen.add(c.row.bref); out.push(c); }
    }
    return out;
  };
  const out = [];
  let guard = 0;
  while (out.length < FOCAL[kind].lineups && guard++ < 2000000) {
    // Combo starters are rare in a random five (§11 found 158 in up to
    // 200k draws), so draw the five first and only then the bench seven.
    const five = drawN(5);
    if (kind === "combo" && !activeDuoIds(five.map((c) => c.card)).length) continue;
    const seen = new Set(five.map((c) => c.row.bref));
    const twelve = [...five, ...drawN(7, seen)].map((c) => c.card);
    out.push({ name: `${kind}-${out.length}`, players: twelve, starterIds: twelve.slice(0, 5).map((p) => p.id) });
  }
  if (out.length < FOCAL[kind].lineups) { console.error(`could not draw ${FOCAL[kind].lineups} ${kind} lineups`); process.exit(1); }
  return out;
}
const starterChemMeta = (lineups) => {
  const meta = {};
  for (const v of Object.keys(VARIANTS)) {
    const xs = lineups.map((l) => {
      const ids = new Set(l.starterIds);
      return VARIANTS[v](chemTerms(l.players.filter((p) => ids.has(p.id))));
    });
    meta[v] = { mean: avg(xs), sd: sd(xs), atCap95: xs.filter((x) => x >= 95).length, n: xs.length };
  }
  meta.duoShare = avg(lineups.map((l) => {
    const ids = new Set(l.starterIds);
    return activeDuoIds(l.players.filter((p) => ids.has(p.id))).length ? 1 : 0;
  }));
  return meta;
};

// ---- modes ------------------------------------------------------------------
const outDirOf = (arg) => arg || process.env.B174_PAIRED_OUT || "/tmp/b174-paired-v1v4";
function writeJson(dir, name, obj) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), JSON.stringify(obj));
}

function runCheck() {
  // 1) chemTerms == production teamChemistry on every focal starter five.
  let checked = 0;
  for (const kind of ["real", "mixed", "combo"]) {
    for (const l of focalLineups(kind)) {
      const ids = new Set(l.starterIds);
      const five = l.players.filter((p) => ids.has(p.id));
      const want = teamChemistry(five);
      const got = VARIANTS.V0(chemTerms(five));
      if (want !== got) { console.error(`FIDELITY FAIL: ${kind} ${l.name} production ${want} vs restated ${got}`); process.exit(1); }
      checked += 1;
    }
  }
  console.log(`check 1: chemTerms == teamChemistry on ${checked} focal starter lineups`);
  // 2) V0 wrap is a no-op in real games.
  const { games } = leagueSchedule("b174-paired-check", YEAR);
  const run60 = () => {
    const cardsOf = new Map();
    const cards = (id) => (cardsOf.has(id) ? cardsOf.get(id) : cardsOf.set(id, rosterCards(ROWS, id, YEAR)).get(id));
    return games.slice(0, 60).map((g) => {
      const r = simLeagueGame({ cards, game: g, seed: "b174-paired-check", year: YEAR });
      return [r.home, r.away];
    });
  };
  active = null;
  const unwrapped = run60();
  active = { variant: "V0", sides: "both" };
  chemStats = freshChemStats();
  const wrapped = run60();
  active = null;
  const identical = JSON.stringify(unwrapped) === JSON.stringify(wrapped);
  console.log(`check 2: V0-wrapped vs unwrapped, 60 league games identical scores: ${identical} (chem samples ${chemStats.n}, mean chem ${f2(chemSummary(chemStats).variantMean)})`);
  if (!identical) { console.error("FIDELITY FAIL: V0 wrap changed game outcomes"); process.exit(1); }
  console.log("check: PASS");
}

function runLeague(variant, seedIdx, dir) {
  if (!VARIANTS[variant] || !(seedIdx >= 0 && seedIdx < LEAGUE_SEEDS)) {
    console.error(`usage: league <V0|V1|V4> <seedIdx 0..${LEAGUE_SEEDS - 1}>`); process.exit(1);
  }
  const seed = `b174-balance-${seedIdx}`; // the §9 seeds
  const { games } = leagueSchedule(seed, YEAR);
  const cardsOf = new Map();
  const cards = (id) => (cardsOf.has(id) ? cardsOf.get(id) : cardsOf.set(id, rosterCards(ROWS, id, YEAR)).get(id));
  active = { variant, sides: "both" };
  chemStats = freshChemStats();
  const rows = [];
  const wins = {};
  let checksum = 0;
  for (const g of games) {
    const r = simLeagueGame({ cards, game: g, seed, year: YEAR });
    const snap = r.sim.snapshot();
    const box = (side) => side.roster.reduce((a, p) => {
      const s = p.stats || {};
      a.ast += s.ast || 0; a.fgm += s.fgm || 0; a.fga += s.fga || 0; a.tov += s.tov || 0;
      return a;
    }, { ast: 0, fgm: 0, fga: 0, tov: 0 });
    const hb = box(snap.home); const ab = box(snap.away);
    rows.push([r.home, r.away, hb.ast, ab.ast, hb.fgm, hb.fga, ab.fgm, ab.fga, hb.tov, ab.tov]);
    if (r.home > r.away) wins[g.homeId] = (wins[g.homeId] || 0) + 1;
    else if (r.away > r.home) wins[g.awayId] = (wins[g.awayId] || 0) + 1;
    checksum = (checksum + r.home * 7 + r.away * 11 + hb.ast * 13 + ab.ast * 17) % 1000000007;
  }
  active = null;
  const out = { mode: "league", variant, seedIdx, seed, year: YEAR, games: games.length, rows, wins, chem: chemSummary(chemStats), checksum };
  writeJson(dir, `league-${variant}-${seedIdx}.json`, out);
  const pts = rows.flatMap((r) => [r[0], r[1]]);
  console.log(`league ${variant} seed ${seedIdx}: ${games.length} games, PPG ${f2(avg(pts))}, chem mean ${f2(out.chem.variantMean)} (V0 counterfactual ${f2(out.chem.v0Mean)}), checksum ${checksum}`);
}

function runFocal(kind, variant, dir) {
  if (!FOCAL[kind] || !VARIANTS[variant]) { console.error("usage: focal <real|mixed|combo> <V0|V1|V4>"); process.exit(1); }
  const opp = opponentTeam();
  const coachFor = coachResolver(true);
  const coach = coachFor ? coachFor(opp.id, YEAR) : null;
  const lineups = focalLineups(kind);
  const seeds = FOCAL[kind].seeds;
  active = { variant, sides: "home" };
  chemStats = freshChemStats();
  const rows = [];
  let checksum = 0;
  lineups.forEach((l, li) => {
    for (let s = 0; s < seeds; s += 1) {
      const seedStr = `b174-focal-${kind}-${li}-${s}`;
      const sim = autoCoach(new GameSim({
        home: { name: l.name, players: structuredClone(l.players), starterIds: [...l.starterIds], ...(coach ? { coach: structuredClone(coach) } : {}) },
        away: { name: opp.id, players: structuredClone(opp.cards), starterIds: bestFive(opp.cards), ...(coach ? { coach: structuredClone(coach) } : {}) },
        youSide: "home",
        injuries: false,
        speed: 3,
        rng: seededStream(hashSeed(seedStr)),
        onEvent: () => {}, onTick: () => {}, onEnd: () => {},
      }));
      const snap = sim.runFast();
      const box = snap.home.roster.reduce((a, p) => {
        const st = p.stats || {};
        a.ast += st.ast || 0; a.fgm += st.fgm || 0; a.fga += st.fga || 0; a.tov += st.tov || 0;
        return a;
      }, { ast: 0, fgm: 0, fga: 0, tov: 0 });
      rows.push([li, s, snap.score.home, snap.score.away, box.ast, box.fgm, box.fga, box.tov]);
      checksum = (checksum + snap.score.home * 7 + snap.score.away * 11 + box.ast * 13) % 1000000007;
    }
  });
  active = null;
  const out = {
    mode: "focal", kind, variant, opponent: opp.id, lineups: lineups.length, seedsPerLineup: seeds,
    starterChem: starterChemMeta(lineups), rows, chem: chemSummary(chemStats), checksum,
  };
  writeJson(dir, `focal-${kind}-${variant}.json`, out);
  console.log(`focal ${kind} ${variant}: ${rows.length} games vs ${opp.id}, focal PPG ${f2(avg(rows.map((r) => r[2])))}, win% ${f3(avg(rows.map((r) => (r[2] > r[3] ? 1 : 0))))}, chem mean ${f2(out.chem.variantMean)} (V0 counterfactual ${f2(out.chem.v0Mean)}), checksum ${checksum}`);
}

// ---- aggregate ---------------------------------------------------------------
const paired = (diffs) => {
  const m = avg(diffs); const se = diffs.length > 1 ? sd(diffs) / Math.sqrt(diffs.length) : 0;
  return { mean: m, sd: sd(diffs), se, n: diffs.length, lo: m - 1.96 * se, hi: m + 1.96 * se };
};
const pairedStr = (p, d = 2) => `${signed(p.mean, d)} (SE ${p.se.toFixed(d)}, 95% CI ${signed(p.lo, d)}..${signed(p.hi, d)}, n=${p.n})`;

function runAggregate(dir) {
  const read = (name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
  console.log(`B174 paired V1/V4 GameSim measurement (aggregate of ${dir})`);
  console.log(`league: ${YEAR}, ${LEAGUE_SEEDS} paired seasons x 1230 games, seeds b174-balance-0..${LEAGUE_SEEDS - 1}, variant both sides`);
  const league = {};
  for (const v of Object.keys(VARIANTS)) {
    league[v] = Array.from({ length: LEAGUE_SEEDS }, (_, i) => read(`league-${v}-${i}.json`));
  }
  const teamGames = (v, pick) => league[v].flatMap((s) => s.rows.flatMap((r) => [pick(r, 0), pick(r, 1)]));
  for (const v of Object.keys(VARIANTS)) {
    const pts = teamGames(v, (r, side) => r[side]);
    const ast = teamGames(v, (r, side) => r[2 + side]);
    const fgm = teamGames(v, (r, side) => r[4 + side * 2]);
    const fga = teamGames(v, (r, side) => r[5 + side * 2]);
    const tov = teamGames(v, (r, side) => r[8 + side]);
    const chem = league[v].reduce((a, s) => ({ n: a.n + s.chem.samples, v: a.v + s.chem.variantMean * s.chem.samples, v0: a.v0 + s.chem.v0Mean * s.chem.samples }), { n: 0, v: 0, v0: 0 });
    console.log(`  ${v}: PPG ${f2(avg(pts))}, APG ${f2(avg(ast))}, FG% ${f3(fgm.reduce((a, x) => a + x, 0) / fga.reduce((a, x) => a + x, 0))}, TOV ${f2(avg(tov))}, in-game chem mean ${f2(chem.v / chem.n)} (same lineups under V0: ${f2(chem.v0 / chem.n)}, delta ${signed(chem.v / chem.n - chem.v0 / chem.n)})`);
  }
  const basePts = teamGames("V0", (r, side) => r[side]);
  const baseAst = teamGames("V0", (r, side) => r[2 + side]);
  const baseTov = teamGames("V0", (r, side) => r[8 + side]);
  for (const v of ["V1", "V4"]) {
    const dPts = teamGames(v, (r, side) => r[side]).map((x, i) => x - basePts[i]);
    const dAst = teamGames(v, (r, side) => r[2 + side]).map((x, i) => x - baseAst[i]);
    const dTov = teamGames(v, (r, side) => r[8 + side]).map((x, i) => x - baseTov[i]);
    const chemDelta = avg(league[v].map((s) => s.chem.variantMean - s.chem.v0Mean));
    const p = paired(dPts);
    console.log(`  ${v}-V0 league paired: PPG ${pairedStr(p)}, APG ${pairedStr(paired(dAst))}, TOV ${pairedStr(paired(dTov))}; chem delta ${signed(chemDelta)} => implied slope ${chemDelta ? f3(p.mean / chemDelta) : "n/a"} pts/chem pt; offline §11 real estimate ${signed(OFFLINE[v].real)} pts`);
    const teamIds = leagueLayout(YEAR).teamIds;
    const meanWins = (vv) => Object.fromEntries(teamIds.map((id) => [id, avg(league[vv].map((s) => s.wins[id] || 0))]));
    const wv = meanWins(v); const w0 = meanWins("V0");
    console.log(`    wins (symmetric, parity only): sd of mean wins across teams ${f2(sd(teamIds.map((id) => wv[id])))} vs V0 ${f2(sd(teamIds.map((id) => w0[id])))}; mean |per-team mean-win delta| ${f2(avg(teamIds.map((id) => Math.abs(wv[id] - w0[id]))))}, max ${f2(Math.max(...teamIds.map((id) => Math.abs(wv[id] - w0[id]))))}`);
  }

  console.log("focal: variant on focal side only, fixed real opponent, paired by lineup x seed");
  for (const kind of Object.keys(FOCAL)) {
    const data = Object.fromEntries(Object.keys(VARIANTS).map((v) => [v, read(`focal-${kind}-${v}.json`)]));
    const meta = data.V0.starterChem;
    console.log(`  ${kind}: ${data.V0.lineups} lineups x ${data.V0.seedsPerLineup} seeds vs ${data.V0.opponent}; starter chem V0 ${f2(meta.V0.mean)} (sd ${f2(meta.V0.sd)}, at 95 cap ${meta.V0.atCap95}/${meta.V0.n}), V1 ${f2(meta.V1.mean)}, V4 ${f2(meta.V4.mean)}; duo share ${f3(meta.duoShare)}`);
    for (const v of Object.keys(VARIANTS)) {
      const rows = data[v].rows;
      console.log(`    ${v}: focal PPG ${f2(avg(rows.map((r) => r[2])))}, opp PPG ${f2(avg(rows.map((r) => r[3])))}, win% ${f3(avg(rows.map((r) => (r[2] > r[3] ? 1 : 0))))}, APG ${f2(avg(rows.map((r) => r[4])))}, in-game focal chem ${f2(data[v].chem.variantMean)} (V0 counterfactual ${f2(data[v].chem.v0Mean)})`);
    }
    for (const v of ["V1", "V4"]) {
      const base = new Map(data.V0.rows.map((r) => [`${r[0]}|${r[1]}`, r]));
      const dPts = []; const dWin = []; const dAst = []; const dTov = [];
      for (const r of data[v].rows) {
        const b = base.get(`${r[0]}|${r[1]}`);
        dPts.push(r[2] - b[2]);
        dWin.push((r[2] > r[3] ? 1 : 0) - (b[2] > b[3] ? 1 : 0));
        dAst.push(r[4] - b[4]);
        dTov.push(r[7] - b[7]);
      }
      const chemDelta = data[v].chem.variantMean - data[v].chem.v0Mean;
      const p = paired(dPts);
      console.log(`    ${v}-V0 ${kind} paired: focal PPG ${pairedStr(p)}, win% ${pairedStr(paired(dWin), 3)}, APG ${pairedStr(paired(dAst))}, TOV ${pairedStr(paired(dTov))}; chem delta ${signed(chemDelta)} => implied slope ${chemDelta ? f3(p.mean / chemDelta) : "n/a"} pts/chem pt; offline §11 estimate ${signed(OFFLINE[v][kind])} pts`);
    }
  }
  let checksum = 0;
  for (const v of Object.keys(VARIANTS)) for (const s of league[v]) checksum = (checksum + s.checksum) % 1000000007;
  for (const kind of Object.keys(FOCAL)) for (const v of Object.keys(VARIANTS)) checksum = (checksum + read(`focal-${kind}-${v}.json`).checksum) % 1000000007;
  console.log(`final checksum ${checksum}`);
}

// ---- CLI ---------------------------------------------------------------------
const [mode, a, b, c] = process.argv.slice(2);
if (mode === "check") runCheck();
else if (mode === "league") runLeague(a, Number(b), outDirOf(c));
else if (mode === "focal") runFocal(a, b, outDirOf(c));
else if (mode === "aggregate") runAggregate(outDirOf(a));
else {
  console.log("usage: node scripts/measure/b174-paired-v1v4.mjs check | league <V0|V1|V4> <seedIdx> [outDir] | focal <real|mixed|combo> <V0|V1|V4> [outDir] | aggregate [outDir]");
  process.exitCode = 1;
}
