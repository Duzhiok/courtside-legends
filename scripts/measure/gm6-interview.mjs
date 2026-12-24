// B277 (GM6-S2) measurement: what would a private interview tell the front office?
//   node scripts/measure/gm6-interview.mjs [drafts=120]
// Deterministic. Real classes exactly as the draft draws them (1996-2010 debut classes with their real cards, plus all-generated
// 2030+ classes), 30 prospects each. An interview reads the prospect's character FOCUS (the two needs that stand out against the
// league, js/engine/playerNeeds.js) off his real card, so what matters is whether that read tells prospects APART:
//   - how often each need is a focus, per source (a need that is everybody's, or nobody's, tells nothing);
//   - how many distinct focus pairs there are and how much the biggest pair holds;
//   - how often two random prospects of one class have the same pair (the chance an interview "has no news").
import { readFileSync } from "node:fs";
import { overall, PLAYERS, seasonToCard } from "../../js/data/players.js";
import { buildCareerSpanIndex } from "../../js/data/careerArc.js";
import { rookieClassForYear } from "../../js/engine/leagueDraft.js";
import { NEED_IDS, playerNeeds } from "../../js/engine/playerNeeds.js";

const DRAFTS = Number(process.argv[2]) || 120;
const rows = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(rows);
PLAYERS.push(...rows.map(seasonToCard));

const bySource = new Map();
const sameInClass = { pairs: 0, same: 0 };
for (let d = 0; d < DRAFTS; d++) {
  const year = d % 2 ? 2030 + (d % 20) : 1996 + (d % 15);
  const prospects = rookieClassForYear(year, { seed: `gm6i:${d}:${year}:draft`, minimumSize: 30 }).slice(0, 30);
  const keys = prospects.map((p) => playerNeeds(p.player, { overall: overall(p.player) }).focus.join("+"));
  prospects.forEach((p, i) => {
    const list = bySource.get(p.source) || [];
    list.push({ focus: keys[i].split("+") });
    bySource.set(p.source, list);
  });
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    sameInClass.pairs++;
    if (keys[i] === keys[j]) sameInClass.same++;
  }
}

const pct = (n, of) => `${((100 * n) / of).toFixed(0)}%`.padStart(4);
for (const [source, list] of bySource) {
  console.log(`\n== ${source}: ${list.length} prospects`);
  const labelShare = NEED_IDS.map((id) => [id, list.filter((e) => e.focus.includes(id)).length]).sort((a, b) => b[1] - a[1]);
  console.log("focus share by need:  " + labelShare.map(([id, n]) => `${id} ${pct(n, list.length).trim()}`).join(" · "));
  const pairCount = new Map();
  for (const e of list) pairCount.set(e.focus.join(" + "), (pairCount.get(e.focus.join(" + ")) || 0) + 1);
  const pairs = [...pairCount.entries()].sort((a, b) => b[1] - a[1]);
  console.log(`distinct focus pairs: ${pairs.length}; top five: ` + pairs.slice(0, 5).map(([k, n]) => `${k} ${pct(n, list.length).trim()}`).join(" | "));
}
console.log(`\ntwo random prospects of one class share the same focus pair: ${pct(sameInClass.same, sameInClass.pairs).trim()} of ${sameInClass.pairs} pairs`);
