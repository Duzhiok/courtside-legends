// Endorsement (#14) S0: what a rookie season actually gives an endorsement
// deal to be priced from — all on real code, nothing re-implemented.
//
//   (A) Hero market anchor: the hero IS a real 1997 roster card
//       (createRebornState draws a row), so his own market value is
//       computable: playerPrice (gold price of "himself") + marketMeta
//       (fiction salaryEst / league avg / salaryMult — estimateMarketContract
//       is not exported, so the numbers are parsed out of marketMeta's
//       verbatim text, never re-derived). Fiction-$ tiers are shown as
//       1% / 5% / 10% of his salaryEst.
//   (B) Candidate endorsement gates: how many of the 6 rookie seasons
//       would qualify for a local / regional / national deal under
//       story-signal gates (standout / 20-pt games / honours). Gates are
//       CANDIDATES being measured, not decisions — the per-season signal
//       values are printed so the owner can set the real gates.
//   (C) Gold对照 (pure arithmetic over the real constants, no sim):
//       candidate per-season gold payouts (local 50 / regional 150 /
//       national 400) expressed against ranked pay (40 win / 12 loss,
//       account.js:436), hosted-day taper (~195/day at 50% win) and weekly
//       cap (~650), scout packs (70-100) and Lifestyle Shop bands
//       (frames 50-100, clothing 80-200, furniture 100-500).
//
// Heroes: N fresh random-destiny Reborn states, one full 82-game season
// each at trust 25 (fringe) and trust 80 (starter), then the real
// playoffs. Same harness as the #12 reputation S0 (seeds end-s1..s3 for
// a fresh checksum domain).
//
// Usage: node scripts/measure/endorsement-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { chooseFocus } from "../../js/reborn/training.js";
import { enterPlayoffs, playPlayoffGame } from "../../js/reborn/playoffFlow.js";
import { playerPrice, marketMeta } from "../../js/data/intangibles.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ["end-s1", "end-s2", "end-s3"];
const TRUSTS = [25, 80];

const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const isDD = (e) => [e.pts, e.reb, e.ast].filter((v) => (v || 0) >= 10).length >= 2;

// Candidate gates (being measured, not decided). A season qualifies for
// the highest tier whose gate it clears; tiers are cumulative in fiction
// (a national hero also clears local), the counts below are "at least".
const GATES = {
  local: (a) => a.story.standout >= 5 || a.pts10 >= 10,
  regional: (a) => a.story.standout >= 15 || a.pts20 >= 5 || a.honors.includes("finalist"),
  national: (a) => a.honors.includes("champion") || a.pts20 >= 15 || a.story.standout >= 25,
};
// Candidate per-season gold payouts (measurement inputs, not decisions).
const GOLD_PAYOUT = { local: 50, regional: 150, national: 400 };

/** Parse "Est. salary 1.3M (league avg 2.4M · 0.56×)" into dollars + mult. */
function parseMarketMeta(text) {
  const sal = text.match(/salary ([\d.]+)(M|K)/);
  const avgM = text.match(/league avg ([\d.]+)(M|K)/);
  const mult = text.match(/· ([\d.]+)×/);
  const toDollars = (m) => (m ? parseFloat(m[1]) * (m[2] === "M" ? 1e6 : 1e3) : 0);
  return { salaryEst: toDollars(sal), leagueAvg: toDollars(avgM), mult: mult ? parseFloat(mult[1]) : 0 };
}

/** One full season + playoffs, returning everything the design's S1 derive would read. */
async function runSeason(seed, trust) {
  let reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = trust;
  const season = buildSeason(reborn, ROWS);
  const story = { standout: 0, rivalryWin: 0, takeover: 0, fragEarned: 0 };
  for (let g = 0; g < season.games.length; g++) {
    const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
    if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
    const out = await playGame(reborn, season, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
    const reasons = out.report?.fragments?.reasons || [];
    if (reasons.includes("standout")) story.standout += 1;
    if (reasons.includes("rivalry-win")) story.rivalryWin += 1;
    if (out.report?.takeover) story.takeover += 1;
    story.fragEarned += out.report?.fragments?.earned || 0;
  }
  const log = (reborn.player.seasonLog || []).filter((e) => !e.po);
  const wins = log.filter((e) => e.won).length;
  const losses = log.length - wins;
  const gs = log.map((e) => e.gs).filter(Number.isFinite);

  // Real playoffs: enter, then play every user game until the run ends.
  reborn = await enterPlayoffs(reborn, ROWS);
  let poGames = 0;
  for (;;) {
    const out = await playPlayoffGame(reborn, ROWS, {});
    if (!out) break;
    reborn = out.reborn;
    poGames += 1;
  }
  const poStatus = reborn.playoffs?.status ?? "unavailable";
  const honors = (reborn.honors || []).map((h) => h.type);

  // The hero's own market anchor: his real 1997 card — or, for a fictional
  // draw, the generated player object stored on the identity (its cardId
  // is a generated id, not a roster row, so the roster lookup misses).
  const cardId = reborn.identity?.cardId;
  const card = ROWS.find((p) => p.id === cardId) || reborn.identity?.generated || null;
  if (!card) throw new Error(`endorsement-s0: no card for hero ${reborn.identity?.name} (${cardId})`);
  const metaText = card ? marketMeta(card, "en") : "";
  const market = card ? parseMarketMeta(metaText) : { salaryEst: 0, leagueAvg: 0, mult: 0 };
  const goldPrice = card ? playerPrice(card) : 0;
  const played = log.filter((e) => (e.min || 0) > 0);
  return {
    seed, trust, wins, losses, poStatus, poGames, honors,
    roleEnd: reborn.player.rotationRole, trustEnd: reborn.player.coachTrust,
    story,
    pts: log.reduce((s, e) => s + (e.pts || 0), 0),
    played: played.length,
    maxPts: Math.max(0, ...log.map((e) => e.pts || 0)),
    gsMean: avg(gs), gsMax: Math.max(0, ...gs),
    pts10: log.filter((e) => (e.pts || 0) >= 10).length,
    pts20: log.filter((e) => (e.pts || 0) >= 20).length,
    dd: log.filter(isDD).length,
    hero: { name: reborn.identity.name, team: reborn.identity.team, pos: reborn.identity.pos, kind: reborn.identity.kind, ...market, goldPrice, metaText },
  };
}

const tierOf = (a) => (GATES.national(a) ? "national" : GATES.regional(a) ? "regional" : GATES.local(a) ? "local" : "none");

let checksum = 0;
const all = [];
for (const trust of TRUSTS) {
  const perSeed = [];
  for (const seed of seeds) {
    const a = await runSeason(seed, trust);
    checksum = (checksum + a.pts * 31 + a.wins * 7 + a.story.standout * 13 + a.poGames * 17 + a.hero.goldPrice * 3 + a.hero.salaryEst / 1000) % 1000000007;
    perSeed.push(a);
    all.push(a);
    const h = a.hero;
    console.log(`${seed} trust=${trust}: hero ${h.name} (${h.kind}, ${h.pos}, ${h.team}) salary $${(h.salaryEst / 1e6).toFixed(2)}M (avg $${(h.leagueAvg / 1e6).toFixed(1)}M · ${h.mult}×) goldPrice ¤${h.goldPrice} | team ${a.wins}-${a.losses} po=${a.poStatus} honors=[${a.honors.join(",") || "-"}] role=${a.roleEnd} | story: standout x${a.story.standout} rivalryWin x${a.story.rivalryWin} takeover x${a.story.takeover} | 10pt x${a.pts10} 20pt x${a.pts20} DD x${a.dd} maxPts ${a.maxPts} | tier=${tierOf(a)}`);
  }
  console.log(`---- trust=${trust} (${perSeed.length} seasons): tiers national ${perSeed.filter((a) => tierOf(a) === "national").length} / regional ${perSeed.filter((a) => tierOf(a) === "regional").length} / local ${perSeed.filter((a) => tierOf(a) === "local").length} / none ${perSeed.filter((a) => tierOf(a) === "none").length}; standout mean ${f1(avg(perSeed.map((a) => a.story.standout)))} (range ${Math.min(...perSeed.map((a) => a.story.standout))}-${Math.max(...perSeed.map((a) => a.story.standout))}), 20pt mean ${f1(avg(perSeed.map((a) => a.pts20)))} (range ${Math.min(...perSeed.map((a) => a.pts20))}-${Math.max(...perSeed.map((a) => a.pts20))})`);
}

// (A) Hero market anchor, across all 6 seasons.
const mults = all.map((a) => a.hero.mult);
const sals = all.map((a) => a.hero.salaryEst);
const prices = all.map((a) => a.hero.goldPrice);
console.log(`\n(A) hero market anchor (n=${all.length}): salaryMult mean ${f1(avg(mults))} (range ${Math.min(...mults)}–${Math.max(...mults)}); salaryEst mean $${(avg(sals) / 1e6).toFixed(2)}M (range $${(Math.min(...sals) / 1e6).toFixed(2)}M–$${(Math.max(...sals) / 1e6).toFixed(2)}M); goldPrice mean ¤${f1(avg(prices))} (range ¤${Math.min(...prices)}–¤${Math.max(...prices)})`);
console.log(`  fiction-$ endorsement value at % of salaryEst: 1% mean $${Math.round(avg(sals) * 0.01).toLocaleString("en-US")} (range $${Math.round(Math.min(...sals) * 0.01).toLocaleString("en-US")}–$${Math.round(Math.max(...sals) * 0.01).toLocaleString("en-US")}); 5% mean $${Math.round(avg(sals) * 0.05).toLocaleString("en-US")}; 10% mean $${Math.round(avg(sals) * 0.10).toLocaleString("en-US")} (range $${Math.round(Math.min(...sals) * 0.10).toLocaleString("en-US")}–$${Math.round(Math.max(...sals) * 0.10).toLocaleString("en-US")})`);

// (B) Candidate gates across all 6 seasons.
const tiers = all.map(tierOf);
console.log(`\n(B) candidate gates (n=${all.length} rookie seasons): national ${tiers.filter((t) => t === "national").length}, regional ${tiers.filter((t) => t === "regional").length}, local ${tiers.filter((t) => t === "local").length}, none ${tiers.filter((t) => t === "none")} — zero-deal seasons ${tiers.filter((t) => t === "none").length}/${all.length}`);
console.log(`  gate inputs: standout range ${Math.min(...all.map((a) => a.story.standout))}–${Math.max(...all.map((a) => a.story.standout))}, 20pt range ${Math.min(...all.map((a) => a.pts20))}–${Math.max(...all.map((a) => a.pts20))}, champion ${all.filter((a) => a.honors.includes("champion")).length}/${all.length}, finalist ${all.filter((a) => a.honors.includes("finalist")).length}/${all.length}`);

// (C) Gold对照 — pure arithmetic over the real constants (sources in the header).
const RANKED_WIN = 40, RANKED_LOSS = 12; // js/data/account.js:436
const rankedExpected = (RANKED_WIN + RANKED_LOSS) / 2; // 26/game at 50% win
const HOSTED_DAY = 7.5 * rankedExpected; // taper 5x1 + 5x0.5 + 10x0 game-equivalents
const HOSTED_WEEK_CAP = 25 * rankedExpected; // 25 rewarded games, before taper
const SCOUT_MID = 85; // 70-100, careerEconomy.js:22-23
console.log(`\n(C) gold对照 (real constants, no sim): ranked expected ¤${rankedExpected}/game (50% win); hosted day ¤${HOSTED_DAY.toFixed(0)}; hosted week cap ¤${HOSTED_WEEK_CAP}; scout pack ¤70–100 (mid ¤${SCOUT_MID}); Lifestyle Shop frames ¤50–100 / clothing ¤80–200 / furniture ¤100–500`);
for (const tier of ["local", "regional", "national"]) {
  const g = GOLD_PAYOUT[tier];
  console.log(`  ${tier} ¤${g}/season ≈ ${(g / rankedExpected).toFixed(1)} ranked wins (50%) · ${(g / SCOUT_MID).toFixed(1)} scout packs · ${(100 * g / HOSTED_WEEK_CAP).toFixed(0)}% of a hosted-week cap · ${(100 * g / HOSTED_DAY).toFixed(0)}% of a hosted day`);
}
console.log(`checksum ${checksum} (same args => same checksum)`);
