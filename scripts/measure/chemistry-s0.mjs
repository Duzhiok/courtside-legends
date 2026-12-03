// Chemistry (#11) S0: what team chemistry actually is today, how fast the
// PA3 teammate ledger grows, and what the engine's chemistry lever is
// worth — all on real code, nothing re-implemented.
//
//   (A) teamChemistry distribution: every franchise's starting five (top 5
//       by overall) in six eras — the realistic range the engine ever sees,
//       whether chemistry just tracks talent (OVR correlation), and how
//       often the duo bonus fires / the 95 cap binds.
//   (B) the PA3 ledger over real seasons: 6 full seasons (3 seeds x trust
//       25/80, the #9/#8/#13/#7/#6 harness) with participation "key" and a
//       best-answer hook, so screen/spot/feed requests actually fire —
//       requests per season, accept/reject, mates accumulated, strength
//       distribution at season end, and the acceptance-chance swing the
//       ledger buys (strength vs the 50 baseline).
//   (C) the engine's chemistry sensitivity, isolated: the same five real
//       starters, same ratings, only their intangibles.chemistryMagnet
//       moved 0 vs 100. That field is read ONLY by teamChemistry
//       (chemistry.js:53/:55/:67; no sim reader besides them), so the
//       paired games differ in chemistry alone — a pure chem manipulation,
//       disclosed as such. (15, not 0: chemistry.js reads the fields with
//       `|| 50`, so a literal 0 would silently read as 50.) Pairs are
//       picked from mid-range-chem teams so
//       the 15..95 clamp does not hide the swing (real starters sit at
//       85..95, so the lowest-chem teams are picked and the low arm is
//       what moves).
//
// Usage: node scripts/measure/chemistry-s0.mjs [A|B|C] [seeds...]
// Deterministic: same args print the same totals (checksums at the end).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { overall, seasonToCard } from "../../js/data/players.js";
import { teamChemistry } from "../../js/engine/chemistry.js";
import { activeDuoIds } from "../../js/data/skills.js";
import { acceptanceChance, REL_START, teamplayOf } from "../../js/reborn/teamplay.js";
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const PART = (process.argv[2] || "ABC").toUpperCase();
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

const startersOf = (code, year) =>
  ROWS.filter((r) => r.team === code && r.season === year)
    .map(seasonToCard)
    .sort((a, b) => overall(b) - overall(a))
    .slice(0, 5);
const teamsOf = (year) => [...new Set(ROWS.filter((r) => r.season === year).map((r) => r.team))].sort();

// ---- A: the realistic chemistry range -------------------------------------
if (PART.includes("A")) {
  const YEARS = [1986, 1996, 2001, 2008, 2014, 2022];
  const rows = [];
  let capped = 0;
  let duoTeams = 0;
  let checksumA = 0;
  for (const year of YEARS) {
    for (const code of teamsOf(year)) {
      const five = startersOf(code, year);
      if (five.length < 5) continue;
      const chem = teamChemistry(five);
      const ovr = five.reduce((s, p) => s + overall(p), 0);
      const duos = activeDuoIds(five).length;
      if (chem >= 95) capped += 1;
      if (duos > 0) duoTeams += 1;
      checksumA = (checksumA + chem * 7 + ovr) % 1000000007;
      rows.push({ year, code, chem, ovr, duos });
    }
  }
  const chems = rows.map((r) => r.chem).sort((a, b) => a - b);
  const ovrs = rows.map((r) => r.ovr);
  const mx = avg(ovrs);
  const my = avg(chems);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const r of rows) {
    sxy += (r.ovr - mx) * (r.chem - my);
    sxx += (r.ovr - mx) ** 2;
    syy += (r.chem - my) ** 2;
  }
  const corr = sxy / Math.sqrt(sxx * syy);
  console.log(`---- A: starters chemistry over ${rows.length} team-seasons (${YEARS.join(", ")}): min ${chems[0]}, p10 ${pct(chems, 0.1)}, median ${pct(chems, 0.5)}, p90 ${pct(chems, 0.9)}, max ${chems[chems.length - 1]}`);
  console.log(`  at the 95 cap: ${capped}/${rows.length} (${Math.round((capped / rows.length) * 100)}%); teams with a duo bonus: ${duoTeams}/${rows.length}; OVR-sum vs chem correlation ${corr.toFixed(2)} (does chemistry just track talent?)`);
  for (const year of YEARS) {
    const ys = rows.filter((r) => r.year === year).map((r) => r.chem).sort((a, b) => a - b);
    console.log(`  ${year}: n=${ys.length} min ${ys[0]} median ${pct(ys, 0.5)} max ${ys[ys.length - 1]} capped ${rows.filter((r) => r.year === year && r.chem >= 95).length}`);
  }
  console.log(`checksum A ${checksumA} (same args => same checksum)`);
}

// ---- B: the PA3 ledger over real seasons ----------------------------------
if (PART.includes("B")) {
  const seeds = process.argv.slice(3).length ? process.argv.slice(3) : ["ch-s1", "ch-s2", "ch-s3"];
  const TRUSTS = [25, 80];
  // Best-answer hook (rookie-season.mjs): take the highest-value option the
  // game itself computes; null context means decline. Counts every ask.
  let asked = 0;
  const answer = (context) => {
    if (!context) return null;
    asked += 1;
    const valued = context.options.filter((o) => Number.isFinite(context.values?.[o]));
    if (!valued.length) return { choiceId: "pass" };
    return { choiceId: valued.reduce((a, b) => (context.values[a] >= context.values[b] ? a : b)) };
  };
  const seasonRows = [];
  let checksumB = 0;
  for (const startTrust of TRUSTS) {
    for (const seed of seeds) {
      let reborn = createRebornState(seed, ROWS);
      reborn.player.coachTrust = startTrust;
      const base = { ...buildSeason(reborn, ROWS), league: false };
      const heroCard = buildPlayerCard(reborn.identity, ROWS, { season: reborn.player.seasonYear });
      const s = { seed, startTrust, hero: heroCard.name, team: reborn.player.teamId, games: 0, requests: 0, accepted: 0, rejected: 0, settled: 0, matesEnd: 0, strengths: [], chances: [] };
      for (let g = 0; g < 82; g++) {
        const week = Math.floor(g / REBORN_GAMES_PER_WEEK) + 1;
        if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
        const out = await playGame(reborn, { ...base, index: g }, ROWS, { participation: { getMode: () => "key" }, onTakeover: ({ context }) => answer(context) });
        if (!out) break;
        reborn = out.reborn;
        s.games += 1;
        const items = out.report.teamplay?.items || [];
        for (const it of items) {
          if (it.rejected) { s.rejected += 1; s.requests += 1; if (Number.isFinite(it.chance)) s.chances.push(it.chance); }
          else { s.settled += 1; s.requests += 1; }
        }
      }
      const mates = Object.values(teamplayOf(reborn).mates);
      s.matesEnd = mates.length;
      s.strengths = mates.map((m) => m.strength).sort((a, b) => a - b);
      // The ledger's only gameplay effect, priced: acceptance chance at the
      // mate's real strength vs the 50 baseline, same other inputs.
      const swings = mates.map((m) => acceptanceChance({ autonomy: 30, chemistry: m.strength, opportunity: 70, roleInfluence: 40, iq: 70 }) - acceptanceChance({ autonomy: 30, chemistry: REL_START, opportunity: 70, roleInfluence: 40, iq: 70 }));
      s.swingMax = swings.length ? Math.max(...swings.map((x) => Math.abs(x))) : 0;
      s.swingMean = avg(swings.map((x) => Math.abs(x)));
      checksumB = (checksumB + s.requests * 31 + s.settled * 17 + s.matesEnd * 13 + Math.round(s.swingMean * 100)) % 1000000007;
      console.log(`${seed} start=${startTrust} ${heroCard.name} (${s.team}, ${heroCard.pos} OVR ${overall(heroCard)}): ${s.games} games, teamplay requests ${s.requests} (settled ${s.settled}, rejected ${s.rejected}), mates at end ${s.matesEnd}${s.strengths.length ? ` strength min ${s.strengths[0]} median ${pct(s.strengths, 0.5)} max ${s.strengths[s.strengths.length - 1]}` : ""}, acceptance swing vs 50: mean |${f1(s.swingMean * 100)}|pp max |${f1(s.swingMax * 100)}|pp`);
      seasonRows.push(s);
    }
  }
  const allStrengths = seasonRows.flatMap((s) => s.strengths).sort((a, b) => a - b);
  const allChances = seasonRows.flatMap((s) => s.chances);
  const liveBand = allChances.filter((c) => c >= 0.3 && c <= 0.7).length;
  console.log(`---- B: ${seasonRows.length} seasons, ${seasonRows.reduce((t, s) => t + s.games, 0)} games, ${asked} asks answered; teamplay requests ${seasonRows.reduce((t, s) => t + s.requests, 0)} (${f1(avg(seasonRows.map((s) => s.requests)))} per season; settled ${seasonRows.reduce((t, s) => t + s.settled, 0)}, rejected ${seasonRows.reduce((t, s) => t + s.rejected, 0)})`);
  console.log(`  mates at season end: ${f1(avg(seasonRows.map((s) => s.matesEnd)))} per season; strength over all mates min ${allStrengths[0] ?? "—"} median ${allStrengths.length ? pct(allStrengths, 0.5) : "—"} max ${allStrengths.length ? allStrengths[allStrengths.length - 1] : "—"}; mates above 60: ${allStrengths.filter((x) => x > 60).length}/${allStrengths.length}, below 40: ${allStrengths.filter((x) => x < 40).length}/${allStrengths.length}`);
  console.log(`  rejected requests carried a chance: ${allChances.length} recorded; in the live 30–70% band (where a strength swing could flip the roll): ${liveBand}/${allChances.length}`);
  console.log(`checksum B ${checksumB} (same args => same checksum)`);
}

// ---- C: engine sensitivity, chemistry alone --------------------------------
if (PART.includes("C")) {
  const N = Number(process.env.CHEM_N || 60);
  // Real starters sit at 85..95 (Part A: 70% at the 95 cap), so a
  // mid-range pair does not exist — pick the LOWEST-chem team of three
  // years instead. The low arm still drops (magnets 0 pulls chem down
  // ~14), the high arm caps at 95; the gap is what the clamp allows.
  const YEARS = [1996, 2001, 2008, 2014, 2022];
  const pairs = [];
  for (const year of YEARS) {
    let worst = null;
    for (const code of teamsOf(year)) {
      const five = startersOf(code, year);
      if (five.length < 5) continue;
      const chem = teamChemistry(five);
      if (!worst || chem < worst.chem) worst = { year, code, chem };
    }
    if (worst) pairs.push(worst);
    if (pairs.length >= 3) break;
  }
  const team = (code, year, magnet) => {
    const cards = ROWS.filter((r) => r.team === code && r.season === year)
      .map(seasonToCard)
      .sort((a, b) => overall(b) - overall(a))
      .slice(0, 10);
    if (magnet != null) {
      for (const p of cards.slice(0, 5)) p.intangibles = { ...p.intangibles, chemistryMagnet: magnet, leadership: magnet };
    }
    return { name: code, players: cards };
  };
  let checksumC = 0;
  for (const { year, code, chem } of pairs) {
    const oppCode = teamsOf(year).find((c) => c !== code);
    const withGlue = (m) => startersOf(code, year).map((p) => ({ ...p, intangibles: { ...p.intangibles, chemistryMagnet: m, leadership: m } }));
    const chemLo = teamChemistry(withGlue(15));
    const chemHi = teamChemistry(withGlue(99));
    const totals = { lo: [], hi: [] };
    for (let i = 0; i < N; i++) {
      for (const [arm, magnet] of [["lo", 15], ["hi", 99]]) {
        const sim = new GameSim({ home: team(code, year, magnet), away: team(oppCode, year, null), youSide: "home", injuries: false, speed: 3, lang: "en", rng: seededStream(hashSeed(`chem|${year}|${code}|${i}`)) });
        sim.runFast();
        const sum = (k) => sim.home.roster.reduce((t, p) => t + (p.stats?.[k] || 0), 0);
        const fga = sum("fga");
        const fgm = sum("fgm");
        totals[arm].push({ pts: sim.score.home, ast: sum("ast"), tov: sum("tov"), fgp: fga ? fgm / fga : 0 });
      }
    }
    const diff = (k) => avg(totals.hi.map((t) => t[k])) - avg(totals.lo.map((t) => t[k]));
    const se = (k) => {
      const ds = totals.hi.map((t, i) => t[k] - totals.lo[i][k]);
      const m = avg(ds);
      return Math.sqrt(avg(ds.map((d) => (d - m) ** 2)) / ds.length);
    };
    checksumC = (checksumC + Math.round(diff("pts") * 100) + Math.round(diff("ast") * 100)) % 1000000007;
    console.log(`${code} ${year} (natural starters chem ${chem}; glue 15 -> ${chemLo}, 99 -> ${chemHi}, gap ${chemHi - chemLo}): ${N} paired games vs ${oppCode} — pts ${f1(diff("pts"))} ± ${f1(se("pts"))}, ast ${f1(diff("ast"))} ± ${f1(se("ast"))}, tov ${f1(diff("tov"))} ± ${f1(se("tov"))}, FG% ${(diff("fgp") * 100).toFixed(1)}pp ± ${(se("fgp") * 100).toFixed(1)}pp (hi minus lo)`);
  }
  console.log(`checksum C ${checksumC} (same args => same checksum)`);
}
