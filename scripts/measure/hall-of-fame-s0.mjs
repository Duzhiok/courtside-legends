// B184 Hall of Fame qualification thresholds — S0 measurement ONLY.
// The retirement design (docs/implementation/reborn-retirement.md) says the Hall of Fame is
// "a threshold over the computed record (titles, awards, peak OVR, seasons), shown in the review.
// The thresholds need real distributions from the league's own history, not a guess."
// This script produces those distributions. It sets no thresholds and changes no production code.
//
// (a) Real history: every real person in js/data/roster.json (23,448 player-seasons, 1951-2025):
//     seasons played, career points (sum of gp*ppg — ppg is rounded to 1 decimal, so approximate),
//     peak OVR (overall(cardForRow(row)) — the same OVR the game shows for that card; formula
//     ratings for most rows, 2K-anchored for landmark seasons), titles (only 1976-2025, from
//     js/data/historicalSeasons.js championId matched against the row's team that season).
// (b) Simulated heroes: real Reborn careers to retirement through the real pipeline
//     (create -> 82 real games/season -> real league sim + real playoffs -> rollover -> retire,
//     see tests/rebornRetirement.test.js): 6 heroes x 8 seasons, trust evolving naturally,
//     weekly shooting training like scripts/measure/milestones-s0.mjs. 8 seasons is a long played
//     career (real median NBA career is ~4-5 seasons); the design sets no forced retirement age,
//     so careers are cut at 8 by measurement rule and career totals are a lower bound on a longer
//     career. A season whose team wins < 30 games skips the league sim (below the playoff line;
//     the observed 8th-seed win totals are reported so the margin is visible).
// (c) Candidate threshold shapes against both distributions, with qualification rates.
//
// Usage:
//   node scripts/measure/hall-of-fame-s0.mjs [--real]        # (a) only, fast
//   node scripts/measure/hall-of-fame-s0.mjs --hero <key> [seasons]   # one hero career -> /tmp JSON
//   node scripts/measure/hall-of-fame-s0.mjs --merge <json...>        # (c) from hero JSONs
//   node scripts/measure/hall-of-fame-s0.mjs --all            # (a) + all heroes + (c)
//
// Deterministic: same args print the same report (checksum at the end). Progress and timings go
// to stderr; stdout is the report only. The sim pipeline seeds its RNG from the hero seed
// (playGame: seed|year|index), so a hero re-run reproduces the same career; verify with
// `--hero <key> 1` twice and diff the JSON files.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { cardForRow, overall } from "../../js/data/players.js";
import { historicalSeason, listHistoricalYears } from "../../js/data/historicalSeasons.js";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { createRebornFromChoice } from "../../js/ui/reborn/creation.js";
import { newSpec } from "../../js/ui/reborn/customBuilder.js";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { rolloverSeason } from "../../js/reborn/contract.js";
import { advanceLeague, leagueStandings } from "../../js/reborn/league.js";
import { startPlayoffs } from "../../js/reborn/playoffs.js";
import { playPlayoffGame } from "../../js/reborn/playoffFlow.js";
import { retireCareer, seasonLines } from "../../js/reborn/retirement.js";
import { championships } from "../../js/reborn/honors.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const OUT_DIR = "/tmp/hall-of-fame-s0";
const SEASONS = 8;
const PLAYOFF_SKIP_WINS = 30; // below this a team cannot make the playoffs (validated in the report)

const HEROES = [
  { key: "hof-r1", kind: "random", seed: "hof-r1" },
  { key: "hof-r2", kind: "random", seed: "hof-r2" },
  { key: "hof-r3", kind: "random", seed: "hof-r3" },
  { key: "hof-c1", kind: "custom", seed: "hof-c1", archetype: "scorer" },
  { key: "hof-c2", kind: "custom", seed: "hof-c2", archetype: "playmaker" },
  { key: "hof-c3", kind: "custom", seed: "hof-c3", archetype: "allround" },
];

// ---------------------------------------------------------------- helpers
const pct = (sorted, p) => {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
  return sorted[i];
};
const q = (xs, p) => pct([...xs].sort((a, b) => a - b), p);
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (v == null || !Number.isFinite(v) ? "—" : (Math.round(v * 10) / 10).toFixed(1));
const rate = (n, d) => (d ? `${n}/${d} (${((100 * n) / d).toFixed(1)}%)` : "—");
let checksum = 0;
const add = (...vs) => { for (const v of vs) if (Number.isFinite(v)) checksum = (checksum + Math.round(v * 1000) * 31 + 7) % 1000000007; };

// ---------------------------------------------------------------- (a) real history
function realHistory() {
  const rowKeys = new Set();
  for (const r of ROWS) for (const k of Object.keys(r)) rowKeys.add(k);
  const champByYear = new Map();
  for (const y of listHistoricalYears()) {
    const s = historicalSeason(y);
    if (s?.championId) champByYear.set(Number(y), s.championId);
  }
  const byBref = new Map();
  for (const r of ROWS) {
    if (!byBref.has(r.bref)) byBref.set(r.bref, []);
    byBref.get(r.bref).push(r);
  }
  const sourceCount = {};
  const persons = [];
  for (const [bref, rs] of byBref) {
    let peakOvr = -1, peakSeason = null, peakSource = null;
    let pts = 0, gp = 0, titles = 0;
    const seasons = new Set();
    let titleSeasonsMeasurable = 0;
    for (const r of rs) {
      seasons.add(r.season);
      pts += (r.gp || 0) * (r.ppg || 0);
      gp += r.gp || 0;
      const card = cardForRow(r);
      sourceCount[card.ratingSource || "none"] = (sourceCount[card.ratingSource || "none"] || 0) + 1;
      const ovr = overall(card);
      if (ovr > peakOvr) { peakOvr = ovr; peakSeason = r.season; peakSource = card.ratingSource || null; }
      if (champByYear.has(r.season)) {
        titleSeasonsMeasurable += 1;
        if (r.team === champByYear.get(r.season)) titles += 1;
      }
    }
    persons.push({
      bref, name: rs[0].name, seasons: seasons.size, gp, pts: Math.round(pts),
      peakOvr, peakSeason, peakSource, titles, titleSeasonsMeasurable,
    });
  }
  return { persons, rowKeys: [...rowKeys].sort(), champYears: [...champByYear.keys()].sort((a, b) => a - b), sourceCount };
}

function distLine(label, xs) {
  const s = [...xs].sort((a, b) => a - b);
  add(...s);
  return `${label}: n=${s.length} mean=${f1(mean(s))} p10=${q(s, 10)} p25=${q(s, 25)} p50=${q(s, 50)} p75=${q(s, 75)} p90=${q(s, 90)} p95=${q(s, 95)} p99=${q(s, 99)} max=${s.at(-1)}`;
}

// ---------------------------------------------------------------- candidate shapes
const SHAPES = [
  ["S1 milestones (pts>=5000 OR titles>=2)", (p) => p.pts >= 5000 || p.titles >= 2],
  ["S2a peak-OVR+seasons (peak>=90 AND seasons>=10)", (p) => p.peakOvr >= 90 && p.seasons >= 10],
  ["S2b peak-OVR+seasons (peak>=88 AND seasons>=8)", (p) => p.peakOvr >= 88 && p.seasons >= 8],
  ["S2c peak-OVR+seasons (peak>=85 AND seasons>=10)", (p) => p.peakOvr >= 85 && p.seasons >= 10],
  ["S3a titles-first (titles>=2)", (p) => p.titles >= 2],
  ["S3b titles-first (titles>=1)", (p) => p.titles >= 1],
  ["S3c titles-first (titles>=3)", (p) => p.titles >= 3],
];

function printRealReport(real) {
  const { persons, rowKeys, champYears, sourceCount } = real;
  const lines = [];
  lines.push("== (a) REAL HISTORY: every real person in js/data/roster.json ==");
  lines.push(`rows=${ROWS.length} persons=${persons.length} row keys: ${rowKeys.join(",")}`);
  lines.push(`champion data: ${champYears[0]}-${champYears.at(-1)} (${champYears.length} seasons, js/data/historicalSeasons.js championId). Titles before ${champYears[0]} are UNMEASURABLE from this source; no awards (MVP/All-Star) field exists in any roster row.`);
  lines.push(`OVR source per row: ${Object.entries(sourceCount).map(([k, v]) => `${k}=${v}`).join(", ")} (overall(cardForRow(row)) — the same OVR the game shows; "anchor" = 2K-anchored landmark season, "formula" = derived from the stat line).`);
  lines.push(distLine("seasons played (all)", persons.map((p) => p.seasons)));
  lines.push(distLine("career pts, regular season, gp*ppg approx (all)", persons.map((p) => p.pts)));
  lines.push(distLine("peak OVR (all)", persons.map((p) => p.peakOvr)));
  lines.push(distLine("titles, 1976-2025 only (all)", persons.map((p) => p.titles)));
  const long = persons.filter((p) => p.seasons >= 10);
  const mid = persons.filter((p) => p.seasons >= 5);
  lines.push(`-- long careers (seasons>=10): n=${long.length} --`);
  lines.push(distLine("  career pts (10+ seasons)", long.map((p) => p.pts)));
  lines.push(distLine("  peak OVR (10+ seasons)", long.map((p) => p.peakOvr)));
  lines.push(distLine("  titles (10+ seasons)", long.map((p) => p.titles)));
  lines.push("-- cutoff counts (all persons) --");
  for (const [label, pred] of [
    ["pts>=1000", (p) => p.pts >= 1000], ["pts>=2500", (p) => p.pts >= 2500],
    ["pts>=5000", (p) => p.pts >= 5000], ["pts>=10000", (p) => p.pts >= 10000],
    ["pts>=20000", (p) => p.pts >= 20000], ["seasons>=10", (p) => p.seasons >= 10],
    ["seasons>=15", (p) => p.seasons >= 15], ["peakOvr>=85", (p) => p.peakOvr >= 85],
    ["peakOvr>=90", (p) => p.peakOvr >= 90], ["peakOvr>=95", (p) => p.peakOvr >= 95],
    ["titles>=1", (p) => p.titles >= 1], ["titles>=2", (p) => p.titles >= 2],
    ["titles>=3", (p) => p.titles >= 3],
  ]) lines.push(`  ${label}: ${rate(persons.filter(pred).length, persons.length)}`);
  lines.push("-- candidate shapes, qualification rate --");
  for (const [label, pred] of SHAPES) {
    lines.push(`  ${label}: all=${rate(persons.filter(pred).length, persons.length)} | 5+ seasons=${rate(mid.filter(pred).length, mid.length)} | 10+ seasons=${rate(long.filter(pred).length, long.length)}`);
  }
  return lines;
}

// ---------------------------------------------------------------- (b) simulated heroes
function makeHero(def) {
  if (def.kind === "random") return createRebornState(def.seed, ROWS);
  const spec = { ...newSpec({ origin: "rookie", archetype: def.archetype }), name: `HoF ${def.archetype}`, age: 19 };
  return createRebornFromChoice({ seed: def.seed, rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec } });
}

async function playSeason(reborn) {
  const season = buildSeason(reborn, ROWS);
  for (let g = 0; g < season.games.length; g++) {
    const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
    if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
    const out = await playGame(reborn, season, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
  }
  return reborn;
}

function seasonSummary(reborn, year) {
  const log = (reborn.player.seasonLog || []).filter((e) => e.year === year && !e.po);
  const played = log.filter((e) => (e.min || 0) > 0);
  return {
    year, team: reborn.player.teamId,
    gp: played.length, min: played.reduce((s, e) => s + (e.min || 0), 0),
    pts: played.reduce((s, e) => s + (e.pts || 0), 0),
    wins: log.filter((e) => e.won).length,
    trust: reborn.player.coachTrust, role: reborn.player.rotationRole,
    ovr: reborn.player.seasonSnapshots?.[year]?.ovr ?? null,
  };
}

async function playPlayoffs(reborn, year) {
  const teamId = reborn.player.teamId;
  const wins = (reborn.player.seasonLog || []).filter((e) => e.year === year && !e.po && e.won).length;
  if (wins < PLAYOFF_SKIP_WINS) return { reborn, po: { skipped: true, wins, reason: `team ${wins}-${82 - wins}, below the ${PLAYOFF_SKIP_WINS}-win skip line` } };
  advanceLeague(reborn, ROWS, { year });
  const st = leagueStandings(reborn, year);
  const eighth = [...st.east.slice(0, 8), ...st.west.slice(0, 8)].map((id) => st.rows[id].w);
  const eighthMin = Math.min(...eighth);
  const inField = st.east.slice(0, 8).includes(teamId) || st.west.slice(0, 8).includes(teamId);
  if (!inField) return { reborn, po: { missed: true, wins, seed: null, eighthMin } };
  reborn.playoffs = startPlayoffs(st, { year, userId: teamId });
  const seed = reborn.playoffs.seedOf[teamId] ?? null;
  let games = 0;
  for (;;) {
    const out = await playPlayoffGame(reborn, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
    games += 1;
    if (games > 40) break;
  }
  const poGames = (reborn.player.seasonLog || []).filter((e) => e.year === year && e.po);
  return { reborn, po: { status: reborn.playoffs?.status ?? null, wins, seed, games, poPts: poGames.reduce((s, e) => s + (e.pts || 0), 0), eighthMin } };
}

async function runHero(def, seasons) {
  let reborn = makeHero(def);
  const startCard = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: reborn.player.seasonYear });
  const hero = {
    key: def.key, kind: def.kind, seed: def.seed, archetype: def.archetype ?? null,
    name: reborn.identity.name ?? null, nameEn: reborn.identity.nameEn ?? null,
    pos: reborn.identity.pos ?? null, startTeam: reborn.player.teamId,
    startYear: reborn.player.seasonYear, startOvr: overall(startCard), startTrust: reborn.player.coachTrust,
    seasons: [], eighthSeedWinsObserved: [],
  };
  for (let k = 0; k < seasons; k++) {
    const year = reborn.player.seasonYear;
    reborn = await playSeason(reborn);
    const { reborn: afterPo, po } = await playPlayoffs(reborn, year);
    reborn = afterPo;
    reborn = rolloverSeason(reborn, { players: ROWS }).reborn;
    const s = seasonSummary(reborn, year);
    // The rollover wrote the closing season's snapshot; read the OVR from it.
    s.ovr = reborn.player.seasonSnapshots?.[year]?.ovr ?? s.ovr;
    s.playoffs = po;
    if (po.eighthMin != null) hero.eighthSeedWinsObserved.push(po.eighthMin);
    hero.seasons.push(s);
    console.error(`[${def.key}] season ${year} done: ${s.gp} gp, ${s.pts} pts, team ${s.wins} wins, trust ${s.trust}, ovr ${s.ovr}, po ${po.status || (po.skipped ? "skipped" : po.missed ? "missed" : "?")}`);
    if (s.gp === 0 && k > 0) { hero.stoppedEarly = `no games in ${year} (cut/no team)`; break; }
  }
  const lastYear = hero.seasons.at(-1)?.year;
  const retired = retireCareer(reborn, { players: ROWS, year: lastYear }).retired;
  const lines = seasonLines(reborn);
  hero.retired = {
    seasonsPlayed: retired.seasonsPlayed,
    totalsPts: retired.totals.pts, // game definition: regular season + playoffs
    rsPts: lines.reduce((s, l) => s + l.pts, 0), // regular-season only, comparable to real history
    playoffGames: retired.totals.playoffGames,
    peakOvr: retired.ovr.peak, peakYear: retired.ovr.peakYear,
    retireOvr: retired.ovr.retire, age: retired.age,
    titles: championships(retired).length,
    finals: (retired.honors || []).filter((h) => h.type === "finalist").length,
    teams: retired.teams, unknown: retired.unknown,
  };
  hero.ovrByYear = hero.seasons.map((s) => s.ovr);
  return hero;
}

function printHeroesReport(heroes) {
  const lines = [];
  lines.push(`== (b) SIMULATED HEROES: ${heroes.length} real careers to retirement, ${SEASONS}-season cap ==`);
  lines.push("Trust evolves naturally (no resets); weekly shooting training; random heroes start at trust 25, custom age-19 rookies at trust 25. Careers cut at 8 seasons by measurement rule — totals are a lower bound on a longer career.");
  for (const h of heroes) {
    const r = h.retired;
    add(r.seasonsPlayed, r.totalsPts, r.rsPts, r.playoffGames, r.peakOvr ?? 0, r.titles, r.finals);
    lines.push(`- ${h.key} (${h.kind}${h.archetype ? "/" + h.archetype : ""}): ${h.name || "?"} ${h.pos || ""}, ${h.startTeam} ${h.startYear}, start OVR ${h.startOvr} -> peak OVR ${r.peakOvr} (${r.peakYear}), retire OVR ${r.retireOvr} age ${r.age}; ${r.seasonsPlayed} seasons, RS pts ${r.rsPts}, total pts ${r.totalsPts} (incl ${r.playoffGames} playoff games), titles ${r.titles}, finals ${r.finals}, teams ${r.teams.join(",") || "—"}; OVR by year ${h.ovrByYear.join(",")}; pts by year ${h.seasons.map((s) => s.pts).join(",")}${h.stoppedEarly ? `; STOPPED EARLY: ${h.stoppedEarly}` : ""}${h.failed ? `; FAILED: ${h.failed}` : ""}`);
  }
  const rs = heroes.map((h) => h.retired.rsPts);
  const pk = heroes.map((h) => h.retired.peakOvr).filter(Number.isFinite);
  const tt = heroes.map((h) => h.retired.titles);
  lines.push(distLine("heroes: RS career pts", rs));
  lines.push(distLine("heroes: peak OVR", pk));
  lines.push(distLine("heroes: titles", tt));
  lines.push(`heroes: 8th-seed win totals observed across fully-simmed seasons: min=${Math.min(...heroes.flatMap((h) => h.eighthSeedWinsObserved))} (skip line is ${PLAYOFF_SKIP_WINS} wins; margin = min - ${PLAYOFF_SKIP_WINS}). Seasons skipped by the rule: ${heroes.flatMap((h) => h.seasons).filter((s) => s.playoffs?.skipped).length}; missed playoffs after a full sim: ${heroes.flatMap((h) => h.seasons).filter((s) => s.playoffs?.missed).length}.`);
  lines.push("-- candidate shapes, qualification rate (heroes use RS pts, comparable to real history) --");
  const asPop = heroes.map((h) => ({ seasons: h.retired.seasonsPlayed, pts: h.retired.rsPts, peakOvr: h.retired.peakOvr, titles: h.retired.titles }));
  for (const [label, pred] of SHAPES) lines.push(`  ${label}: heroes=${rate(asPop.filter(pred).length, asPop.length)}`);
  lines.push("-- seasons-to-threshold at the heroes' measured scoring rate (extrapolation, labelled as such) --");
  const medPtsPerSeason = q(rs.map((_, i) => rs[i] / heroes[i].retired.seasonsPlayed), 50);
  lines.push(`  median hero scores ${f1(medPtsPerSeason)} RS pts/season; at that rate 5,000 pts takes ${(5000 / medPtsPerSeason).toFixed(1)} seasons, 10,000 takes ${(10000 / medPtsPerSeason).toFixed(1)} seasons.`);
  return lines;
}

// ---------------------------------------------------------------- modes
const args = process.argv.slice(2);
const mode = args[0] || "--real";

if (mode === "--real" || mode === "--all") {
  const real = realHistory();
  const lines = printRealReport(real);
  if (mode === "--real") {
    console.log(lines.join("\n"));
    console.log(`checksum=${checksum}`);
    process.exit(0);
  }
  // --all: real report first, then heroes, then merge. Hero JSONs are the durable record.
  mkdirSync(OUT_DIR, { recursive: true });
  const heroes = [];
  for (const def of HEROES) {
    try {
      const hero = await runHero(def, SEASONS);
      const file = `${OUT_DIR}/${def.key}.json`;
      writeFileSync(file, `${JSON.stringify(hero, null, 2)}\n`);
      console.error(`[${def.key}] wrote ${file}`);
      heroes.push(hero);
    } catch (err) {
      // One hero failing must not lose the other five in a multi-hour run: record and continue.
      console.error(`[${def.key}] FAILED: ${err?.message || err}`);
      heroes.push({ key: def.key, kind: def.kind, seed: def.seed, archetype: def.archetype ?? null, failed: String(err?.message || err), seasons: [], eighthSeedWinsObserved: [], retired: { seasonsPlayed: 0, totalsPts: 0, rsPts: 0, playoffGames: 0, peakOvr: null, peakYear: null, retireOvr: null, age: null, titles: 0, finals: 0, teams: [], unknown: [] }, ovrByYear: [] });
    }
  }
  console.log([...lines, ...printHeroesReport(heroes)].join("\n"));
  console.log(`checksum=${checksum}`);
} else if (mode === "--hero") {
  const key = args[1];
  const def = HEROES.find((h) => h.key === key);
  if (!def) { console.error(`unknown hero ${key}; known: ${HEROES.map((h) => h.key).join(", ")}`); process.exit(2); }
  const seasons = Number(args[2]) || SEASONS;
  mkdirSync(OUT_DIR, { recursive: true });
  const hero = await runHero(def, seasons);
  const file = `${OUT_DIR}/${key}.json`;
  writeFileSync(file, `${JSON.stringify(hero, null, 2)}\n`);
  add(hero.retired.seasonsPlayed, hero.retired.totalsPts, hero.retired.rsPts, hero.retired.peakOvr ?? 0, hero.retired.titles);
  console.log(`hero ${key}: ${hero.retired.seasonsPlayed} seasons, RS pts ${hero.retired.rsPts}, peak OVR ${hero.retired.peakOvr}, titles ${hero.retired.titles} -> ${file}`);
  console.log(`checksum=${checksum}`);
} else if (mode === "--merge") {
  const files = args.slice(1);
  if (!files.length) { console.error("usage: --merge <hero json...>"); process.exit(2); }
  const heroes = files.map((f) => JSON.parse(readFileSync(f, "utf8")));
  const lines = printHeroesReport(heroes);
  console.log(lines.join("\n"));
  console.log(`checksum=${checksum}`);
} else {
  console.error(`unknown mode ${mode}`);
  process.exit(2);
}
