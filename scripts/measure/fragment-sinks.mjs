// B185 (skill preparation): where do a Reborn hero's fragments go? Real identities, real season (createRebornState + buildSeason + playSeason, no asks), the real skill tree.
// Per identity: what the tree lets him unlock the day he starts (gate met, prerequisite owned) and how far he is from the cheapest node he cannot; then what one season
// pays him in fragments, split by how much he plays. Run in shards (a season costs ~25 s).
// Usage: node scripts/measure/fragment-sinks.mjs [identities=80] [shards=cpus-1]
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { buildPlayerCard, createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playSeason } from "../../js/reborn/season.js";
import { SKILL_TREE, TIER_COST } from "../../js/data/skillTree.js";
import { canUnlock, gateMet, ownedTreeSkillIds } from "../../js/reborn/skillTree.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const N = Number(process.argv[2]) || 80;
const shortfall = (card, node) => (node.gate || []).reduce((t, c) => t + Math.max(0, c.min - (c.any ? Math.max(...c.any.map((a) => Number(card?.[a]) || 0)) : Number(card?.[c.attr]) || 0)), 0);
const tierOf = (mpg) => (mpg < 3 ? "dnp" : mpg < 12 ? "bench" : mpg < 24 ? "rotation" : "starter");

async function shard(index, shards) {
  const out = [];
  for (let s = index; s < N; s += shards) {
    const reborn = createRebornState(`sinks-${s}`, ROWS);
    const card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth });
    const rich = structuredClone(reborn);
    rich.player.fragments = { balance: 99, history: [] };
    const owned = new Set(ownedTreeSkillIds(reborn, card));
    const open = SKILL_TREE.filter((n) => !owned.has(n.id) && canUnlock(rich, card, n.id) === null);
    const t1 = SKILL_TREE.filter((n) => n.tier === 1 && !owned.has(n.id));
    const nearest = t1.length ? Math.min(...t1.map((n) => shortfall(card, n))) : null;
    const gateMetT1 = t1.filter((n) => gateMet(card, n)).length;
    const run = await playSeason(reborn, buildSeason(reborn, ROWS), ROWS, {});
    const log = run.reborn.player.seasonLog || [];
    const mpg = log.length ? log.reduce((t, g) => t + (g.min || 0), 0) / log.length : 0;
    out.push({ open: open.length, openCheapest: open.length ? Math.min(...open.map((n) => TIER_COST[n.tier])) : null, nearest, gateMetT1, mpg, tier: tierOf(mpg), earned: run.reborn.player.fragments?.balance ?? 0, games: log.length });
  }
  console.log(`RESULT ${JSON.stringify(out)}`);
}

async function main() {
  const shards = Number(process.argv[3]) || Math.max(1, cpus().length - 1);
  const parts = await Promise.all(Array.from({ length: shards }, (_, i) => new Promise((resolve) => {
    let buf = "";
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), String(N), String(i), String(shards)], { stdio: ["ignore", "pipe", "inherit"] });
    child.stdout.on("data", (d) => { buf += d; });
    child.on("close", () => resolve(JSON.parse(buf.split("RESULT ")[1])));
  })));
  const rows = parts.flat();
  const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : "-");
  console.log(`${rows.length} identities, one real season each (${med(rows.map((r) => r.games))} games)`);
  console.log(`  can unlock at least one tree node the day he starts (gate met, prerequisite owned): ${pct(rows.filter((r) => r.open > 0).length, rows.length)}`);
  console.log(`  ... and has a Tier-1 node whose gate is met: ${pct(rows.filter((r) => r.gateMetT1 > 0).length, rows.length)}`);
  console.log(`  distance to the nearest Tier-1 gate (rating points, summed over its checks), those with none open: median ${med(rows.filter((r) => r.open === 0).map((r) => r.nearest))}`);
  for (const t of ["dnp", "bench", "rotation", "starter"]) {
    const g = rows.filter((r) => r.tier === t);
    if (!g.length) continue;
    console.log(`  ${t.padEnd(8)} ${String(g.length).padStart(3)} heroes: fragments in a season p25/median/p75 = ${[0.25, 0.5, 0.75].map((q) => [...g].sort((a, b) => a.earned - b.earned)[Math.floor(q * g.length)].earned).join(" / ")}; something to unlock now ${pct(g.filter((r) => r.open > 0).length, g.length)}`);
  }
}
if (process.argv[4]) await shard(Number(process.argv[3]), Number(process.argv[4]));
else await main();
