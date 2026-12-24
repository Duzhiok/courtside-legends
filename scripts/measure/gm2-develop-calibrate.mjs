// GM2-S3 (B276) CALIBRATION: on REAL simulated seasons, who is a "young man who wants to grow" on a real roster, how much does the engine's own
// rotation play him, and -- the farm test -- how many of the men a rule would flag would reach a promised floor ON THEIR OWN (no user action)?
// A promise that most flagged men keep for free is free morale, so the floor must sit above what the engine drifts to by itself.
// Whole league (all 30 clubs, real rotation, nobody manages anything), snapshots at a few checkpoints, outcome read 12 team games later.
// CAUTION: this pools 1996/2004/2014, and that hid an era effect: the engine's own rotation plays the 9th-12th men ~14 a game in 1996/2004 but ~10 in
// 2014, so the "13% of flagged men keep a floor of 8 unaided" and the p10 of 7.3 below come from 2014 alone. It picked maxAge (22) and the floor (12 - 4 = 8);
// the TRIGGER (first 8, now 6) was re-chosen per era from the real rule in gm2-develop.mjs, which is the measurement to trust.
// Usage: node scripts/measure/gm2-develop-calibrate.mjs [seeds=6] [years=1996,2004,2014]
import { overall } from "../../js/data/players.js";
import { resolvedAge } from "../../js/data/playerAge.js";
import { simUserNextGame } from "../../js/engine/season.js";
import { playerNeeds } from "../../js/engine/playerNeeds.js";
import { realSeason } from "./lib/realSeason.mjs";

const SEEDS = Number(process.argv[2]) || 6;
const YEARS = (process.argv[3] || "1996,2004,2014").split(",").map(Number);
const CHECKPOINTS = [15, 25, 35];
const WINDOW = 12;
const MAX_AGE = [21, 22, 23];
const TRIGGERS = [4, 6, 8];
const FLOORS = [4, 6, 8, 10];

const row = (st, teamId, player) => st.playerSeason?.[`${teamId}:${player.id}`]?.stats || {};
const games = (st, teamId) => (st.standings[teamId]?.w || 0) + (st.standings[teamId]?.l || 0);
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const share = (n, d) => (d ? `${(100 * n / d).toFixed(0)}%` : "-");

/** Everyone on a real roster who is young and whose own character stands out for wanting to grow, with where he sits and what he plays. */
function kidsOf(st, teamId, maxAge) {
  const ranked = [...st.teams[teamId].players].sort((a, b) => overall(b) - overall(a) || String(a.bref).localeCompare(String(b.bref)));
  return ranked.flatMap((player, rank) => {
    if (resolvedAge(player) > maxAge || (Number(player.injuredGames) || 0) > 0) return [];
    if (!playerNeeds(player, { overall: overall(player) }).focus.includes("development")) return [];
    const stats = row(st, teamId, player);
    const gp = Number(stats.gp) || 0;
    const min = Number(stats.min) || 0;
    return [{ id: player.id, rank, gp, min, atGames: games(st, teamId), perPlayed: gp ? min / gp : 0 }];
  });
}

const sample = {}; // maxAge -> {clubs, kids, kidsOutside8, byCheckpoint: {g: [{...kid, windowMpg}]}}
for (const age of MAX_AGE) sample[age] = { clubs: 0, kids: 0, outside8: 0, perClub: [], snaps: [] };

let seasons = 0;
for (const year of YEARS) {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const st = realSeason(year, seed);
    seasons += 1;
    const pending = []; // {age, teamId, kid, minAtSnap, gamesAtSnap}
    for (;;) {
      const userGames = games(st, st.userTeamId);
      if (CHECKPOINTS.includes(userGames) && !pending.some((p) => p.g === userGames)) {
        for (const teamId of Object.keys(st.teams)) {
          for (const age of MAX_AGE) {
            const kids = kidsOf(st, teamId, age);
            if (userGames === CHECKPOINTS[0]) {
              sample[age].clubs += 1;
              sample[age].kids += kids.length;
              sample[age].outside8 += kids.filter((k) => k.rank >= 8).length;
              sample[age].perClub.push(kids.length);
            }
            for (const kid of kids) pending.push({ g: userGames, due: userGames + WINDOW, age, teamId, kid });
          }
        }
      }
      for (const item of pending) {
        if (item.done || userGames < item.due) continue;
        const player = st.teams[item.teamId].players.find((p) => p.id === item.kid.id);
        if (player) {
          const elapsed = games(st, item.teamId) - item.kid.atGames;
          const minutes = (Number(row(st, item.teamId, player).min) || 0) - item.kid.min;
          sample[item.age].snaps.push({ ...item.kid, checkpoint: item.g, windowMpg: elapsed > 0 ? minutes / elapsed : 0 });
        }
        item.done = true;
      }
      if (userGames >= CHECKPOINTS[CHECKPOINTS.length - 1] + WINDOW || !simUserNextGame(st)) break;
    }
  }
}

console.log(`${seasons} real seasons (${YEARS.join("/")} x ${SEEDS} seeds), whole league, nobody manages anything; window ${WINDOW} team games`);
for (const age of MAX_AGE) {
  const s = sample[age];
  console.log(`\n== young = age <= ${age} and "wants to grow" in his own focus ==`);
  console.log(`clubs: ${s.clubs}; such men per club: mean ${(s.kids / s.clubs).toFixed(2)}, p10 ${pct(s.perClub, 0.1)}, median ${pct(s.perClub, 0.5)}, p90 ${pct(s.perClub, 0.9)}; clubs with none: ${share(s.perClub.filter((n) => n === 0).length, s.clubs)}; outside the top 8 (the minutes talk never covers them): ${share(s.outside8, s.kids)} of them`);
  for (const g of CHECKPOINTS) {
    const at = s.snaps.filter((k) => k.checkpoint === g && k.rank >= 8);
    console.log(`  at game ${g}, outside the top 8 (n=${at.length}): minutes per game PLAYED p10/p50/p90 = ${pct(at.map((k) => k.perPlayed), 0.1).toFixed(1)}/${pct(at.map((k) => k.perPlayed), 0.5).toFixed(1)}/${pct(at.map((k) => k.perPlayed), 0.9).toFixed(1)}; never played yet: ${share(at.filter((k) => k.gp === 0).length, at.length)}`);
  }
  console.log(`  FARM TEST (flag = outside the top 8, per-game-played minutes below T at the snapshot; then the next ${WINDOW} team games with NO user action):`);
  for (const t of TRIGGERS) {
    const flagged = s.snaps.filter((k) => k.rank >= 8 && k.perPlayed < t);
    const cells = FLOORS.map((f) => `floor ${f}: ${share(flagged.filter((k) => k.windowMpg >= f).length, flagged.length)} keep it unaided`).join("  |  ");
    console.log(`   T<${t} (flagged ${flagged.length} man-snapshots, window mpg p50 ${pct(flagged.map((k) => k.windowMpg), 0.5).toFixed(1)}, p90 ${pct(flagged.map((k) => k.windowMpg), 0.9).toFixed(1)}): ${cells}`);
  }
}
