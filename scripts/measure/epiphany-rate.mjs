// Season-epiphany rate experiment (Career 2.0, evidence-driven awakening). Real GameSim seasons for real teams; every game's box score for the user's side goes through
// settleEpiphany with a seeded rng, exactly as the game does. Reports, per player role: how many awaken in a season, which rules fire, and what a matching development focus does.
// Usage: node scripts/measure/epiphany-rate.mjs [seasonsPerTeam=3] [games=82]
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";
import { settleEpiphany } from "../../js/career/seasonEpiphany.js";
import { EPIPHANY_RULES, MAX_EPIPHANY } from "../../js/data/epiphany.js";

const SEASONS = Number(process.argv[2]) || 3;
const GAMES = Number(process.argv[3]) || 82;
const TEAMS = [["CHI", 1996], ["LAL", 2001], ["SAS", 1999], ["PHO", 2005], ["BOS", 1986], ["DET", 2004], ["SEA", 1996], ["HOU", 1995]];
const OPP = [["UTA", 1997], ["MIA", 2014], ["GSW", 2022], ["LAL", 1987], ["SAS", 2014], ["BOS", 2008]];
const FOCUS_FOR = { playmaker: "playmaking", shooter: "shooting", scorer: "shooting", finisher: "conditioning", rebounder: "conditioning", rim: "defense", thief: "defense" };

function lineOf(p) {
  const s = p.stats || {};
  return { id: p.id, name: p.name, min: s.min || 0, pts: s.pts || 0, reb: s.reb || 0, ast: s.ast || 0, stl: s.stl || 0, blk: s.blk || 0, tpm: s.tpm ?? s.tp ?? s.fg3m ?? 0, fgm: s.fgm || 0 };
}

async function season(team, k, plansFor) {
  const rng = seededStream(hashSeed(`epi-${team[0]}${team[1]}-${k}`));
  let ledger = {};
  const per = new Map(); // bref -> { name, mpgSum, games, learned: [{rule}] }
  for (let g = 0; g < GAMES; g++) {
    const opp = OPP[g % OPP.length];
    const home = realTeam(team[0], team[1]);
    const away = realTeam(opp[0], opp[1]);
    const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`g-${team[0]}-${k}-${g}`)), onEvent() {}, onTick() {}, onEnd() {} });
    Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true });
    sim.runFast();
    const lines = sim.home.roster.map(lineOf);
    const players = home.players.map((p) => ({ ...p, id: sim.home.roster.find((r) => r.name === p.name)?.id ?? p.id }));
    const res = settleEpiphany({ ledger, players, lines, plans: plansFor(players, per), rng });
    ledger = res.ledger;
    for (const l of lines) {
      const e = per.get(l.name) || { name: l.name, min: 0, games: 0, learned: [], sum: { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0, twoPm: 0 } };
      e.min += l.min; e.games += 1; for (const k of Object.keys(e.sum)) e.sum[k] += k === "twoPm" ? Math.max(0, l.fgm - l.tpm) : l[k]; per.set(l.name, e);
    }
    for (const l of res.learned) per.get(l.name).learned.push(l.rule?.id || l.rule);
  }
  return [...per.values()];
}

const mean = (a) => a.reduce((t, v) => t + v, 0) / (a.length || 1);
const rows = { base: [], focus: [] };
for (const mode of ["base", "focus"]) {
  for (const team of TEAMS) {
    for (let k = 0; k < SEASONS; k++) {
      // "focus": every player trains the family his own best stat line fits (a diligent player); "base": no plan
      const plans = mode === "focus" ? (players, per) => Object.fromEntries(players.map((p) => {
        const e = per.get(p.name);
        if (!e?.games) return [p.bref, {}];
        const best = EPIPHANY_RULES.map((r) => [r, e.sum[r.stat] / e.games / r.min]).sort((a, b) => b[1] - a[1])[0][0];
        return [p.bref, { focus: FOCUS_FOR[best.id] }];
      })) : () => ({});
      rows[mode].push(...(await season(team, k, plans)));
    }
  }
}
for (const mode of ["base", "focus"]) {
  const all = rows[mode].filter((p) => p.games >= GAMES * 0.8);
  const bands = [["starter 28+ mpg", (p) => p.min / p.games >= 28], ["rotation 18-28", (p) => p.min / p.games >= 18 && p.min / p.games < 28], ["bench <18", (p) => p.min / p.games < 18]];
  console.log(`\n[${mode}] ${all.length} player-seasons, ${GAMES} games`);
  for (const [label, f] of bands) {
    const g = all.filter(f);
    const n = g.map((p) => p.learned.length);
    console.log(`  ${label.padEnd(16)} n=${String(g.length).padStart(3)}  skills/season ${mean(n).toFixed(2)}  seasons with >=1: ${Math.round((100 * n.filter((v) => v >= 1).length) / (g.length || 1))}%  at the cap (${MAX_EPIPHANY}): ${Math.round((100 * n.filter((v) => v >= MAX_EPIPHANY).length) / (g.length || 1))}%`);
  }
  const byRule = {};
  for (const p of all) for (const r of p.learned) byRule[r] = (byRule[r] || 0) + 1;
  console.log("  by rule:", Object.entries(byRule).sort((a, b) => b[1] - a[1]).map(([r, c]) => `${r} ${c}`).join("  ") || "none");
}
