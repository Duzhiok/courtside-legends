// AS5 measurement: what does "he sets the screen" do on the possession? Same game, alternating possessions of ours (treated: the pick and roll with HIM as the screener
// and the best handler on the floor with the ball; control: the possession as the engine plays it), so the groups differ only by the request.
// Per possession: our points, a turnover, whose shots they were (the handler's, his own), and whether the engine ran a pick and roll at all (pnr action on the handler).
// Usage: node scripts/measure/set-screen.mjs [games=10]
import { GameSim } from "../../js/engine/sim.js";
import { seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";
import { setScreenOffer, playSetScreenPossession } from "../../js/reborn/offenseMoves.js";
import { createCooldowns } from "../../js/reborn/activeSkills.js";

const GAMES = Number(process.argv[2]) || 10;
const TEAMS = [["SEA", 1996], ["LAL", 2001], ["SAS", 1999], ["HOU", 1995], ["DET", 2004], ["BOS", 1986]];
const rows = { treated: [], control: [] };
const VARIANT = process.env.SS_VARIANT || "handle"; // handle: the best ball handler is forced to have the ball (what shipped); scorer: the best scorer is; natural: nobody is forced, the engine's own handler runs it if it runs a pick and roll
const scorerOf = (sim, hero) => [...sim.home.onCourt].filter((p) => p.id !== hero.id).sort((a, b) => Math.max(b.three, b.paint) - Math.max(a.three, a.paint))[0];
function play(sim, big, offer) {
  if (VARIANT === "handle") return playSetScreenPossession(sim, { playerId: big.id, offer, cooldowns: createCooldowns() });
  if (VARIANT === "scorer") return playSetScreenPossession(sim, { playerId: big.id, offer: { ...offer, teammateId: scorerOf(sim, big).id }, cooldowns: createCooldowns() });
  const plan = sim.home.gameplan;
  sim.home.gameplan = { ...(plan || {}), pnr: { screenerId: big.id, afterScreen: offer.afterScreen, offBall: {} } };
  sim.step();
  sim.home.gameplan = plan;
  return null;
}
const sum = (team, key) => team.roster.reduce((t, p) => t + (p.stats?.[key] || 0), 0);
let parity = 0;
let skipped = 0;
for (const [abbr, year] of TEAMS) {
  let opp;
  try { realTeam(abbr, year); opp = ["CHI", 1996]; } catch { skipped++; continue; }
  for (let g = 0; g < GAMES; g++) {
    const sim = new GameSim({ home: realTeam(abbr, year), away: realTeam(...opp), youSide: "home", injuries: false, speed: 3, rng: seededStream(`ss-${abbr}-${g}`), onEvent() {}, onTick() {}, onEnd() {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true });
    for (let guard = 0; guard < 4000 && sim.running; guard++) {
      const big = sim.possession === "home" && sim.clock > 30 ? sim.home.onCourt.find((p) => ["C", "PF"].includes(p.playPos || p.pos)) : null;
      const offer = big ? setScreenOffer(sim, big.id) : null;
      if (!offer) { sim.step(); continue; }
      const treat = parity++ % 2 === 0;
      const hero = sim.home.roster.find((p) => p.id === big.id);
      const handler = sim.home.roster.find((p) => p.id === (VARIANT === "scorer" ? scorerOf(sim, big).id : offer.teammateId));
      const before = { pts: sim.score.home, tov: sum(sim.home, "tov"), hf: hero.stats.fga || 0, hp: hero.stats.pts || 0, af: handler.stats.fga || 0, ap: handler.stats.pts || 0, ast: hero.stats.ast || 0 };
      if (treat) play(sim, big, offer); else sim.step();
      rows[treat ? "treated" : "control"].push({ pts: sim.score.home - before.pts, tov: sum(sim.home, "tov") - before.tov > 0 ? 1 : 0, heroShot: (hero.stats.fga || 0) - before.hf, heroPts: (hero.stats.pts || 0) - before.hp, handlerShot: (handler.stats.fga || 0) - before.af, handlerPts: (handler.stats.pts || 0) - before.ap, heroAst: (hero.stats.ast || 0) - before.ast, pop: offer.afterScreen === "pop" ? 1 : 0 });
    }
  }
}
const mean = (list, k) => list.reduce((t, r) => t + r[k], 0) / Math.max(1, list.length);
const se = (list, k) => { const m = mean(list, k); return Math.sqrt(list.reduce((t, r) => t + (r[k] - m) ** 2, 0) / Math.max(1, list.length - 1) / Math.max(1, list.length)); };
console.log(`teams skipped: ${skipped}; possessions treated ${rows.treated.length}, control ${rows.control.length}`);
for (const k of ["pts", "tov", "heroShot", "heroPts", "handlerShot", "handlerPts", "heroAst", "pop"]) {
  const t = mean(rows.treated, k), c = mean(rows.control, k);
  console.log(`${k.padEnd(12)} treated ${t.toFixed(3)}  control ${c.toFixed(3)}  diff ${(t - c).toFixed(3)} +/- ${Math.sqrt(se(rows.treated, k) ** 2 + se(rows.control, k) ** 2).toFixed(3)}`);
}
