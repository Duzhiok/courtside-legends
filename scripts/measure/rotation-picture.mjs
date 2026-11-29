// B160 C3 measurement: does the strength of the men at his position show up in what a Reborn hero is given?
// Today his role is a function of trust alone, and trust comes from his own play: nothing reads his teammates. So the honest question
// before anyone makes competition decide a role is whether it already shows up through performance (then a rule would double count)
// or not at all (then it would be a new mechanic with its own cost).
// Usage: node scripts/measure/rotation-picture.mjs [heroes=40] [games=30]
import { readFileSync } from "node:fs";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { competitionView } from "../../js/reborn/competition.js";
import { rosterRows } from "../../js/reborn/rosters.js";
import { roleForTrust } from "../../js/reborn/trust.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const [heroes = "40", games = "30"] = process.argv.slice(2);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const corr = (xs, ys) => {
  const mx = mean(xs), my = mean(ys);
  const num = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
  const den = Math.sqrt(xs.reduce((a, x) => a + (x - mx) ** 2, 0) * ys.reduce((a, y) => a + (y - my) ** 2, 0));
  return num / den;
};

const out = [];
for (let h = 1; h <= Number(heroes); h++) {
  let reborn = createRebornState(`c3-measure-${h}`, ROWS);
  const season = { ...buildSeason(reborn, ROWS), league: false };
  const year = season.year;
  const card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
  const view = competitionView({ reborn, rows: rosterRows(ROWS, reborn.player.teamId, year), year, card });
  const top = view.rivals[0];
  const same = view.rivals.filter((r) => r.same);
  const startTrust = reborn.player.coachTrust;
  let mins = 0, n = 0;
  for (let g = 0; g < Number(games); g++) {
    const res = await playGame(reborn, season, ROWS, {});
    if (!res) break;
    reborn = res.reborn;
    mins += res.report.line.min; n++;
  }
  out.push({
    pos: card.pos, ovr: view.you.ovr, rivals: view.rivals.length, same: same.length,
    topOvr: top ? top.ovr : null, topMpg: top ? top.mpg : null, gap: top ? view.you.ovr - top.ovr : null,
    startTrust, endTrust: reborn.player.coachTrust, startRole: roleForTrust(startTrust), endRole: roleForTrust(reborn.player.coachTrust), avgMin: mins / n,
  });
}

const withRival = out.filter((o) => o.topOvr != null);
const pct = (a, b) => `${((100 * a) / b).toFixed(0)}%`;
console.log(`${out.length} real heroes, each ${games} games of his first season (league off, same seeds every run)\n`);
console.log(`has at least one rival (same or neighbouring position, ${10}+ min): ${pct(withRival.length, out.length)}; at his own position: ${pct(out.filter((o) => o.same > 0).length, out.length)}`);
console.log(`rivals shown per hero: mean ${mean(out.map((o) => o.rivals)).toFixed(1)}; most-used rival plays ${median(withRival.map((o) => o.topMpg)).toFixed(0)} min a game (median)`);
console.log(`hero OVR minus that rival's: median ${median(withRival.map((o) => o.gap))}; hero is at least as good: ${pct(withRival.filter((o) => o.gap >= 0).length, withRival.length)}`);
console.log(`\nstarting roles: ${["dnp", "garbage", "bench", "rotation", "starter"].map((r) => `${r} ${out.filter((o) => o.startRole === r).length}`).join(", ")}`);
console.log(`roles after ${games} games: ${["dnp", "garbage", "bench", "rotation", "starter"].map((r) => `${r} ${out.filter((o) => o.endRole === r).length}`).join(", ")}`);
const g = withRival.filter((o) => Number.isFinite(o.gap));
console.log(`\nDoes the gap to the top rival show up in what he is given?`);
console.log(`  corr(OVR gap, trust at the start)   = ${corr(g.map((o) => o.gap), g.map((o) => o.startTrust)).toFixed(2)}`);
console.log(`  corr(OVR gap, trust after ${games} games) = ${corr(g.map((o) => o.gap), g.map((o) => o.endTrust)).toFixed(2)}`);
console.log(`  corr(OVR gap, average minutes)      = ${corr(g.map((o) => o.gap), g.map((o) => o.avgMin)).toFixed(2)}`);
console.log(`  corr(his own OVR, trust after)      = ${corr(g.map((o) => o.ovr), g.map((o) => o.endTrust)).toFixed(2)}`);
console.log(`  corr(rival's minutes, average minutes) = ${corr(g.map((o) => o.topMpg), g.map((o) => o.avgMin)).toFixed(2)}`);
const behind = g.filter((o) => o.gap < -5), ahead = g.filter((o) => o.gap > 5);
console.log(`  heroes 6+ OVR behind their top rival (${behind.length}): avg minutes ${mean(behind.map((o) => o.avgMin)).toFixed(1)}, trust after ${mean(behind.map((o) => o.endTrust)).toFixed(1)}`);
console.log(`  heroes 6+ OVR ahead of him (${ahead.length}): avg minutes ${mean(ahead.map((o) => o.avgMin)).toFixed(1)}, trust after ${mean(ahead.map((o) => o.endTrust)).toFixed(1)}`);
