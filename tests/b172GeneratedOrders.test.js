// B172: a generated card with no real numbers must not starve. Darius Brooks (generated PF, scoring 72 /
// defense 71 / rebound 84, no `raw`) took 0 FGA in 82 games at ~23 min/game: recommendPlayerOrders put him in
// the blue-collar pool (usage hustle / action crash / aggression lock_d (0.08) / hunt patient) because the volume
// guard was "real numbers only" (hasRealShotVolume), so a card with no `raw` could never pass it. The fix: the
// guard reads the shotTend proxy (shotAppetiteRatio's fallback) for cards without real numbers. For real cards
// the ratio IS the real volume, so the B35 guard is unchanged — pinned below both ways.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { recommendPlayerOrders, aggressionLevel } from "../js/engine/gameplan.js";
import { createRebornState, buildPlayerCard } from "../js/reborn/identity.js";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../js/reborn/season.js";
import { chooseFocus } from "../js/reborn/training.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

// A blue-collar-shaped big: scoring < 78, defense >= 70, rebound >= 60, apg < 5. `raw` is the real season when given.
const big = (extra = {}) => ({
  scoring: 72, defense: 71, rebound: 84, pass: 66, three: 60, mid: 60, paint: 70, speed: 55, steal: 75,
  threeTend: 30, paintTend: 50, midTend: 40, playPos: "PF", ...extra,
});

test("B172: Darius Brooks (generated, no raw) is no longer ordered hustle / lock_d", () => {
  const reborn = createRebornState("ts-s2", ROWS);
  const card = buildPlayerCard(reborn.identity, ROWS, { season: reborn.player.seasonYear });
  assert.equal(card.name, "Darius Brooks");
  assert.equal(card.raw, undefined, "the S0 starved hero really has no real numbers");
  const o = recommendPlayerOrders(card);
  assert.notEqual(o.usage, "hustle", "not a blue-collar hustle role");
  assert.notEqual(o.aggression, "lock_d", "not locked down to 0.08 aggression");
  assert.ok(aggressionLevel({ orders: o }) >= 0.25, `still willing to shoot (level ${aggressionLevel({ orders: o })})`);
});

test("B172: the real-card guard is unchanged — a real low-volume big still lands in the pool, a real scorer stays out", () => {
  // Mutombo 1995: 7.7 FGA in 37.8 mpg over 82 games -> ratio ~0.61: a putback-style center, still blue-collar.
  const mutombo = recommendPlayerOrders(big({ defense: 85, rebound: 88, raw: { mpg: 37.8, fga: 7.7, gp: 82, apg: 1 } }));
  assert.equal(mutombo.usage, "hustle");
  assert.equal(mutombo.aggression, "lock_d");
  // Gasol 2002: 13 FGA in 36 mpg -> ratio ~1.0: a real scorer, still out of the pool.
  const gasol = recommendPlayerOrders(big({ defense: 75, rebound: 80, raw: { mpg: 36, fga: 13, gp: 82, apg: 2 } }));
  assert.notEqual(gasol.usage, "hustle");
  assert.notEqual(gasol.aggression, "lock_d");
});

test("B172: a generated big whose tendency says he does not shoot still lands in the pool", () => {
  // shotTend 30 -> proxy ratio 0.5 < 0.9: the tendency IS evidence, and it says blue-collar.
  const o = recommendPlayerOrders(big({ scoring: 55, defense: 85, rebound: 92, shotTend: 30 }));
  assert.equal(o.usage, "hustle");
  assert.equal(o.aggression, "lock_d");
});

test("B172: Brooks takes shots in real games now (10-game season slice, trust 80 starter)", async () => {
  let reborn = createRebornState("ts-s2", ROWS);
  reborn.player.coachTrust = 80;
  const full = buildSeason(reborn, ROWS);
  // The `games` override is a test hook: a short schedule keeps the test fast, and it also skips the
  // rest-of-league advance (league only runs on the real schedule).
  const season = buildSeason(reborn, ROWS, { games: full.games.slice(0, 10) });
  let fga = 0;
  let min = 0;
  for (let g = 0; g < season.games.length; g++) {
    const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
    if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
    const out = await playGame(reborn, season, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
    fga += out.report.line.fga || 0;
    min += out.report.line.min || 0;
  }
  assert.ok(min > 100, `he actually played (${min.toFixed(1)} min in 10 games)`);
  assert.ok(fga > 0, `0 FGA in 10 games at ${min.toFixed(1)} min would be the B172 starvation again (got ${fga})`);
});
