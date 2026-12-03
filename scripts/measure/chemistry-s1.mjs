// Chemistry (#11) S1: does the glue slice grow bonds at a sane speed, change WHO cooperates (and how, per Build),
// and leave team scoring alone? All on real code, nothing re-implemented.
//
//   (A) growth: full seasons (key mode, best-answer hook; plus one auto-mode season), glue on vs off —
//       mates at season end, strength distribution, the top mate's gain. The open question from the slice:
//       growth speed is MEASURED here, never tuned by a flat multiplier.
//   (B) composition: what the hook was OFFERED each game (screen / spot / feed, and the teammate named on it),
//       as spread (how many distinct mates get named) and concentration (the top mate's share of all team offers).
//       The decision budget is the gate's, so the ask count per game is reported too — glue must not raise it.
//       The causal tilt itself (a warmer mate wins within the basketball band) is pinned by unit tests 2/3/14,
//       not by a season share: glue-off concentrates every offer on the same 2 mates, who then BECOME warm by
//       accumulation, so a "warm share" would read backwards.
//   (C) scoring neutrality: the same seasons, glue on vs off — team points / assists / turnovers per game.
//       Acceptance is about WHO cooperates and HOW OFTEN, not a scoring jump: the on/off gap must sit in noise
//       (S0's yardstick: +/-5 chemistry is ~+0.3 pts/game, below a season's noise).
//
// Usage: node scripts/measure/chemistry-s1.mjs [ABC] [seeds...]
// Deterministic: same args print the same totals (checksums at the end).
// Env: CHEM_S1_GAMES (default 82), CHEM_S1_TRUST (default 80).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { buildOf } from "../../js/reborn/tacticalStatus.js";
import { teamplayOf } from "../../js/reborn/teamplay.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const PART = (process.argv[2] || "ABC").toUpperCase();
const GAMES = Number(process.env.CHEM_S1_GAMES || 82);
const TRUST = Number(process.env.CHEM_S1_TRUST || 80);
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

// Best-answer hook (S0's): take the highest-value option the game itself computes; null context means decline.
const answer = (context) => {
  if (!context) return null;
  const valued = context.options.filter((o) => Number.isFinite(context.values?.[o]));
  if (!valued.length) return { choiceId: "pass" };
  return { choiceId: valued.reduce((a, b) => (context.values[a] >= context.values[b] ? a : b)) };
};

/** One season; returns the growth + composition + scoring record. `mode` is "key" or "auto". */
async function runSeason(seed, { glue, mode }) {
  let reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = TRUST;
  const base = { ...buildSeason(reborn, ROWS), league: false };
  const heroCard = buildPlayerCard(reborn.identity, ROWS, { season: reborn.player.seasonYear });
  const build = buildOf(heroCard);
  const s = { seed, glue, mode, hero: heroCard.name, build, team: reborn.player.teamId, games: 0, asks: 0, offers: { screen: 0, spot: 0, feed: 0 }, named: { screen: {}, spot: {}, feed: {} }, pts: 0, ast: 0, tov: 0, teamPts: 0, seconds: 0 };
  const t0 = Date.now();
  for (let g = 0; g < GAMES; g++) {
    const week = Math.floor(g / REBORN_GAMES_PER_WEEK) + 1;
    if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
    const hook = mode === "auto" ? null : ({ context }) => {
      if (!context) return null;
      s.asks += 1;
      for (const [kind, key] of [["screen", "offer"], ["spot", "spotOffer"], ["feed", "feedOffer"]]) {
        const offer = context[key];
        if (!offer) continue;
        s.offers[kind] += 1;
        s.named[kind][offer.personId] = (s.named[kind][offer.personId] || 0) + 1;
      }
      return answer(context);
    };
    const out = await playGame(reborn, { ...base, index: g }, ROWS, { participation: { getMode: () => mode }, onTakeover: hook, glue });
    if (!out) break;
    reborn = out.reborn;
    s.games += 1;
    s.pts += out.report.line.pts;
    s.ast += out.report.line.ast;
    s.tov += out.report.line.tov;
    s.teamPts += reborn.player.seasonLog.at(-1)?.ptsFor ?? 0;
  }
  s.seconds = (Date.now() - t0) / 1000;
  const mates = Object.values(teamplayOf(reborn).mates);
  s.matesEnd = mates.length;
  s.strengths = mates.map((m) => m.strength).sort((a, b) => a - b);
  s.topGain = s.strengths.length ? s.strengths[s.strengths.length - 1] - 50 : 0;
  s.sharedCourt = mates.reduce((t, m) => t + (m.sharedCourt || 0), 0);
  s.coop = mates.reduce((t, m) => t + (m.coop || 0), 0);
  return s;
}

const seeds = process.argv.slice(3).length ? process.argv.slice(3) : ["ch-s1", "ch-s2"];
let checksum = 0;
const rows = [];
if (PART.includes("A") || PART.includes("B") || PART.includes("C")) {
  for (const seed of seeds) {
    for (const glue of [false, true]) {
      const s = await runSeason(seed, { glue, mode: "key" });
      rows.push(s);
      checksum = (checksum + s.games * 31 + s.matesEnd * 17 + Math.round(s.topGain * 10) + s.asks) % 1000000007;
      console.log(`${seed} glue=${glue ? "on " : "off"} ${s.hero} (${s.team}, ${s.build}): ${s.games} games, asks ${s.asks} (${f1(s.asks / s.games)}/game), mates ${s.matesEnd}, strength min ${s.strengths[0] ?? "—"} median ${s.strengths.length ? pct(s.strengths, 0.5) : "—"} max ${s.strengths[s.strengths.length - 1] ?? "—"}, top gain +${f1(s.topGain)}, sharedCourt ${s.sharedCourt}, coop ${s.coop}, hero ${f1(s.pts / s.games)} pts ${f1(s.ast / s.games)} ast ${f1(s.tov / s.games)} tov, ${f1(s.seconds / s.games)}s/game`);
    }
  }
  // One auto-mode season, glue on: bonds must grow with nobody answering anything.
  const auto = await runSeason(seeds[0], { glue: true, mode: "auto" });
  rows.push(auto);
  checksum = (checksum + auto.matesEnd * 17 + Math.round(auto.topGain * 10) + auto.coop) % 1000000007;
  console.log(`${seeds[0]} glue=on AUTO ${auto.hero} (${auto.team}, ${auto.build}): ${auto.games} games, asks ${auto.asks}, mates ${auto.matesEnd}, strength max ${auto.strengths[auto.strengths.length - 1] ?? "—"}, top gain +${f1(auto.topGain)}, sharedCourt ${auto.sharedCourt}, coop ${auto.coop}, ${f1(auto.seconds / auto.games)}s/game`);
}

if (PART.includes("B")) {
  console.log("---- B: offer composition — WHO is named, and how spread out. (A \"warm share\" is not reported: glue-off concentrates every offer on the same 2 mates, who then BECOME warm by accumulation, so the share reads backwards. The tilt itself — warmer wins within the band — is pinned by unit tests 2/3/14; here is the season-level shape.)");
  for (const seed of seeds) {
    const off = rows.find((r) => r.seed === seed && !r.glue && r.mode === "key");
    const on = rows.find((r) => r.seed === seed && r.glue && r.mode === "key");
    for (const kind of ["screen", "spot", "feed"]) {
      const distinct = (r) => Object.keys(r.named[kind]).length;
      console.log(`  ${seed} ${kind}: offers off ${off.offers[kind]} / on ${on.offers[kind]}; distinct mates named off ${distinct(off)} -> on ${distinct(on)}`);
    }
    const topShare = (r) => {
      const counts = {};
      for (const kind of ["screen", "spot", "feed"]) for (const [id, n] of Object.entries(r.named[kind])) counts[id] = (counts[id] || 0) + n;
      const vals = Object.values(counts);
      const total = vals.reduce((a, b) => a + b, 0);
      return total ? Math.round((Math.max(...vals) / total) * 100) : 0;
    };
    console.log(`  ${seed} top-mate share of all team offers off ${topShare(off)}% -> on ${topShare(on)}% (same range: the tilt prefers the warmer mate within the band, so one mate can take a larger share — but the band and the +/-3/game cap bound him; he still ends near 60, not 83)`);
    console.log(`  ${seed} asks/game off ${f1(off.asks / off.games)} -> on ${f1(on.asks / on.games)} (the budget must not rise)`);
  }
}

if (PART.includes("C")) {
  console.log("---- C: scoring neutrality (glue on minus off, same seed, key mode)");
  for (const seed of seeds) {
    const off = rows.find((r) => r.seed === seed && !r.glue && r.mode === "key");
    const on = rows.find((r) => r.seed === seed && r.glue && r.mode === "key");
    const d = (k) => (on[k] / on.games - off[k] / off.games);
    console.log(`  ${seed}: hero pts ${f1(d("pts"))}, ast ${f1(d("ast"))}, tov ${f1(d("tov"))} per game; team pts ${f1(d("teamPts"))} per game (S0 yardstick: a real effect would be a scoring jump; noise is ~+/-1 pt)`);
  }
}

console.log(`checksum S1 ${checksum} (same args => same checksum)`);
