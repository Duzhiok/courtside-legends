// Do rating changes reach the game? A role player's ratings +DELTA in three ways, same fixed seeds, paired per game:
//   today  = the 14 ratings change, the derived fields the engine reads (threeFg/midFg/paintFg/ft, catchShoot/offDribble, handle, perimDef/interiorDef,
//            offReb/defReb) stay as they were: what buildPlayerCard does with training, growth and aging
//   synced = the same ratings AND the derived fields moved with them (slopes of completeProspectCard / deriveSubAttributes)
// Reports the player's per-game difference from the untouched card (mean +- standard error over N paired games).
// Usage: node scripts/measure/stale-derived.mjs [games=120] [delta=15] [group=shoot|defend|glass|pass]
import { realTeam } from "../../tests/helpers/realGame.js";
import { GameSim } from "../../js/engine/sim.js";
import { deriveSubAttributes } from "../../js/data/players.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";

const N = Number(process.argv[2] || 120), DELTA = Number(process.argv[3] || 15);
const GROUPS = { shoot: ["scoring", "three", "mid", "paint"], defend: ["defense", "steal", "block"], glass: ["rebound"], pass: ["pass", "iq"] };
const GROUP = process.argv[4] || "shoot";
const RATINGS = GROUPS[GROUP];
const SLOPE = { threeFg: 0.00188, midFg: 0.00269, paintFg: 0.00337 };   // the generator's own percentage-per-rating slopes (data/prospectCard.js)
const lift = (card, synced) => {
  const out = { ...card };
  for (const a of RATINGS) out[a] = Math.min(99, card[a] + DELTA);
  if (synced) {
    out.threeFg = Math.min(0.5, card.threeFg + SLOPE.threeFg * DELTA);
    out.midFg = Math.min(0.55, card.midFg + SLOPE.midFg * DELTA);
    out.paintFg = Math.min(0.72, card.paintFg + SLOPE.paintFg * DELTA);
    out.ft = Math.min(0.95, card.ft + 0.00435 * DELTA);
    Object.assign(out, deriveSubAttributes(out));
  }
  return out;
};
const stat = ["min", "pts", "fga", "fgm", "tpa", "tpm", "reb", "ast", "stl", "blk"];
const games = (variant) => {
  const out = [];
  for (let i = 0; i < N; i += 1) {
    const lal = realTeam("LAL", 2001), phi = realTeam("PHI", 2001);
    const hero = lal.players[4];   // the fifth-best man: a rotation role player, not a star whose usage is the whole game
    if (variant) lal.players[4] = variant(hero);
    const sim = new GameSim({ home: i % 2 ? lal : phi, away: i % 2 ? phi : lal, youSide: "home", injuries: false, rng: seededStream(hashSeed(`stale|${i}`)) });
    sim.runFast();
    const p = [...sim.home.onCourt, ...sim.away.onCourt, ...sim.home.bench, ...sim.away.bench].find((x) => x.id === hero.id);
    out.push(Object.fromEntries(stat.map((k) => [k, Number(p?.stats?.[k]) || 0])));
  }
  return out;
};
const base = games(null), today = games((c) => lift(c, false)), synced = games((c) => lift(c, true));
const diff = (a, k) => { const d = a.map((g, i) => g[k] - base[i][k]); const m = d.reduce((s, v) => s + v, 0) / N; const sd = Math.sqrt(d.reduce((s, v) => s + (v - m) ** 2, 0) / (N - 1)); return `${m >= 0 ? "+" : ""}${m.toFixed(2)}±${(sd / Math.sqrt(N)).toFixed(2)}`; };
console.log(`group "${GROUP}": ratings ${RATINGS.join("/")} +${DELTA} on LAL 2001's 5th man, ${N} paired games. Per-game change vs the untouched card:`);
console.log(["stat".padEnd(5), "today (ratings only)".padEnd(22), "synced (derived too)"].join(" "));
const pct = (a, num, den) => (100 * a.reduce((s, g) => s + g[num], 0) / Math.max(1, a.reduce((s, g) => s + g[den], 0))).toFixed(1);
console.log("FG%".padEnd(5), `${pct(base, "fgm", "fga")} -> ${pct(today, "fgm", "fga")}`.padEnd(22), `${pct(base, "fgm", "fga")} -> ${pct(synced, "fgm", "fga")}`);
console.log("3P%".padEnd(5), `${pct(base, "tpm", "tpa")} -> ${pct(today, "tpm", "tpa")}`.padEnd(22), `${pct(base, "tpm", "tpa")} -> ${pct(synced, "tpm", "tpa")}`);
for (const k of ["pts", "fgm", "fga", "tpm", "reb", "ast", "stl", "blk"]) console.log(k.padEnd(5), diff(today, k).padEnd(22), diff(synced, k));
