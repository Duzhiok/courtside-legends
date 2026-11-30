// A fixed-seed fingerprint of the real engine through the Reborn season: 4 seeds x N games, every report hashed. Run it before and after a change to the
// shared GameSim; the same hash means the default path is bit-for-bit the same (the proof an experimental seam owes before it ships).
// Usage: node scripts/measure/engine-fingerprint.mjs [games=12]
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const games = Number(process.argv[2]) || 12;
const all = createHash("sha1");
for (const seed of ["fp-1", "fp-2", "fp-3", "fp-4"]) {
  let reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = 80; // a starter: he plays, so the possession start is exercised for him
  const season = buildSeason(reborn, ROWS, { league: false });
  const one = createHash("sha1");
  for (let i = 0; i < games; i++) {
    const out = await playGame(reborn, season, ROWS, { participation: null });
    if (!out) break;
    reborn = out.reborn;
    season.index += 1;
    one.update(JSON.stringify(out.report));
  }
  const digest = one.digest("hex");
  console.log(seed, digest.slice(0, 12));
  all.update(digest);
}
console.log("ALL", all.digest("hex").slice(0, 16));
