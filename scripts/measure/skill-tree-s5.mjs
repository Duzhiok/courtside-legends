// Skill tree S5: unlock pace + M1b budget check over fixed-seed Reborn seasons (skill-tree-design.md §8).
// Two PAIRED arms, same 16 heroes, same seeds (`s5-0..15`): tree OFF (baseline, ?exp=skilltree off) vs
// tree ON (flag on + the unlock policy below). Passive policy in both arms — no training, no asks, no
// tryouts, no training/jersey sinks — so the only fragment spend in the ON arm is the tree and the
// comparison is clean. Evidence awakening still runs in both arms (real engine); in the ON arm it is
// gated by the chain prerequisite, exactly as the shipped S2 does behind the flag.
//
// UNLOCK POLICY (ON arm only), applied after each game except the last (a node bought after game 82
// would never play): spend fragments on the CHEAPEST unlockable node first (lowest tier cost, then
// SKILL_TREE table order), one node at a time, until nothing affordable/unlockable remains; a newly
// unlocked node is EQUIPPED immediately — if all 3 loadout slots are full, the lowest-proficiency
// equipped move is swapped out (ties: earliest in equip order). This is the max-pace / max-usage
// policy: if even this does not move uses/game or pts/game outside the M1b budget, the tree cannot.
//
// What is measured, per hero-season, from the engine's own counts — nothing re-implemented:
//   nodes unlocked (tree-bought vs evidence), fragments spent on the tree,
//   active signature uses/game = sum of report.signature.used (sim.activeSignatureUses, the M1b
//   budget counter; the engine caps it at SIGNATURE_BUDGET = 2) over games played (min > 0),
//   hero pts/game = sum of report.line.pts over games played.
// Attribution diagnostics (same engine counts, no re-implementation): min/game (the trust→role→
// minutes feedback channel) and sigPts/game (the hero's own points on fired signature possessions,
// from report.signature.runs — gross points on those possessions, not the marginal boost; the
// marginal is bounded by Δuses/game × ≈0.50 expected pts/use per PLAYER-SKILLS.md §7).
// M1b budget (PLAYER-SKILLS.md §7): 2 active signature uses/game, shared by all equipped moves;
// each use ≈ +0.50 expected pts; the whole signature budget ≈ +0.6 pts/owner/game. A tree node
// joins at proficiency Lv1 — weaker than today's random proc (design §4.1/§4.2) — so the tree
// must not raise uses/game above 2 or add pts/game beyond that envelope.
// Usage: node scripts/measure/skill-tree-s5.mjs [heroes=16] [seedPrefix=s5]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { buildPlayerCard, createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../../js/reborn/season.js";
import { awakenedSkillIds } from "../../js/career/player/signatureAwakening.js";
import { settleSkills } from "../../js/reborn/skillSettle.js";
import { canUnlock, treeSkillIds, treeStateOf, unlock } from "../../js/reborn/skillTree.js";
import { SKILL_TREE, TIER_COST } from "../../js/data/skillTree.js";
import { equipSkill, loadoutOf, syncLoadout, unequipSkill } from "../../js/reborn/loadout.js";
import { levelOf } from "../../js/reborn/proficiency.js";
import { signaturesOf } from "../../js/reborn/signature.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const HEROES = Number(process.argv[2]) || 16;
const PREFIX = process.argv[3] || "s5";
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);

/** The hero's card exactly as the game sees it (rebornView.js playerCardFor). */
const cardFor = (reborn, year, treeOn) =>
  buildPlayerCard(reborn.identity, ROWS, {
    growth: reborn.player.growth,
    season: year,
    extraSkills: [...awakenedSkillIds(reborn.player.awakening), ...(treeOn ? treeSkillIds(reborn) : [])],
  });

/** Equip a newly unlocked node now; if the slots are full, swap out the lowest-proficiency equipped move. */
function equipNewNode(reborn, year, treeOn, nodeId) {
  const card = cardFor(reborn, year, treeOn);
  const owned = signaturesOf(card);
  let loadout = syncLoadout(loadoutOf(reborn.player), owned);
  if (loadout.equipped.includes(nodeId)) {
    reborn.player.loadout = loadout;
    return;
  }
  if (loadout.equipped.length >= 3) {
    const xp = loadout.xp || {};
    let victim = loadout.equipped[0];
    for (const id of loadout.equipped) {
      if (levelOf(xp[id] || 0) < levelOf(xp[victim] || 0)) victim = id;
    }
    loadout = unequipSkill(loadout, owned, victim).loadout;
  }
  const res = equipSkill(loadout, owned, nodeId);
  reborn.player.loadout = res.loadout;
}

/** Spend fragments on the cheapest unlockable node, repeatedly, until nothing is left to buy. */
function spendOnTree(reborn, year, treeOn, game) {
  let spent = 0;
  let bought = 0;
  for (;;) {
    const card = cardFor(reborn, year, treeOn);
    const cands = SKILL_TREE.filter((n) => canUnlock(reborn, card, n.id, { via: "tree" }) === null)
      .sort((a, b) => TIER_COST[a.tier] - TIER_COST[b.tier] || SKILL_TREE.indexOf(a) - SKILL_TREE.indexOf(b));
    if (!cands.length) break;
    const node = cands[0];
    reborn = unlock(reborn, card, node.id, { via: "tree", season: year, game });
    spent += TIER_COST[node.tier];
    bought++;
    equipNewNode(reborn, year, treeOn, node.id);
  }
  return { reborn, spent, bought };
}

async function season(treeOn, i) {
  let reborn = createRebornState(`${PREFIX}-${i}`, ROWS);
  const year = reborn.identity.season;
  const base = { ...buildSeason(reborn, ROWS), league: false };
  const log = { fragmentsEarned: 0, fragmentsSpent: 0, nodesTree: 0, nodesEvidence: 0, uses: 0, pts: 0, min: 0, sigPts: 0, played: 0, games: 0 };
  for (let g = 0; g < 82; g++) {
    const out = await playGame(reborn, { ...base, index: g }, ROWS, { trainingDone: false, skillTree: treeOn });
    reborn = out.reborn;
    const r = out.report;
    settleSkills(reborn, r, (rb, yr) => cardFor(rb, yr, treeOn), { skillTree: treeOn });
    log.games++;
    if (r.line.min > 0) {
      log.played++;
      log.uses += r.signature?.used ?? 0;
      log.pts += r.line.pts;
      log.min += r.line.min;
      log.sigPts += (r.signature?.runs || []).filter((run) => run.fired).reduce((s, run) => s + (run.points || 0), 0);
    }
    log.fragmentsEarned += r.fragments.earned;
    // A node bought after the last game would never play: spend only while a game remains.
    if (treeOn && g < 81) {
      const res = spendOnTree(reborn, year, treeOn, g + 1);
      reborn = res.reborn;
      log.fragmentsSpent += res.spent;
      log.nodesTree += res.bought;
    }
  }
  const ledger = treeStateOf(reborn);
  log.nodesTree = ledger.unlocked.filter((u) => u.source === "tree").length;
  log.nodesEvidence = ledger.unlocked.filter((u) => u.source === "evidence").length;
  log.nodesTotal = ledger.unlocked.length;
  log.equippedTree = loadoutOf(reborn.player).equipped.filter((id) => SKILL_TREE.some((n) => n.id === id)).length;
  log.balance = reborn.player.fragments?.balance ?? 0;
  log.usesPerGame = log.played ? log.uses / log.played : 0;
  log.ptsPerGame = log.played ? log.pts / log.played : 0;
  log.minPerGame = log.played ? log.min / log.played : 0;
  log.sigPtsPerGame = log.played ? log.sigPts / log.played : 0;
  return log;
}

console.log(`skill-tree S5: unlock pace + M1b budget check, ${HEROES} heroes x 82 games per arm, paired seeds ${PREFIX}-0..${HEROES - 1} (real engine; passive, no training, no sinks)\n`);
console.log("policy (ON arm): after each game, buy the cheapest unlockable node until nothing affordable remains;");
console.log("newly unlocked nodes are equipped immediately (lowest-proficiency equipped move swapped out when slots are full).\n");
const arms = {};
let checksum = 0;
for (const treeOn of [false, true]) {
  const logs = [];
  for (let i = 0; i < HEROES; i++) logs.push(await season(treeOn, i));
  arms[treeOn ? "on" : "off"] = logs;
  const bad = logs.filter((l) => l.balance !== l.fragmentsEarned - l.fragmentsSpent);
  if (bad.length) console.log(`  !! BALANCE MISMATCH on ${bad.length} heroes (ledger != earned - spent)`);
  const over = logs.filter((l) => l.usesPerGame > 2 + 1e-9);
  if (over.length) console.log(`  !! USES OVER BUDGET on ${over.length} heroes (uses/game > 2)`);
  const per = (k) => logs.map((l) => l[k]);
  checksum += per("uses").reduce((s, x) => s + x, 0) + per("pts").reduce((s, x) => s + x, 0);
  console.log(`== tree ${treeOn ? "ON " : "OFF"}`);
  console.log(`  nodes unlocked/season: mean ${f1(mean(per("nodesTotal")))} (tree-bought ${f1(mean(per("nodesTree")))}, evidence ${f1(mean(per("nodesEvidence")))}), median ${f1(median(per("nodesTotal")))}, min ${Math.min(...per("nodesTotal"))}, max ${Math.max(...per("nodesTotal"))}`);
  console.log(`  fragments/season: earned ${f1(mean(per("fragmentsEarned")))}, spent on tree ${f1(mean(per("fragmentsSpent")))}, balance left ${f1(mean(per("balance")))}`);
  console.log(`  equipped tree nodes at season end: mean ${f1(mean(per("equippedTree")))} of 3 slots`);
  console.log(`  active signature uses/game: mean ${f2(mean(per("usesPerGame")))}, median ${f2(median(per("usesPerGame")))}, min ${f2(Math.min(...per("usesPerGame")))}, max ${f2(Math.max(...per("usesPerGame")))} (budget: <= 2)`);
  console.log(`  hero pts/game: mean ${f2(mean(per("ptsPerGame")))}, median ${f2(median(per("ptsPerGame")))}, min ${f2(Math.min(...per("ptsPerGame")))}, max ${f2(Math.max(...per("ptsPerGame")))}`);
  console.log(`  min/game: mean ${f2(mean(per("minPerGame")))}; points on fired signature possessions/game: mean ${f2(mean(per("sigPtsPerGame")))} (gross, not the marginal boost)`);
  console.log(`  games played (min > 0): ${f1(mean(per("played")))} of 82`);
  console.log("");
}
const off = arms.off;
const on = arms.on;
const dUses = on.map((l, i) => l.usesPerGame - off[i].usesPerGame);
const dPts = on.map((l, i) => l.ptsPerGame - off[i].ptsPerGame);
const dMin = on.map((l, i) => l.minPerGame - off[i].minPerGame);
const dSigPts = on.map((l, i) => l.sigPtsPerGame - off[i].sigPtsPerGame);
const dNodes = on.map((l, i) => l.nodesTotal - off[i].nodesTotal);
console.log("== paired difference (ON minus OFF, same hero, same seed)");
console.log(`  nodes unlocked: mean +${f1(mean(dNodes))} (min ${f1(Math.min(...dNodes))}, max ${f1(Math.max(...dNodes))})`);
console.log(`  uses/game: mean ${mean(dUses) >= 0 ? "+" : ""}${f2(mean(dUses))} (min ${f2(Math.min(...dUses))}, max ${f2(Math.max(...dUses))})`);
console.log(`  pts/game: mean ${mean(dPts) >= 0 ? "+" : ""}${f2(mean(dPts))} (min ${f2(Math.min(...dPts))}, max ${f2(Math.max(...dPts))})`);
console.log(`  attribution: min/game ${mean(dMin) >= 0 ? "+" : ""}${f2(mean(dMin))}; points on fired signature possessions/game ${mean(dSigPts) >= 0 ? "+" : ""}${f2(mean(dSigPts))}; expected marginal from the extra uses ≈ ${f2(mean(dUses) * 0.5)} pts/game (Δuses x 0.50)`);
const maxUsesOn = Math.max(...on.map((l) => l.usesPerGame));
const pass = maxUsesOn <= 2 + 1e-9 && mean(dPts) <= 0.6;
console.log(`\nverdict: ${pass ? "PASS" : "FAIL"} — max uses/game ON ${f2(maxUsesOn)} (budget <= 2); mean pts/game delta ${mean(dPts) >= 0 ? "+" : ""}${f2(mean(dPts))} (M1b envelope ≈ +0.6 max)`);
console.log(`checksum (total signature uses + total hero pts across all heroes/arms): ${checksum}`);
