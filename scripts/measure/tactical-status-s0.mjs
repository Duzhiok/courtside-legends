// Tactical status S0: is a starter a core? What moves the ball to the hero,
// and does autonomy move it at all (tactical-status-design.md §6).
// Three parts, all on real code, nothing re-implemented:
//
//   (A) full real seasons (playGame, real GameSim — the contract-negotiation
//       S0 harness): hero FGA/36 + pts/game by ROLE (garbage / bench /
//       rotation / starter). If FGA/36 is flat across roles, the role buys
//       minutes only, not touches — starter != core. Compared against the
//       hero card's real FGA/36 (the shotAppetite source).
//   (B) paired direct-sim games (the takeover-playmaking.mjs pattern): the
//       same game with the hero held as the offense focus for the whole game
//       (setOffenseFocus, the x2.05 lever) vs not. Prices "run the offense
//       through me" — the one lever #8 could hold for a season. The auto
//       offense (managedOffensePlan) may still override the focus when
//       chasing / hot, so the measured effect is the net effect, noted.
//   (C) paired full seasons, autonomy 0 vs 80 (same seeds): hero usage.
//       Autonomy's only channels in silent play are teammate-request
//       acceptance rolls (season.js via acceptanceChance) — if the two arms
//       are identical, autonomy is ask-only by construction.
//
// Heroes (A/C): N fresh random-destiny Reborn states (createRebornState),
// one full 82-game season each at trust 25 (camp/fringe) and trust 80
// (starter). Hero (B): Scottie Pippen, CHI 1996 — a real second option, so
// the focus lever has room to show; opponent SEA 1996.
//
// Usage: node scripts/measure/tactical-status-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksums at the end).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK, driveGame } from "../../js/reborn/season.js";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ["ts-s1", "ts-s2", "ts-s3"];
const TRUSTS = [25, 80];
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const meanGame = (xs) => { const f = xs.filter(Number.isFinite); return f.length ? f1(avg(f)) : "—"; };

// ---- Part A + C: full seasons -------------------------------------------
async function playSeason(seed, startTrust, autonomy) {
  let reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = startTrust;
  if (autonomy != null) reborn.player.autonomy = autonomy;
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

function byRole(log) {
  // Group by tgt (the target minutes the coach aimed for that game), NOT
  // by e.role: the log's role is roleAfter (trust after the game), so a
  // garbage-time game that dropped trust below 15 would read as "dnp"
  // with minutes played. tgt is ROLE_MINUTES[role at game time].
  const TGT_ROLE = { 0: "dnp", 4: "garbage", 10: "bench", 18: "rotation", 30: "starter" };
  const roles = {};
  for (const e of log) {
    const r = TGT_ROLE[e.tgt] || e.role || "unknown";
    const b = (roles[r] ||= { games: 0, played: 0, min: 0, pts: 0, fga: 0, started: 0 });
    b.games += 1;
    if ((e.min || 0) > 0) {
      b.played += 1;
      b.min += e.min; b.pts += e.pts || 0; b.fga += e.fga || 0;
      if (e.started) b.started += 1;
    }
  }
  return roles;
}

// PART env: run one part only (A / C / B) — the full run is A+C+B.
const PART = (process.env.PART || "ACB").toUpperCase();

let checksumA = 0;
if (PART.includes("A")) {
for (const startTrust of TRUSTS) {
  const perSeed = [];
  for (const seed of seeds) {
    const reborn = await playSeason(seed, startTrust, null);
    const log = reborn.player.seasonLog || [];
    const roles = byRole(log);
    // The card's own real shot volume — the shotAppetite source for this hero.
    const card = buildPlayerCard(reborn.identity, ROWS, { season: reborn.player.seasonYear });
    const raw = card.raw || {};
    const realPer36 = (Number(raw.mpg) || 0) > 0 ? (Number(raw.fga) / Number(raw.mpg)) * 36 : null;
    const tot = { min: 0, fga: 0, pts: 0, played: 0 };
    for (const e of log) if ((e.min || 0) > 0) { tot.min += e.min; tot.fga += e.fga || 0; tot.pts += e.pts || 0; tot.played += 1; }
    checksumA = (checksumA + log.reduce((s, e) => s + (e.fga || 0) * 31 + (e.min || 0) * 7 + (e.pts || 0) * 3, 0)) % 1000000007;
    // A hero who played a full season without a single shot is not a usage
    // data point — he is the starved-orders case (see design §7). Flag him
    // and keep him out of the pooled by-role table.
    const starved = tot.played > 0 && tot.fga === 0;
    const line = Object.entries(roles).map(([r, b]) => {
      const per36 = b.min > 0 ? (b.fga / b.min) * 36 : null;
      return `${r} ${b.played}g ${f1(b.min / Math.max(1, b.played))}min ${f1(b.pts / Math.max(1, b.played))}pts ${f1(b.fga / Math.max(1, b.played))}fga FGA/36 ${per36 == null ? "—" : f1(per36)}`;
    }).join(" | ");
    perSeed.push({ roles, tot, realPer36, starved });
    console.log(`${seed} start=${startTrust}: played=${tot.played} card real FGA/36=${realPer36 == null ? "—" : f1(realPer36)} season FGA/36=${tot.min ? f1((tot.fga / tot.min) * 36) : "—"}${starved ? " STARVED (0 FGA all season — orders case, excluded from pooled table)" : ""}`);
    console.log(`  by role (tgt): ${line}`);
  }
  const pooled = perSeed.filter((a) => !a.starved);
  const allRoles = {};
  for (const { roles } of pooled) for (const [r, b] of Object.entries(roles)) {
    const a = (allRoles[r] ||= { played: 0, min: 0, pts: 0, fga: 0 });
    a.played += b.played; a.min += b.min; a.pts += b.pts; a.fga += b.fga;
  }
  console.log(`---- start=${startTrust} (${pooled.length} non-starved seasons): FGA/36 by role (pooled): ${Object.entries(allRoles).map(([r, b]) => `${r} ${b.played}g ${f1((b.fga / Math.max(1, b.min)) * 36)}`).join(" | ")}`);
  console.log(`  card real FGA/36 mean ${f1(avg(perSeed.map((a) => a.realPer36).filter(Number.isFinite)))} vs measured season FGA/36 mean ${f1(avg(pooled.map((a) => (a.tot.fga / Math.max(1, a.tot.min)) * 36)))}`);
}
console.log(`checksum A ${checksumA} (same args => same checksum)`);
}

// ---- Part C: autonomy 0 vs 80, same seeds, trust 25 ----------------------
let checksumC0 = 0; let checksumC80 = 0;
if (PART.includes("C")) {
for (const seed of seeds) {
  const rows = [];
  for (const autonomy of [0, 80]) {
    const reborn = await playSeason(seed, 25, autonomy);
    const log = reborn.player.seasonLog || [];
    const tot = { min: 0, fga: 0, pts: 0, played: 0 };
    for (const e of log) if ((e.min || 0) > 0) { tot.min += e.min; tot.fga += e.fga || 0; tot.pts += e.pts || 0; tot.played += 1; }
    const cs = log.reduce((s, e) => s + (e.fga || 0) * 31 + (e.min || 0) * 7 + (e.pts || 0) * 3, 0) % 1000000007;
    if (autonomy === 0) checksumC0 = (checksumC0 + cs) % 1000000007; else checksumC80 = (checksumC80 + cs) % 1000000007;
    rows.push({ autonomy, ...tot, fga36: tot.min ? (tot.fga / tot.min) * 36 : null });
  }
  const [a0, a80] = rows;
  console.log(`${seed} autonomy 0 vs 80: played ${a0.played}/${a80.played} pts ${a0.pts}/${a80.pts} fga ${a0.fga}/${a80.fga} FGA/36 ${f1(a0.fga36)}/${f1(a80.fga36)}`);
}
console.log(`checksum C autonomy0 ${checksumC0} autonomy80 ${checksumC80} (equal => autonomy moves nothing in silent play)`);
}

// ---- Part B: whole-game focus on the hero, paired games ------------------
const GAMES = 80;
if (PART.includes("B")) {
const HERO_NAME = "Scottie Pippen";
async function playFocused(seed, focus) {
  const home = realTeam("CHI", 1996);
  const away = realTeam("SEA", 1996);
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(seed)), onEvent() {}, onTick() {}, onEnd() {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true });
  const id = sim.home.roster.find((p) => p.name === HERO_NAME)?.id;
  if (!id) return null;
  if (focus) sim.setOffenseFocus(id);
  await driveGame(sim, id, {});
  const me = sim.home.roster.find((p) => p.id === id);
  const teamFga = sim.home.roster.reduce((s, p) => s + (Number(p.stats?.fga) || 0), 0);
  const teamPts = sim.score.home;
  return {
    fga: Number(me.stats?.fga) || 0,
    pts: Number(me.stats?.pts) || 0,
    min: Number(me.stats?.min) || 0,
    share: teamFga ? (Number(me.stats?.fga) || 0) / teamFga : 0,
    teamPts, oppPts: sim.score.away,
    focusHeld: sim.offenseFocusId === id,
  };
}
const mean = (a) => a.reduce((t, v) => t + v, 0) / (a.length || 1);
const variance = (a) => { const m = mean(a); return a.reduce((t, v) => t + (v - m) ** 2, 0) / Math.max(1, a.length - 1); };
const se = (a, b) => Math.sqrt((variance(a) / a.length) + (variance(b) / b.length));
const d = (on, off, k) => mean(on.map((r) => r[k])) - mean(off.map((r) => r[k]));
const s = (on, off, k) => se(on.map((r) => r[k]), off.map((r) => r[k]));
const fmt = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}`;
const on = [], off = [];
for (let g = 0; g < GAMES; g++) {
  const seed = `tkst-b-${g}`;
  const a = await playFocused(seed, true);
  const b = await playFocused(seed, false);
  if (a) on.push(a);
  if (b) off.push(b);
}
console.log(`whole-game focus on ${HERO_NAME} (CHI 1996), ${GAMES} paired games vs SEA 1996 (focus still held at end: ${on.filter((r) => r.focusHeld).length}/${on.length})`);
console.log(`  hero FGA ${f2(mean(on.map((r) => r.fga)))} vs ${f2(mean(off.map((r) => r.fga)))}  diff ${fmt(d(on, off, "fga"))} (±${s(on, off, "fga").toFixed(2)})`);
console.log(`  hero FGA share ${f2(mean(on.map((r) => r.share)) * 100)}% vs ${f2(mean(off.map((r) => r.share)) * 100)}%  diff ${fmt(d(on, off, "share") * 100)}pp (±${(s(on, off, "share") * 100).toFixed(2)}pp)`);
console.log(`  hero pts ${f2(mean(on.map((r) => r.pts)))} vs ${f2(mean(off.map((r) => r.pts)))}  diff ${fmt(d(on, off, "pts"))} (±${s(on, off, "pts").toFixed(2)})`);
console.log(`  team pts ${f2(mean(on.map((r) => r.teamPts)))} vs ${f2(mean(off.map((r) => r.teamPts)))}  diff ${fmt(d(on, off, "teamPts"))} (±${s(on, off, "teamPts").toFixed(2)})   opp pts ${fmt(d(on, off, "oppPts"))} (±${s(on, off, "oppPts").toFixed(2)})`);
const checksumB = (on.reduce((t, r) => t + r.fga * 31 + r.pts * 7, 0) + off.reduce((t, r) => t + r.fga * 31 + r.pts * 7, 0)) % 1000000007;
console.log(`checksum B ${checksumB} (same args => same checksum)`);
}
