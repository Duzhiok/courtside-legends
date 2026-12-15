// B174 six-lineup comparison (owner 2026-12-05/06: keep the reasonable chemistry mechanics, remove same-kind double pay, and add
// *evidence-based* diminishing returns on the same engine lever; no numbers approved yet, so this script only MEASURES a few
// candidate fixes on six kinds of lineup. Production code and parameters are untouched.)
//
// The six lineups (deterministic, seeded):
//   1 real        top-5 by OVR of every real team-season                         (what a Career / Reborn game fields)
//   2 real+star   a real team's top-4 plus the best other-team player that year (a "one star arrives" lineup)
//   3 allstar     a year's league-wide top-5 / 6-10 / 11-15 by OVR              (draft-style, same era, different teams)
//   4 franchise   a franchise's best five across eras, distinct players         (My Team "legends of one club")
//   5 mixed       random five from the best 40% of all player-seasons           (a cross-era, cross-team pick)
//   6 combo       mixed lineups that contain an active DUO combo                (the engineered-synergy case)
//
// `chemTerms()` re-states teamChemistry() term by term so each fix can switch a term off; the script FAILS if the re-statement
// ever disagrees with the production function (clamp(round(sum), 15, 95)) on any lineup, so it cannot drift silently.
//
// Candidate fixes (offline only):
//   V0 today
//   V1 duo     drop the DUO_COMBOS chem term (skills.js already pays the same combo directly: the chem copy is mostly eaten by the cap)
//   V2 channel drop the chem copies of facts lineupFit already pays (position fit, PG organisation, ball-sharing delta, PG magnet)
//   V3 const   drop the same-franchise +8 / same-era +5 constants (zero information in a real lineup)
//   V4 soft    leave the terms alone, make the LEVER diminishing: eff = raw up to 75, then 75 + 0.5 * (raw - 75), no hard cap
//   V5 both    V1 + V2 + V4
// Points effect = (eff - V0 eff) * 0.06 pts/game per chem point (S0 slope: 25 chem ~ +1.5 pts, chemistry-design.md section 6).
//
// Usage: node scripts/measure/b174-six-lineups.mjs
import { readFileSync } from "node:fs";
import { overall, seasonToCard } from "../../js/data/players.js";
import { teamChemistry } from "../../js/engine/chemistry.js";
import { positionFitScore } from "../../js/data/franchises.js";
import { familyChemistryBonus } from "../../js/data/family.js";
import { ballSharingFit } from "../../js/data/intangibles.js";
import { activeDuoIds } from "../../js/data/skills.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const std = (xs) => { const m = avg(xs); return Math.sqrt(avg(xs.map((x) => (x - m) ** 2))); };
const effPos = (p) => p.playPos || p.pos;
const countBy = (xs, f) => xs.reduce((o, x) => ((o[f(x)] = (o[f(x)] || 0) + 1), o), {});
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const pct = (n, d) => `${Math.round((n / d) * 100)}%`;
/** Spearman rank correlation (ties share their mean rank): how much of the raw ordering a transform keeps. */
const ranks = (xs) => { const idx = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); const r = new Array(xs.length); for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2; i = j + 1; } return r; };
const spearman = (a, b) => { const ra = ranks(a), rb = ranks(b), ma = avg(ra), mb = avg(rb); let num = 0, da = 0, db = 0; for (let i = 0; i < ra.length; i++) { num += (ra[i] - ma) * (rb[i] - mb); da += (ra[i] - ma) ** 2; db += (rb[i] - mb) ** 2; } return num / Math.sqrt(da * db); };
const quant = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

/** teamChemistry(), one term per key; the sum is the unclamped value. Keep in step with js/engine/chemistry.js. */
function chemTerms(players) {
  const t = { base: 45, team: 0, ego: 0, creators: 0, ball: 0, sameTeam: 0, sameEra: 0, fiery: 0, magnet: 0, lead: 0, pos: 0, pgOrg: 0, pgMagnet: 0, guards: 0, duo: 0, family: 0 };
  const egos = players.map((p) => p.personality?.ego ?? 50);
  const teams = players.map((p) => p.personality?.team ?? 50);
  const avgTeam = avg(teams);
  t.team = avgTeam * 0.35;
  t.ego = -std(egos) * 0.45;
  const creators = players.filter((p) => ["iso_scorer", "iso_creator", "mamba", "creator", "engine", "goat"].includes(p.archetype)).length;
  if (creators >= 3) t.creators -= 12;
  if (creators >= 4) t.creators -= 10;
  t.ball = ballSharingFit(players, { primaryId: null }).chemDelta;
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
const rawOf = (t, off = []) => Object.entries(t).reduce((s, [k, v]) => (off.includes(k) ? s : s + v), 0);
const clampChem = (x) => Math.max(15, Math.min(95, Math.round(x)));
const soft = (x) => (x <= 75 ? x : 75 + 0.5 * (x - 75));

const VARIANTS = {
  V0: (t) => clampChem(rawOf(t)),
  V1: (t) => clampChem(rawOf(t, ["duo"])),
  V2: (t) => clampChem(rawOf(t, ["pos", "pgOrg", "pgMagnet", "ball"])),
  V3: (t) => clampChem(rawOf(t, ["sameTeam", "sameEra"])),
  V4: (t) => soft(rawOf(t)),
  V5: (t) => soft(rawOf(t, ["duo", "pos", "pgOrg", "pgMagnet", "ball"])),
};

// ---- the six lineup sets -------------------------------------------------------------------------------------------
const cards = ROWS.map((r) => ({ card: seasonToCard(r), row: r }));
const byYear = new Map();
for (const c of cards) { if (!byYear.has(c.row.season)) byYear.set(c.row.season, []); byYear.get(c.row.season).push(c); }
const ovrDesc = (xs) => [...xs].sort((a, b) => overall(b.card) - overall(a.card));
const distinct = (xs, n) => { const seen = new Set(); const out = []; for (const c of xs) { if (seen.has(c.row.bref)) continue; seen.add(c.row.bref); out.push(c); if (out.length === n) break; } return out; };

const sets = { real: [], "real+star": [], allstar: [], franchise: [], mixed: [], combo: [] };
for (const [, list] of [...byYear].sort((a, b) => a[0] - b[0])) {
  const codes = [...new Set(list.map((c) => c.row.team))].sort();
  const sorted = ovrDesc(list);
  for (const code of codes) {
    const team = ovrDesc(list.filter((c) => c.row.team === code));
    if (team.length < 5) continue;
    sets.real.push(team.slice(0, 5).map((c) => c.card));
    const star = sorted.find((c) => c.row.team !== code && !team.slice(0, 4).some((m) => m.row.bref === c.row.bref));
    if (star) sets["real+star"].push([...team.slice(0, 4), star].map((c) => c.card));
  }
  const top = distinct(sorted, 15);
  for (let i = 0; i + 5 <= top.length; i += 5) sets.allstar.push(top.slice(i, i + 5).map((c) => c.card));
}
const byFranchise = new Map();
for (const c of cards) { const k = c.card.franchiseId || c.row.team; if (!byFranchise.has(k)) byFranchise.set(k, []); byFranchise.get(k).push(c); }
for (const [, list] of [...byFranchise].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) {
  const decades = new Set(list.map((c) => Math.floor(c.row.season / 10)));
  const five = distinct(ovrDesc(list), 5);
  if (decades.size >= 2 && five.length === 5) sets.franchise.push(five.map((c) => c.card));
}
const pool = ovrDesc(cards).slice(0, Math.floor(cards.length * 0.4));
const rng = seededStream(hashSeed("b174-six"));
const draw = () => { const seen = new Set(); const out = []; while (out.length < 5) { const c = pool[Math.floor(rng() * pool.length)]; if (!seen.has(c.row.bref)) { seen.add(c.row.bref); out.push(c.card); } } return out; };
for (let i = 0; i < 1500; i++) sets.mixed.push(draw());
for (let guard = 0; sets.combo.length < 500 && guard < 200000; guard++) { const l = draw(); if (activeDuoIds(l).length) sets.combo.push(l); }

// ---- fidelity: the term-by-term restatement must equal the production function on every lineup ----------------------
// (since B174 V1 production no longer pays the duo copy, so the restatement to compare with is V1 once chemistry.js has dropped it)
const CHEM_SRC = readFileSync(new URL("../../js/engine/chemistry.js", import.meta.url), "utf8");
// V4 in production (CHEM_SOFT): V1 terms, soft lever above the knee, clamp 15..cap -- read the constants from the source so this cannot drift
const SOFT = /CHEM_SOFT = Object\.freeze\(\{ knee: ([\d.]+), slope: ([\d.]+), cap: (\d+) \}\)/.exec(CHEM_SRC);
const PROD_VARIANT = SOFT
  ? (t) => { const [knee, slope, cap] = [Number(SOFT[1]), Number(SOFT[2]), Number(SOFT[3])]; const raw = rawOf(t, ["duo"]); return Math.max(15, Math.min(cap, Math.round(raw <= knee ? raw : knee + (raw - knee) * slope))); }
  : /activeDuoIds/.test(CHEM_SRC) ? VARIANTS.V0 : VARIANTS.V1;
let checked = 0;
for (const lineups of Object.values(sets)) {
  for (const l of lineups) {
    const want = teamChemistry(l);
    const got = PROD_VARIANT(chemTerms(l));
    if (want !== got) { console.error(`FIDELITY FAIL: production ${want} vs restated ${got}`); process.exit(1); }
    checked += 1;
  }
}
console.log(`fidelity: ${checked} lineups, restated teamChemistry == production on all of them`);

// ---- report --------------------------------------------------------------------------------------------------------
const SLOPE = 0.06;
let checksum = 0;
console.log(`\nper lineup kind: n, mean chem (V0), sd, % at the 95 cap, p10..p90 spread; then each fix: mean chem, % at cap, sd, points effect vs today\n`);
for (const [name, lineups] of Object.entries(sets)) {
  const terms = lineups.map(chemTerms);
  const v = Object.fromEntries(Object.entries(VARIANTS).map(([k, fn]) => [k, terms.map(fn)]));
  for (const x of v.V0) checksum = (checksum + x * 13) % 1000000007;
  const atCap = (xs) => xs.filter((x) => x >= 95).length;
  console.log(`== ${name} (n=${lineups.length})  V0 mean ${f1(avg(v.V0))}  sd ${f1(std(v.V0))}  at cap ${pct(atCap(v.V0), v.V0.length)}  p10..p90 ${quant(v.V0, 0.1)}..${quant(v.V0, 0.9)}`);
  for (const k of Object.keys(VARIANTS).slice(1)) {
    const d = avg(v[k].map((x, i) => (x - v.V0[i]) * SLOPE));
    console.log(`   ${k}  mean ${f1(avg(v[k]))}  at cap ${pct(atCap(v[k]), v[k].length)}  sd ${f1(std(v[k]))}  p10..p90 ${f1(quant(v[k], 0.1))}..${f1(quant(v[k], 0.9))}  pts vs today ${d >= 0 ? "+" : ""}${f2(d)}`);
  }
  const share = (key) => pct(terms.filter((t) => t[key] !== 0).length, terms.length);
  console.log(`   term fires: sameTeam ${share("sameTeam")}, sameEra ${share("sameEra")}, duo ${share("duo")}, pgOrg ${share("pgOrg")}, ball ${share("ball")}; mean terms: sameTeam+Era ${f1(avg(terms.map((t) => t.sameTeam + t.sameEra)))}, duo ${f1(avg(terms.map((t) => t.duo)))}, pos ${f1(avg(terms.map((t) => t.pos)))}, pgOrg+magnet ${f1(avg(terms.map((t) => t.pgOrg + t.pgMagnet)))}, ball ${f1(avg(terms.map((t) => t.ball)))}`);
}
// the question the fixes must answer: does a better lineup still beat a worse one?
const order = ["real", "real+star", "allstar", "franchise", "mixed", "combo"];
console.log(`\nmean chem by kind (a fix must not flip the ordering a player can feel):`);
for (const k of Object.keys(VARIANTS)) {
  const m = (n) => avg(sets[n].map((l) => VARIANTS[k](chemTerms(l))));
  console.log(`   ${k}: ${order.map((n) => `${n} ${f1(m(n))}`).join(" | ")}   || real-mixed gap ${f1(m("real") - m("mixed"))}, combo-real ${f1(m("combo") - m("real"))}`);
}
console.log(`checksum ${checksum}`);

// ---- V4 parameter scan (owner 2026-12-15): knee x slope on top of V1, applied to the UN-clamped raw sum, then clamp 15..CAP ---------------
// The first GameSim run of knee 75 / slope 0.5 / cap 95 moved league PPG -1.0% and APG -3.2% (the real-team average chem fell 94 -> 87),
// so the scan now also shows the LEVEL: "real mean" must stay near today's 93.3 for the league not to drift. SCAN_CAP=100 or 95.
if (process.argv.includes("scan")) {
  const CAP = Number(process.env.SCAN_CAP || 100);
  const knees = [75, 80, 85, 87.5, 90];
  const slopes = [0.35, 0.5, 0.7];
  const rawV1 = Object.fromEntries(order.map((n) => [n, sets[n].map((l) => rawOf(chemTerms(l), ["duo"]))]));
  const eff = (raw, knee, slope) => Math.max(15, Math.min(CAP, Math.round(raw <= knee ? raw : knee + (raw - knee) * slope)));
  const all = Object.values(rawV1).flat();
  const m = (n, f) => avg(rawV1[n].map(f));
  console.log(`\nV4 scan (on top of V1, cap ${CAP}). raw (un-clamped) over all ${all.length} lineups: p50 ${f1(quant(all, 0.5))}  p90 ${f1(quant(all, 0.9))}  p99 ${f1(quant(all, 0.99))}  max ${f1(Math.max(...all))}`);
  console.log(`reference V1 alone (cap 95): real mean ${f1(m("real", clampChem))}, real sd ${f1(std(rawV1.real.map(clampChem)))}, at cap ${pct(rawV1.real.filter((x) => clampChem(x) >= 95).length, rawV1.real.length)}, mixed mean ${f1(m("mixed", clampChem))}, real-mixed gap ${f1(m("real", clampChem) - m("mixed", clampChem))}, combo-real ${f1(m("combo", clampChem) - m("real", clampChem))}, real rank kept ${f2(spearman(rawV1.real, rawV1.real.map(clampChem)))}`);
  console.log(`columns: real mean | real at cap | real sd | real p10..p90 | mixed mean | real-mixed gap | combo-real | allstar-real | real rank kept (Spearman vs raw)`);
  for (const knee of knees) for (const slope of slopes) {
    const f = (raw) => eff(raw, knee, slope);
    const real = rawV1.real.map(f);
    console.log(`knee ${String(knee).padEnd(4)} slope ${slope}:  ${f1(avg(real))} | ${pct(real.filter((x) => x >= CAP).length, real.length).padStart(4)} | ${f1(std(real))} | ${quant(real, 0.1)}..${quant(real, 0.9)} | ${f1(m("mixed", f))} | ${f1(m("real", f) - m("mixed", f))} | ${f1(m("combo", f) - m("real", f))} | ${f1(m("allstar", f) - m("real", f))} | ${f2(spearman(rawV1.real, real))}`);
  }
}
