// Team offers S0: offer trigger rate (team-offers-design.md §6).
// The design's only open tuning knob for Q2 is the offer floor (proposed
// p >= 0.40 "fair", cap 3 offers). This script measures, before any
// implementation, how often that floor fires for the heroes who would
// actually see the card — and whether it fires for everyone once a hero
// is good. It reads the real scan inputs, it does not re-implement them:
// `teamFacts` + `interestOf` from js/reborn/teamchange.js, the same two
// functions the design's S1 slice will call. The only input varied by
// hand is the hero's OVR in the sweep (a hero's OVR grows over seasons;
// the sweep shows where the floor saturates as he does).
//
// Heroes: N fresh random-destiny Reborn states (the true hero path —
// createRebornState + buildPlayerCard), season just played 1997, offers
// read from next season's (1998) real rosters. Two variants per hero:
// re-signed/minimum (freeAgent false) and cut (freeAgent true, the +0.25
// bonus inside interestOf). The sweep re-scores the same heroes' teams
// at fixed OVRs 50/60/70/80/90 (non-cut only; the cut bonus is a flat
// +0.25 shift on p, reported separately).
//
// Usage: node scripts/measure/team-offers-s0.mjs [heroes=48]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { overall } from "../../js/data/players.js";
import { leagueLayout } from "../../js/reborn/franchises.js";
import { buildPlayerCard, createRebornState } from "../../js/reborn/identity.js";
import { rosterRows } from "../../js/reborn/rosters.js";
import { interestOf, teamFacts } from "../../js/reborn/teamchange.js";
import { tryoutType } from "../../js/reborn/tryoutRules.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const HEROES = Number(process.argv[2]) || 48;
const YEAR = 1997; // season just played; offers read next season's rosters
const NEXT = YEAR + 1;
const FLOORS = [0.4, 0.65];
const OVR_SWEEP = [50, 60, 70, 80, 90];
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const share = (xs, pred) => (xs.length ? xs.filter(pred).length / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const pct = (v) => `${Math.round(v * 100)}%`;

// Roster rows per team, computed once (teamFacts depends on the hero's
// card too, but the rows behind it do not).
const TEAMS = leagueLayout(NEXT).teamIds;
const rowsByTeam = Object.fromEntries(TEAMS.map((id) => [id, rosterRows(ROWS, id, NEXT)]));

/** Every other team's p for this hero, from the real teamFacts/interestOf. */
function scan(card, teamId, heroOvr, { freeAgent = false } = {}) {
  const type = tryoutType(card);
  const out = [];
  let noFacts = 0;
  for (const id of TEAMS) {
    if (id === teamId) continue;
    const facts = teamFacts(rowsByTeam[id], card, type);
    if (!facts) {
      noFacts++;
      continue;
    }
    out.push({ teamId: id, p: interestOf(heroOvr, facts, { freeAgent }), weakest: facts.weakest });
  }
  return { offers: out, noFacts };
}

const heroes = [];
for (let i = 0; i < HEROES; i++) {
  const reborn = createRebornState(`team-offers-s0-${i}`, ROWS);
  const card = buildPlayerCard(reborn.identity, ROWS, { growth: {}, season: reborn.identity.season });
  heroes.push({ i, card, teamId: reborn.player.teamId, ovr: overall(card), type: tryoutType(card) });
}

console.log(`team offers S0: ${HEROES} random-destiny heroes, season ${YEAR} -> ${NEXT} rosters`);
console.log(`hero OVR range ${Math.min(...heroes.map((h) => h.ovr))}-${Math.max(...heroes.map((h) => h.ovr))}, teams scanned per hero ${TEAMS.length - 1}\n`);

// Per-hero scan at the hero's true OVR, both variants.
const rows = heroes.map((h) => {
  const base = scan(h.card, h.teamId, h.ovr);
  const cut = scan(h.card, h.teamId, h.ovr, { freeAgent: true });
  const top = (list) => (list.length ? Math.max(...list.map((o) => o.p)) : 0);
  return {
    ...h,
    noFacts: base.noFacts,
    n40: base.offers.filter((o) => o.p >= 0.4).length,
    n65: base.offers.filter((o) => o.p >= 0.65).length,
    topP: top(base.offers),
    n40cut: cut.offers.filter((o) => o.p >= 0.4).length,
    n65cut: cut.offers.filter((o) => o.p >= 0.65).length,
    topPcut: top(cut.offers),
    weakest: base.offers.map((o) => o.weakest),
  };
});
const weakestAll = rows.flatMap((r) => r.weakest);
console.log(`teams with no usable facts (fewer than 8 rows / no rotation): ${rows[0].noFacts} of ${TEAMS.length - 1} per hero`);
console.log(`weakest rotation man across all scanned teams: min ${Math.min(...weakestAll)}, median ${median(weakestAll)}, max ${Math.max(...weakestAll)}`);
console.log(`  (p = 0.5 + (ovr - weakest)/40, clamped 0.15-0.90; +0.25 when cut)\n`);

function summarize(label, pick) {
  const ns = rows.map(pick);
  console.log(
    `${label}: mean ${f1(mean(ns))} teams, median ${median(ns)}, ` +
      `zero offers ${pct(share(ns, (n) => n === 0))}, full card (>=3) ${pct(share(ns, (n) => n >= 3))}`,
  );
}
for (const floor of FLOORS) {
  console.log(`floor p >= ${floor.toFixed(2)}:`);
  summarize("  re-signed/minimum", (r) => (floor === 0.4 ? r.n40 : r.n65));
  summarize("  cut (+0.25)", (r) => (floor === 0.4 ? r.n40cut : r.n65cut));
}
console.log(`\ntop-p per hero: re-signed mean ${f1(mean(rows.map((r) => r.topP)))}, median ${median(rows.map((r) => r.topP))}; cut mean ${f1(mean(rows.map((r) => r.topPcut)))}, median ${median(rows.map((r) => r.topPcut))}`);

// By OVR bucket (the spread the design asks for).
console.log("\nby hero OVR bucket:");
for (const [lo, hi, name] of [
  [0, 55, "fringe  <55"],
  [55, 65, "rotation 55-64"],
  [65, 71, "starter  65-70"],
]) {
  const bucket = rows.filter((r) => r.ovr >= lo && r.ovr < hi);
  if (!bucket.length) {
    console.log(`  ${name}: n=0`);
    continue;
  }
  const line = (key, cutKey) =>
    `>=0.40 mean ${f1(mean(bucket.map((r) => r[key])))} / zero ${pct(share(bucket.map((r) => r[key]), (n) => n === 0))} / full ${pct(share(bucket.map((r) => r[key]), (n) => n >= 3))} | ` +
    `>=0.65 mean ${f1(mean(bucket.map((r) => r[cutKey])))} / zero ${pct(share(bucket.map((r) => r[cutKey]), (n) => n === 0))}`;
  console.log(`  ${name}: n=${bucket.length}, top-p mean ${f1(mean(bucket.map((r) => r.topP)))}`);
  console.log(`    re-signed: ${line("n40", "n65")}`);
  console.log(`    cut:       ${line("n40cut", "n65cut")}`);
}

// OVR sweep: same heroes, same teams, only the OVR input moves.
console.log("\nOVR sweep (re-signed, mean teams clearing the floor):");
console.log("  ovr | >=0.40 | >=0.65 | mean top-p");
for (const ovr of OVR_SWEEP) {
  const counts = heroes.map((h) => {
    const { offers } = scan(h.card, h.teamId, ovr);
    return { n40: offers.filter((o) => o.p >= 0.4).length, n65: offers.filter((o) => o.p >= 0.65).length, top: Math.max(...offers.map((o) => o.p)) };
  });
  console.log(
    `  ${ovr}  |  ${f1(mean(counts.map((c) => c.n40)))}  |  ${f1(mean(counts.map((c) => c.n65)))}  |  ${f1(mean(counts.map((c) => c.top)))}`,
  );
}

// p histogram over all (hero, team) pairs, re-signed variant.
const allP = rows.flatMap((r) =>
  scan(r.card, r.teamId, r.ovr).offers.map((o) => o.p),
);
const hist = (lo, hi) => allP.filter((p) => p >= lo && p < hi).length;
console.log(`\np histogram over all ${allP.length} (hero, team) pairs, re-signed:`);
console.log(`  p <0.15: ${hist(0, 0.15)} | 0.15-0.39: ${hist(0.15, 0.4)} | 0.40-0.64: ${hist(0.4, 0.65)} | >=0.65: ${hist(0.65, 1)}`);

// Determinism checksum: same args must print the same totals.
const checksum = allP.reduce((s, p) => s + Math.round(p * 100), 0);
console.log(`\nchecksum (sum of p*100 over all pairs): ${checksum}`);
