// Skill-eligibility audit (read-only): who does a skill's athletic gate shut out although the skill's OWN stat qualifies? Real player-seasons, no rule changed.
//   node scripts/measure/skill-gate-audit.mjs
// Population: 1980+ player-seasons with 40+ games and 15+ mpg. Cards come from the same seasonToCard the game uses; canRetainSkill is the game's own rule
// (a hand-curated signature of a real star bypasses the speed/athleticism gate, so he shows as retained - those are not the people the rule hurts).
import { readFileSync } from "node:fs";
import { seasonToCard } from "../../js/data/players.js";
import { canRetainSkill, unmetAthleticGates } from "../../js/data/skills.js";

const rows = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players
  .filter((r) => r.season >= 1980 && r.gp >= 40 && (r.mpg ?? r.mp ?? 0) >= 15);
const cards = rows.map((r) => ({ r, c: seasonToCard(r) }));

// "primary": the skill's own stat qualifies (the numbers are the rules' own, signatureAwakening.js / skills.js SKILL_ATHLETE_GATES)
const SKILLS = {
  rim_protector: { primary: (c) => c.block >= 68, label: "block >= 68" },
  not_in_my_house: { primary: (c) => c.block >= 78, label: "block >= 78" },
  block_artist: { primary: (c) => c.block >= 80, label: "block >= 80" },
  thief: { primary: (c) => c.steal >= 62, label: "steal >= 62" },
  glove: { primary: (c) => c.steal >= 62, label: "steal >= 62" },
};
// Counterfactual second paths (counted only; nothing is changed): a positional protector / an anticipating thief waive speed and athleticism, keep age and the stat.
const POSITIONAL = (c) => c.heightCm >= 208 && c.defense >= 68;
const ANTICIPATOR = (c) => c.steal >= 72 && c.defense >= 65 && c.speed >= 55;
const ANTICIPATOR_BIG = (c) => c.steal >= 72 && c.defense >= 65;   // no speed floor at all: anticipation, not foot speed

const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(0)}%` : "-");
console.log(`population: ${cards.length} player-seasons (1980+, 40+ gp, 15+ mpg)\n`);
for (const [id, def] of Object.entries(SKILLS)) {
  const primary = cards.filter(({ c }) => def.primary(c));
  const blocked = primary.filter(({ c }) => !canRetainSkill(c, id));
  const keys = {};
  for (const { c } of blocked) for (const g of unmetAthleticGates(c, id)) keys[g.key] = (keys[g.key] || 0) + 1;
  const bigs = blocked.filter(({ c }) => c.heightCm >= 208).length;
  const alt = id === "thief" || id === "glove" ? ANTICIPATOR : POSITIONAL;
  const freed = blocked.filter(({ c }) => alt(c) && !unmetAthleticGates(c, id).some((g) => g.key === "age"));
  console.log(`${id.padEnd(16)} stat qualifies (${def.label}): ${String(primary.length).padStart(4)}  shut out by body/age: ${String(blocked.length).padStart(4)} (${pct(blocked.length, primary.length)})  of them 208cm+: ${bigs}  gates: ${JSON.stringify(keys)}`);
  console.log(`${"".padEnd(16)} a second path (${alt === POSITIONAL ? "208cm+ & defense>=68" : "steal>=72 & defense>=65 & speed>=55"}) would let in ${freed.length} of them (${pct(freed.length, blocked.length)})`);
  if (alt === ANTICIPATOR) {
    const noFloor = blocked.filter(({ c }) => ANTICIPATOR_BIG(c) && !unmetAthleticGates(c, id).some((g) => g.key === "age"));
    console.log(`${"".padEnd(16)} ...with no speed floor (steal>=72 & defense>=65): ${noFloor.length} (${pct(noFloor.length, blocked.length)}), of whom 208cm+: ${noFloor.filter(({ c }) => c.heightCm >= 208).length}`);
  }
}

// Named examples: best season of each by block (bigs) / steal (thief), with the verdicts and the reasons.
const NAMES = [["eatonma01", "Mark Eaton"], ["duncati01", "Tim Duncan"], ["mutomdi01", "Dikembe Mutombo"], ["wallabe01", "Ben Wallace"], ["olajuha01", "Hakeem Olajuwon"],
  ["robinda01", "David Robinson"], ["paytoga01", "Gary Payton"], ["stockjo01", "John Stockton"]];
console.log("\nbest block/steal season per player: stat, speed, ath-relevant, then verdict (R = retained, - = shut out, reason)");
for (const [bref, name] of NAMES) {
  const mine = cards.filter(({ r }) => r.bref === bref);
  if (!mine.length) continue;
  const best = bref === "paytoga01" || bref === "stockjo01" ? mine.sort((a, b) => b.c.steal - a.c.steal)[0] : mine.sort((a, b) => b.c.block - a.c.block)[0];
  const { r, c } = best;
  const skills = bref === "paytoga01" || bref === "stockjo01" ? ["thief", "glove"] : ["rim_protector", "not_in_my_house", "block_artist"];
  const verdicts = skills.map((id) => {
    const why = unmetAthleticGates(c, id).map((g) => `${g.key} ${g.have}/${g.max ? "<=" : ""}${g.need}`).join(",");
    return `${id}:${canRetainSkill(c, id) ? "R" : `- (${why})`}`;
  });
  console.log(`${name.padEnd(17)} ${r.season} ${String(c.heightCm).padStart(3)}cm block ${String(Math.round(c.block)).padStart(2)} steal ${String(Math.round(c.steal)).padStart(2)} speed ${String(Math.round(c.speed)).padStart(2)} str ${String(Math.round(c.strength)).padStart(2)}  ${verdicts.join("  ")}`);
}
