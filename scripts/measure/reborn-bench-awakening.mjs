// Benched-rookie awakening paths (Career 2.0): can a rookie who sits still awaken, and do the fragment paths (study) change that? Real engine, fixed seeds, trains every week.
//   node scripts/measure/reborn-bench-awakening.mjs <base|study> <comma seeds, e.g. 3,4,6> [games=82]
// Per rookie: games with 8+ minutes (what counts as evidence at all), fragments earned and left, studies bought, what awakened and when.
import { readFileSync } from "node:fs";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { settleSkills } from "../../js/reborn/skillSettle.js";
import { buyStudy, studyBlocker, studyTargets, STUDY_COST } from "../../js/reborn/study.js";
import { fragmentLedger } from "../../js/reborn/fragments.js";
import { AWAKENING_RULES, MIN_EVIDENCE_MINUTES } from "../../js/career/player/signatureAwakening.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const MODE = process.argv[2] || "base";
const SEEDS = (process.argv[3] || "3").split(",").map(Number);
const GAMES = Number(process.argv[4]) || 82;
const PER_WEEK = 4;
const ruleOf = (id) => AWAKENING_RULES.find((r) => r.skillId === id)?.id || id;

async function oneSeed(n) {
  let reborn = createRebornState(`rookie-trial-${n}`, ROWS);
  const season = buildSeason(reborn, ROWS);
  const cardFor = (r, year) => buildPlayerCard(r.identity, ROWS, { growth: r.player.growth, season: year ?? season.year });
  const out = { n, name: reborn.identity?.name, evidenceGames: 0, earned: 0, studies: 0, awakened: [] };
  for (let i = 0; i < Math.min(GAMES, season.games.length); i += 1) {
    const week = Math.floor(season.index / PER_WEEK) + 1;
    reborn.player.training = { focus: "defense", week };
    if (MODE === "study") {
      const card = cardFor(reborn, season.year);
      const target = studyTargets(reborn, card).learn.find((id) => !studyBlocker(reborn, week, card, id));
      if (target && fragmentLedger(reborn).balance >= STUDY_COST) { reborn = buyStudy(reborn, week, card, target); out.studies += 1; }
    }
    const res = await playGame(reborn, season, ROWS, { trainingDone: true });
    if (!res) break;
    reborn = res.reborn;
    if ((res.report.line?.min ?? 0) >= MIN_EVIDENCE_MINUTES) out.evidenceGames += 1;
    out.earned += res.report.fragments?.earned || 0;
    for (const a of settleSkills(reborn, res.report, cardFor).awakened) out.awakened.push({ game: i + 1, rule: ruleOf(a.skillId) });
  }
  out.role = reborn.player.rotationRole;
  out.left = fragmentLedger(reborn).balance;
  return out;
}

for (const n of SEEDS) {
  const r = await oneSeed(n);
  console.log(JSON.stringify({ mode: MODE, ...r }));
}
