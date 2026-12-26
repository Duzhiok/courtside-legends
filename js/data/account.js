/**
 * Local multi-account binder: persistent season cards + coach + tactic.
 * Cards survive refresh/offline; ranked uses this roster as the core squad.
 */
import { applyPlayerPrefs, mergePlayerPrefs } from "./playerPrefs.js";
import { COACHES, isStarterCoach } from "./coaches.js";
import { clonePlayer, overall, PLAYERS } from "./players.js";
import { MERGE_ATTR_KEYS, SKILL_PACKS } from "./skills.js";
import { applyHiddenRoll, legacyRollSeed } from "./cardRoll.js";
import { MAX_STARS } from "./gacha.js";
import { applyGrowth } from "./growthPaths.js";
import { applyTrainingBonus } from "./trainingRules.js";
import { followRatings } from "./prospectCard.js";
import { ACCOUNT_STORE_VERSION, ACCOUNTS_KEY, ACTIVE_ACCOUNT_KEY as ACTIVE_KEY, CORRUPT_ACCOUNTS_KEY } from "./accountKeys.js";
import { rand } from "../core/rng.js";

/** Version of the account store envelope (defined in accountKeys.js; re-exported for existing importers). */
export { ACCOUNT_STORE_VERSION };
const STORE_KEY = ACCOUNTS_KEY;

// rarityLabel(ovr) used to live here (pure-OVR tag text). It is now data/playerLegacy.js's
// legacyOvrBadge(), the fallback tier inside playerLegacyBadge() -- moved so the OVR-only bands
// and the real-basketball-identity tiers (Legendary/Superstar/All-Star/...) share one function
// and one priority order instead of two call sites picking different labels for the same card.

export function todayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const DATED_KEY_RE = /(\d{4})-(\d{2})-(\d{2})/;
/**
 * Drop the entries of a once-per-day ledger (keys that carry a todayKey date, e.g. "task:win:2026-11-02" or
 * "2026-11-02") older than `keepDays`. Those keys only dedupe their own day, so an old one can never match again,
 * but they were kept forever and every account grew by a few keys a day. Keys without a date are kept. Mutates `obj`.
 */
export function pruneDatedKeys(obj, today = todayKey(), keepDays = 30) {
  if (!obj || typeof obj !== "object") return 0;
  const t = DATED_KEY_RE.exec(today);
  if (!t) return 0;
  const cutoff = Date.UTC(+t[1], +t[2] - 1, +t[3]) - keepDays * 86400000;
  let n = 0;
  for (const key of Object.keys(obj)) {
    const m = DATED_KEY_RE.exec(key);
    if (m && Date.UTC(+m[1], +m[2] - 1, +m[3]) < cutoff) {
      delete obj[key];
      n += 1;
    }
  }
  return n;
}

function uid() {
  return `acc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * D-P1-2: a corrupt store is quarantined, never mistaken for an empty one. The raw bytes are
 * preserved under CORRUPT_ACCOUNTS_KEY so no later write can overwrite the only copy of every
 * account's cards/gold/progress. Best effort only: if even the backup write fails (quota),
 * the corrupt flag below still stops the overwrite.
 */
function quarantineCorruptStore(raw) {
  try {
    localStorage.setItem(CORRUPT_ACCOUNTS_KEY, raw);
  } catch (err) {
    console.error("[account] could not back up the corrupt account store", err);
  }
}

function loadStore() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORE_KEY);
  } catch {
    return { accounts: [] }; // storage unreadable: behave as empty, quarantine nothing (nothing was read)
  }
  if (!raw) return { accounts: [] };
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.accounts)) {
      quarantineCorruptStore(raw);
      return { accounts: [], corrupt: true };
    }
    // Written by a newer build: read it, but never write back (we could drop fields we do not know about).
    if (Number.isInteger(parsed.version) && parsed.version > ACCOUNT_STORE_VERSION) return { ...parsed, newer: true };
    return parsed;
  } catch {
    quarantineCorruptStore(raw);
    return { accounts: [], corrupt: true };
  }
}

/** D-P1-2: is the on-disk account store unreadable right now? (A missing store is not corrupt.) */
export function isAccountStoreCorrupt() {
  return loadStore().corrupt === true;
}

/** The quarantined raw bytes of the corrupt store, for export/repair — null when there is no backup. */
export function getCorruptAccountsBackup() {
  try {
    return localStorage.getItem(CORRUPT_ACCOUNTS_KEY);
  } catch {
    return null;
  }
}

/**
 * Discard a corrupt store so the player can start fresh. Refuses when the store is healthy
 * (this must never become a way to delete good accounts), and deliberately keeps the
 * quarantined backup: it only removes the damaged live key, never the only surviving copy.
 */
export function discardCorruptAccountStore() {
  if (!isAccountStoreCorrupt()) return false;
  try {
    localStorage.removeItem(STORE_KEY);
  } catch (err) {
    console.error("[account] discardCorruptAccountStore failed", err);
    return false;
  }
  setActiveAccountId(null);
  return true;
}

/**
 * Unlike season.js's saveSeason() (which already has a quota-retry fallback), this write had NO
 * error handling at all: a raw localStorage.setItem() that throws an uncaught DOMException the
 * instant the account store (every account's cards/souls/skills/daily-task state, all in one
 * blob) outgrows quota. That's the prime suspect for user report #15 ("跟存储有关系吗" -- a
 * mysterious error, possibly storage-related): saveAccount() runs on nearly every meaningful
 * click (draw a card, claim a daily task, level up, recycle a card), so an unguarded throw here
 * would abort whatever click handler was mid-flight, with no visible explanation to the player.
 * Caught here instead so a quota failure degrades to "this one save silently didn't persist"
 * (logged for diagnosis) rather than a crash -- matching saveAccount()'s existing contract of
 * always returning the account object and never throwing.
 */
function saveStore(store) {
  try {
    // loadStore's corrupt/newer flags are in-memory signals, never envelope fields (B252: a
    // delete over a newer store once persisted "newer":true alongside a downgraded version).
    const { corrupt: _corrupt, newer: _newer, ...envelope } = store;
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...envelope, version: ACCOUNT_STORE_VERSION }));
    return true;
  } catch (err) {
    console.error(
      "[account] saveStore failed (likely localStorage quota) -- this action's progress was NOT persisted",
      err,
    );
    return false;
  }
}

export function listAccounts() {
  return loadStore().accounts.map((a) => ({
    id: a.id,
    name: a.name,
    createdAt: a.createdAt,
    cardCount: a.playerIds?.length || 0,
    ready: !!(a.playerIds?.length >= 5 && a.coachId && a.tacticId),
    lastDailyDraw: a.lastDailyDraw || null,
  }));
}

/** Guarded like saveStore(): a browser with storage fully disabled (some strict private-mode
 * configurations block the whole localStorage object, not just large writes) must not crash app
 * boot just because nobody has an active account chosen yet. */
export function getActiveAccountId() {
  try {
    return localStorage.getItem(ACTIVE_KEY) || null;
  } catch {
    return null;
  }
}

export function setActiveAccountId(id) {
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id);
    else localStorage.removeItem(ACTIVE_KEY);
  } catch (err) {
    console.error("[account] setActiveAccountId failed", err);
  }
}

export function getAccount(id = getActiveAccountId()) {
  if (!id) return null;
  return loadStore().accounts.find((a) => a.id === id) || null;
}

export function saveAccount(account) {
  trySaveAccount(account);
  return account;
}

/** Like saveAccount, but returns whether the store accepted the write. */
export function trySaveAccount(account) {
  const store = loadStore();
  if (store.corrupt) {
    // D-P1-2: never overwrite a corrupt store with an (empty) one — that would permanently
    // erase every account. The raw bytes are quarantined under CORRUPT_ACCOUNTS_KEY; the
    // account screen tells the player and offers export + a fresh start.
    console.error(
      "[account] refusing to save: the account store is corrupt; the raw bytes are preserved under "
        + CORRUPT_ACCOUNTS_KEY
        + " — export the backup before discarding the damaged store",
    );
    return false;
  }
  if (store.newer) {
    console.error("[account] refusing to save: the account store was written by a newer game version");
    return false;
  }
  const i = store.accounts.findIndex((a) => a.id === account.id);
  if (i >= 0) store.accounts[i] = account;
  else store.accounts.push(account);
  return saveStore(store);
}

export function createAccount(name) {
  const trimmed = String(name || "").trim().slice(0, 24) || "无名教练";
  const account = {
    id: uid(),
    name: trimmed,
    createdAt: Date.now(),
    playerIds: [],
    coachIds: [], // owned coach cards (名帅靠抽卡)
    /** Per-card merge mods: { [playerId]: { merges, skills[] } } */
    cardMods: {},
    coachId: null,
    tacticId: "balanced",
    lastDailyDraw: null,
    drawHistory: [],
    gold: 0,
    rankedWins: 0,
    rankedLosses: 0,
    onboardingDone: false,
  };
  // B252: only sign in to an account that actually persisted — over a corrupt/newer store the
  // write is refused, and pointing ACTIVE at a phantom id left the UI signed in to nobody.
  if (trySaveAccount(account)) setActiveAccountId(account.id);
  return account;
}

export function deleteAccount(id) {
  const store = loadStore();
  if (store.corrupt) {
    // D-P1-2: same as saveAccount — deleting from a corrupt store would write an empty
    // store over the only copy of every account. Refuse; the account screen offers repair.
    console.error("[account] refusing to delete from a corrupt account store; the raw bytes are preserved under " + CORRUPT_ACCOUNTS_KEY);
    return;
  }
  if (store.newer) {
    // B252: same refuse-newer rule as trySaveAccount — deleting here rewrote the envelope at
    // this build's version, silently downgrading a newer build's store (and persisting the
    // in-memory newer flag). The account stays; a newer build can delete it.
    console.error("[account] refusing to delete: the account store was written by a newer game version");
    return;
  }
  store.accounts = store.accounts.filter((a) => a.id !== id);
  saveStore(store);
  if (getActiveAccountId() === id) setActiveAccountId(store.accounts[0]?.id || null);
}

/**
 * Apply account upgrades onto a cloned card:
 * each star → all rating attrs +1 (cap 100, max ★5), 本命 growth on its path,
 * learned skills, and the copy's 成色 roll on top of the historical intangibles.
 * `fallbackSeed` covers copies owned before 成色 existed.
 */
export function applyCardMods(player, mod, fallbackSeed = null, { includeBreakthrough = true } = {}) {
  if (!player) return null;
  const p = clonePlayer(player);
  // S3 Q7 lazy migration: a card that broke through under S2 may still
  // carry its breakthrough skill in mod.skills (S2 stored the grant in
  // both places). The breakthrough slot is the skill's only home now:
  // drop it from the regular slot list so it is effective exactly once
  // and so competitive resolves (includeBreakthrough: false) truly strip
  // it. Idempotent — a second resolve finds nothing to move — and it
  // never deletes the skill: the breakthrough branch below re-adds it
  // whenever includeBreakthrough is on.
  if (mod?.breakthroughSkill && Array.isArray(mod.skills) && mod.skills.includes(mod.breakthroughSkill)) {
    mod.skills = mod.skills.filter((id) => id !== mod.breakthroughSkill);
  }
  const asDrawn = { ...p };   // the card as its derived fields were made: stars, growth and camps move ratings, followRatings moves what the engine reads
  const merges = Math.min(MAX_STARS, Math.max(0, mod?.merges || 0));
  p.mergeLevel = merges;
  if (merges > 0) {
    for (const key of MERGE_ATTR_KEYS) {
      if (p[key] == null) continue;
      p[key] = Math.min(100, Math.round(Number(p[key]) || 0) + merges);
    }
  }
  applyGrowth(p, mod?.growth);
  applyTrainingBonus(p, mod?.training);
  followRatings(p, asDrawn);
  const extra = (mod?.skills || []).filter((id) => SKILL_PACKS[id]);
  if (extra.length) {
    const have = new Set(p.skills || []);
    p.skills = [...(p.skills || [])];
    for (const id of extra) {
      if (!have.has(id)) {
        p.skills.push(id);
        have.add(id);
      }
    }
  }
  // S2 soul breakthrough: the independent soul-signature slot
  // (mod.breakthroughSkill) merges into the card's effective skills so the
  // engine sees it, but it is NOT a regular slot — skillSlotsFull never
  // counts it (skills.js nonDuoSkillCount). It adds no attribute and no
  // OVR. Competitive resolvers pass includeBreakthrough: false, so the
  // breakthrough benefit never enters duels / hosted league / online
  // play; My Team (ranked, season) keeps it, like every other card
  // growth, which has no stripping rule either.
  if (includeBreakthrough && mod?.breakthroughSkill && SKILL_PACKS[mod.breakthroughSkill]) {
    const have = new Set(p.skills || []);
    if (!have.has(mod.breakthroughSkill)) {
      p.skills = [...(p.skills || []), mod.breakthroughSkill];
    }
    p.breakthroughSkill = mod.breakthroughSkill;
  }
  return applyHiddenRoll(p, mod?.roll || fallbackSeed);
}

/**
 * id → card index for a card pool, cached per pool array. Building this Map over the
 * full 23,448-card roster cost ~5ms — nearly the whole cost of resolving a single owned
 * card — and resolvePlayers/codex/pull paths rebuilt it on every call. The pool is
 * treated as an immutable snapshot (PLAYERS is swapped wholesale on load; callers pass
 * stable arrays): the cache is keyed by array identity and revalidated against length
 * plus first/middle/last element identity, so appends, truncations and end replacements
 * rebuild. Duplicate ids keep the last card, exactly like `new Map(pool.map(...))`.
 */
const _poolById = new WeakMap();
export function poolById(pool) {
  const list = pool || [];
  const hit = _poolById.get(list);
  if (
    hit &&
    hit.length === list.length &&
    hit.first === list[0] &&
    hit.mid === list[list.length >> 1] &&
    hit.last === list[list.length - 1]
  ) {
    return hit.map;
  }
  const map = new Map(list.map((p) => [p.id, p]));
  _poolById.set(list, {
    length: list.length,
    first: list[0],
    mid: list[list.length >> 1],
    last: list[list.length - 1],
    map,
  });
  return map;
}

/**
 * Resolve owned ids → upgraded cards. Without an account (onboarding offers)
 * no 成色 is applied: hidden values stay unrevealed until the card is owned.
 */
export function resolvePlayers(ids, account = null, pool = PLAYERS, { includeBreakthrough = true } = {}) {
  const map = poolById(pool);
  const mods = account?.cardMods || {};
  return (ids || [])
    .map((id) => map.get(id))
    .filter(Boolean)
    .map((p) =>
      applyCardMods(p, mods[p.id], account ? legacyRollSeed(account.id, p.id) : null, { includeBreakthrough })
    );
}

/** Same real person (bref) may only appear once on a roster — keep the best copy. */
export function uniqueByPerson(players, ovrOf = overall) {
  const best = new Map();
  for (const p of players) {
    const key = p.bref || p.id;
    const prev = best.get(key);
    if (!prev || ovrOf(p) > ovrOf(prev)) best.set(key, p);
  }
  return [...best.values()];
}

/** Best-first by overall. Decorate-sort (B382, same pattern as B282 in
 *  hostedPlay.js): overall() in the comparator ran twice per comparison, and
 *  the owned collection these callers sort can hold thousands of cards.
 *  Score each card once; JS sort is stable and the comparator sees identical
 *  values, so order (ties included) is unchanged. overall() is pure (no
 *  memoization/side effects), so fewer calls change nothing else. Measured
 *  on a synthetic 2000-card owned collection: 2.06ms -> 0.54ms per sort,
 *  output identical including ties. */
export function sortByOverallDesc(cards) {
  return cards
    .map((card) => ({ card, ovr: overall(card) }))
    .sort((a, b) => b.ovr - a.ovr)
    .map((entry) => entry.card);
}

export function resolveCoach(coachId) {
  const c = COACHES.find((x) => x.id === coachId);
  return c ? structuredClone(c) : null;
}

/** Account → live team blob for ranked / setup. */
/**
 * Best 12 owned cards, one per real person. (Used to be `playerIds.slice(0, 12)`,
 * which meant every card drawn after onboarding could never play.)
 */
export function accountToTeam(account, teamName, { standard = false } = {}) {
  if (!account) return null;
  // standard = fair competition (owner, 2026-12-15): the roster is chosen from the account's cards, but every card plays at its
  // BASE rating, with no training, growth, stars, roll or learned skills. Resolving against no account is what does that.
  const players = sortByOverallDesc(uniqueByPerson(resolvePlayers(account.playerIds, standard ? null : account))).slice(0, 12);
  if (!players.length) return null;
  for (const p of players) applyPlayerPrefs(p, account.playerPrefs?.[p.id]);
  const coach = resolveCoach(account.coachId) || structuredClone(COACHES[0]);
  // S-P1-1: the custom team name (and the account-name fallback) is user-typed and flows
  // into season renders; strip markup characters here so no save made through the UI can
  // carry a name the save validator refuses (both sources are already length-capped).
  const name = String(teamName || `${account.name} 班底`).replace(/[<>]/g, "");
  return {
    name,
    players,
    coach,
    tacticId: account.tacticId || "balanced",
    gold: account.gold || 0,
    isCpu: false,
    bracketId: "you",
    accountId: account.id,
  };
}

/** Ranked (排位赛) is standardised competition: the account's best cards at base ratings. The one place the Ranked button asks for a team. */
export const rankedTeam = (account, teamName) => accountToTeam(account, teamName, { standard: true });

/** B2: remember the player's hand-set per-player tactics on the account (next game starts from them). */
export function rememberPlayerPrefs(accountId, players) {
  const acc = getAccount(accountId);
  if (!acc) return false;
  acc.playerPrefs = mergePlayerPrefs(acc.playerPrefs, players);
  saveAccount(acc);
  return true;
}

export function weightedPick(list, weightFn) {
  let total = 0;
  const weights = list.map((x) => {
    const w = Math.max(0.01, weightFn(x));
    total += w;
    return w;
  });
  let r = rand() * total;
  for (let i = 0; i < list.length; i++) {
    r -= weights[i];
    if (r <= 0) return list[i];
  }
  return list[list.length - 1];
}

/** Opening offers: obscure / rookie HCs only — no Phil / Pop / Kerr. */
export function rollCoachOffers(count = 5) {
  const pool = COACHES.filter(isStarterCoach);
  const shuffled = [...(pool.length ? pool : COACHES.filter((c) => (c.fame ?? 50) < 40))].sort(
    () => rand() - 0.5
  );
  return shuffled.slice(0, count).map((c) => structuredClone(c));
}

export function ownedCoaches(account) {
  const ids = new Set(account?.coachIds || []);
  if (account?.coachId) ids.add(account.coachId);
  return COACHES.filter((c) => ids.has(c.id)).map((c) => structuredClone(c));
}

function canEquipCoach(account, coachId) {
  if (!account || !coachId) return false;
  if ((account.coachIds || []).includes(coachId)) return true;
  if (account.coachId === coachId) return true;
  const c = COACHES.find((x) => x.id === coachId);
  return isStarterCoach(c);
}

/**
 * Opening roster is 5 starter draws (one per position, pure random, no pity)
 * dealt by the wizard — see drawStarterFive in accountGacha.js. The caller
 * passes the drawn ids plus the gacha state the draws carried, so the
 * account's counters continue from the opening pulls like any other draw.
 */
export function finalizeOnboarding(account, { playerIds, coachId, tacticId, gacha }) {
  if (!account) throw new Error("无账号");
  if (!playerIds || playerIds.length !== 5) throw new Error("开局需要 5 名球员");
  if (!coachId) throw new Error("需选定教练");
  const coach = COACHES.find((c) => c.id === coachId);
  if (!isStarterCoach(coach)) throw new Error("开局只能选用菜鸟/边缘主帅");
  account.playerIds = [...playerIds];
  if (gacha) account.gacha = { ...(account.gacha || {}), ...gacha };
  account.coachIds = Array.from(new Set([...(account.coachIds || []), coachId]));
  account.coachId = coachId;
  account.tacticId = tacticId || "balanced";
  account.onboardingDone = true;
  saveAccount(account);
  return account;
}

export function setAccountTactic(account, tacticId) {
  if (!account) return null;
  account.tacticId = tacticId || "balanced";
  saveAccount(account);
  return account;
}

export function setAccountCoach(account, coachId) {
  if (!account) return null;
  if (!canEquipCoach(account, coachId)) return account;
  account.coachId = coachId;
  if (!(account.coachIds || []).includes(coachId)) {
    account.coachIds = [...(account.coachIds || []), coachId];
  }
  saveAccount(account);
  return account;
}

export function recordRankedResult(account, won) {
  if (!account) return;
  if (won) account.rankedWins = (account.rankedWins || 0) + 1;
  else account.rankedLosses = (account.rankedLosses || 0) + 1;
  account.gold = (account.gold || 0) + (won ? 40 : 12);
  saveAccount(account);
}

export function coachRecordLabel(coach, lang = "zh") {
  if (!coach) return "";
  const rec = coach.record;
  const team = coach.team || "—";
  const season = coach.season || "";
  const note = rec?.note ? (lang === "en" ? rec.noteEn || rec.note : rec.note) : "";
  if (rec?.wins != null && rec?.losses != null) {
    return `${season} ${team} ${rec.wins}-${rec.losses}${note ? ` · ${note}` : ""}`;
  }
  return `${season} ${team}`;
}
