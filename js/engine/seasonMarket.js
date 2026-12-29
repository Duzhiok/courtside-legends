/**
 * In-season free agency / cuts / trades under a salary cap.
 * Salary units reuse playerPrice (¤) so market numbers stay consistent.
 * Coaches & assistants also hire from a staff free-agent pool (count vs cap).
 */
import { ASSISTANTS, COACHES, coachDrawWeight, coachSpecialtyLabel, coachTactics } from "../data/coaches.js";
import { capabilityRefusal } from "../career/careerGuards.js";
import { signingContract } from "./contractTerms.js";
import { estimateDraftPickValue } from "./draftPickValue.js";
import { ensurePickLedger, parsePickId, picksHeldBy, setPickOwner } from "./pickLedger.js";
import { playerPrice, marketMeta } from "../data/intangibles.js";
import { PLAYERS, clonePlayer, overall } from "../data/players.js";
import { LEGACY_SALARY_LIMITS, salaryLimits } from "./salaryRules.js";

/** Prefer season roster keys so historical leagues aren't stuck on modern 32. */
function seasonTeamIds(st) {
  if (Array.isArray(st?.league?.teamIds) && st.league.teamIds.length) return st.league.teamIds;
  return Object.keys(st?.teams || {});
}

/** The shipped limits, for every season not on the era policy (see salaryRules.js, the one place that decides which limits a season plays by). */
export const SEASON_SALARY_CAP = LEGACY_SALARY_LIMITS.cap;
/** Hard apron — cannot sign FA above this without cutting first. */
export const SEASON_APRON = LEGACY_SALARY_LIMITS.apron;
/** CPU clubs may sit this far above the player's hard apron. */
export const CPU_APRON_SLACK = LEGACY_SALARY_LIMITS.cpuLine - LEGACY_SALARY_LIMITS.apron;
/** The one payroll line a CPU club is held to (trades, renewals, free-agent signings): the user's hard cap plus the slack. */
export const CPU_PAYROLL_LINE = LEGACY_SALARY_LIMITS.cpuLine;

/**
 * Does the hard cap stop a CPU club making this trade? One rule for every place that asks (two-team trades,
 * three-team trades, and the offers the CPU makes), so an offer can never pass one check and fail another.
 *
 * Only a trade that makes the club's payroll go UP and leaves it above the line is blocked. A trade that
 * cuts or holds the payroll is never refused on cap grounds: it is not making the problem worse, and in a
 * freshly built league every CPU club starts far over the line (payrolls of 2500-5500 against 2350), so
 * "refuse anything that ends above the line" made every trade impossible, even a swap of two equal
 * second-round picks.
 *
 * Directions are from the CPU club's side: `takesOn` is the salary it receives, `sendsOut` what it gives up.
 * @param {number} payroll the club's payroll before the trade
 * @param {{cpuLine:number}} [limits] the season's limits (salaryLimits(st)); the shipped ones when omitted
 */
export function cpuCapBlocksTrade(payroll, takesOn, sendsOut, limits = LEGACY_SALARY_LIMITS) {
  return takesOn > sendsOut && payroll - sendsOut + takesOn > limits.cpuLine;
}
/**
 * The user's side of the same rule (B459): the hard cap blocks a trade that RAISES the club's payroll past it, never one that cuts it, so a club that
 * starts over the line (many do) can still trade its way back. Directions are from the user's side.
 * @param {number} payroll the club's payroll before the trade
 * @param {{apron:number}} [limits] the season's limits (salaryLimits(st)); the shipped ones when omitted
 */
export function userCapBlocksTrade(payroll, takesIn, sendsOut, limits = LEGACY_SALARY_LIMITS) {
  return takesIn > sendsOut && payroll - sendsOut + takesIn > limits.apron;
}
export const SEASON_MAX_ROSTER = 15;
export const SEASON_MIN_ROSTER = 8;
/** R89: trades close once the regular season is 70% played (fraction of schedule days). */
const TRADE_DEADLINE_FRACTION = 0.7;

/** Day index after which trades close, or null when the season has no schedule (tests, stubs). */
export function tradeDeadlineDay(st) {
  if (!Array.isArray(st?.schedule) || !st.schedule.length) return null;
  return Math.floor(st.schedule.length * TRADE_DEADLINE_FRACTION);
}

/**
 * Trades already executed this season, derived from the trade log so old saves
 * (which predate any counter field) count correctly and save/load needs no migration.
 * Pick swaps (swapDraftPicks) are 1-for-1 and never logged as trades, so they don't count.
 */
export function seasonTradeCount(st) {
  const year = st?.year;
  return (st?.tradeLog || []).filter(
    (e) => (e.type === "trade" || e.type === "trade_3team") && (year == null || e.year === year),
  ).length;
}

/** Shared window gate for every user-team trade path: deadline only.
 * There is deliberately NO per-season trade count cap — the NBA has none
 * (only a deadline plus salary/roster rules), so a count cap would be
 * game-balance fiction, not realism. R103's 5-trade cap was removed in R109. */
export function tradeWindowCheck(st, lang = "zh") {
  const deadline = tradeDeadlineDay(st);
  if (deadline != null && (st.dayIndex || 0) > deadline) {
    return { ok: false, reason: lang === "en" ? `Trade deadline passed (closed after regular-season day ${deadline})` : `交易截止日已过（常规赛第 ${deadline} 天后关闭）` };
  }
  return { ok: true };
}
const FA_POOL_SIZE = 40;
const STAFF_COACH_POOL = 10;
const STAFF_ASST_POOL = 8;

export function playerSalary(p) {
  // 开局「跳过」随机赠送：不占薪资帽
  if (p?._seasonFree) return 0;
  if (p?.salary != null && Number.isFinite(+p.salary)) return Math.max(25, Math.round(+p.salary));
  return playerPrice(p);
}

/** Coaching staff annual cost (¤), scaled by fame. */
export function staffSalary(staff) {
  if (!staff) return 0;
  if (staff.salary != null && Number.isFinite(+staff.salary)) return Math.max(0, Math.round(+staff.salary));
  const fame = Number(staff.fame) || 40;
  const asst = !!(staff.role || String(staff.id || "").startsWith("asst"));
  const base = asst ? 28 + fame * 0.85 : 55 + fame * 1.35;
  return Math.round(Math.max(asst ? 22 : 40, Math.min(asst ? 160 : 300, base)));
}

function ensurePlayerSalary(p) {
  if (!p) return p;
  if (p.salary == null) p.salary = playerPrice(p);
  return p;
}

function ensureStaffSalary(staff) {
  if (!staff) return staff;
  if (staff.salary == null) staff.salary = staffSalary(staff);
  return staff;
}

export function teamPayroll(team) {
  const players = (team?.players || []).reduce((s, p) => s + playerSalary(p), 0);
  return players + staffSalary(team?.coach) + staffSalary(team?.assistant);
}

function rosterCount(team) {
  return team?.players?.length || 0;
}

/** @param {{cap:number, apron:number}} [limits] the season's limits (salaryLimits(st)); the shipped ones when omitted */
export function payrollSummary(team, limits = LEGACY_SALARY_LIMITS) {
  const playersPay = (team?.players || []).reduce((s, p) => s + playerSalary(p), 0);
  const coachPay = staffSalary(team?.coach);
  const asstPay = staffSalary(team?.assistant);
  const payroll = playersPay + coachPay + asstPay;
  const n = rosterCount(team);
  return {
    payroll,
    playersPay,
    coachPay,
    asstPay,
    n,
    cap: limits.cap,
    apron: limits.apron,
    space: limits.cap - payroll,
    apronRoom: limits.apron - payroll,
    overCap: payroll > limits.cap,
    overApron: payroll > limits.apron,
  };
}

/** Assign salaries on all rosters (idempotent). */
export function hydrateSeasonSalaries(st) {
  for (const id of seasonTeamIds(st)) {
    const t = st.teams[id];
    if (!t) continue;
    if (t.players) for (const p of t.players) ensurePlayerSalary(p);
    if (t.coach) ensureStaffSalary(t.coach);
    if (t.assistant) ensureStaffSalary(t.assistant);
  }
  if (Array.isArray(st.freeAgents)) {
    for (const p of st.freeAgents) ensurePlayerSalary(p);
  }
  if (st.staffMarket) {
    for (const c of st.staffMarket.coaches || []) ensureStaffSalary(c);
    for (const a of st.staffMarket.assistants || []) ensureStaffSalary(a);
  }
  return st;
}

function weightedPickStaff(pool, n, weightFn, rng = Math.random) {
  const bag = pool.map((x) => structuredClone(x));
  const out = [];
  while (out.length < n && bag.length) {
    const weights = bag.map((x) => Math.max(1, weightFn(x)));
    const total = weights.reduce((s, w) => s + w, 0);
    let r = rng() * total;
    let idx = 0;
    for (; idx < bag.length; idx++) {
      r -= weights[idx];
      if (r <= 0) break;
    }
    idx = Math.min(idx, bag.length - 1);
    const [pick] = bag.splice(idx, 1);
    ensureStaffSalary(pick);
    out.push(pick);
  }
  return out;
}

/** Coaches / assistants available to hire (not currently on your staff). */
export function refreshStaffMarket(st, { force = false, rng = Math.random } = {}) {
  hydrateSeasonSalaries(st);
  if (
    !force &&
    Array.isArray(st.staffMarket?.coaches) &&
    st.staffMarket.coaches.length >= 4 &&
    Array.isArray(st.staffMarket?.assistants) &&
    st.staffMarket.assistants.length >= 3
  ) {
    return st.staffMarket;
  }
  const you = st.teams?.[st.userTeamId];
  const used = new Set();
  if (you?.coach?.id) used.add(you.coach.id);
  if (you?.assistant?.id) used.add(you.assistant.id);
  for (const c of st.staffMarket?.coaches || []) if (c?.id) used.add(c.id);
  // When force-refresh, ignore previous market ids so pool reshuffles
  const block = force
    ? new Set([you?.coach?.id, you?.assistant?.id].filter(Boolean))
    : used;

  const coachPool = COACHES.filter((c) => c?.id && !block.has(c.id));
  const asstPool = ASSISTANTS.filter((a) => a?.id && !block.has(a.id));
  const coaches = weightedPickStaff(
    coachPool,
    STAFF_COACH_POOL,
    (c) => coachDrawWeight(c),
    rng,
  );
  const assistants = weightedPickStaff(asstPool, STAFF_ASST_POOL, (a) => {
    const fame = a.fame ?? 40;
    if (fame >= 55) return 8;
    if (fame >= 35) return 20;
    return 40;
  }, rng);
  for (const c of coaches) c.staffKind = "coach";
  for (const a of assistants) a.staffKind = "assistant";
  st.staffMarket = { coaches, assistants, refreshedAt: st.dayIndex ?? 0 };
  return st.staffMarket;
}

/**
 * Build / refresh free-agent pool from unused season cards.
 * Prefers mid-tier OVRs so FA isn't all superstars.
 */
export function refreshFreeAgency(st, { force = false, rng = Math.random } = {}) {
  hydrateSeasonSalaries(st);
  if (!force && Array.isArray(st.freeAgents) && st.freeAgents.length >= 12) {
    return st.freeAgents;
  }
  const usedRosters = new Set();
  for (const id of seasonTeamIds(st)) {
    for (const p of st.teams[id]?.players || []) usedRosters.add(p.id);
  }

  const year = st.mode === "historical" ? Number(st.year) : null;
  const pool = PLAYERS.filter((p) => {
    if (usedRosters.has(p.id)) return false;
    if (year && Number(p.season) !== year) return false;
    return true;
  })
    .map((p) => clonePlayer(p))
    .map(ensurePlayerSalary)
    .sort((a, b) => {
      // Mid OVR first, then sprinkle stars
      const oa = overall(a);
      const ob = overall(b);
      const score = (o) => (o >= 88 ? o - 20 : o >= 78 ? o + 5 : o);
      return score(ob) - score(oa);
    });

  const picks = [];
  const seenBref = new Set();
  for (const p of pool) {
    if (picks.length >= FA_POOL_SIZE) break;
    if (seenBref.has(p.bref) && rng() < 0.7) continue;
    seenBref.add(p.bref);
    picks.push(p);
  }
  // Shuffle display
  for (let i = picks.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [picks[i], picks[j]] = [picks[j], picks[i]];
  }
  st.freeAgents = picks;
  st.faRefreshedAt = st.dayIndex ?? 0;
  return picks;
}

export function ensureSeasonMarket(st) {
  if (!st) return st;
  hydrateSeasonSalaries(st);
  if (!Array.isArray(st.freeAgents) || !st.freeAgents.length) {
    refreshFreeAgency(st, { force: true });
  }
  if (!st.staffMarket?.coaches?.length || !st.staffMarket?.assistants?.length) {
    refreshStaffMarket(st, { force: true });
  }
  if (!Array.isArray(st.tradeLog)) st.tradeLog = [];
  return st;
}

function canAffordStaffDelta(team, addSal, removeSal = 0, lang = "zh", limits = LEGACY_SALARY_LIMITS) {
  const pay = teamPayroll(team) - removeSal + addSal;
  if (pay > limits.apron) {
    return { ok: false, reason: lang === "en" ? `Over the hard cap ${limits.apron} (including staff)` : `超过硬工资帽 ${limits.apron}（含教练组）` };
  }
  return { ok: true, pay };
}

/** B258(4): return the replaced coach/assistant to the applicant pool exactly
 * once. fireCoach/fireAssistant already dedupe; hireCoach/hireAssistant did
 * not, so a corrupted/stale save with the same coach in both pool and post
 * kept duplicate pool entries forever, and hiring the pool copy of the
 * sitting coach left him listed as an applicant. The team copy is the
 * current one, so stale pool copies of his id are dropped first; if he was
 * just re-hired (same id), he is still in post and does not re-enter. */
function returnStaffToPool(pool, old, kind, hiredId) {
  if (!old?.id) return;
  for (let i = pool.length - 1; i >= 0; i--) {
    if (pool[i]?.id === old.id) pool.splice(i, 1);
  }
  if (old.id === hiredId) return;
  old.staffKind = kind;
  pool.unshift(old);
}

/** Hire HC from staff market (replaces current; old HC returns to market). */
export function hireCoach(st, coachId, lang = "zh") {
  ensureSeasonMarket(st);
  const en = lang === "en";
  if (st.phase !== "regular") return { ok: false, reason: en ? "Coaching changes are only available during the regular season" : "仅常规赛期间可更换教练组" };
  const team = st.teams[st.userTeamId];
  if (!team) return { ok: false, reason: en ? "Team not found" : "找不到球队" };
  const pool = st.staffMarket?.coaches || [];
  const idx = pool.findIndex((c) => c.id === coachId);
  if (idx < 0) return { ok: false, reason: en ? "This head coach isn't on the applicant list" : "应聘名单中没有这位主帅" };
  const next = structuredClone(pool[idx]);
  ensureStaffSalary(next);
  const old = team.coach ? structuredClone(team.coach) : null;
  if (old) ensureStaffSalary(old);
  const gate = canAffordStaffDelta(team, staffSalary(next), staffSalary(old), lang, salaryLimits(st));
  if (!gate.ok) return gate;

  pool.splice(idx, 1);
  returnStaffToPool(pool, old, "coach", next.id);
  team.coach = next;
  st.tradeLog.push({
    type: "hire_coach",
    year: st.year,
    day: st.dayIndex,
    coachId: next.id,
    name: next.name,
    salary: staffSalary(next),
    replaced: old?.name || null,
  });
  return { ok: true, coach: next, payroll: payrollSummary(team, salaryLimits(st)) };
}

/** Hire assistant from staff market. */
export function hireAssistant(st, assistantId, lang = "zh") {
  ensureSeasonMarket(st);
  const en = lang === "en";
  if (st.phase !== "regular") return { ok: false, reason: en ? "Coaching changes are only available during the regular season" : "仅常规赛期间可更换教练组" };
  const team = st.teams[st.userTeamId];
  if (!team) return { ok: false, reason: en ? "Team not found" : "找不到球队" };
  const pool = st.staffMarket?.assistants || [];
  const idx = pool.findIndex((a) => a.id === assistantId);
  if (idx < 0) return { ok: false, reason: en ? "This assistant isn't on the applicant list" : "应聘名单中没有这位助教" };
  const next = structuredClone(pool[idx]);
  ensureStaffSalary(next);
  const old = team.assistant ? structuredClone(team.assistant) : null;
  if (old) ensureStaffSalary(old);
  const gate = canAffordStaffDelta(team, staffSalary(next), staffSalary(old), lang, salaryLimits(st));
  if (!gate.ok) return gate;

  pool.splice(idx, 1);
  returnStaffToPool(pool, old, "assistant", next.id);
  team.assistant = next;
  st.tradeLog.push({
    type: "hire_assistant",
    year: st.year,
    day: st.dayIndex,
    assistantId: next.id,
    name: next.name,
    salary: staffSalary(next),
    replaced: old?.name || null,
  });
  return { ok: true, assistant: next, payroll: payrollSummary(team, salaryLimits(st)) };
}

/** Fire HC — returns to staff market; team may have no coach until hire. */
export function fireCoach(st, lang = "zh") {
  ensureSeasonMarket(st);
  const en = lang === "en";
  if (st.phase !== "regular") return { ok: false, reason: en ? "Coaching changes are only available during the regular season" : "仅常规赛期间可更换教练组" };
  const team = st.teams[st.userTeamId];
  if (!team?.coach) return { ok: false, reason: en ? "No head coach right now" : "当前没有主教练" };
  const old = structuredClone(team.coach);
  ensureStaffSalary(old);
  old.staffKind = "coach";
  team.coach = null;
  st.staffMarket = st.staffMarket || { coaches: [], assistants: [] };
  st.staffMarket.coaches = st.staffMarket.coaches || [];
  if (!st.staffMarket.coaches.some((c) => c.id === old.id)) st.staffMarket.coaches.unshift(old);
  st.tradeLog.push({
    type: "fire_coach",
    year: st.year,
    day: st.dayIndex,
    name: old.name,
    salary: staffSalary(old),
  });
  return { ok: true, coach: old, payroll: payrollSummary(team, salaryLimits(st)) };
}

export function fireAssistant(st, lang = "zh") {
  ensureSeasonMarket(st);
  const en = lang === "en";
  if (st.phase !== "regular") return { ok: false, reason: en ? "Coaching changes are only available during the regular season" : "仅常规赛期间可更换教练组" };
  const team = st.teams[st.userTeamId];
  if (!team?.assistant) return { ok: false, reason: en ? "No assistant right now" : "当前没有助教" };
  const old = structuredClone(team.assistant);
  ensureStaffSalary(old);
  old.staffKind = "assistant";
  team.assistant = null;
  st.staffMarket = st.staffMarket || { coaches: [], assistants: [] };
  st.staffMarket.assistants = st.staffMarket.assistants || [];
  if (!st.staffMarket.assistants.some((a) => a.id === old.id)) st.staffMarket.assistants.unshift(old);
  st.tradeLog.push({
    type: "fire_assistant",
    year: st.year,
    day: st.dayIndex,
    name: old.name,
    salary: staffSalary(old),
  });
  return { ok: true, assistant: old, payroll: payrollSummary(team, salaryLimits(st)) };
}

export function staffMarketLabel(staff, lang = "zh") {
  if (!staff) return "";
  const en = lang === "en";
  const kind = staff.staffKind || (staff.role ? "assistant" : "coach");
  if (kind === "assistant") {
    return en
      ? `${staff.role || "Assistant"} · OFF ${staff.buffs?.offense || 0} DEF ${staff.buffs?.defense || 0} MOR ${staff.buffs?.morale || 0}`
      : `${staff.role || "助教"} · 攻${staff.buffs?.offense || 0} 防${staff.buffs?.defense || 0} 气${staff.buffs?.morale || 0}`;
  }
  const book = coachTactics(staff)
    .map((t) => t.name)
    .slice(0, 2)
    .join("·");
  return en
    ? `${staff.style || "Head coach"} · ${coachSpecialtyLabel(staff, lang)}${book ? ` · ${book}` : ""}`
    : `${staff.style || "主帅"} · ${coachSpecialtyLabel(staff, lang)}${book ? ` · ${book}` : ""}`;
}

/** B258(2): a trade listing (listedPlayerIds + listingPrefs, owned by
 * tradeProposals/tradeListing) belongs to a player ON the user roster.
 * When he leaves -- traded or cut -- clear both, or reacquiring him later
 * silently revives the old listing and sale preference with no user action.
 * Plain-field cleanup here: importing tradeProposals would be a cycle. */
function clearTradeListing(st, playerIds) {
  if (Array.isArray(st.listedPlayerIds)) {
    st.listedPlayerIds = st.listedPlayerIds.filter((id) => !playerIds.includes(id));
  }
  if (st.listingPrefs) for (const id of playerIds) delete st.listingPrefs[id];
}

/** Cut / waive — salary off books, player joins FA. Cutting a player is
 * the GM's job (ADR-006 R4; G-P1-4): the operation itself refuses here,
 * before any validation or mutation. A missing career/root reads as the
 * Classic GM + Coach (the careerGuards fallback), so plain seasons and
 * callers without a career keep working. */
export function cutPlayer(st, playerId, lang = "zh", { career, root } = {}) {
  ensureSeasonMarket(st);
  const en = lang === "en";
  const refused = capabilityRefusal(career, "release", root, lang);
  if (refused) return refused;
  if (st.phase !== "regular") return { ok: false, reason: en ? "Roster moves are only available during the regular season" : "仅常规赛期间可操作阵容" };
  const team = st.teams[st.userTeamId];
  if (!team) return { ok: false, reason: en ? "Team not found" : "找不到球队" };
  if (rosterCount(team) <= SEASON_MIN_ROSTER) {
    return { ok: false, reason: en ? `Keep at least ${SEASON_MIN_ROSTER} players` : `至少保留 ${SEASON_MIN_ROSTER} 人` };
  }
  const idx = team.players.findIndex((p) => p.id === playerId);
  if (idx < 0) return { ok: false, reason: en ? "That player isn't on the roster" : "阵容中没有该球员" };
  const [cut] = team.players.splice(idx, 1);
  clearTradeListing(st, [cut.id]);
  ensurePlayerSalary(cut);
  st.freeAgents = st.freeAgents || [];
  if (!st.freeAgents.some((p) => p.id === cut.id)) st.freeAgents.unshift(cut);
  st.tradeLog.push({
    type: "cut",
    year: st.year,
    day: st.dayIndex,
    playerId: cut.id,
    name: cut.name,
    salary: playerSalary(cut),
  });
  return { ok: true, player: cut, payroll: payrollSummary(team, salaryLimits(st)) };
}

/** Sign FA if under apron and roster room. Soft-cap OK if space covers salary; hard block over apron.
 * Signing is the GM's job (ADR-006 R4; G-P1-4): the operation itself
 * refuses here, before any validation or mutation. A missing
 * career/root reads as the Classic GM + Coach (the careerGuards
 * fallback), so plain seasons and callers without a career keep working. */
export function signFreeAgent(st, playerId, lang = "zh", { career, root } = {}) {
  ensureSeasonMarket(st);
  const en = lang === "en";
  const refused = capabilityRefusal(career, "signFreeAgent", root, lang);
  if (refused) return refused;
  if (st.phase !== "regular") return { ok: false, reason: en ? "Signings are only available during the regular season" : "仅常规赛期间可签约" };
  const team = st.teams[st.userTeamId];
  if (!team) return { ok: false, reason: en ? "Team not found" : "找不到球队" };
  const faIdx = (st.freeAgents || []).findIndex((p) => p.id === playerId);
  if (faIdx < 0) return { ok: false, reason: en ? "That player isn't in free agency" : "自由球员名单中没有此人" };
  // B258(5): the FA pool build excludes every roster id, so an FA entry
  // whose id is already on a roster is a corrupted/stale persisted list.
  // Signing it would duplicate the card (own roster twice, or a CPU
  // player cloned over) -- refuse before any mutation. This also stops
  // a duplicated FA entry being signed a second time.
  const rostered = seasonTeamIds(st).some((id) =>
    (st.teams[id]?.players || []).some((p) => p.id === playerId),
  );
  if (rostered) {
    return { ok: false, reason: en ? "That player is already on a roster" : "该球员已在球队名单中" };
  }
  if (rosterCount(team) >= SEASON_MAX_ROSTER) {
    return { ok: false, reason: en ? `Roster is full (max ${SEASON_MAX_ROSTER}) — cut or trade first` : `名单已满（最多 ${SEASON_MAX_ROSTER} 人），请先裁人或交易` };
  }
  const player = st.freeAgents[faIdx];
  ensurePlayerSalary(player);
  const sal = playerSalary(player);
  const limits = salaryLimits(st);
  const pay = teamPayroll(team);
  if (pay + sal > limits.apron) {
    return {
      ok: false,
      reason: en ? `Over the hard cap ${limits.apron} (now ${pay} + contract ${sal})` : `超过硬工资帽上限 ${limits.apron}（当前 ${pay} + 合同 ${sal}）`,
    };
  }
  // Soft cap: allow if already over soft cap only when signing min-ish deals
  if (pay >= limits.cap && sal > 90) {
    return {
      ok: false,
      reason: en ? `Already over the soft cap ${limits.cap} — only minimum deals (under ¤90) or clear room first` : `已超软工资帽 ${limits.cap}，只能签迷你合同（¤90 以下）或先腾出空间`,
    };
  }
  st.freeAgents.splice(faIdx, 1);
  // GM4-S1: in a season that plays by contracts that expire, a man signed here has one too (the length he asks for).
  if (st.contractRule) player.contract = signingContract(player, { year: st.year, salary: sal });
  team.players.push(player);
  st.tradeLog.push({
    type: "sign",
    year: st.year,
    day: st.dayIndex,
    playerId: player.id,
    name: player.name,
    salary: sal,
  });
  return { ok: true, player, payroll: payrollSummary(team, salaryLimits(st)) };
}

/**
 * The picks a club holds right now. They are not stored: the draft calendar (every club holds a
 * first and a second for each of the next few drafts) plus the ownership ledger determine them, so
 * trading a pick is just a ledger entry and the window rolls forward with the season on its own.
 * Returns a fresh array each call; change ownership through executeTrade(), not by editing it.
 */
export function teamDraftAssets(st, teamId) {
  if (!st || !teamId) return [];
  if (teamId !== st.userTeamId && !st.teams?.[teamId]) return [];
  ensurePickLedger(st);
  return picksHeldBy(st, teamId);
}

export function pickValueOf(st, pick) {
  return estimateDraftPickValue(pick, { currentYear: st?.year }).ovrEquivalent;
}

/**
 * Executing a trade is the GM's job (ADR-006 R4; R5 leftover: only the trade
 * button's canDo gate guarded it, so accepting a CPU proposal executed a trade
 * for any role). The operation itself refuses here, before any validation or
 * mutation. A missing career/root reads as the Classic GM + Coach (the
 * careerGuards fallback), so plain seasons and callers without a career keep
 * working. The refusal is returned in this module's { ok, reason } contract,
 * in the player's language, so both UI call sites can alert it as-is.
 */
export function tradeCapabilityCheck(career, root, lang = "zh") {
  return capabilityRefusal(career, "trade", root, lang);
}

/** G-P1-1: the same id twice in one list maps to the same player twice — the executor
 * clones per list entry but filters per id, so a duplicate copies the player. */
const hasDuplicates = (ids) => new Set(ids).size !== ids.length;

/**
 * 1-for-1 or N-for-M trade with a CPU club; either side may also throw in draft picks.
 * Salary match: outgoing within 25% + ¤40 of incoming (NBA-ish simplified). Picks don't carry
 * salary (nothing to assign one to yet), so they only move the OVR/value side of the ledger.
 */
export function executeTrade(
  st,
  { giveIds = [], wantIds = [], givePickIds = [], wantPickIds = [], cpuTeamId, acceptedProposal = false, lang = "zh", career, root } = {},
) {
  ensureSeasonMarket(st);
  const en = lang === "en";
  const refused = tradeCapabilityCheck(career, root, lang);
  if (refused) return refused;
  if (st.phase !== "regular") return { ok: false, reason: en ? "Trades are only available during the regular season" : "仅常规赛期间可交易" };
  const window = tradeWindowCheck(st, lang);
  if (!window.ok) return window;
  const you = st.teams[st.userTeamId];
  const cpu = st.teams[cpuTeamId];
  if (!you || !cpu || cpuTeamId === st.userTeamId) return { ok: false, reason: en ? "Invalid opponent" : "对手无效" };
  if ((!giveIds.length && !givePickIds.length) || (!wantIds.length && !wantPickIds.length)) {
    return { ok: false, reason: en ? "Both sides need to offer something (players or picks)" : "双方都需出点东西（球员或选秀权）" };
  }
  if (hasDuplicates(giveIds) || hasDuplicates(wantIds) || hasDuplicates(givePickIds) || hasDuplicates(wantPickIds)) {
    return { ok: false, reason: en ? "Duplicate players or picks in the offer" : "报价里有重复的球员或选秀权" };
  }

  const give = giveIds.map((id) => you.players.find((p) => p.id === id)).filter(Boolean);
  const want = wantIds.map((id) => cpu.players.find((p) => p.id === id)).filter(Boolean);
  if (give.length !== giveIds.length) return { ok: false, reason: en ? "Invalid player on your side" : "我方球员无效" };
  if (want.length !== wantIds.length) return { ok: false, reason: en ? "Invalid player on their side" : "对方球员无效" };

  const myPicks = givePickIds.length ? teamDraftAssets(st, st.userTeamId) : [];
  const cpuPicks = wantPickIds.length ? teamDraftAssets(st, cpuTeamId) : [];
  const givePicks = givePickIds.map((id) => myPicks.find((p) => p.id === id)).filter(Boolean);
  const wantPicks = wantPickIds.map((id) => cpuPicks.find((p) => p.id === id)).filter(Boolean);
  if (givePicks.length !== givePickIds.length) return { ok: false, reason: en ? "Invalid pick on your side" : "我方选秀权无效" };
  if (wantPicks.length !== wantPickIds.length) return { ok: false, reason: en ? "Invalid pick on their side" : "对方选秀权无效" };

  const salOut = give.reduce((s, p) => s + playerSalary(p), 0);
  const salIn = want.reduce((s, p) => s + playerSalary(p), 0);
  const ovrOut = give.reduce((s, p) => s + overall(p), 0) + givePicks.reduce((s, pk) => s + pickValueOf(st, pk), 0);
  const ovrIn = want.reduce((s, p) => s + overall(p), 0) + wantPicks.reduce((s, pk) => s + pickValueOf(st, pk), 0);

  // Roster size after
  const youAfter = rosterCount(you) - give.length + want.length;
  const cpuAfter = rosterCount(cpu) - want.length + give.length;
  if (youAfter > SEASON_MAX_ROSTER || youAfter < SEASON_MIN_ROSTER) {
    return { ok: false, reason: en ? `After the trade your roster must be ${SEASON_MIN_ROSTER}–${SEASON_MAX_ROSTER}` : `交易后我方人数须在 ${SEASON_MIN_ROSTER}–${SEASON_MAX_ROSTER}` };
  }
  if (cpuAfter > SEASON_MAX_ROSTER || cpuAfter < SEASON_MIN_ROSTER) {
    return { ok: false, reason: en ? "Their roster size would be illegal — CPU refuses" : "对方人数不合规，CPU 拒绝" };
  }

  // Your apron after trade
  const limits = salaryLimits(st);
  if (userCapBlocksTrade(teamPayroll(you), salIn, salOut, limits)) {
    return { ok: false, reason: en ? `This trade would put you over the hard cap ${limits.apron}` : `交易后将超过硬帽 ${limits.apron}` };
  }

  // CPU acceptance. R89: the value rejection is deterministic now — a value-losing
  // trade no longer has a 25% luck pass. acceptedProposal still bypasses these two
  // checks, but only CPU-dangled offers (which buildProposal pre-filters to compliant
  // packages, so the bypass is a no-op for them in practice) and ledger tests ever pass
  // it; the market UI never does, so no gameplay trade can skip the checks.
  // G-P1-2: one-directional band — the user may not take back much more salary
  // than they send (25% + ¤40, NBA-style). With || this never refused anything.
  // Taking back LESS is a salary dump, a legitimate move the value check prices
  // separately, and a picks-only offer sends no salary at all (its cap is the
  // apron check above and valueOk below) — so neither is gated here. A symmetric
  // && would kill both, and both are designed features (consolidation offers,
  // picks-only offers).
  const salaryOk = !giveIds.length || salIn <= salOut * 1.25 + 40;
  // CPU perspective (this is the CPU deciding on the user's proposal): the CPU
  // receives ovrOut/salOut and sends ovrIn/salIn, so it rejects when what it gets
  // is under 90% of what it gives — unless it sheds 80+ salary in the deal.
  const valueOk = ovrOut + 4 >= ovrIn * 0.9 || salIn >= salOut + 80;
  const cpuNeedsSpace = teamPayroll(cpu) > limits.cap && salOut < salIn;
  if (!acceptedProposal && !salaryOk && !cpuNeedsSpace) {
    return { ok: false, reason: en ? "Salary gap too wide — they refuse (salaries must roughly match)" : "薪资差太大，对方拒绝（需大致匹配）" };
  }
  if (!acceptedProposal && !valueOk) {
    return { ok: false, reason: en ? "They think they're losing the deal — trade refused" : "对方认为吃亏，拒绝交易" };
  }
  // CPU apron
  if (cpuCapBlocksTrade(teamPayroll(cpu), salOut, salIn, limits)) {
    return { ok: false, reason: en ? "They can't fit it under their hard cap — refused" : "对方硬帽放不下，拒绝" };
  }

  // Execute
  you.players = you.players.filter((p) => !giveIds.includes(p.id)).concat(want.map((p) => clonePlayer(p)));
  clearTradeListing(st, giveIds);
  cpu.players = cpu.players.filter((p) => !wantIds.includes(p.id)).concat(give.map((p) => clonePlayer(p)));
  for (const p of you.players) ensurePlayerSalary(p);
  for (const p of cpu.players) ensurePlayerSalary(p);

  // Picks change hands in the ownership ledger, which is also what the draft reads, so a traded
  // pick really is gone from its old owner on draft night. Older invented sweeteners are not tied
  // to a club and have no draft slot; those move as tokens.
  if (givePicks.length || wantPicks.length) {
    const handOver = (picks, toTeamId, from, to) => {
      for (const pk of picks) {
        const slot = parsePickId(pk.id);
        if (slot) {
          setPickOwner(st, slot, toTeamId);
        } else {
          from.draftAssets = (from.draftAssets || []).filter((x) => x.id !== pk.id);
          to.draftAssets = [...(to.draftAssets || []), pk];
        }
      }
    };
    handOver(givePicks, cpuTeamId, st, cpu);
    handOver(wantPicks, st.userTeamId, cpu, st);
  }

  st.tradeLog.push({
    type: "trade",
    year: st.year,
    day: st.dayIndex,
    with: cpuTeamId,
    withName: cpu.name,
    give: give.map((p) => ({ id: p.id, name: p.name, salary: playerSalary(p) })),
    get: want.map((p) => ({ id: p.id, name: p.name, salary: playerSalary(p) })),
    givePicks: givePicks.map((pk) => estimateDraftPickValue(pk, { currentYear: st.year, lang }).label),
    getPicks: wantPicks.map((pk) => estimateDraftPickValue(pk, { currentYear: st.year, lang }).label),
  });

  const pickBit =
    givePicks.length || wantPicks.length
      ? `${givePicks.length ? (en ? `, sent ${givePicks.length} picks` : `，送出 ${givePicks.length} 个选秀权`) : ""}${
          wantPicks.length ? (en ? `, got ${wantPicks.length} picks` : `，得到 ${wantPicks.length} 个选秀权`) : ""
        }`
      : "";
  return {
    ok: true,
    message: en ? `Done: sent ${give.map((p) => p.name).join(", ") || "(no players)"}, got ${
      want.map((p) => p.name).join(", ") || "(no players)"
    }${pickBit}` : `成交：送出 ${give.map((p) => p.name).join("、") || "（无球员）"}，得到 ${
      want.map((p) => p.name).join("、") || "（无球员）"
    }${pickBit}`,
    payroll: payrollSummary(you, salaryLimits(st)),
  };
}

/**
 * Three-team trade, one cycle: user gives -> team2, team2 gives -> team3,
 * team3 gives -> user. Each leg may carry several players, so roster caps
 * are checked per team (the 1-1-1 case keeps counts unchanged, but the
 * check still guards multi-player legs). CPU acceptance mirrors the
 * two-team rule per receiving team.
 */
export function executeThreeTeamTrade(
  st,
  { giveIds = [], team2Id, team2PlayerIds = [], team3Id, team3PlayerIds = [], acceptedProposal = false, lang = "zh", career, root } = {},
) {
  ensureSeasonMarket(st);
  const en = lang === "en";
  const refused = tradeCapabilityCheck(career, root, lang);
  if (refused) return refused;
  if (st.phase !== "regular") return { ok: false, reason: en ? "Trades are only available during the regular season" : "仅常规赛期间可交易" };
  const window = tradeWindowCheck(st, lang);
  if (!window.ok) return window;
  const you = st.teams[st.userTeamId];
  const t2 = st.teams[team2Id];
  const t3 = st.teams[team3Id];
  if (!you || !t2 || !t3 || team2Id === st.userTeamId || team3Id === st.userTeamId || team2Id === team3Id) {
    return { ok: false, reason: en ? "Invalid three-team setup" : "三方球队无效" };
  }
  if (!giveIds.length || !team2PlayerIds.length || !team3PlayerIds.length) {
    return { ok: false, reason: en ? "All three teams must offer players" : "三方都需出人" };
  }
  if (hasDuplicates(giveIds) || hasDuplicates(team2PlayerIds) || hasDuplicates(team3PlayerIds)) {
    return { ok: false, reason: en ? "Duplicate players in the offer" : "报价里有重复的球员" };
  }
  const give = giveIds.map((id) => you.players.find((p) => p.id === id)).filter(Boolean);
  const p2 = team2PlayerIds.map((id) => t2.players.find((p) => p.id === id)).filter(Boolean);
  const p3 = team3PlayerIds.map((id) => t3.players.find((p) => p.id === id)).filter(Boolean);
  if (give.length !== giveIds.length) return { ok: false, reason: en ? "Invalid player on your side" : "我方球员无效" };
  if (p2.length !== team2PlayerIds.length) return { ok: false, reason: en ? "Invalid second-team player" : "第二方球员无效" };
  if (p3.length !== team3PlayerIds.length) return { ok: false, reason: en ? "Invalid third-team player" : "第三方球员无效" };

  const youAfter = rosterCount(you) - give.length + p3.length;
  const t2After = rosterCount(t2) - p2.length + give.length;
  const t3After = rosterCount(t3) - p3.length + p2.length;
  if (youAfter > SEASON_MAX_ROSTER || youAfter < SEASON_MIN_ROSTER) {
    return { ok: false, reason: en ? `After the trade your roster must be ${SEASON_MIN_ROSTER}–${SEASON_MAX_ROSTER}` : `交易后我方人数须在 ${SEASON_MIN_ROSTER}–${SEASON_MAX_ROSTER}` };
  }
  if (t2After > SEASON_MAX_ROSTER || t2After < SEASON_MIN_ROSTER || t3After > SEASON_MAX_ROSTER || t3After < SEASON_MIN_ROSTER) {
    return { ok: false, reason: en ? "Their roster size would be illegal — CPU refuses" : "对方人数不合规，CPU 拒绝" };
  }

  const youSends = give.reduce((s, p) => s + playerSalary(p), 0);
  const youTakes = p3.reduce((s, p) => s + playerSalary(p), 0);
  const limits = salaryLimits(st);
  if (userCapBlocksTrade(teamPayroll(you), youTakes, youSends, limits)) {
    return { ok: false, reason: en ? `This trade would put you over the hard cap ${limits.apron}` : `交易后将超过硬帽 ${limits.apron}` };
  }

  // CPU acceptance, per team: receives inPlayers, sends outPlayers.
  const cpuAccepts = (team, outPlayers, inPlayers) => {
    const salOut = outPlayers.reduce((s, p) => s + playerSalary(p), 0);
    const salIn = inPlayers.reduce((s, p) => s + playerSalary(p), 0);
    const ovrOut = outPlayers.reduce((s, p) => s + overall(p), 0);
    const ovrIn = inPlayers.reduce((s, p) => s + overall(p), 0);
    // G-P1-2: one-directional band (see executeTrade above) — a leg may not take
    // back much more salary than it sends; taking back less is a dump. Every leg
    // always carries players, so no picks-only carve-out is needed here.
    const salaryOk = salIn <= salOut * 1.25 + 40;
    const valueOk = ovrIn + 4 >= ovrOut * 0.9 || salOut >= salIn + 80;
    const needsSpace = teamPayroll(team) > limits.cap && salOut < salIn;
    if (!acceptedProposal && !salaryOk && !needsSpace) return { ok: false, reason: en ? "Salary gap too wide — they refuse (salaries must roughly match)" : "薪资差太大，对方拒绝（需大致匹配）" };
    if (!acceptedProposal && !valueOk) return { ok: false, reason: en ? "They think they're losing the deal — trade refused" : "对方认为吃亏，拒绝交易" };
    if (cpuCapBlocksTrade(teamPayroll(team), salIn, salOut, limits)) return { ok: false, reason: en ? "They can't fit it under their hard cap — refused" : "对方硬帽放不下，拒绝" };
    return { ok: true };
  };
  const a2 = cpuAccepts(t2, p2, give);
  if (!a2.ok) return a2;
  const a3 = cpuAccepts(t3, p3, p2);
  if (!a3.ok) return a3;

  you.players = you.players.filter((p) => !giveIds.includes(p.id)).concat(p3.map((p) => clonePlayer(p)));
  clearTradeListing(st, giveIds);
  t2.players = t2.players.filter((p) => !team2PlayerIds.includes(p.id)).concat(give.map((p) => clonePlayer(p)));
  t3.players = t3.players.filter((p) => !team3PlayerIds.includes(p.id)).concat(p2.map((p) => clonePlayer(p)));
  for (const p of you.players) ensurePlayerSalary(p);
  for (const p of t2.players) ensurePlayerSalary(p);
  for (const p of t3.players) ensurePlayerSalary(p);

  st.tradeLog.push({
    type: "trade_3team",
    year: st.year,
    day: st.dayIndex,
    with: team2Id,
    withName: t2.name,
    with3: team3Id,
    with3Name: t3.name,
    give: give.map((p) => ({ id: p.id, name: p.name, salary: playerSalary(p) })),
    get: p3.map((p) => ({ id: p.id, name: p.name, salary: playerSalary(p) })),
  });

  return {
    ok: true,
    message: en ? `Three-team done: sent ${give.map((p) => p.name).join(", ")}, got ${p3.map((p) => p.name).join(", ")} via ${t2.name}` : `三方成交：送出 ${give.map((p) => p.name).join("、")}，经 ${t2.name} 得到 ${p3.map((p) => p.name).join("、")}`,
    payroll: payrollSummary(you, salaryLimits(st)),
  };
}

/** Upcoming user games for schedule strip. */
export function upcomingUserGames(st, limit = 12) {
  const out = [];
  if (!st?.schedule) return out;
  for (let d = st.dayIndex || 0; d < st.schedule.length && out.length < limit; d++) {
    for (const g of st.schedule[d]) {
      if (g.played) continue;
      if (g.homeId !== st.userTeamId && g.awayId !== st.userTeamId) continue;
      out.push({
        day: d,
        homeId: g.homeId,
        awayId: g.awayId,
        home: st.teams[g.homeId]?.name || g.homeId,
        away: st.teams[g.awayId]?.name || g.awayId,
        homeGame: g.homeId === st.userTeamId,
      });
    }
  }
  return out;
}

export function formatSalary(n) {
  return `¤${Math.round(n)}`;
}

export function salaryLine(p, lang = "zh") {
  const s = playerSalary(p);
  return `${formatSalary(s)} · ${marketMeta(p, lang)}`;
}
