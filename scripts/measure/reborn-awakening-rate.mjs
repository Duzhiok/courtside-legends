// Reborn rookie awakening rate (Career 2.0): what a new Player Reborn actually awakens in his first season, with the REAL engine and the same per-game settlement the screen does
// (reborn/skillSettle.js -> signatureAwakening.recordGame). Fixed seeds; the player trains every week (what a diligent player does), takeover is passed.
//   node scripts/measure/reborn-awakening-rate.mjs [seeds=12] [games=82] [firstSeed=1]
// Prints per seed and a summary: how many awaken at all, when the first one comes, by what rule, and by the role he ends up in.
import { readFileSync } from "node:fs";
import { createRebornState, buildPlayerCard } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { settleSkills } from "../../js/reborn/skillSettle.js";
import { AWAKENING_RULES } from "../../js/career/player/signatureAwakening.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const SEEDS = Number(process.argv[2]) || 12;
const GAMES = Number(process.argv[3]) || 82;
const FIRST = Number(process.argv[4]) || 1;
const week = (i) => Math.floor(i / 4) + 1;
const ruleOf = (skillId) => AWAKENING_RULES.find((r) => r.skillId === skillId)?.id || skillId;

async function oneSeed(seedName) {
  let reborn = createRebornState(seedName, ROWS);
  const season = buildSeason(reborn, ROWS);
  const cardFor = (r, year) => buildPlayerCard(r.identity, ROWS, { growth: r.player.growth, season: year ?? season.year });
  const out = { seed: seedName, name: reborn.identity?.name || reborn.identity?.bref, min12: 0, games: 0, awakened: [] };
  for (let i = 0; i < Math.min(GAMES, season.games.length); i += 1) {
    reborn.player.training = { focus: "defense", week: week(season.index) };
    const res = await playGame(reborn, season, ROWS, { trainingDone: true });
    if (!res) break;
    reborn = res.reborn;
    out.games += 1;
    if ((res.report.line?.min ?? 0) >= 12) out.min12 += 1;
    const s = settleSkills(reborn, res.report, cardFor);
    for (const a of s.awakened) out.awakened.push({ game: i + 1, rule: ruleOf(a.skillId) });
  }
  out.role = reborn.player.rotationRole;
  return out;
}

const rows = [];
for (let s = FIRST; s < FIRST + SEEDS; s += 1) {
  const t0 = Date.now();
  const r = await oneSeed(`rookie-trial-${s}`);
  rows.push(r);
  console.log(`${r.seed} ${String(r.name).padEnd(22)} role ${String(r.role).padEnd(9)} min12 ${String(r.min12).padStart(2)}/${r.games}  awakened ${r.awakened.map((a) => `${a.rule}@${a.game}`).join(", ") || "-"}  ${Date.now() - t0}ms`);
}
const any = rows.filter((r) => r.awakened.length);
console.log(`\nSUMMARY ${rows.length} rookies, ${GAMES} games: ${any.length} awakened at least one (${Math.round((100 * any.length) / rows.length)}%), ${rows.reduce((n, r) => n + r.awakened.length, 0)} skills in all`);
const byRole = {};
for (const r of rows) (byRole[r.role] ||= []).push(r);
for (const [role, g] of Object.entries(byRole)) console.log(`  ${role.padEnd(10)} n=${g.length}  awakened>=1: ${g.filter((r) => r.awakened.length).length}  avg minutes>=12 games: ${(g.reduce((n, r) => n + r.min12, 0) / g.length).toFixed(1)}`);
const first = any.map((r) => Math.min(...r.awakened.map((a) => a.game))).sort((a, b) => a - b);
console.log(`  first awakening at game: ${first.join(", ") || "-"}`);
const rules = {};
for (const r of rows) for (const a of r.awakened) rules[a.rule] = (rules[a.rule] || 0) + 1;
console.log(`  by rule: ${Object.entries(rules).map(([k, v]) => `${k} ${v}`).join("  ") || "none"}`);
