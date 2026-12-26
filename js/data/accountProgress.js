/**
 * Per-game progression for account cards: 领悟 streaks for everyone on the
 * roster, XP + levels for the one 本命 card. Called after each ranked game.
 *
 * Corrupt-input guards (B446): non-record roots/rows, throwing getters,
 * prototype keys ("constructor"/"__proto__" are not growth paths or card
 * ids), coerced strings ("99999" minutes, "false" wins) and non-finite
 * numbers fabricate no XP, levels or notes; corrupt input falls back to
 * the existing default/empty shapes. Valid inputs are unchanged.
 */
import { overall, PLAYERS } from "./players.js";
import { applyCardMods, poolById, saveAccount } from "./account.js";
import { recordGameAndCheck } from "./epiphany.js";
import { GROWTH_OVR_HEADROOM, GROWTH_PATHS, MAX_GROWTH_LEVEL, XP_PER_LEVEL } from "./growthPaths.js";

const BASE_XP = 10;
const WIN_XP = 5;

const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isPath = (v) => typeof v === "string" && Object.hasOwn(GROWTH_PATHS, v);
const isCardId = (v) => typeof v === "string" && v !== "" && v !== "__proto__" && v !== "constructor" && v !== "prototype";
const finite = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** Read one field without letting a throwing getter take the caller down. */
const field = (obj, key) => {
  try {
    return isRecord(obj) ? obj[key] : undefined;
  } catch {
    return undefined;
  }
};

export function gameXp(stats, won) {
  const min = finite(field(stats, "min"));
  return BASE_XP + Math.round((min != null && min > 0 ? min : 0) / 3) + (won === true ? WIN_XP : 0);
}

/** Ceiling: the person's best real season + headroom. */
export function growthCap(bref, pool = PLAYERS, ovrOf = overall) {
  const rate = typeof ovrOf === "function" ? ovrOf : overall;
  let peak = 0;
  if (typeof bref === "string" && Array.isArray(pool)) {
    const scan = Math.min(pool.length, 20000);
    for (let i = 0; i < scan; i += 1) {
      try {
        const p = pool[i];
        if (!isRecord(p) || p.bref !== bref) continue;
        const ovr = finite(rate(p));
        if (ovr != null && ovr > peak) peak = ovr;
      } catch {
        // one corrupt pool row never poisons the cap
      }
    }
  }
  return peak + GROWTH_OVR_HEADROOM;
}

export function setFavorite(account, playerId, path) {
  const owned = field(account, "playerIds");
  if (!isCardId(playerId) || !Array.isArray(owned) || !owned.includes(playerId)) throw new Error("未拥有该卡");
  if (!isPath(path)) throw new Error("未知成长路线");
  if (!isRecord(field(account, "cardMods"))) account.cardMods = {};
  const rawMod = field(account.cardMods, playerId);
  const mod = isRecord(rawMod) ? rawMod : { merges: 0, skills: [] };
  const rawGrowth = field(mod, "growth");
  const growth = isRecord(rawGrowth) ? rawGrowth : { levels: 0, xp: 0 };
  const levels = Number.isInteger(growth.levels) ? growth.levels : 0;
  if (levels > 0 && growth.path !== path) {
    const label = isPath(growth.path) ? GROWTH_PATHS[growth.path].label : "未知";
    throw new Error(`这张卡已按「${label}」路线成长，不能换路线`);
  }
  const xp = finite(growth.xp);
  account.cardMods[playerId] = { ...mod, growth: { ...growth, levels, xp: xp != null && xp >= 0 ? xp : 0, path } };
  account.favoriteId = playerId;
  saveAccount(account);
}

function grantFavoriteXp(account, base, stats, won, pool) {
  const rawMod = field(account.cardMods, base.id);
  if (!isRecord(rawMod)) return null;
  const mod = rawMod;
  const rawGrowth = field(mod, "growth");
  const stored = isRecord(rawGrowth) ? rawGrowth : {};
  const growth = {
    ...stored,
    levels: Number.isInteger(stored.levels) && stored.levels >= 0 && stored.levels <= MAX_GROWTH_LEVEL ? stored.levels : 0,
    xp: finite(stored.xp) != null && stored.xp >= 0 ? stored.xp : 0,
    path: stored.path,
  };
  if (!isPath(growth.path) || growth.levels >= MAX_GROWTH_LEVEL) return null;
  const xpGain = gameXp(stats, won);
  growth.xp += xpGain;
  const cap = growthCap(base.bref, pool);
  let leveled = 0;
  let capped = false;
  while (growth.xp >= XP_PER_LEVEL && growth.levels < MAX_GROWTH_LEVEL) {
    const trial = applyCardMods(base, { ...mod, growth: { ...growth, levels: growth.levels + 1 } });
    const trialOvr = trial ? finite(overall(trial)) : null;
    if (trialOvr == null || trialOvr > cap) {
      capped = true;
      growth.xp = XP_PER_LEVEL;
      break;
    }
    growth.levels += 1;
    growth.xp -= XP_PER_LEVEL;
    leveled += 1;
  }
  account.cardMods[base.id] = { ...mod, growth };
  return { xpGain, leveled, levels: growth.levels, capped };
}

/**
 * Settle one ranked game. `roster` is the home side from the sim snapshot
 * (cards carry `.stats`). Returns notes for the result screen.
 */
export function applyRankedGame(account, roster, opts = {}) {
  if (!isRecord(account)) return [];
  const o = isRecord(opts) ? opts : {};
  const won = field(o, "won") === true;
  const rngRaw = field(o, "rng");
  const rng = typeof rngRaw === "function" ? rngRaw : Math.random;
  const poolRaw = field(o, "pool");
  const pool = Array.isArray(poolRaw) ? poolRaw : PLAYERS;
  const ownedRaw = field(account, "playerIds");
  const owned = new Set();
  if (Array.isArray(ownedRaw)) {
    const scan = Math.min(ownedRaw.length, 100000);
    for (let i = 0; i < scan; i += 1) if (isCardId(ownedRaw[i])) owned.add(ownedRaw[i]);
  }
  let byId;
  try {
    byId = poolById(pool);
  } catch {
    byId = poolById(pool.slice(0, 20000).filter((p) => isRecord(p) && isCardId(p.id)));
  }
  const notes = [];
  if (!isRecord(field(account, "cardMods"))) account.cardMods = {};
  const cards = Array.isArray(roster) ? roster.slice(0, 512) : [];
  for (const card of cards) {
    try {
      if (!isRecord(card) || !isCardId(card.id) || !owned.has(card.id) || !isRecord(card.stats)) continue;
      const rawMod = field(account.cardMods, card.id);
      const { mod, learned } = recordGameAndCheck(isRecord(rawMod) ? rawMod : undefined, card, card.stats, rng);
      if (!isRecord(mod)) continue;
      account.cardMods[card.id] = mod;
      const name = typeof card.name === "string" && card.name ? card.name : card.id;
      if (isRecord(learned) && typeof learned.name === "string" && isRecord(learned.rule) && typeof learned.rule.label === "string") {
        notes.push({ kind: "epiphany", player: name, skill: learned.name, rule: learned.rule.label });
      }
      const base = byId.get(card.id);
      if (account.favoriteId === card.id && isRecord(base)) {
        const growth = grantFavoriteXp(account, base, card.stats, won, pool);
        if (growth) notes.push({ kind: "growth", player: name, ...growth });
      }
    } catch {
      // one corrupt roster card never blocks the rest of the settlement
    }
  }
  try {
    saveAccount(account);
  } catch {
    // a refused save keeps the in-memory settlement; nothing else to do here
  }
  return notes;
}

export function progressNoteText(note) {
  if (!isRecord(note)) return "";
  const player = field(note, "player");
  if (typeof player !== "string" || !player) return "";
  if (note.kind === "epiphany") {
    const rule = field(note, "rule");
    const skill = field(note, "skill");
    if (typeof rule !== "string" || typeof skill !== "string") return "";
    return `✨ ${player} ${rule}，领悟了「${skill}」！`;
  }
  const levels = finite(field(note, "levels"));
  const xpGain = finite(field(note, "xpGain"));
  if (levels == null || levels < 0 || xpGain == null || xpGain < 0) return "";
  const leveled = finite(field(note, "leveled"));
  if (leveled != null && leveled > 0) return `🌱 本命 ${player} 升到 Lv.${levels}（+${xpGain} 经验）`;
  if (note.capped === true) return `🧱 本命 ${player} 已触到成长天花板（历史巅峰 +${GROWTH_OVR_HEADROOM}）`;
  return `本命 ${player} +${xpGain} 经验（Lv.${levels}）`;
}
