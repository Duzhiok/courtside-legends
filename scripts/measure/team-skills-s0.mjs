// Task E (active-skills-design.md §11), the semantic that needed a call: in a live game the owners' random signature procs are OFF and the
// autopilot fires in their place (option A). Paired seeds, three arms, the home side is "you":
//   base   the game as it is (random procs)
//   off    procs OFF, nobody fires          -> what turning the random procs off costs by itself
//   auto   procs OFF + the autopilot fires  -> option A as it would ship, with nobody clicking
// Usage: node scripts/measure/team-skills-s0.mjs [games=300] [years=1996,2016]
import { buildGame, driveGame, mean } from "./lib/coachGames.mjs";
import { createLiveSkills } from "../../js/engine/liveSkills.js";
import { signatureOption } from "../../js/reborn/agency.js";
import { signaturesOf } from "../../js/reborn/signature.js";

const GAMES = Number(process.argv[2]) || 300;
const YEARS = (process.argv[3] || "1996,2016").split(",").map(Number);
const se = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / xs.length); };
const f = (x, d = 2) => (x >= 0 ? "+" : "") + x.toFixed(d);

function play(year, g, arm) {
  const sim = buildGame(year, g, null, "team-skills-s0");
  const owners = sim.home.roster.filter((p) => signaturesOf(p).length).length;
  if (arm === "base") return { sim, owners, live: null, ...(driveGame(sim), {}) };
  const live = createLiveSkills({ sim, optionOf: signatureOption, auto: arm === "auto" });
  driveGame(sim, live.afterStep);
  return { sim, owners, live };
}

for (const year of YEARS) {
  const rows = { base: [], off: [], auto: [] };
  for (let g = 0; g < GAMES; g += 1) for (const arm of Object.keys(rows)) {
    const r = play(year, g, arm);
    const results = r.live?.results() || [];
    rows[arm].push({
      margin: r.sim.score.home - r.sim.score.away, pts: r.sim.score.home, opp: r.sim.score.away, owners: r.owners,
      fired: results.filter((x) => x.fired).length, refused: results.filter((x) => !x.fired && !x.cancelled).length,
      dropped: results.filter((x) => x.cancelled).length, uses: r.sim.activeSignatureUses || 0,
    });
  }
  console.log(`\n=== ${year}: ${GAMES} paired games (home = you) ===`);
  console.log(`owners on your roster: mean ${mean(rows.base.map((r) => r.owners)).toFixed(1)}; games with none: ${rows.base.filter((r) => !r.owners).length}`);
  for (const arm of ["off", "auto"]) {
    const d = rows[arm].map((r, i) => r.margin - rows.base[i].margin);
    const dp = rows[arm].map((r, i) => r.pts - rows.base[i].pts);
    const owned = rows.base.map((r, i) => (r.owners ? i : -1)).filter((i) => i >= 0);
    const dOwned = owned.map((i) => d[i]);
    console.log(`${arm.padEnd(5)} margin vs base ${f(mean(d))} +/-${se(d).toFixed(2)} | your points ${f(mean(dp))} +/-${se(dp).toFixed(2)} | games with an owner (${owned.length}): ${f(mean(dOwned))} +/-${se(dOwned).toFixed(2)}`);
  }
  const a = rows.auto;
  console.log(`auto: fired ${mean(a.map((r) => r.fired)).toFixed(2)}/game, refused ${mean(a.map((r) => r.refused)).toFixed(2)}, dropped ${mean(a.map((r) => r.dropped)).toFixed(2)}, budget used ${mean(a.map((r) => r.uses)).toFixed(2)} of 2; max uses in a game ${Math.max(...a.map((r) => r.uses))}`);
}
