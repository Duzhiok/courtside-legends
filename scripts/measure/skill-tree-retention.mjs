// Skill tree: of the heroes who MEET A NODE'S TREE GATE, how many actually KEEP the skill on their card?
// The tree gate (js/data/skillTree.js) is an ability floor; the card has a second, separate retention rule (body / age, js/data/skills.js).
// When the two disagree, a player pays fragments for a skill that is silently not on his card (the B201 finding for steals, here for all 39 nodes).
// No simulation: pure data over a pool of generated Reborn heroes. Usage: node scripts/measure/skill-tree-retention.mjs [pool=200]
import { readFileSync } from "node:fs";
import { buildPlayerCard, createRebornState } from "../../js/reborn/identity.js";
import { awakenedSkillIds } from "../../js/career/player/signatureAwakening.js";
import { treeSkillIds, gateMet } from "../../js/reborn/skillTree.js";
import { SKILL_TREE } from "../../js/data/skillTree.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const POOL = Number(process.argv[2]) || 200;
const cardOf = (r, skills) => {
  if (skills) r.player.skillTree = { version: 1, unlocked: skills.map((skillId) => ({ skillId, source: "tree" })) };
  return buildPlayerCard(r.identity, ROWS, { growth: r.player.growth, season: r.identity.season, extraSkills: [...awakenedSkillIds(r.player.awakening), ...treeSkillIds(r)] });
};
const heroes = Array.from({ length: POOL }, (_, i) => createRebornState(`ret-${i}`, ROWS));
const baseCards = heroes.map((r) => cardOf(structuredClone(r)));
const rows = [];
for (const node of SKILL_TREE) {
  let gate = 0;
  let kept = 0;
  heroes.forEach((r, i) => {
    if (!gateMet(baseCards[i], node) || (baseCards[i].skills || []).includes(node.id)) return;
    gate++;
    if ((cardOf(structuredClone(r), [node.id]).skills || []).includes(node.id)) kept++;
  });
  rows.push({ id: node.id, branch: node.branch, tier: node.tier, gate, kept });
}
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : " - ");
for (const r of rows) console.log(`${r.branch.padEnd(10)} T${r.tier} ${r.id.padEnd(20)} meet the tree gate ${String(r.gate).padStart(3)}  keep it ${String(r.kept).padStart(3)}  (${pct(r.kept, r.gate)})${r.gate && r.kept / r.gate < 0.8 ? "   <-- loses it" : ""}`);
const bad = rows.filter((r) => r.gate >= 10 && r.kept / r.gate < 0.8);
console.log(`\nnodes where fewer than 80% of the heroes who can buy it can keep it (gate >= 10 heroes): ${bad.length} of ${rows.length}`);
for (const r of bad) console.log(`  ${r.id}: ${r.kept}/${r.gate} keep it`);
