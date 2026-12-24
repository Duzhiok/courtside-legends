// GM2-S3 (B276) measurement of the SHIPPED rule: on REAL simulated seasons, how often does a young man outside the top 8 ask for a chance
// (concerns() with kid === true), and is that harassment, a dead feature, or free morale? Whole league: every club plays on the engine's own
// rotation as if its owner never touched it, and each club is asked what the real rule would show that owner.
// Worst case for nagging: the owner turns every man down, so only the per-man cooldown holds him back. The farm test judges the promise exactly
// as offered (its own floor, per TEAM game, a game he sits counts 0) over the real window, with NO user action.
// REPORTED PER ERA ON PURPOSE: the engine's own rotation is era-dependent (1996/2004 plays the 9th-12th men ~14 a game, 2014 only ~10), so a
// pooled average hides a rule that is dormant in one era and noisy in another (the first calibration did exactly that).
// The constants came from gm2-develop-calibrate.mjs; this checks what the shipped rule really does with them.
// Usage: node scripts/measure/gm2-develop.mjs [seeds=4] [years=1996,2004,2014]
import { simUserNextGame } from "../../js/engine/season.js";
import { concerns, LOCKER_RULE, promisedMinutes, seasonMinutes, teamGames } from "../../js/career/lockerRoom.js";
import { realSeason } from "./lib/realSeason.mjs";

const SEEDS = Number(process.argv[2]) || 4;
const YEARS = (process.argv[3] || "1996,2004,2014").split(",").map(Number);
const FINAL = 70; // team games played per season
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
const share = (n, d) => (d ? `${(100 * n / d).toFixed(0)}%` : "-");
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const fixed = (n) => (Number.isFinite(n) ? n.toFixed(1) : "-");

/** One real season, whole league: what each club's owner would be shown (every talk turned down) and whether each asking kid's promise keeps itself. */
function measureSeason(st) {
  // Each club answers to its own owner: the season seen from that club's side (the rule reads the "user team" of the season it is given).
  const clubs = Object.keys(st.teams).map((teamId) => ({
    teamId, view: { ...st, userTeamId: teamId }, room: { talks: {}, promises: [] }, kidAsks: 0, kidMen: new Set(), minutesAsks: 0,
  }));
  const pending = [];
  const farm = [];
  for (;;) {
    for (const club of clubs) {
      const games = teamGames(club.view);
      for (const c of concerns(club.view, st.teams[club.teamId].players, club.room)) {
        club.room.talks[c.bref] = games; // turned down: only the cooldown holds him back
        if (!c.kid) { club.minutesAsks += 1; continue; }
        club.kidAsks += 1;
        if (club.kidMen.has(c.bref)) continue; // the farm test follows each man's first ask
        club.kidMen.add(c.bref);
        pending.push({ club, c, floor: promisedMinutes(c), min0: seasonMinutes(club.view, c), games0: games, due: games + LOCKER_RULE.windowGames });
      }
    }
    for (const item of pending) {
      if (item.done || teamGames(item.club.view) < item.due) continue;
      item.done = true;
      const mpg = (seasonMinutes(item.club.view, item.c) - item.min0) / (teamGames(item.club.view) - item.games0);
      farm.push({ kept: mpg >= item.floor, mpg });
    }
    if (teamGames(st) >= FINAL || !simUserNextGame(st)) break;
  }
  return { farm, clubSeasons: clubs.map(({ kidAsks, kidMen, minutesAsks }) => ({ kidAsks, kidMen: kidMen.size, minutesAsks })) };
}

console.log(`played to game ${FINAL}; every talk turned down (worst case for nagging); rule kid ${JSON.stringify(LOCKER_RULE.kid)}, promised floor ${promisedMinutes({ wanted: LOCKER_RULE.kid.expect })}, window ${LOCKER_RULE.windowGames} team games`);
for (const year of YEARS) {
  const clubSeasons = [];
  const farm = [];
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const season = measureSeason(realSeason(year, seed));
    clubSeasons.push(...season.clubSeasons);
    farm.push(...season.farm);
  }
  const kid = clubSeasons.map((x) => x.kidAsks);
  const men = clubSeasons.map((x) => x.kidMen);
  const base = clubSeasons.map((x) => x.minutesAsks);
  const mpgs = farm.map((f) => f.mpg);
  console.log(`\n== ${year}: ${SEEDS} real seasons, ${clubSeasons.length} club-seasons ==`);
  console.log(`  KID talk: club-seasons with at least one ${share(kid.filter((k) => k > 0).length, kid.length)}; asks per club-season mean ${fixed(mean(kid))}, p90 ${pct(kid, 0.9)}, max ${Math.max(...kid)}; different men mean ${fixed(mean(men))}, max ${Math.max(...men)}`);
  console.log(`  (the ordinary top-8 minutes talk for comparison: asks per club-season mean ${fixed(mean(base))}, p90 ${pct(base, 0.9)}, max ${Math.max(...base)})`);
  console.log(`  FARM TEST: ${farm.length} men asked; with nobody doing anything ${share(farm.filter((f) => f.kept).length, farm.length)} reach the promised floor (window minutes per team game p10/p50/p90 = ${fixed(pct(mpgs, 0.1))}/${fixed(pct(mpgs, 0.5))}/${fixed(pct(mpgs, 0.9))})`);
}
