// B233 plan 3, step 2: compare the fragment-award rules OFFLINE, on the same real games (`fragment-corpus.mjs` writes the hero games, `fragment-league.mjs` the engine league's nights).
//   R0  the original single bar: Game Score >= the role's expectation + 3, for everyone (what the game paid before B233).
//   R1  production when the §19 corpora were collected: the same test with the bar per Build label (B233 plan 1).
//   R3a plan 3, a baseline from the corpus: a standout is ANY dimension (scoring, playmaking, rebounding, defence) beating what his ROLE averages in the corpus by a margin as rare as
//       for the other dimensions. Kept as the control: it depends on which archetypes happen to be in the corpus.
//   R3d plan 3, the engine league's standard: the same four dimensions per 36 minutes (his minutes floored at 20, so a 9-minute night is not scaled up) against what the engine's own
//       rotation players (15+ minutes, real era teams, the production automatic mode) post per 36 in that dimension. One rarity q for all four ("a night as good as the top q% of the
//       league's nights in that dimension"); the bar does not depend on who is in the corpus, and is not borrowed from the real NBA (the engine runs hot in assists and steals).
//   R3e plan 3, the engine league's standard with ONE bar per dimension, set where the engine puts that dimension: the rule is R3d's (a standout is a night in some dimension, judged by what he did,
//       no label anywhere), but the four bars are calibrated (offline, once) so that the best quarter of the hero-seasons of each specialty earns the same, T per 82, from its own dimension; T is
//       then set so the pooled issue equals R1's. A hero who does not do the thing earns little however he is classed; the label is used only to choose whom to calibrate on, never to pay.
//   R3f R3e plus a fifth dimension, the whole night (Game Score per 36), calibrated on the all-rounders' best quarter: a hero who is good at everything and top at nothing is not shut out.
// R3a and R3d are each tuned (one knob) so the pooled issue equals R1's. Every dimension is built from what the engine recorded (the box line, the chances his passes made); a thing the
// engine does not record (box-outs, deflections, contested shots) is not invented. Turnovers (and, in R3a, fouls) are charged to every dimension, as Game Score charges them.
// A game pays AT MOST ONE standout whatever the number of dimensions that fire: one event is never rewarded twice.
// The yardstick: the hero-season's own spread. The team's signed margin regressed on his events within each hero-season (OLS, minutes controlled) is printed as context only: it measures
// association, not cause (a team that misses more gives its big more offensive rebounds), so no rule is chosen by it.
// Usage: FC_LOAD=/tmp/fcorp FL_LOAD=/tmp/fleague node scripts/measure/fragment-rules.mjs
import { readdirSync, readFileSync } from "node:fs";
import { expectedGameScore } from "../../js/reborn/trust.js";
// Keep the measured §19 baseline reproducible after the final R1 calibration.
const archivedBars = { scorer: 5, allround: 3.5, rebounder: 3.5, defender: 0.5, organizer: 0.5, shooter: 3.5 };

const DIR = process.env.FC_LOAD || "/tmp/fcorp";
const games = readdirSync(DIR).filter((n) => n.endsWith(".json")).flatMap((f) => JSON.parse(readFileSync(`${DIR}/${f}`, "utf8")));
const nights = JSON.parse(readFileSync(`${process.env.FL_LOAD || "/tmp/fleague"}/league.json`, "utf8"));
const ROLES = ["dnp", "garbage", "bench", "rotation", "starter"];   // dnp: a game he played on a vacancy while his standing role was out of the rotation
const DIMS = ["scoring", "playmaking", "rebounding", "defence"];
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : Infinity; };
const pct = (x) => `${(100 * x).toFixed(1)}%`.padStart(6);

// ---- the dimensions, from a recorded line ----
// per game (R3a): raw, with fouls and turnovers charged
const dimsOf = (l) => {
  const charge = l.tov + 0.4 * l.pf;
  return {
    scoring: l.pts + 0.4 * l.fgm - 0.7 * l.fga - 0.4 * (l.fta - l.ftm) - charge,
    playmaking: 0.7 * l.ast + 0.3 * (l.created?.a ?? 0) - charge,   // the assists (Game Score's weight) plus a share of the chances his passes made
    rebounding: 0.7 * l.oreb + 0.3 * (l.reb - l.oreb) - charge,
    defence: l.stl + 0.7 * l.blk - charge,
  };
};
// per 36 (R3d): minutes floored at 20, turnovers charged (fouls are not: the 36-minute scale already prices a player who sits in foul trouble)
const MIN_FLOOR = Number(process.env.FR_FLOOR) || 20;
const rateOf = (l) => {
  const k = 36 / Math.max(l.min, MIN_FLOOR), tov = l.tov * k;
  return {
    scoring: (l.pts + 0.4 * l.fgm - 0.7 * l.fga - 0.4 * (l.fta - l.ftm)) * k - tov,
    playmaking: (0.7 * l.ast + 0.3 * (l.created?.a ?? 0)) * k - tov,
    rebounding: (0.7 * l.oreb + 0.3 * (l.reb - l.oreb)) * k - tov,
    defence: (l.stl + 0.7 * l.blk) * k - tov,
    overall: (l.pts + 0.4 * l.fgm - 0.7 * l.fga - 0.4 * (l.fta - l.ftm) + 0.7 * l.oreb + 0.3 * (l.reb - l.oreb) + l.stl + 0.7 * l.ast + 0.7 * l.blk - 0.4 * l.pf - l.tov) * k,
  };
};
for (const g of games) { g.E = expectedGameScore(g.role); g.dim = dimsOf(g.line); g.rate = rateOf(g.line); }
const roleMean = Object.fromEntries(ROLES.map((r) => [r, Object.fromEntries(DIMS.map((d) => [d, mean(games.filter((g) => g.role === r).map((g) => g.dim[d]))]))]));
for (const g of games) g.excess = Object.fromEntries(DIMS.map((d) => [d, g.dim[d] - roleMean[g.role][d]]));
const leagueRates = nights.map(rateOf);

// ---- the rules ----
const r0 = (g) => g.gs >= g.E + 3;
const r1 = (g) => g.gs >= g.E + (archivedBars[g.build] ?? 3);
const paidTarget = mean(games.map((g) => (r1(g) ? 1 : 0)));
// a bisection on the one rarity knob until the pooled issue equals R1's; `barsAt(q)` builds the bars for rarity q, `firing(g, bars)` the dimensions that clear them
function tune(barsAt, firing) {
  let lo = 0.0005, hi = 0.6;
  for (let i = 0; i < 32; i++) {
    const q = (lo + hi) / 2;
    const bars = barsAt(q);
    if (mean(games.map((g) => (firing(g, bars).length ? 1 : 0))) > paidTarget) hi = q; else lo = q;
  }
  const q = (lo + hi) / 2;
  return { q, bars: barsAt(q) };
}
const A = tune((q) => Object.fromEntries(DIMS.map((d) => [d, quantile(games.map((g) => g.excess[d]), 1 - q)])), (g, b) => DIMS.filter((d) => g.excess[d] >= b[d]));
const D = tune((q) => Object.fromEntries(DIMS.map((d) => [d, quantile(leagueRates.map((x) => x[d]), 1 - q)])), (g, b) => DIMS.filter((d) => g.rate[d] >= b[d]));
const firesA = (g) => DIMS.filter((d) => g.excess[d] >= A.bars[d]);
const firesD = (g) => DIMS.filter((d) => g.rate[d] >= D.bars[d]);
// R3e / R3f: the owners of each dimension, by the game's own Build label (used ONLY here, offline, to choose whom to calibrate on)
const OWN = { scorer: "scoring", shooter: "scoring", organizer: "playmaking", rebounder: "rebounding", defender: "defence", allround: "overall" };
const seasonsOf = {};
for (const g of games) (seasonsOf[`${g.group}/${g.hero}/${g.season}`] ||= []).push(g);
const heroSeasons = Object.values(seasonsOf).filter((x) => x.length >= 40);
const ownersOf = (build) => heroSeasons.filter((x) => x.filter((g) => g.build === build).length >= 0.7 * x.length);
const topQuarter = (dim, builds) => {
  const hs = builds.flatMap(ownersOf).map((x) => ({ skill: mean(x.map((g) => g.rate[dim])), games: x })).sort((a, b) => a.skill - b.skill);
  return hs.slice(-Math.max(1, Math.floor(hs.length / 4)));
};
const leagueSorted = Object.fromEntries(Object.keys(leagueRates[0]).map((d) => [d, leagueRates.map((x) => x[d]).sort((x, y) => x - y)]));   // sorted once: the calibration asks for a bar thousands of times
const barFor = (d, q) => leagueSorted[d][Math.min(leagueSorted[d].length - 1, Math.floor((1 - q) * leagueSorted[d].length))];
// one calibrated rule over `dims`: per dimension the rarity at which its owners' best quarter earns T per 82 from that dimension alone; T set so the pooled issue equals R1's
function makeCalibrated(dims, frozenBars) {
  const tops = Object.fromEntries(dims.map((d) => [d, topQuarter(d, Object.entries(OWN).filter(([, dim]) => dim === d).map(([b]) => b))]));
  const barsOfQ = (qs) => Object.fromEntries(dims.map((d) => [d, barFor(d, qs[d])]));
  const calibrate = (T) => Object.fromEntries(dims.map((d) => {
    let lo = 0.0002, hi = 0.97;
    for (let i = 0; i < 32; i++) {
      const q = (lo + hi) / 2, bar = barFor(d, q);
      const inc = mean(tops[d].map((h) => (82 * h.games.filter((g) => g.rate[d] >= bar).length) / h.games.length));
      if (inc > T) hi = q; else lo = q;
    }
    return [d, (lo + hi) / 2];
  }));
  const firing = (g, bars) => dims.filter((d) => g.rate[d] >= bars[d]);
  let out;
  if (frozenBars) {
    const bars = Object.fromEntries(dims.map((d, i) => [d, frozenBars[i]]));
    out = { T: NaN, bars };
  } else {
    let lo = 1, hi = 80, T;
    for (let i = 0; i < 20; i++) {
      T = (lo + hi) / 2;
      const bars = barsOfQ(calibrate(T));
      if (mean(games.map((g) => (firing(g, bars).length ? 1 : 0))) > paidTarget) hi = T; else lo = T;
    }
    T = (lo + hi) / 2;
    out = { T, bars: barsOfQ(calibrate(T)) };
  }
  out.qs = Object.fromEntries(dims.map((d) => [d, leagueRates.filter((x) => x[d] >= out.bars[d]).length / leagueRates.length]));
  out.dims = dims;
  out.fires = (g) => firing(g, out.bars);
  return out;
}
// FR_BARS="scoring,playmaking,rebounding,defence[,overall]" freezes R3e's bars (R3f's when there are five) from a calibration on ANOTHER corpus: nothing is tuned on this one, so it is out of sample
const frozenFor = (n) => { const b = process.env.FR_BARS?.split(",").map(Number); return b?.length === n ? b : null; };
const E = makeCalibrated(DIMS, frozenFor(4));
const F = makeCalibrated([...DIMS, "overall"], frozenFor(5));
const RULES = { R0: r0, R1: r1, R3a: (g) => firesA(g).length > 0, R3d: (g) => firesD(g).length > 0, R3e: (g) => E.fires(g).length > 0, R3f: (g) => F.fires(g).length > 0 };

// ---- the report ----
console.log(`corpus: ${games.length} played games, ${new Set(games.map((g) => `${g.group}/${g.hero}`)).size} heroes, groups ${[...new Set(games.map((g) => g.group))].join(", ")}; engine league: ${nights.length} rotation nights`);
console.log(`replay check: R1 reproduces what the production rule actually paid on ${pct(mean(games.map((g) => (r1(g) === g.paid.includes("standout") ? 1 : 0))))} of the games; pooled issue target (R1) = ${pct(paidTarget)}`);
console.log(`R3a: q = ${pct(A.q)} per dimension; bars (excess over the role's corpus average) ${DIMS.map((d) => `${d} ${A.bars[d].toFixed(1)}`).join("  ")}`);
console.log(`R3d: q = ${pct(D.q)} per dimension; bars per 36 ${DIMS.map((d) => `${d} ${D.bars[d].toFixed(1)}`).join("  ")}`);
for (const [name, X] of [["R3e", E], ["R3f", F]]) console.log(`${name}${frozenFor(X.dims.length) ? " (FROZEN bars, out of sample)" : ""}: best quarter of each specialty earns T = ${X.T.toFixed(1)} per 82; rarity ${X.dims.map((d) => `${d} ${pct(X.qs[d])}`).join("  ")}; bars per 36 ${X.dims.map((d) => `${d} ${X.bars[d].toFixed(2)}`).join("  ")}`);
console.log(`     the league's median night per 36: ${DIMS.map((d) => `${d} ${quantile(leagueRates.map((x) => x[d]), 0.5).toFixed(1)}`).join("  ")};  p90 ${DIMS.map((d) => `${d} ${quantile(leagueRates.map((x) => x[d]), 0.9).toFixed(1)}`).join("  ")}`);

const strata = (label, keyOf) => {
  const keys = [...new Set(games.map(keyOf))].sort();
  console.log(`\n== by ${label}: share of played games paid | per 82 played | paid games in a decided (garbage-time-heavy) game`);
  console.log(`${"".padEnd(14)} ${"n".padStart(5)}   ${Object.keys(RULES).map((r) => r.padStart(24)).join("")}`);
  for (const k of keys) {
    const gs = games.filter((g) => keyOf(g) === k);
    const cell = (rule) => {
      const paid = gs.filter(rule), heavy = (g) => (g.decided?.minutes ?? 0) / Math.max(1, g.line.min) >= 0.4;
      return `${pct(paid.length / gs.length)} ${(82 * paid.length / gs.length).toFixed(0).padStart(3)} ${pct(paid.length ? paid.filter(heavy).length / paid.length : 0)}`.padStart(24);
    };
    console.log(`${String(k).padEnd(14)} ${String(gs.length).padStart(5)}   ${Object.values(RULES).map(cell).join("")}`);
  }
};
strata("the game's own Build label (buildOf)", (g) => g.build);
strata("how the hero was made (group)", (g) => g.group);
strata("role", (g) => g.role);

// the night-level test (no hero-season averaging): a game's PEAK = its best dimension's percentile among the engine league's rotation nights. A rule that pays a night with no dimension above
// the league's p75 pays for something the engine league would call ordinary (a label, or a Game Score earned by minutes); a night with a dimension at p98 or above that goes unpaid is an elite night missed.
const sortedLeague = Object.fromEntries(DIMS.map((d) => [d, leagueRates.map((x) => x[d]).sort((x, y) => x - y)]));
const rank = (d, v) => { const a = sortedLeague[d]; let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= v) lo = m + 1; else hi = m; } return lo / a.length; };
for (const g of games) g.peak = Math.max(...DIMS.map((d) => rank(d, g.rate[d])));
console.log("\n== paid for an ordinary night (no dimension above the league's p75) | elite nights (a dimension at p98+) left unpaid, per Build label");
console.log(`${"".padEnd(11)} ${Object.keys(RULES).map((r) => r.padStart(15)).join("")}   (each cell: ordinary-paid share of its paid games / unpaid share of its elite nights)`);
for (const k of [...new Set(games.map((g) => g.build))].sort()) {
  const gs = games.filter((g) => g.build === k), elite = gs.filter((g) => g.peak >= 0.98);
  const cell = (rule) => { const paid = gs.filter(rule); return `${pct(paid.length ? paid.filter((g) => g.peak < 0.75).length / paid.length : 0)}/${pct(elite.length ? elite.filter((g) => !rule(g)).length / elite.length : 0)}`.padStart(15); };
  console.log(`${k.padEnd(11)} ${Object.values(RULES).map(cell).join("")}   (${gs.length} games, ${elite.length} elite)`);
}
const allPaid = (rule) => games.filter(rule), allElite = games.filter((g) => g.peak >= 0.98);
console.log(`${"ALL".padEnd(11)} ${Object.values(RULES).map((rule) => `${pct(allPaid(rule).filter((g) => g.peak < 0.75).length / allPaid(rule).length)}/${pct(allElite.filter((g) => !rule(g)).length / allElite.length)}`.padStart(15)).join("")}`);

// the within-build test: is the pay monotone in how well he really played? hero-seasons ranked by their mean night in the build's own dimension (the engine-league per-36 yardstick)
console.log("\n== does the pay follow real performance inside a build?  hero-seasons ranked by their mean night in the build's OWN dimension (the engine league's per-36 yardstick); per 82 played, bottom quarter / top quarter");
console.log(`${"".padEnd(10)} ${"hero-seasons".padStart(12)}   ${Object.keys(RULES).map((r) => r.padStart(14)).join("")}`);
for (const [build, dim] of Object.entries(OWN)) {
  const hs = Object.values(seasonsOf).filter((s) => s.length >= 40 && s.filter((g) => g.build === build).length >= 0.7 * s.length)
    .map((s) => ({ skill: mean(s.map((g) => g.rate[dim])), games: s })).sort((a, b) => a.skill - b.skill);
  if (hs.length < 8) { console.log(`${build.padEnd(10)} ${String(hs.length).padStart(12)}   (too few hero-seasons)`); continue; }
  const q = Math.floor(hs.length / 4), bot = hs.slice(0, q), top = hs.slice(-q);
  console.log(`${"".padEnd(10)} skill (mean night per 36 in ${dim}): bottom quarter ${mean(bot.map((h) => h.skill)).toFixed(1)}, top quarter ${mean(top.map((h) => h.skill)).toFixed(1)}; the engine league's median ${quantile(leagueRates.map((x) => x[dim]), 0.5).toFixed(1)}, p90 ${quantile(leagueRates.map((x) => x[dim]), 0.9).toFixed(1)}`);
  const per82 = (set, rule) => mean(set.map((h) => (82 * h.games.filter(rule).length) / h.games.length));
  console.log(`${build.padEnd(10)} ${String(hs.length).padStart(12)}   ${Object.values(RULES).map((rule) => `${per82(bot, rule).toFixed(0)} / ${per82(top, rule).toFixed(0)}`.padStart(14)).join("")}`);
}

// a hero-season's income, pooled
console.log("\n== a hero-season's income per 82 played: mean / p10 / p90, pooled over all heroes");
for (const [name, rule] of Object.entries(RULES)) {
  const per = Object.values(seasonsOf).filter((s) => s.length >= 40).map((s) => (s.filter(rule).length * 82) / s.length);
  console.log(`${name.padEnd(4)} mean ${mean(per).toFixed(1)}  p10 ${quantile(per, 0.1).toFixed(1)}  p90 ${quantile(per, 0.9).toFixed(1)}   (p90/p10 ${(quantile(per, 0.9) / Math.max(0.1, quantile(per, 0.1))).toFixed(1)}x)`);
}
for (const [name, X] of [["R3e", E], ["R3f", F]]) {
  console.log(`\n== ${name}: which dimension pays, share of that Build's paid games (a game can fire several, it still pays once)`);
  for (const k of [...new Set(games.map((g) => g.build))].sort()) {
    const paid = games.filter((g) => g.build === k && X.fires(g).length);
    if (paid.length) console.log(`${k.padEnd(10)} ${X.dims.map((d) => `${d} ${pct(paid.filter((g) => X.fires(g).includes(d)).length / paid.length)}`).join("  ")}`);
  }
}
