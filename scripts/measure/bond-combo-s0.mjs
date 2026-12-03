// B115(3) bond / combo codex S0: what is there to put in a combo codex, and
// how often would a player ever see any of it? All on real code and real
// data — no production change, no new rules, only measurement:
//
//   (A) Activation in real starting fives: every (team, season) in
//       roster.json with >= 5 cards (1,659 team-seasons), starting five =
//       top 5 by overall (same proxy as assistant-suggestions-s0's
//       buildTeam). Per-combo activation rate + per-decade table.
//   (B) The honest story for the "unactivated -> go draw" prompt: for each
//       unactivated combo in each starting five, the minimum members
//       missing over its activation paths (pairs + trio) — "missing exactly
//       one" vs "missing two or more".
//   (C) Family overlap: family bonds (family.js) in the same starting
//       fives, raw vs capped (+12) bonus, and how often a family bond and
//       a DUO_COMBO are active together / share a member.
//   (D) In-game cross-check: 12 real GameSim games (the same 6 finals
//       matchups x 2 seeds as assistant-suggestions-s0), home side —
//       fraction of ticks each duo is actually on court (rotation-aware),
//       vs the starting-five rate in (A).
//   (E) Codex completion from a realistic collection: real pullCard
//       (gacha.js, standard banner, no wishlist — pure rate rolls; pity
//       is gone, user 2026-11-07, so nothing here counts pulls toward a
//       forced hit), 50 / 150 / 500 pulls, 12 seeded trials each.
//       Combos activatable = activeDuoIds over the distinct people ever
//       pulled (the codex rule: ever owned, not currently rostered).
//
// Activation paths: a combo is active when any pair is fully present, or
// (death_lineup) the trio is fully present. Note the trio has NO extra
// bonus over a pair in skillMakeBonus — "三人同场才满触发" (skills.js
// comment) overstates it: 2 of Curry/Klay/Green already fires the same
// +0.018 three-point bonus as all three (see design §2.1).
//
// Determinism: every stream is seeded from `bond-combo-s0|<part>|...`;
// run twice, the checksum line must be byte-identical.
// Usage: node scripts/measure/bond-combo-s0.mjs
import { readFileSync } from "node:fs";
import { GameSim } from "../../js/engine/sim.js";
import { seededStream } from "../../js/core/seededRandom.js";
import { cardForRow, seasonToCard, overall } from "../../js/data/players.js";
import { DUO_COMBOS, activeDuoIds } from "../../js/data/skills.js";
import { FAMILY_GROUPS, activeFamilyBonds } from "../../js/data/family.js";
import { freshGachaState, pullCard } from "../../js/data/gacha.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const POOL = ROWS.map(cardForRow);
console.log(`pool: ${POOL.length} cards, ${new Set(ROWS.map((r) => r.bref)).size} people`);

const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const pct1 = (n, d) => (d ? ((100 * n) / d).toFixed(1) : "0.0");

// Activation paths of one combo: every pair, plus the trio when present.
function activationPaths(combo) {
  const paths = [...(combo.pairs || [])];
  if (combo.trio?.length >= 3) paths.push([...combo.trio]);
  return paths;
}
// Minimum members missing over all paths (0 = active).
function minMissing(combo, present) {
  let best = Infinity;
  for (const path of activationPaths(combo)) {
    const missing = path.filter((b) => !present.has(b)).length;
    if (missing < best) best = missing;
  }
  return best;
}

const FAMILY_BONUS = { father_son: 4, brothers: 3 };
const DUO_MEMBER_BREFS = new Set(DUO_COMBOS.flatMap((c) => [...(c.pairs || []).flat(), ...(c.trio || [])]));
const FAMILY_MEMBER_BREFS = new Set(FAMILY_GROUPS.flatMap((f) => [...(f.parents || []), ...(f.children || [])]));
const SHARED_BREFS = [...DUO_MEMBER_BREFS].filter((b) => FAMILY_MEMBER_BREFS.has(b));

// ---- (A/B/C) real starting fives ---------------------------------------
const byTeamSeason = new Map();
for (const row of ROWS) {
  const k = `${row.team}|${row.season}`;
  if (!byTeamSeason.has(k)) byTeamSeason.set(k, []);
  byTeamSeason.get(k).push(row);
}
const fives = [];
const rosters = [];
for (const [key, rows] of byTeamSeason) {
  if (rows.length < 5) continue;
  const cards = rows.map(seasonToCard).sort((a, b) => (overall(b) || 0) - (overall(a) || 0));
  const five = cards.slice(0, 5);
  const [team, season] = key.split("|");
  fives.push({ team, season: +season, five });
  rosters.push({ team, season: +season, cards });
}
console.log(`starting fives: ${fives.length} team-seasons (>=5 cards)`);

const comboActive = Object.fromEntries(DUO_COMBOS.map((c) => [c.id, 0]));
const comboMissingOne = Object.fromEntries(DUO_COMBOS.map((c) => [c.id, 0]));
const comboMissingMore = Object.fromEntries(DUO_COMBOS.map((c) => [c.id, 0]));
const decadeStats = new Map(); // decade -> { n, anyCombo, duos, famBonus, famActive }
let fivesWithDuo = 0;
let totalDuos = 0;
let totalFamRaw = 0;
let fivesWithFam = 0;
let fivesWithBoth = 0;
let fivesSharedBref = 0;
let capBinds = 0;
const famRawDist = new Map();
const duoCountDist = new Map();
for (const { season, five } of fives) {
  const present = new Set(five.map((p) => String(p.bref || "").toLowerCase()));
  const duos = activeDuoIds(five);
  const bonds = activeFamilyBonds(five);
  const famRaw = bonds.reduce((s, b) => s + (FAMILY_BONUS[b.type] || 0), 0);
  for (const c of DUO_COMBOS) {
    if (duos.includes(c.id)) comboActive[c.id] += 1;
    else if (minMissing(c, present) === 1) comboMissingOne[c.id] += 1;
    else comboMissingMore[c.id] += 1;
  }
  if (duos.length) fivesWithDuo += 1;
  totalDuos += duos.length;
  duoCountDist.set(duos.length, (duoCountDist.get(duos.length) || 0) + 1);
  totalFamRaw += famRaw;
  if (famRaw > 0) fivesWithFam += 1;
  if (famRaw > 12) capBinds += 1;
  famRawDist.set(famRaw, (famRawDist.get(famRaw) || 0) + 1);
  if (duos.length && bonds.length) {
    fivesWithBoth += 1;
    // Shared member: an active duo and an active family bond using the
    // same person on court (only Curry / Klay / Kobe can do this).
    const duoBrefs = new Set();
    for (const id of duos) {
      const combo = DUO_COMBOS.find((c) => c.id === id);
      for (const path of activationPaths(combo)) {
        if (path.every((b) => present.has(b))) path.forEach((b) => duoBrefs.add(b));
      }
    }
    const famBrefs = new Set();
    for (const bond of bonds) {
      const fam = FAMILY_GROUPS.find((f) => f.id === bond.id);
      [...(fam.parents || []), ...(fam.children || [])].forEach((b) => {
        if (present.has(b)) famBrefs.add(b);
      });
    }
    if ([...duoBrefs].some((b) => famBrefs.has(b))) fivesSharedBref += 1;
  }
  const decade = Math.floor(season / 10) * 10;
  const d = decadeStats.get(decade) || { n: 0, anyCombo: 0, duos: 0, famActive: 0, famBonus: 0 };
  d.n += 1;
  if (duos.length) d.anyCombo += 1;
  d.duos += duos.length;
  if (famRaw > 0) d.famActive += 1;
  d.famBonus += famRaw;
  decadeStats.set(decade, d);
}

console.log(`---- (A) combo activation in real starting fives (n=${fives.length}) ----`);
for (const c of DUO_COMBOS) {
  const paths = activationPaths(c).map((p) => p.join("+")).join(" / ");
  console.log(
    `  ${c.id} (${c.name}; ${paths}): ${comboActive[c.id]} fives (${pct1(comboActive[c.id], fives.length)}%)`,
  );
}
console.log(`  fives with >=1 combo: ${fivesWithDuo} (${pct1(fivesWithDuo, fives.length)}%)`);
console.log(`  duos per five: mean ${(totalDuos / fives.length).toFixed(2)} — dist ${[...duoCountDist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(" ")}`);
console.log(`---- (A) by decade ----`);
for (const decade of [...decadeStats.keys()].sort((a, b) => a - b)) {
  const d = decadeStats.get(decade);
  console.log(
    `  ${decade}s: n=${d.n}, any-combo ${d.anyCombo} (${pct1(d.anyCombo, d.n)}%), duos/five ${(d.duos / d.n).toFixed(2)}, family-active ${d.famActive} (${pct1(d.famActive, d.n)}%), mean family raw ${(d.famBonus / d.n).toFixed(2)}`,
  );
}

console.log(`---- (B) unactivated combos: how many members short? ----`);
let totMissingOne = 0;
let totMissingMore = 0;
for (const c of DUO_COMBOS) {
  const unact = fives.length - comboActive[c.id];
  totMissingOne += comboMissingOne[c.id];
  totMissingMore += comboMissingMore[c.id];
  console.log(
    `  ${c.id}: unactivated ${unact}, missing exactly one ${comboMissingOne[c.id]} (${pct1(comboMissingOne[c.id], unact)}%), missing 2+ ${comboMissingMore[c.id]} (${pct1(comboMissingMore[c.id], unact)}%)`,
  );
}
const totUnact = totMissingOne + totMissingMore;
console.log(
  `  TOTAL over all (five, combo) pairs: missing exactly one ${totMissingOne} (${pct1(totMissingOne, totUnact)}%), missing 2+ ${totMissingMore} (${pct1(totMissingMore, totUnact)}%)`,
);

console.log(`---- (C) family bonds in the same starting fives ----`);
console.log(`  fives with >=1 family bond: ${fivesWithFam} (${pct1(fivesWithFam, fives.length)}%), mean raw bonus ${(totalFamRaw / fives.length).toFixed(2)}`);
console.log(`  raw family bonus dist: ${[...famRawDist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(" ")}`);
console.log(`  fives where raw family bonus exceeds the +12 cap: ${capBinds} (${pct1(capBinds, fives.length)}%)`);
console.log(`  fives with BOTH a duo and a family bond: ${fivesWithBoth} (${pct1(fivesWithBoth, fives.length)}%)`);
console.log(`  of those, sharing a member (Curry/Klay/Kobe double-dip): ${fivesSharedBref} (${pct1(fivesSharedBref, Math.max(1, fivesWithBoth))}% of both-active)`);
console.log(`  duo∩family member brefs: ${SHARED_BREFS.join(", ")}`);
// Roster-level cross-check: the starting-five proxy understates family
// bonds (brothers are usually one star + one fringe player), so measure
// the full roster and the top 10 too.
let famFull = 0;
let famTop10 = 0;
let famTop8 = 0;
let duoFull = 0;
let maxFamRawFull = 0;
const famFullExamples = [];
for (const { team, season, cards } of rosters) {
  const bondsFull = activeFamilyBonds(cards);
  const rawFull = bondsFull.reduce((s, b) => s + (FAMILY_BONUS[b.type] || 0), 0);
  if (bondsFull.length) {
    famFull += 1;
    if (famFullExamples.length < 15) famFullExamples.push(`${team} ${season}: ${bondsFull.map((b) => `${b.id}:${b.type}`).join(", ")} (raw +${rawFull})`);
  }
  if (rawFull > maxFamRawFull) maxFamRawFull = rawFull;
  if (activeFamilyBonds(cards.slice(0, 10)).length) famTop10 += 1;
  if (activeFamilyBonds(cards.slice(0, 8)).length) famTop8 += 1;
  if (activeDuoIds(cards).length) duoFull += 1;
}
console.log(`  roster-level (full team-season roster, n=${rosters.length}): family bonds ${famFull} (${pct1(famFull, rosters.length)}%), top-10 ${famTop10}, top-8 ${famTop8}; max raw family bonus anywhere +${maxFamRawFull} (cap 12 never binds); duos ${duoFull} (${pct1(duoFull, rosters.length)}%)`);
console.log(`  family-active rosters: ${famFullExamples.join(" | ")}`);

// ---- (D) in-game cross-check: 12 real GameSim games --------------------
const MATCHUPS = [
  ["CHI", 1996, "UTA", 1996],
  ["GSW", 2016, "CLE", 2016],
  ["LAL", 2001, "PHI", 2001],
  ["BOS", 1986, "HOU", 1986],
  ["BOS", 2024, "DAL", 2024],
  ["CHI", 1998, "UTA", 1998],
];
function buildTeam(code, season) {
  const players = ROWS.filter((r) => r.team === code && r.season === season)
    .map(seasonToCard)
    .sort((a, b) => (overall(b) || 0) - (overall(a) || 0))
    .slice(0, 10);
  if (players.length < 10) throw new Error(`only ${players.length} rows for ${code} ${season}`);
  return { name: code, players };
}
function measureGame(home, away, seed) {
  const ticksWith = Object.fromEntries(DUO_COMBOS.map((c) => [c.id, 0]));
  let ticks = 0;
  let ticksAnyDuo = 0;
  let startDuos = null;
  const sim = new GameSim({
    home, away, youSide: "home", injuries: false, speed: 3,
    rng: seededStream(seed),
    onEvent: () => {},
    onTick: (snap) => {
      ticks += 1;
      // The public snapshot (slim(), sim.js) carries no `bref` — only the
      // card id `{bref}-{season}-{team}`. The engine's own internal
      // onCourt players DO keep bref (structuredClone in wrapTeam), so
      // derive it from the id here; without this the harness reads 0
      // duos all game (first version of this script did exactly that).
      const onCourt = (snap.home?.onCourt || []).map((p) => ({
        bref: String(p.id || "").split("-")[0],
      }));
      const duos = activeDuoIds(onCourt);
      if (startDuos === null) startDuos = duos;
      for (const id of duos) ticksWith[id] += 1;
      if (duos.length) ticksAnyDuo += 1;
    },
    onEnd: () => {},
  });
  sim.autoRotation = true;
  sim.running = true;
  let steps = 0;
  while (sim.running && steps < 3000) {
    sim.step();
    steps += 1;
    if (sim.paused) sim.setPaused(false);
  }
  return { ticks, ticksAnyDuo, ticksWith, startDuos: startDuos || [] };
}
console.log(`---- (D) in-game: ticks with each duo on court (home side, 12 games) ----`);
const gameTicksWith = Object.fromEntries(DUO_COMBOS.map((c) => [c.id, 0]));
let gameTicks = 0;
let gameTicksAny = 0;
let gameStartActive = 0;
for (const seed of ["bc-s1", "bc-s2"]) {
  for (const [hc, hy, ac, ay] of MATCHUPS) {
    const g = measureGame(buildTeam(hc, hy), buildTeam(ac, ay), `${seed}-${hc}${hy}v${ac}${ay}`);
    gameTicks += g.ticks;
    gameTicksAny += g.ticksAnyDuo;
    if (g.startDuos.length) gameStartActive += 1;
    for (const c of DUO_COMBOS) gameTicksWith[c.id] += g.ticksWith[c.id];
    console.log(
      `  ${seed} ${hc}${hy} vs ${ac}${ay}: ${g.ticks} poss, start duos [${g.startDuos.join(", ") || "none"}], ticks w/ any duo ${g.ticksAnyDuo} (${pct1(g.ticksAnyDuo, g.ticks)}%)`,
    );
  }
}
for (const c of DUO_COMBOS) {
  console.log(`  ${c.id}: on court ${pct1(gameTicksWith[c.id], gameTicks)}% of ticks (${gameTicksWith[c.id]}/${gameTicks})`);
}
console.log(`  any duo on court: ${pct1(gameTicksAny, gameTicks)}% of ticks; games whose starting five had a duo: ${gameStartActive}/12`);

// ---- (E) codex completion from real pulls -------------------------------
const ARMS = [50, 150, 500];
const TRIALS = 12;
console.log(`---- (E) codex completion: real pullCard, ${TRIALS} trials per arm ----`);
const armResults = {};
for (const arm of ARMS) {
  const peopleCounts = [];
  const comboCounts = [];
  const perCombo = Object.fromEntries(DUO_COMBOS.map((c) => [c.id, 0]));
  for (let t = 0; t < TRIALS; t += 1) {
    const rng = seededStream(`bond-combo-s0|E|${arm}|${t}`);
    let gacha = freshGachaState();
    const owned = new Set();
    for (let pull = 0; pull < arm; pull += 1) {
      const out = pullCard({ pool: POOL, gacha, rng, ovrOf: overall });
      gacha = out.gacha;
      owned.add(String(out.player.bref || "").toLowerCase());
    }
    const fakeRoster = [...owned].map((bref) => ({ bref }));
    const duos = activeDuoIds(fakeRoster);
    peopleCounts.push(owned.size);
    comboCounts.push(duos.length);
    for (const id of duos) perCombo[id] += 1;
  }
  armResults[arm] = { peopleCounts, comboCounts, perCombo };
  console.log(
    `  ${arm} pulls: distinct people median ${median(peopleCounts)} (range ${Math.min(...peopleCounts)}–${Math.max(...peopleCounts)}), combos activatable median ${median(comboCounts)} / ${DUO_COMBOS.length} (range ${Math.min(...comboCounts)}–${Math.max(...comboCounts)})`,
  );
  console.log(
    `    per-combo trials with combo activatable: ${DUO_COMBOS.map((c) => `${c.id} ${perCombo[c.id]}/${TRIALS}`).join(", ")}`,
  );
}

// ---- checksum (single line; same args => same checksum) -----------------
let checksum = 0;
const mix = (v) => { checksum = (checksum * 31 + v) % 1000000007; };
for (const c of DUO_COMBOS) { mix(comboActive[c.id]); mix(comboMissingOne[c.id]); mix(comboMissingMore[c.id]); }
mix(fivesWithDuo); mix(totalDuos); mix(totalFamRaw); mix(fivesWithFam); mix(fivesWithBoth); mix(fivesSharedBref); mix(capBinds);
mix(famFull); mix(famTop10); mix(famTop8); mix(duoFull); mix(maxFamRawFull);
mix(totMissingOne); mix(totMissingMore);
for (const c of DUO_COMBOS) mix(gameTicksWith[c.id]);
mix(gameTicks); mix(gameTicksAny); mix(gameStartActive);
for (const arm of ARMS) {
  for (const v of armResults[arm].peopleCounts) mix(v);
  for (const v of armResults[arm].comboCounts) mix(v);
}
console.log(`checksum ${checksum} (same args => same checksum)`);
