/**
 * 淘汰赛生涯模式（金币晋级赛 / 自定义预算轮抽）的 CPU 模拟与市场经济：
 * - CPU vs CPU 的快速模拟（不进真人比赛界面，直接出结果）
 * - 根据预算生成「买得起」的货架
 * - 球探包的出现概率与价格
 *
 * 与 `careerBracket.js`（对阵结构：pod / 晋级 / 淘汰）是互补关系，不重叠：
 * 这里只管「一场 CPU 比赛怎么打」和「市场上该摆什么」。
 */
import { isHiddenGem, isPlayerAvailable, playerPrice } from "../data/intangibles.js";
import { overall, clonePlayer, PLAYERS } from "../data/players.js";
import { teamChemistry, lineupFit } from "./chemistry.js";
import { teamPowerLabel } from "./draft.js";
import { seatPlayers } from "./lineupSlots.js";
import { GameSim } from "./sim.js";
import { rand } from "../core/rng.js";

/** 换货时出现球探包的基础概率（新一轮 / 手动刷新都会重 roll，不是每轮必出） */
export const SCOUT_PACK_CHANCE = 0.28;
/** 花钱刷新球员市场时略低，避免刷出来 */
export const SCOUT_PACK_REFRESH_CHANCE = 0.2;
export const SCOUT_PACK_COST_MIN = 70;
export const SCOUT_PACK_COST_MAX = 100;

/** Pick a team's best-available 5 by OVR, respecting any manual starterIds. */
export function teamStarters(team) {
  if (!team?.players?.length) return [];
  const healthy = team.players.filter(isPlayerAvailable);
  const pool = healthy.length ? healthy : team.players;
  let picked;
  if (team.starterIds?.length >= 5) {
    const pick = team.starterIds.map((id) => team.players.find((p) => p.id === id)).filter(Boolean);
    if (pick.length >= 5) picked = pick.slice(0, 5);
  }
  if (!picked) picked = [...pool].sort((a, b) => overall(b) - overall(a)).slice(0, 5);
  return seatByPosition(picked);
}

/**
 * CPU/auto-picked fives never go through the human setup screen's position-collision handling,
 * so a lineup like Malone + Barkley + Duncan (three true bigs) would just carry over each
 * player's stale/leftover playPos -- which then poisons anything downstream that trusts playPos
 * over natural pos, like the all-tournament team (allTeam.js picks "this tournament's best PG"
 * by playPos, so a big who was never actually a guard could get recorded as one). Clone + seat
 * everyone by best total fit here, so every starting five this hands back is
 * positionally sane -- without mutating the real roster objects underneath it.
 */
function seatByPosition(picked) {
  const seated = [...picked].sort((a, b) => overall(b) - overall(a)).map((p) => ({ ...p }));
  // One seating for the whole five (lineupSlots.js): a hand-placed player keeps his slot, the rest take the cheapest arrangement.
  // The old loop let the best OVR pick first and the last man take the leftover hole, which parked guards at centre.
  seatPlayers(seated).forEach((slot, i) => { seated[i].playPos = slot; });
  return seated;
}

/** Fast CPU-vs-CPU sim for bracket rounds the human isn't playing in. */
export function simulateCpuMatch(home, away) {
  const h = { ...home, starterIds: teamStarters(home).map((p) => p.id) };
  const a = { ...away, starterIds: teamStarters(away).map((p) => p.id) };
  let finalSnap = null;
  const sim = new GameSim({
    home: h,
    away: a,
    youSide: "home",
    injuries: true,
    speed: 3,
    onEvent: () => {},
    onTick: () => {},
    onEnd: (snap) => {
      finalSnap = snap;
    },
  });
  // The other CPU-vs-CPU games (cup, hosted league, Reborn league) all run with automatic coaching, so a coach's own tactics, defence and tempo play; this one did not
  // (coach-wiring-audit.mjs: offence 0, defence 0 calls), which made a bracket's coach personality reach rotation only.
  sim.autoOffense = sim.autoDefense = sim.autoRotation = true;
  const snap = sim.runFast() || finalSnap || sim.snapshot();
  const hs = snap.score.home;
  const as = snap.score.away;
  // Tie-break: higher team power
  let winner = hs >= as ? home : away;
  if (hs === as) winner = teamPowerLabel(home) >= teamPowerLabel(away) ? home : away;
  return {
    score: { home: hs, away: as },
    winner,
    snap,
    startersA: snap.home?.onCourt?.length ? snap.home.onCourt.slice(0, 5) : teamStarters(home),
    startersB: snap.away?.onCourt?.length ? snap.away.onCourt.slice(0, 5) : teamStarters(away),
  };
}

/** Gold a Gold Challenge result pays: the title, a won game, or a lost one (scales with the round reached). */
export function careerResultReward({ champion = false, youWin = false, round } = {}) {
  const r = round || 1;
  if (champion) return 400 + r * 100;
  return youWin ? 120 + r * 40 : 40;
}

export function budgetGold(c) {
  if (c.kind === "duel") return Math.max(c.goldA || 0, c.goldB || 0);
  return c.gold || 0;
}

/** Primary position token ("PG/SG" -> "PG"). */
export function primaryPos(p) {
  return String(p?.playPos || p?.pos || "").split("/")[0].trim();
}

const SHOP_POSITIONS = ["PG", "SG", "SF", "PF", "C"];
const SHOP_POS_TARGET = 2;

/** Count a roster by primary position. */
export function positionCounts(players = []) {
  const counts = {};
  for (const p of players || []) {
    const pos = primaryPos(p);
    if (pos) counts[pos] = (counts[pos] || 0) + 1;
  }
  return counts;
}

/** Positions below the 2-per-slot target, scarcest first. */
export function deficitPositions(players = []) {
  const counts = positionCounts(players);
  return SHOP_POSITIONS.filter((pos) => (counts[pos] || 0) < SHOP_POS_TARGET)
    .sort((a, b) => (counts[a] || 0) - (counts[b] || 0));
}

/**
 * Fit signal for a shop row: "need" when the player fills a below-target
 * position, "tactic" when his archetype matches a coach tactic need,
 * otherwise null. Pure (tacticNeeds passed in) so tests need no DOM/coach.
 */
export function shopFit(p, teamPlayers = [], tacticNeeds = []) {
  if (!p) return null;
  const pos = primaryPos(p);
  if (pos && deficitPositions(teamPlayers).includes(pos)) return "need";
  const needs = new Set(tacticNeeds || []);
  if (p.archetype && needs.has(p.archetype)) return "tactic";
  return null;
}

/** Top-5-by-OVR stand-in for "the rotation this guy would actually join". */
function likelyStarters(teamPlayers = []) {
  return [...teamPlayers].sort((a, b) => overall(b) - overall(a)).slice(0, 5);
}
function effShopPos(p) {
  return p?.playPos || p?.pos;
}

/**
 * 「数据分析师」的真实适配度：不是「他够不够强」，而是「把他换进现有主力，
 * 这支队会变强还是变弱」。做法：用他换下现有主力中同位置最弱的一人
 * （没有同位就换整体最弱的一人），比较换前换后的球队化学反应 + 阵容适配。
 * 这样「普通卡融入适合的体系/阵容」也能打分很高，不要求他是全队最强——
 * 这正是用户说的「不一定是最强的，但一定是很有可能表现好」。
 * 需要现有阵容至少有 5 人才有意义，否则返回 0（不乱下结论）。
 */
export function rosterFitDelta(candidate, teamPlayers = [], coach = null, tactic = null) {
  const starters = likelyStarters(teamPlayers);
  if (!candidate || starters.length < 5) return 0;
  const samePos = starters.filter((p) => effShopPos(p) === effShopPos(candidate));
  const outgoing = (samePos.length ? samePos : starters).reduce((worst, p) =>
    overall(p) < overall(worst) ? p : worst
  );
  const after = starters.filter((p) => p.id !== outgoing.id).concat(candidate);
  const before = teamChemistry(starters) + lineupFit(starters, coach, tactic);
  const afterScore = teamChemistry(after) + lineupFit(after, coach, tactic);
  return Math.round(afterScore - before);
}

/** Only call out genuinely good fits -- a report that flags everything is noise, not analysis. */
export function rosterFitTier(delta) {
  if (delta >= 14) return "great";
  if (delta >= 6) return "good";
  return null;
}

/**
 * Refresh cost for a career market: free while the roster cannot field a
 * rotation (< 8 players), so gold can never be burned without a team.
 * Duel keeps its own charging path and never uses this.
 */
export function careerRefreshCost(c, baseCost) {
  if (c?.kind === "career" && (c.team?.players?.length || 0) < 8) return 0;
  return baseCost;
}

/** The career (Gold League) player shelf: 8 listings. The duel shelf is 12. */
export const CAREER_SHOP_SIZE = 8;

/** What an ordinary career refresh costs (free while the roster is under 8, see above). */
export const MARKET_REFRESH_COST = 50;

/** Build a shop skewed toward what you can afford now. `extraExclude` is a set of card ids that must not be
 * stocked either (the premium market's featured cards: they are already on offer above the shelf). */
export function buildAffordableShop(c, size = 12, extraExclude = null) {
  const exclude = new Set([...(c.used || []), ...(extraExclude || [])]);
  const budget = Math.max(80, budgetGold(c));
  // 一人一卡是按「人」算的（WORKNOTE 决策：同一真人只有时空对决允许重复）：
  // 已用卡的 bref 集合要挡住同人其他赛季的卡，否则市场能买到第二个乔丹。
  const byId = new Map(PLAYERS.map((p) => [p.id, p.bref]));
  const usedPeople = new Set([...exclude].map((id) => byId.get(id)).filter(Boolean));
  for (const s of c.shop || []) if (s?.bref) usedPeople.add(s.bref);
  const pool = PLAYERS.filter(
    (p) => !exclude.has(p.id) && !usedPeople.has(p.bref) && !(c.shop || []).some((s) => s.id === p.id)
  );
  const priced = pool.map((p) => ({ p, price: playerPrice(p) }));
  const cheap = priced.filter((x) => x.price <= budget * 0.55);
  const mid = priced.filter((x) => x.price > budget * 0.55 && x.price <= budget);
  const stretch = priced.filter((x) => x.price > budget && x.price <= budget * 1.35);
  const gems = priced.filter((x) => isHiddenGem(x.p) && x.price <= budget * 1.2);

  // Fully random within each price band (owner 2026-12-02: no gap-filling —
  // a shop that always patches the hole is predictable, random is more fun;
  // the first eight on the shelf are random too, not gap-first).
  // One guard stays: a single position may supply at most half the shelf,
  // so the reported all-PG shelf (B173) can never come back by chance.
  // The guard is a preference, not a wall: when the pool cannot fill the
  // shelf without it (a homogeneous pool), a second pass relaxes it.
  const posTaken = new Map();
  const posCap = Math.ceil(size / 2);
  const pick = (arr, n, strictCap = false) => {
    const out = [];
    // 一人一卡：一次 pick 内同一人只取一张，否则补货段（de-dupe 之后、无
    // 后续按人去重）会把同人两个赛季一起上架（R45 回归）。
    const pickedPeople = new Set();
    const remaining = [...arr];
    const takeOne = (allowOverCap) => {
      const idxs = [];
      for (let i = 0; i < remaining.length; i++) {
        const x = remaining[i];
        if (x.p.bref && pickedPeople.has(x.p.bref)) continue;
        if (!allowOverCap && (posTaken.get(primaryPos(x.p)) || 0) >= posCap) continue;
        idxs.push(i);
      }
      if (!idxs.length) return false;
      const i = idxs[Math.floor(rand() * idxs.length)];
      const [x] = remaining.splice(i, 1);
      if (x.p.bref) pickedPeople.add(x.p.bref);
      posTaken.set(primaryPos(x.p), (posTaken.get(primaryPos(x.p)) || 0) + 1);
      out.push(x.p);
      return true;
    };
    while (out.length < n && takeOne(false)) {}
    // A bonus prepend (hidden gems) never breaks the cap: if it cannot add
    // an under-cap card it adds nothing — only the final rest-fill, the
    // last resort that actually has to complete the shelf, may relax.
    if (!strictCap) {
      while (out.length < n && takeOne(true)) {}
    }
    return out;
  };

  // Mostly buyable: 7 cheap + 4 mid + 1 stretch tease; sometimes seed hidden gems
  let shop = [...pick(cheap, 7), ...pick(mid, 4), ...pick(stretch, 1)];
  if (gems.length && rand() < 0.62) {
    shop = [...pick(gems, Math.min(2, gems.length), true), ...shop];
  }
  if (shop.length < size) {
    shop = shop.concat(pick(priced, size - shop.length));
  }
  // de-dupe（按卡 + 按人：同一货架不摆同人两个赛季）
  const seen = new Set();
  const seenPeople = new Set();
  shop = shop.filter((p) => {
    if (seen.has(p.id) || (p.bref && seenPeople.has(p.bref))) return false;
    seen.add(p.id);
    if (p.bref) seenPeople.add(p.bref);
    return true;
  });
  shop = shop.slice(0, size);
  // 宝石前置可能与价格带 picks 重复，去重后若不足格要补货（否则货架缩水）
  if (shop.length < size) {
    const pickedIds = new Set(shop.map((p) => p.id));
    const pickedPeople = new Set(shop.map((p) => p.bref).filter(Boolean));
    const rest = priced.filter((x) => !pickedIds.has(x.p.id) && !pickedPeople.has(x.p.bref));
    shop = shop.concat(pick(rest, size - shop.length));
  }
  // 保底：至少 2/3 货架为当前金币可负担，否则用最便宜的未上架球员替换最贵的超预算者
  const gold = budgetGold(c);
  const needAffordable = Math.ceil((shop.length * 2) / 3);
  const affordable = shop.filter((p) => playerPrice(p) <= gold).length;
  if (affordable < needAffordable) {
    const inShop = new Set(shop.map((p) => p.id));
    const inShopPeople = new Set(shop.map((p) => p.bref).filter(Boolean));
    const cheapBench = priced
      .filter((x) => !inShop.has(x.p.id) && !inShopPeople.has(x.p.bref) && !usedPeople.has(x.p.bref) && x.price <= gold)
      .sort((a, b) => a.price - b.price);
    shop.sort((a, b) => playerPrice(b) - playerPrice(a));
    for (const x of cheapBench) {
      if (shop.filter((p) => playerPrice(p) <= gold).length >= needAffordable) break;
      // 一人一卡：cheapBench 只按替换前的货架过滤过，本循环刚上架的同人
      // 另一赛季卡若不排除，会与刚插入的卡同人重复（R45 回归）。
      if (x.p.bref && shop.some((p) => p.bref === x.p.bref)) continue;
      const idx = shop.findIndex((p) => playerPrice(p) > gold);
      if (idx < 0) break;
      shop[idx] = x.p;
    }
  }
  return shop.map(clonePlayer);
}

/**
 * Gold Challenge sells no scout packs (2026-11 decision: it is about building the legends you like,
 * not about finding value in a random batch; scouting value lives in GM Career). The two-player duel
 * market keeps them. A Gold save that already bought this batch's report keeps it until the next batch.
 */
export const scoutPacksOn = (c) => c?.kind !== "career";

/** The analyst's roster-fit tag on a market card: free in Gold Challenge, bought with the scout pack in the duel. */
export const analystFitVisible = (c) => !scoutPacksOn(c) || !!c?.scoutActive;

/**
 * 每换一批货重新 roll：有时出球探包，有时没有（不是每轮必买）。Gold Challenge never rolls one.
 * @param {"round"|"refresh"} reason
 */
export function rollScoutPackOffer(c, reason = "round") {
  c.scoutActive = false;
  c.scoutBuyer = null;
  if (!scoutPacksOn(c)) {
    c.scoutOffer = null;
    return;
  }
  const chance = reason === "refresh" ? SCOUT_PACK_REFRESH_CHANCE : SCOUT_PACK_CHANCE;
  if (rand() >= chance) {
    c.scoutOffer = null;
    return;
  }
  const span = SCOUT_PACK_COST_MAX - SCOUT_PACK_COST_MIN;
  const cost = SCOUT_PACK_COST_MIN + Math.floor(rand() * (span + 1));
  c.scoutOffer = { cost, bought: false, reason };
}

/**
 * Buy the current scout pack. Pure state change on the challenge object `c`; the UI only calls this and repaints.
 *  - career: the single challenge budget `c.gold` pays.
 *  - duel:   the BUYER (`side` "A" | "B") pays from `goldA` / `goldB`, and only the buyer, exactly once. The report is
 *            then visible to both players (they share one market on one device), recorded in `c.scoutBuyer`.
 * Only the challenge budget is touched, never the account's lifestyle gold.
 * Returns { ok: true, cost, buyer } or { ok: false, reason: "none" | "bought" | "side" | "funds" | "bad-cost" | "bad-gold", cost? }.
 */
export function chargeScoutPack(c, side = null) {
  const offer = c?.scoutOffer;
  if (!offer) return { ok: false, reason: "none" };
  if (offer.bought) return { ok: false, reason: "bought" };
  // B259: scoutOffer persists in the save; a corrupted negative/non-numeric
  // cost (or non-finite balance) makes every `gold < cost` check false, so
  // the charge minted coins or bricked the balance to NaN. Missing/zero
  // cost keeps the legacy floor price; anything else must be finite positive.
  const cost = offer.cost || SCOUT_PACK_COST_MIN;
  if (!Number.isFinite(cost) || cost <= 0) return { ok: false, reason: "bad-cost" };
  if (c.kind === "career") {
    if (!Number.isFinite(c.gold || 0)) return { ok: false, reason: "bad-gold", cost };
    if ((c.gold || 0) < cost) return { ok: false, reason: "funds", cost };
    c.gold = (c.gold || 0) - cost;
    side = null;
  } else {
    if (side !== "A" && side !== "B") return { ok: false, reason: "side", cost };
    const key = side === "A" ? "goldA" : "goldB";
    if (!Number.isFinite(c[key] || 0)) return { ok: false, reason: "bad-gold", cost };
    if ((c[key] || 0) < cost) return { ok: false, reason: "funds", cost };
    c[key] = (c[key] || 0) - cost;
  }
  offer.bought = true;
  c.scoutActive = true;
  c.scoutBuyer = side;
  return { ok: true, cost, buyer: side };
}
