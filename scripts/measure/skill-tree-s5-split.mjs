// Skill tree S5 follow-up: WHERE does the tree's +2.6 pts/game come from? (skill-tree-design.md §8 measured FAIL, verdict only on the total.)
// skill-tree-s5.mjs lets trust, role and minutes move, so its Δpts mixes three things: the skill's own effect (signature uses AND the
// passive proc/boost it carries), more minutes (skills -> better games -> trust -> role), and noise. This script cuts the loop:
// before EVERY game the hero's coach trust is reset to a constant, so role and minutes are the same in both arms, and the only
// difference between the arms is one tree node on the card (equipped, exactly as the real unlock does).
//
//   base arm : the hero as generated (innate skills only)
//   node arm : same hero, same seeds, plus ONE tree node (ledger entry + equipped), nothing else
//
// Per node: the heroes (of a pool) that meet the node's ability gate -- a hero who cannot buy it never has it. Per hero-game with min > 0:
// pts, minutes, active signature uses, the hero team's points and its margin (a forced shot can move points from a teammate to the hero: only the team number says whether the skill CREATED any). Pooled SE is the game-level standard error of the mean difference (no pairing credit is taken).
// S5S_ASKILLS=1 turns the active-skills experiment on, as ?exp=askills does in the real UI (defense and screen nodes act through it).
// S5S_STATS=1 also prints steals / blocks / rebounds / assists / turnovers / points allowed per node (what the non-shooting branches act on).
// S5S_STACK=a,b,c runs the stacking check instead (does a 2nd / 3rd equipped node add anything on top of the 1st?).
// Usage: S5S_BRANCH=paint node scripts/measure/skill-tree-s5-split.mjs [heroes=24] [games=40] [perNode=8] [trust=60]
//   S5S_BRANCH   : only this branch (paint|mid|three|playmaking|defense|rebound...); default all. Branches can run as parallel processes.
//   S5S_OUT=file : also write the per-node rows as JSON (so a later run can aggregate with S5S_LOAD=dir).
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { buildPlayerCard, createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { SKILL_TREE, BRANCHES } from "../../js/data/skillTree.js";
import { gateMet, treeSkillIds } from "../../js/reborn/skillTree.js";
import { canRetainSkill } from "../../js/data/skills.js";
import { awakenedSkillIds } from "../../js/career/player/signatureAwakening.js";
import { equipSkill, loadoutOf, syncLoadout, unequipSkill } from "../../js/reborn/loadout.js";
import { levelOf } from "../../js/reborn/proficiency.js";
import { signaturesOf } from "../../js/reborn/signature.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const POOL = Number(process.argv[2]) || 24;
const GAMES = Number(process.argv[3]) || 40;
const PER_NODE = Number(process.argv[4]) || 8;
const TRUST = Number(process.argv[5]) || 60;
const ONLY = process.env.S5S_BRANCH || "";
// Without a participation mode nobody is ever ASKED anything, so press / rim help / set a screen / crash the glass never come up: the
// S5S_PART mode (auto = the hero answers for himself with autoAnswer; key / high / full = the real asking cadence) is what makes them reachable.
const ASKING = process.env.S5S_PART ? { participation: { getMode: () => process.env.S5S_PART } } : {};
const ASKILLS = !!process.env.S5S_ASKILLS; // the ?exp=askills experiment (press / rim help / set a screen / crash the glass): the real UI passes true when it is on
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const variance = (xs) => { const m = mean(xs); return xs.length > 1 ? xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) : 0; };
const f2 = (v) => (v >= 0 ? "+" : "") + (Math.round(v * 100) / 100).toFixed(2);

const cardFor = (reborn, year) => buildPlayerCard(reborn.identity, ROWS, {
  growth: reborn.player.growth,
  season: year,
  extraSkills: [...awakenedSkillIds(reborn.player.awakening), ...treeSkillIds(reborn)],
});

function equipNode(reborn, year, skillId) {
  const owned = signaturesOf(cardFor(reborn, year));
  let loadout = syncLoadout(loadoutOf(reborn.player), owned);
  if (!loadout.equipped.includes(skillId)) {
    if (loadout.equipped.length >= 3) {
      const xp = loadout.xp || {};
      let victim = loadout.equipped[0];
      for (const id of loadout.equipped) if (levelOf(xp[id] || 0) < levelOf(xp[victim] || 0)) victim = id;
      loadout = unequipSkill(loadout, owned, victim).loadout;
    }
    loadout = equipSkill(loadout, owned, skillId).loadout;
  }
  reborn.player.loadout = loadout;
}

/** Play GAMES games with the trust pinned; return one row per game actually played. */
async function play(i, skillIds) {
  let reborn = createRebornState(`s5s-${i}`, ROWS);
  const year = reborn.identity.season;
  const base = { ...buildSeason(reborn, ROWS), league: false };
  if (skillIds?.length) {
    reborn.player.skillTree = { version: 1, unlocked: skillIds.map((skillId) => ({ skillId, source: "tree" })) };
    for (const id of skillIds) equipNode(reborn, year, id);
  }
  const rows = [];
  for (let g = 0; g < GAMES; g++) {
    reborn.player.coachTrust = TRUST; // the cut: role and minutes cannot follow the skill
    const out = await playGame(reborn, { ...base, index: g }, ROWS, { trainingDone: false, skillTree: true, activeSkills: ASKILLS, ...ASKING });
    if (!out) break; // the season has 82 games: asking for more is a script error worth stopping on, not a crash
    reborn = out.reborn;
    const r = out.report;
    if (r.line.min > 0) {
      const team = r.home ? r.score.home : r.score.away; // r.home: is the hero's team the home side
      const l = r.line;
      rows.push({ pts: l.pts, min: l.min, uses: r.signature?.used ?? 0, team, margin: r.margin,
        opp: r.home ? r.score.away : r.score.home, reb: l.reb, oreb: l.oreb, ast: l.ast, stl: l.stl, blk: l.blk, tov: l.tov, made: l.created?.made ?? 0 });
    }
  }
  return rows;
}

const summary = (rows) => {
  const col = (k) => rows.map((r) => r[k]);
  return { n: rows.length, pts: mean(col("pts")), min: mean(col("min")), uses: mean(col("uses")), team: mean(col("team")), margin: mean(col("margin")),
    vpts: variance(col("pts")), vteam: variance(col("team")), vmargin: variance(col("margin")) };
};
const seOf = (a, b, key) => Math.sqrt(a[key] / a.n + b[key] / b.n);
/** The events the NON-shooting branches act on: steals, blocks, rebounds, assists, turnovers, the points the other side scored. */
const STATS = ["stl", "blk", "reb", "oreb", "ast", "tov", "opp"];
const statDiff = (on, off) => Object.fromEntries(STATS.map((k) => {
  const col = (rows) => rows.map((r) => r[k] ?? 0);
  const a = { n: on.length, m: mean(col(on)), v: variance(col(on)) };
  const b = { n: off.length, m: mean(col(off)), v: variance(col(off)) };
  return [k, { d: a.m - b.m, se: Math.sqrt(a.v / a.n + b.v / b.n) }];
}));

async function run() {
  // heroes whose card has a tree-meaningful ability profile: just the pool; the gate is checked per node below
  const heroes = Array.from({ length: POOL }, (_, i) => i);
  const baseRows = new Map();
  const cards = new Map();
  for (const i of heroes) {
    const r = createRebornState(`s5s-${i}`, ROWS);
    cards.set(i, cardFor(r, r.identity.season));
  }
  const nodes = SKILL_TREE.filter((n) => !ONLY || n.branch === ONLY);
  const results = [];
  for (const node of nodes) {
    // A hero is eligible only if he could really BUY the node: the tree gate AND the card's own retention rule (canUnlock checks both). Without the
    // second one, a hero whose card drops the skill plays two identical arms and quietly dilutes the average towards zero.
    const buyers = heroes.filter((i) => gateMet(cards.get(i), node) && canRetainSkill(cards.get(i), node.id) && !signaturesOf(cards.get(i)).includes(node.id));
    const eligible = buyers.slice(0, PER_NODE);
    if (!eligible.length) { results.push({ node: node.id, branch: node.branch, tier: node.tier, heroes: 0, reach: 0, pool: POOL }); console.log(`${node.branch.padEnd(10)} T${node.tier} ${String(node.id).padEnd(16)} NO hero of ${POOL} can both reach and keep it`); continue; }
    const on = [];
    const off = [];
    for (const i of eligible) {
      if (!baseRows.has(i)) baseRows.set(i, await play(i, null));
      off.push(...baseRows.get(i));
      on.push(...(await play(i, [node.id])));
    }
    const a = summary(on);
    const b = summary(off);
    const stats = statDiff(on, off);
    const se = seOf(a, b, "vpts");
    results.push({ node: node.id, branch: node.branch, tier: node.tier, heroes: eligible.length, reach: buyers.length, pool: POOL, n: a.n, dPts: a.pts - b.pts, se, dUses: a.uses - b.uses, dMin: a.min - b.min, dTeam: a.team - b.team, seTeam: seOf(a, b, "vteam"), dMargin: a.margin - b.margin, seMargin: seOf(a, b, "vmargin"), stats });
    const last = results[results.length - 1];
    console.log(`${node.branch.padEnd(10)} T${node.tier} ${String(last.node).padEnd(16)} buyers ${String(last.reach).padStart(3)}/${POOL} heroes ${String(last.heroes).padStart(2)}  games ${String(last.n).padStart(4)}  Δpts ${f2(last.dPts)} ±${last.se.toFixed(2)}  Δuses ${f2(last.dUses)}  ΔTEAM ${f2(last.dTeam)} ±${last.seTeam.toFixed(2)}  Δmargin ${f2(last.dMargin)} ±${last.seMargin.toFixed(2)}`);
    if (process.env.S5S_STATS) console.log("      " + STATS.map((k) => `${k} ${f2(stats[k].d)}±${stats[k].se.toFixed(2)}`).join("  "));
  }
  if (process.env.S5S_OUT) writeFileSync(process.env.S5S_OUT, JSON.stringify(results));
  return results;
}

function aggregate(all) {
  const live = all.filter((r) => r.heroes > 0);
  const groupBy = (keyFn) => {
    const m = new Map();
    for (const r of live) { const k = keyFn(r); m.set(k, [...(m.get(k) || []), r]); }
    return m;
  };
  const line = (label, rs) => {
    const w = rs.reduce((s, r) => s + r.n, 0);
    const d = rs.reduce((s, r) => s + r.dPts * r.n, 0) / w;
    const se = Math.sqrt(rs.reduce((s, r) => s + (r.se * r.n) ** 2, 0)) / w;
    const u = rs.reduce((s, r) => s + r.dUses * r.n, 0) / w;
    const wmean = (k) => rs.reduce((s, r) => s + r[k] * r.n, 0) / w;
    const wse = (k) => Math.sqrt(rs.reduce((s, r) => s + (r[k] * r.n) ** 2, 0)) / w;
    console.log(`  ${label.padEnd(14)} nodes ${String(rs.length).padStart(2)}  hero Δpts ${f2(d)} ±${se.toFixed(2)}  Δuses ${f2(u)}  TEAM Δpts ${f2(wmean("dTeam"))} ±${wse("seTeam").toFixed(2)}  Δmargin ${f2(wmean("dMargin"))} ±${wse("seMargin").toFixed(2)}`);
  };
  console.log("\n== by branch (weighted by games; trust pinned, so minutes cannot follow)");
  for (const [k, rs] of groupBy((r) => r.branch)) line(`${BRANCHES[k]?.en ?? k}`, rs);
  console.log("== by tier");
  for (const [k, rs] of groupBy((r) => `T${r.tier}`)) line(k, rs);
  console.log("== all nodes");
  line("all", live);
  if (live.some((r) => r.stats)) {
    console.log("\n== targeted stats per node (per game, trust pinned; * = beyond 2 SE)");
    for (const r of live.filter((x) => x.stats)) console.log(`  ${r.branch.padEnd(10)} T${r.tier} ${String(r.node).padEnd(16)} ` + STATS.map((k) => `${k} ${f2(r.stats[k].d)}${Math.abs(r.stats[k].d) > 2 * r.stats[k].se ? "*" : " "}`).join("  "));
  }
  console.log(`\nM1b envelope: <= +0.6 pts/game for a whole signature budget. Nodes above it (hero Δpts - 2·SE > 0.6): ${live.filter((r) => r.dPts - 2 * r.se > 0.6).map((r) => r.node).join(", ") || "none"}`);
  console.log(`Nodes above it on TEAM points (Δteam - 2·SE > 0.6), the number that matters: ${live.filter((r) => r.dTeam - 2 * r.seTeam > 0.6).map((r) => r.node).join(", ") || "none"}`);
  console.log(`Nodes with Δpts < 0 beyond 2 SE (a node that hurts): ${live.filter((r) => r.dPts + 2 * r.se < 0).map((r) => r.node).join(", ") || "none"}`);
}

/** S5S_STACK=a,b,c : does equipping more nodes add anything? Arms: base, [a], [a,b], [a,b,c] on heroes who meet ALL their gates. */
async function stack(ids) {
  const nodes = ids.map((id) => SKILL_TREE.find((n) => n.id === id));
  const heroes = [];
  for (let i = 0; i < POOL && heroes.length < PER_NODE; i++) {
    const r = createRebornState(`s5s-${i}`, ROWS);
    const card = cardFor(r, r.identity.season);
    if (nodes.every((n) => gateMet(card, n) && canRetainSkill(card, n.id) && !signaturesOf(card).includes(n.id))) heroes.push(i); // all of them must be keepable, or an arm silently equals the one before
  }
  console.log(`stack ${ids.join(" + ")}: ${heroes.length} heroes meet every gate, ${GAMES} games each, trust pinned at ${TRUST}`);
  const arms = [[], ...ids.map((_, k) => ids.slice(0, k + 1))];
  const rows = arms.map(() => []);
  for (const i of heroes) for (let a = 0; a < arms.length; a++) rows[a].push(...(await play(i, arms[a])));
  const base = summary(rows[0]);
  arms.forEach((arm, a) => {
    const x = summary(rows[a]);
    console.log(`  ${(arm.length ? arm.join("+") : "base").padEnd(44)} hero ${f2(x.pts - base.pts)} ±${seOf(x, base, "vpts").toFixed(2)}  uses ${f2(x.uses - base.uses)}  TEAM ${f2(x.team - base.team)} ±${seOf(x, base, "vteam").toFixed(2)}  margin ${f2(x.margin - base.margin)} ±${seOf(x, base, "vmargin").toFixed(2)}`);
  });
}

if (process.env.S5S_STACK) {
  await stack(process.env.S5S_STACK.split(","));
} else if (process.env.S5S_LOAD) {
  const all = readdirSync(process.env.S5S_LOAD).filter((f) => f.endsWith(".json")).flatMap((f) => JSON.parse(readFileSync(`${process.env.S5S_LOAD}/${f}`, "utf8")));
  aggregate(all);
} else {
  const all = await run();
  aggregate(all);
}
