// E1 (B205 follow-up): does gold buy wins? Real-engine A/B of spending policies down the Gold Challenge ladder. READ-ONLY: nothing in the game changes.
//   node scripts/measure/gold-win-ab.mjs [runs=6] [games=24] [shop=pool|shop]
// For every run seed: ONE start roster (the real makeRandomCareerTeam), and for stage k = 1..5 ONE opponent (a real CPU team put through the real
// upgradeCpuAdvancers k-1 times). Every policy starts from the same roster, spends the gold it has entering each stage (¤600, then +2 wins of income, clean run),
// then plays `games` seeded games against that stage's opponent; common random numbers across policies, so differences are the purchases.
// shop=pool  : the buyer sees the whole player pool (perfect information = an UPPER BOUND on what a policy can do).
// shop=shop: the buyer sees the real Gold League cabinet (buildAffordableShop, CAREER_SHOP_SIZE = 8, ONE cabinet per stage: bought cards leave it, a refresh costs ¤50 and re-rolls it) = what a player is actually offered.
// Policies: A0 none | A1 best OVR | A2 best measured impact (screened by games) | A3 weakest starter's position | A4 three role players at budget/3 | A5 best coach.
// NOT here yet: A6 skills, A7 coach-system fit (their purchase paths live in app.js), sale returns, the real pod structure (a stage is modelled as 2 wins of income),
// refresh purchases. Injuries are off so a difference is a purchase, not luck.
import { readFileSync } from "node:fs";
import { PLAYERS, cardForRow, overall, clonePlayer } from "../../js/data/players.js";
import { playerPrice } from "../../js/data/intangibles.js";
import { makeRandomCareerTeam } from "../../js/career/careerTeams.js";
import { upgradeCpuAdvancers } from "../../js/engine/careerBracket.js";
import { buildAffordableShop, careerResultReward, teamStarters, primaryPos } from "../../js/engine/careerEconomy.js";
import { COACHES } from "../../js/data/coaches.js";
import { coachSystemFit } from "../../js/coaching/coachSystemFit.js";
import { defaultSystem } from "../../js/coaching/coachTacticalProfile.js";
import { TACTICS } from "../../js/data/coaches.js";
import { listBuyableSkillPacks, skillPackShopPrice, meetsHardGates, skillSlotsFull, markPurchasedSkill } from "../../js/data/skills.js";
import { careerCoachPrice } from "../../js/career/coachMarket.js";
import { GameSim } from "../../js/engine/sim.js";
import { withRng } from "../../js/core/rng.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";

const RUNS = Number(process.argv[2]) || 6, GAMES = Number(process.argv[3]) || 24, MODE = process.argv[4] || "pool", SET = process.argv[5] || "base";
const REFRESH_COST = 50, STAR_COST = Number(process.argv[6]) || 200, STAR_N = 4, STAR_MIN_OVR = 85;   // 50 = MARKET_REFRESH_COST (app.js); the star refresh is HYPOTHETICAL (design example, not calibrated)
const SHELF = 8, SKILL_SHELF = 1;   // CAREER_SHOP_SIZE and SKILL_SHOP_SIZE in app.js (12 is the duel shelf)
const START_GOLD = 600, MAX_ROSTER = 12, STAGES = 5;
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
PLAYERS.push(...ROWS.map(cardForRow));   // node never loads the pool lazily; the real draft / CPU-upgrade code reads PLAYERS
const TIER_ORDER = ["nba50", "hof", "superstar", "allstar", "star", "starter", "bench", "water_cooler", "undrafted_gleague"];
const winGold = (r) => careerResultReward({ youWin: true, round: r });
const seeded = (tag, fn) => { const rng = seededStream(hashSeed(tag)); const m = Math.random; Math.random = rng; try { return withRng(rng, fn); } finally { Math.random = m; } };

function play(a, b, tag) {
  const home = { ...a, starterIds: teamStarters(a).map((p) => p.id) }, away = { ...b, starterIds: teamStarters(b).map((p) => p.id) };
  const sim = new GameSim({ home: structuredClone(home), away: structuredClone(away), youSide: "home", injuries: false, speed: 3, lang: "en", rng: seededStream(hashSeed(tag)) });
  const snap = sim.runFast() || sim.snapshot();
  return snap.score.home - snap.score.away;
}
function series(you, opp, tag, n) {
  let w = 0, net = 0;
  for (let i = 0; i < n; i += 1) { const home = i % 2 === 0; const d = home ? play(you, opp, `${tag}|${i}`) : -play(opp, you, `${tag}|${i}`); if (d > 0) w += 1; net += d; }
  return { w, net };
}

const used = (t) => new Set(t.players.map((p) => p.id));
const people = (t) => new Set(t.players.map((p) => p.bref));
function shelf(team, gold, c) {
  // One cabinet per stage, like the game: bought cards leave it, only a (paid) refresh re-rolls it.
  if (!c.shelf) c.shelf = buildAffordableShop({ ...c, gold, team, used: c.used, shop: [] }, SHELF).map((p) => ({ p: clonePlayer(p) }));
  return c.shelf;
}
function candidates(team, gold, c) {
  if (MODE !== "pool") return shelf(team, gold, c).map((x) => ({ p: x.p, price: playerPrice(x.p) })).filter((x) => x.price <= gold);
  const ids = used(team), who = people(team), out = [];
  for (const p of PLAYERS) { if (ids.has(p.id) || who.has(p.bref) || c.used.has(p.id)) continue; const price = playerPrice(p); if (price <= gold) out.push({ p, price }); }
  return out;
}
function add(team, pick, c) {
  const p = clonePlayer(pick.p);
  if (team.players.length >= MAX_ROSTER) { const w = [...team.players].sort((a, b) => overall(a) - overall(b))[0]; team.players = team.players.filter((x) => x !== w); }
  team.players.push(p); c.used.add(p.id); if (c.shelf) c.shelf = c.shelf.filter((x) => x.p.id !== p.id); return pick.price;
}
const weakest = (team) => Math.min(...team.players.map(overall));
const best = (list, key) => list.reduce((m, x) => (!m || key(x) > key(m) ? x : m), null);

const POLICIES = {
  A0: () => 0,
  A1(team, gold, c) { let spent = 0; for (let i = 0; i < 4; i += 1) { const pick = best(candidates(team, gold - spent, c).filter((x) => overall(x.p) > weakest(team)), (x) => overall(x.p)); if (!pick) break; spent += add(team, pick, c); } return spent; },
  A2(team, gold, c, ctx) {
    let spent = 0;
    for (let i = 0; i < 3; i += 1) {
      const top = candidates(team, gold - spent, c).filter((x) => overall(x.p) > weakest(team)).sort((a, b) => overall(b.p) - overall(a.p)).slice(0, 10);
      let pick = null, bestNet = -1e9;
      for (const x of top) { const t = { ...team, players: [...team.players, clonePlayer(x.p)] }; const r = series(t, ctx.opp, `${ctx.tag}|scr|${i}|${x.p.id}`, 6); if (r.net > bestNet) { bestNet = r.net; pick = x; } }
      if (!pick) break; spent += add(team, pick, c);
    }
    return spent;
  },
  A3(team, gold, c) {
    let spent = 0;
    for (let i = 0; i < 3; i += 1) {
      const five = teamStarters(team), low = [...five].sort((a, b) => overall(a) - overall(b))[0];
      const pos = primaryPos(low);
      const pick = best(candidates(team, gold - spent, c).filter((x) => primaryPos(x.p) === pos && overall(x.p) > overall(low)), (x) => overall(x.p));
      if (!pick) break; spent += add(team, pick, c);
    }
    return spent;
  },
  A4(team, gold, c) { let spent = 0; const share = gold / 3; for (let i = 0; i < 3; i += 1) { const pick = best(candidates(team, Math.min(share, gold - spent), c), (x) => overall(x.p)); if (!pick) break; spent += add(team, pick, c); } return spent; },
  A5(team, gold) {
    const cur = TIER_ORDER.indexOf(team.coach?.hiddenTier || "bench");
    const pick = COACHES.map((co) => ({ co, price: careerCoachPrice(co), rank: TIER_ORDER.indexOf(co.hiddenTier || "bench") })).filter((x) => x.price <= gold && x.rank >= 0 && x.rank < cur).sort((a, b) => a.rank - b.rank)[0];
    if (!pick) return 0; team.coach = structuredClone(pick.co); return pick.price;
  },
};

// Shop buyer with refreshes (SET=refresh). Looks at the 12 real listings; buys the best one that would enter the starting five; otherwise refreshes
// (normal ¤50, or the hypothetical star refresh: a normal view plus STAR_N random players of OVR >= STAR_MIN_OVR that the buyer can still afford after the fee).
function starExtras(team, gold, c, { minOvr = STAR_MIN_OVR, top = false, n = STAR_N } = {}) {
  const ids = used(team), who = people(team), pool = [];
  for (const p of PLAYERS) { if (ids.has(p.id) || who.has(p.bref) || c.used.has(p.id) || overall(p) < minOvr) continue; const price = playerPrice(p); if (price <= gold) pool.push({ p, price }); }
  if (top) return pool.sort((a, b) => overall(b.p) - overall(a.p)).slice(0, n);
  const out = []; while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
}
function shopBuyer({ normal = 0, star = 0, minOvr, top = false, minGain = 6, fee = STAR_COST, n: starN = STAR_N }) {
  // A buyer who is allowed to refresh does NOT take the first thing that merely enters the five: he wants fifth + minGain, and settles for any
  // improvement only once his refreshes are used up. (The first version bought the first improving listing and starved its own refreshes.)
  return (team, gold, c) => {
    let spent = 0, n = normal, st = star, buys = 0, guard = 0;
    while (buys < 4 && guard++ < 40) {
      const budget = gold - spent, fifth = teamStarters(team).map(overall).sort((a, b) => a - b)[0];
      const canRefresh = (st > 0 && budget >= fee + 150) || (n > 0 && budget >= REFRESH_COST + 60);
      const need = canRefresh ? fifth + minGain : fifth + 1;
      const pick = best(candidates(team, budget, c).filter((x) => overall(x.p) >= need), (x) => overall(x.p));
      if (pick) { spent += add(team, pick, c); buys += 1; continue; }
      if (st > 0 && budget >= fee + 150) {
        st -= 1; spent += fee; c.shelf = null;
        const fresh = MODE !== "pool" ? shelf(team, gold - spent, c) : [];
        c.shelf = fresh.concat(starExtras(team, gold - spent, c, { minOvr, top, n: starN }).map((x) => ({ p: x.p })));
        continue;
      }
      if (n > 0 && budget >= REFRESH_COST + 60) { n -= 1; spent += REFRESH_COST; c.shelf = null; continue; }
      break;
    }
    return spent;
  };
}
const REFRESH_POLICIES = { A0: () => 0, R0: shopBuyer({}), R3: shopBuyer({ normal: 3 }), R6: shopBuyer({ normal: 6 }), R10: shopBuyer({ normal: 10 }), S1: shopBuyer({ star: 1 }), S2: shopBuyer({ star: 2 }) };
const TIER_POLICIES = { A0: () => 0, R0: shopBuyer({}), S85: shopBuyer({ star: 1 }), S90: shopBuyer({ star: 1, minOvr: 90 }), S90x2: shopBuyer({ star: 2, minOvr: 90 }), T4: shopBuyer({ star: 1, top: true }), T4x2: shopBuyer({ star: 2, top: true }) };

// A6 skills / A7 coach-system fit (SET=skill). Skills: a pack is installed on a starter (hard gates + a free slot), as app.js does (player.skills + markPurchasedSkill).
// Shelf: shop = 12 random buyable packs, pool = all of them. A6 = the dearest (rarest) pack that fits the best starter; A6s = best of up to 12 candidates screened by 4 games.
// A7: hire the coach whose system fits the CURRENT starting five best (coachSystemFit on his default system), price-capped; the engine still picks the tactic itself.
function skillCandidates(team, gold, c) {
  let packs = listBuyableSkillPacks();
  if (MODE !== "pool") { c.skillShelf ||= [...packs].sort(() => Math.random() - 0.5).slice(0, SKILL_SHELF); packs = c.skillShelf; }
  const five = [...teamStarters(team)].sort((a, b) => overall(b) - overall(a)), out = [];
  for (const pack of packs) {
    const price = skillPackShopPrice(pack); if (price > gold) continue;
    const host = five.map((sp) => team.players.find((p) => p.id === sp.id)).find((p) => p && !(p.skills || []).includes(pack.id) && !skillSlotsFull(p) && meetsHardGates(p, pack.id));
    if (host) out.push({ pack, price, host });
  }
  return out;
}
function installSkill(x) { x.host.skills = [...(x.host.skills || []), x.pack.id]; markPurchasedSkill(x.host, x.pack.id, x.price); return x.price; }
function skillBuyer(screen) {
  return (team, gold, c, ctx) => {
    let spent = 0;
    for (let i = 0; i < 2; i += 1) {
      const list = skillCandidates(team, gold - spent, c); if (!list.length) break;
      let pick;
      if (!screen) pick = best(list, (x) => x.price);
      else { let bn = -1e9; for (const x of list.slice(0, 12)) { const t = structuredClone(team); const h = t.players.find((p) => p.id === x.host.id); h.skills = [...(h.skills || []), x.pack.id]; const r = series(t, ctx.opp, `${ctx.tag}|sk|${i}|${x.pack.id}`, 4); if (r.net > bn) { bn = r.net; pick = x; } } }
      if (!pick) break; spent += installSkill(pick); if (MODE !== "pool") c.skillShelf = [];
    }
    return spent;
  };
}
function fitCoach(team, gold) {
  const five = teamStarters(team), cur = team.coach;
  const score = (co) => { const sys = TACTICS[defaultSystem(co, team.players)] || Object.values(TACTICS)[0]; return coachSystemFit(co, sys, five).score; };
  const now = cur ? score(cur) : 0;
  const pick = COACHES.map((co) => ({ co, price: careerCoachPrice(co), sc: score(co) })).filter((x) => x.price <= gold && x.sc > now).sort((a, b) => b.sc - a.sc)[0];
  if (!pick) return 0; team.coach = structuredClone(pick.co); return pick.price;
}
const SKILL_POLICIES = { A0: () => 0, A1: POLICIES.A1, A5: POLICIES.A5, A7: fitCoach, A6: skillBuyer(false), A6s: skillBuyer(true) };

const SIZE_POLICIES = { A0: () => 0, R0: shopBuyer({}) };
for (const fee of [0, 50, 100]) for (const n of [2, 4]) SIZE_POLICIES[`F${fee}N${n}`] = shopBuyer({ star: 1, minOvr: 90, fee, n });
const ACTIVE = SET === "size" ? SIZE_POLICIES : SET === "skill" ? SKILL_POLICIES : SET === "tier" ? TIER_POLICIES : SET === "refresh" ? REFRESH_POLICIES : POLICIES;
const acc = {};
for (let run = 0; run < RUNS; run += 1) {
  const base = seeded(`ab|${run}|start`, () => { const u = new Set(); const you = makeRandomCareerTeam({ used: u, isYou: true, power: 0, index: 0 }); you.players = you.players.map(clonePlayer); return { you, u }; });
  const opps = [];
  seeded(`ab|${run}|opps`, () => {
    const u = new Set(base.u); const idx = () => Math.floor(Math.random() * 31);
    for (let k = 1; k <= STAGES; k += 1) {
      const t = makeRandomCareerTeam({ used: u, power: Math.floor(idx() / 7), index: idx() });
      for (let j = 0; j < k - 1; j += 1) upgradeCpuAdvancers({ stageSize: 32 / 2 ** j, fieldSource: "random", used: u }, [t]);
      opps.push(t);
    }
  });
  for (const [name, policy] of Object.entries(ACTIVE)) {
    const team = structuredClone(base.you), c = { used: new Set(base.u), shop: [], kind: "career" };
    let gold = START_GOLD;
    for (let k = 1; k <= STAGES; k += 1) {
      const opp = opps[k - 1], tag = `ab|${run}|${k}`;
      c.shelf = null; c.skillShelf = null;
      const spent = seeded(`${tag}|buy|${name}`, () => policy(team, gold, c, { opp, tag }));
      gold -= spent;
      const r = series(team, opp, tag, GAMES);
      const o5 = teamStarters(team).reduce((s, p) => s + overall(p), 0) / 5;
      const a = ((acc[name] ||= [])[k] ||= { w: 0, g: 0, net: 0, spent: 0, o5: 0, n: 0 });
      a.w += r.w; a.g += GAMES; a.net += r.net; a.spent += spent; a.o5 += o5; a.n += 1;
      gold += 2 * winGold(k);   // clean run: income for the next stage
    }
  }
  process.stderr.write(`run ${run + 1}/${RUNS}\n`);
}

console.log(`\nE1 gold -> wins | mode=${MODE} | ${RUNS} start rosters x ${GAMES} games per stage, injuries off, common random numbers\n`);
console.log("win% vs that stage's opponent (net pts/game), mean starting-five OVR, mean ¤ spent in the stage");
for (let k = 1; k <= STAGES; k += 1) {
  console.log(`\nstage ${k} (gold entering, clean: ¤${[600, 920, 1320, 1800, 2360][k - 1]})`);
  const base = acc.A0[k];
  for (const name of Object.keys(ACTIVE)) {
    const a = acc[name][k], wp = (a.w / a.g) * 100, dw = wp - (base.w / base.g) * 100;
    console.log(`  ${name}  win ${wp.toFixed(1).padStart(5)}%  (${(dw >= 0 ? "+" : "") + dw.toFixed(1)})  net ${(a.net / a.g).toFixed(1).padStart(6)}  OVR5 ${(a.o5 / a.n).toFixed(1)}  spent ¤${String(Math.round(a.spent / a.n)).padStart(4)}${a.spent > 0 && name !== "A0" ? `  per ¤1000: ${(dw / (a.spent / a.n / 1000)).toFixed(1)} pts` : ""}`);
  }
}
