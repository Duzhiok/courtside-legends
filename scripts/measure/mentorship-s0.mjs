// Mentorship S0: who can teach the hero, what can they teach, and what is
// the dead mentor boost slot worth (mentorship-design.md §6).
// Three parts, all on real code, nothing re-implemented:
//
//   (A) mentor availability at season start: 16 random-destiny heroes
//       (s0-0..15, the skill-tree S0 seeds), 1997 season. Same-team veterans
//       under the league rule (developmentRules mentorQualifies: age >= 27,
//       iq >= 72, on the roster) and the suggestedMentor pick (age >= 27,
//       top iq + overall). Legends on the team (legends.js, 8 names) and
//       twilight legends (season >= twilightFrom).
//   (B) teachable overlap: the mentor's owned signatures ∩ the hero's
//       studyableRules (not owned + rating gate met + learnable + a free
//       slot) — what B ("learn from the mentor") could teach on day one.
//       Also the union over ALL qualified veterans, plus fallback bars
//       with the age requirement dropped (iq >= 72 only, and the best
//       teammate by iq + overall at any age) — the league age bar never
//       fires in Reborn card-land, so the fallbacks say what is left.
//   (C) the 0.15 offseason boost, priced: 6 real full seasons (3 seeds x
//       trust 25/80, the #9/#8/#13 harness), developOffseason at multiplier
//       1 vs 1.15 on the real season log — points and attribute steps bought.
//       The multiplier is the slot contract.js never passes (all four boost
//       sources are dead in production); this prices only the mentor one.
//
// Usage: node scripts/measure/mentorship-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksums at the end).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK, rosterCards } from "../../js/reborn/season.js";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { chooseFocus, focusAttributes } from "../../js/reborn/training.js";
import { developOffseason } from "../../js/reborn/development.js";
import { studyableRules } from "../../js/career/player/signatureAwakening.js";
import { legendMeta } from "../../js/data/legends.js";
import { overall } from "../../js/data/players.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seedsA = process.argv.slice(2).length ? process.argv.slice(2) : Array.from({ length: 16 }, (_, i) => `s0-${i}`);
const seedsC = ["ms-s1", "ms-s2", "ms-s3"];
const TRUSTS = [25, 80];
const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

// ---- Part A + B: mentor availability + teachable overlap -----------------
// The league bar, verbatim: developmentRules.js mentorQualifies (age >= 27,
// iq >= 72, on the roster) and playerDevelopment.js suggestedMentor
// (age >= 27, top iq + overall).
const qualifies = (c) => Number(c.age) >= 27 && Number(c.iq) >= 72;
const mentorRank = (c) => Number(c.iq || 0) + overall(c);

let checksumA = 0;
let checksumA2 = 0;
const rowsA = [];
for (const seed of seedsA) {
  const reborn = createRebornState(seed, ROWS);
  const year = reborn.player.seasonYear;
  const team = reborn.player.teamId;
  const heroCard = buildPlayerCard(reborn.identity, ROWS, { season: year });
  const mates = rosterCards(ROWS, team, year).filter((c) => c.bref !== reborn.identity.bref);
  const qualified = mates.filter(qualifies);
  const suggested = [...mates.filter((c) => Number(c.age) >= 27)]
    .sort((a, b) => mentorRank(b) - mentorRank(a) || a.bref.localeCompare(b.bref))[0] || null;
  const legends = mates.filter((c) => legendMeta(c.bref));
  const twilight = legends.filter((c) => year >= (legendMeta(c.bref)?.twilightFrom || Infinity));
  const studyable = new Set(studyableRules(reborn.player.awakening, heroCard).map((r) => r.skillId));
  const heroOwns = new Set(heroCard.skills || []);
  const teachableFrom = (mentor) => (mentor?.skills || []).filter((s) => studyable.has(s));
  const teachableAny = [...new Set(qualified.flatMap((m) => teachableFrom(m)))];
  const teachableBest = suggested ? teachableFrom(suggested) : [];
  const unownedFromBest = suggested ? (suggested.skills || []).filter((s) => !heroOwns.has(s)) : [];
  // Fallback bars, because the age half of the league bar never fires in
  // Reborn card-land (see §6 note): iq-only pool, and the best teammate by
  // iq + overall with no age requirement at all.
  const iqOnly = mates.filter((c) => Number(c.iq) >= 72);
  const bestAnyAge = [...mates].sort((a, b) => mentorRank(b) - mentorRank(a) || a.bref.localeCompare(b.bref))[0] || null;
  const teachableBestAnyAge = bestAnyAge ? teachableFrom(bestAnyAge) : [];
  checksumA = (checksumA + qualified.length * 101 + teachableAny.length * 17 + legends.length * 7 + (suggested ? mentorRank(suggested) : 0)) % 1000000007;
  checksumA2 = (checksumA2 + iqOnly.length * 101 + teachableBestAnyAge.length * 17 + (bestAnyAge ? mentorRank(bestAnyAge) : 0)) % 1000000007;
  rowsA.push({ seed, team, year, hero: heroCard.name, qualified: qualified.length, suggested, legends: legends.length, twilight: twilight.length, studyable: studyable.size, teachableBest, teachableAny, unownedFromBest, iqOnly: iqOnly.length, bestAnyAge, teachableBestAnyAge });
  console.log(`${seed} ${heroCard.name} (${team} ${year}, ${heroCard.pos} age ${heroCard.age}): qualified veterans ${qualified.length}${qualified.length ? ` [${qualified.map((c) => `${c.name.split(" ").pop()} ${c.age}/iq${c.iq}`).join(", ")}]` : ""} | suggested: ${suggested ? `${suggested.name} (age ${suggested.age}, iq ${suggested.iq}, ovr ${overall(suggested)})` : "none"} | legends on team ${legends.length} (twilight ${twilight.length}) | studyable ${studyable.size} | teachable from suggested ${teachableBest.length}${teachableBest.length ? ` [${teachableBest.join(", ")}]` : ""} | teachable from any qualified ${teachableAny.length} | suggested owns ${unownedFromBest.length} the hero lacks`);
  console.log(`  fallback (no age bar): iq>=72 teammates ${iqOnly.length}${iqOnly.length ? ` [${iqOnly.map((c) => `${c.name.split(" ").pop()} iq${c.iq}`).join(", ")}]` : ""} | best any-age ${bestAnyAge ? `${bestAnyAge.name} (age ${bestAnyAge.age}, iq ${bestAnyAge.iq}, ovr ${overall(bestAnyAge)})` : "none"} | teachable from best any-age ${teachableBestAnyAge.length}${teachableBestAnyAge.length ? ` [${teachableBestAnyAge.join(", ")}]` : ""}`);
}
const withMentor = rowsA.filter((r) => r.qualified.length > 0).length;
console.log(`---- A: ${withMentor}/${rowsA.length} heroes have >=1 qualified veteran (mean ${f1(avg(rowsA.map((r) => r.qualified)))}); suggested mentor exists for ${rowsA.filter((r) => r.suggested).length}/${rowsA.length}; legends on team ${rowsA.filter((r) => r.legends > 0).length}/${rowsA.length} heroes, twilight legends ${rowsA.filter((r) => r.twilight > 0).length}/${rowsA.length}`);
console.log(`  teachable from the suggested mentor: mean ${f1(avg(rowsA.map((r) => r.teachableBest.length)))} (heroes with >=1: ${rowsA.filter((r) => r.teachableBest.length > 0).length}/${rowsA.length}); from any qualified veteran: mean ${f1(avg(rowsA.map((r) => r.teachableAny.length)))} (heroes with >=1: ${rowsA.filter((r) => r.teachableAny.length > 0).length}/${rowsA.length})`);
console.log(`  fallback (no age bar): iq>=72 teammates mean ${f1(avg(rowsA.map((r) => r.iqOnly)))} (heroes with >=1: ${rowsA.filter((r) => r.iqOnly > 0).length}/${rowsA.length}); teachable from the best any-age teammate: mean ${f1(avg(rowsA.map((r) => r.teachableBestAnyAge.length)))} (heroes with >=1: ${rowsA.filter((r) => r.teachableBestAnyAge.length > 0).length}/${rowsA.length})`);
console.log(`checksum A ${checksumA} (same args => same checksum)`);
console.log(`checksum A2 (fallback bars) ${checksumA2} (same args => same checksum)`);

// ---- Part C: the 0.15 mentor boost, priced on real seasons ---------------
async function playSeason(seed, startTrust) {
  let reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = startTrust;
  const season = buildSeason(reborn, ROWS);
  for (let g = 0; g < season.games.length; g++) {
    const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
    if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
    const out = await playGame(reborn, season, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
  }
  return reborn;
}

let checksumC = 0;
for (const startTrust of TRUSTS) {
  for (const seed of seedsC) {
    const reborn = await playSeason(seed, startTrust);
    const year = reborn.player.seasonYear;
    const card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: year });
    const focus = reborn.player.training?.focus ? focusAttributes(reborn.player.training.focus) : [];
    const base = developOffseason({ card, log: reborn.player.seasonLog, year, focus, plan: reborn.player.offseasonPlan, bank: reborn.player.development?.bank });
    const mentored = developOffseason({ card, log: reborn.player.seasonLog, year, focus, plan: reborn.player.offseasonPlan, bank: reborn.player.development?.bank, multiplier: 1.15 });
    const steps = (r) => Object.values(r.deltas).reduce((s, n) => s + n, 0);
    const gained = Object.entries(mentored.deltas).filter(([a, n]) => (base.deltas[a] || 0) !== n).map(([a, n]) => `${a} ${base.deltas[a] || 0}->${n}`).join(", ");
    checksumC = (checksumC + base.points * 31 + mentored.points * 17 + steps(mentored)) % 1000000007;
    console.log(`${seed} start=${startTrust} ${card.name} age ${card.age}: points ${base.points} -> ${mentored.points} (+${mentored.points - base.points}); steps ${steps(base)} -> ${steps(mentored)} (+${steps(mentored) - steps(base)})${gained ? `; moved: ${gained}` : " (same steps)"}`);
  }
}
console.log(`checksum C ${checksumC} (same args => same checksum)`);
