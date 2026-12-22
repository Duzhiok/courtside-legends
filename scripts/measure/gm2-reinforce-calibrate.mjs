// GM2-S2 (B275) calibration: what does "the team is really losing" have to mean so that it is NOT a third of the league?
// Real simulated seasons; at every game from 15 to 45 the whole league's records (w, l, streak) are kept. Candidate rules are then judged on
//   - flagged: share of ALL clubs flagged at some point from the rule's first game through game 45 (what a typical franchise would meet)
//   - firstSnap: share flagged AT the rule's first game (how much of that is early-sample noise)
//   - stillBad: of the clubs flagged at the first game, the share still under .450 at game 45 (a proxy for "was he right?")
// Usage: node scripts/measure/gm2-reinforce-calibrate.mjs [seeds=6] [years=1996,2004,2014]
import { simUserNextGame } from "../../js/engine/season.js";
import { realSeason } from "./lib/realSeason.mjs";

const SEEDS = Number(process.argv[2]) || 6;
const YEARS = (process.argv[3] || "1996,2004,2014").split(",").map(Number);
const END = 45;
const CANDIDATES = [
  { name: "current   ", min: 20, pct: 0.4, streak: -5 },
  { name: "later     ", min: 25, pct: 0.4, streak: -5 },
  { name: "stricter  ", min: 25, pct: 0.35, streak: -6 },
  { name: "later+str ", min: 30, pct: 0.35, streak: -6 },
  { name: "30/.33/-7 ", min: 30, pct: 0.33, streak: -7 },
  { name: "30/.30/off", min: 30, pct: 0.3, streak: -99 },
];
const pctOf = (r) => r.w / Math.max(1, r.w + r.l);
const flagged = (r, c) => pctOf(r) < c.pct || ((r.streak ?? 0) <= c.streak && pctOf(r) < 0.5);

const tally = CANDIDATES.map(() => ({ clubs: 0, ever: 0, atFirst: 0, firstStillBad: 0 }));
let seasons = 0;
for (const year of YEARS) {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const st = realSeason(year, seed);
    const snaps = {};
    for (;;) {
      const rec = st.standings[st.userTeamId];
      const games = rec.w + rec.l;
      if (games >= 15 && !snaps[games]) snaps[games] = Object.values(st.standings).map((r) => ({ w: r.w, l: r.l, streak: r.streak ?? 0 }));
      if (games >= END || !simUserNextGame(st)) break;
    }
    seasons += 1;
    const last = snaps[END] || snaps[Math.max(...Object.keys(snaps).map(Number))];
    CANDIDATES.forEach((c, k) => {
      last.forEach((_, i) => {
        tally[k].clubs += 1;
        const window = Object.keys(snaps).map(Number).filter((g) => g >= c.min);
        if (window.some((g) => flagged(snaps[g][i], c))) tally[k].ever += 1;
        const first = snaps[c.min]?.[i];
        if (first && flagged(first, c)) {
          tally[k].atFirst += 1;
          if (pctOf(last[i]) < 0.45) tally[k].firstStillBad += 1;
        }
      });
    });
  }
}
const pc = (n, d) => `${(100 * n / Math.max(1, d)).toFixed(0).padStart(3)}%`;
console.log(`${seasons} real seasons (${YEARS.join("/")} x ${SEEDS} seeds), every club in the league, through game ${END}`);
console.log("rule        first game  win%<   streak    flagged(ever)  flagged at first game   of those, still <.450 at game 45");
CANDIDATES.forEach((c, k) => {
  const t = tally[k];
  console.log(`${c.name}  ${String(c.min).padStart(10)}  ${String(c.pct).padEnd(6)}  ${String(c.streak > -99 ? c.streak : "off").padEnd(7)}  ${pc(t.ever, t.clubs).padStart(12)}  ${pc(t.atFirst, t.clubs).padStart(20)}   ${pc(t.firstStillBad, t.atFirst).padStart(10)}`);
});
