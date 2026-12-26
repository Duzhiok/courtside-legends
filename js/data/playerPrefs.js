import { suggestTargetMinutes } from "./playerMinutes.js";

/**
 * B2 — 球员个人战术偏好：玩家赛前亲手设的位置 / 指令 / 角色 / 分钟，下一场开赛继续沿用。
 *
 * 只存"亲手改过的字段"：没改过的跟着推荐走（卡升级后推荐会变，不该被旧值冻住）。
 * 比赛里托管/教练对场上副本的改动（GameSim 内是 structuredClone）不会写回这里，
 * 所以"模拟器可以临时改，下一场恢复我的设定"天然成立。
 *
 * B399 corrupt-input guards: a corrupt player/prefs/stored map never fabricates a
 * preference. Non-record shapes, non-string playPos/roleExpectation, string/array
 * orders (which spread into a char/index map), minutes outside the hand-set range
 * the UI writers clamp to ([8, 48] in app.js), throwing getters and frozen players
 * all fall back to the existing null / unchanged / stored-map shapes; valid input
 * is byte-identical.
 */
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const read = (obj, key) => {
  try {
    return obj[key];
  } catch {
    return undefined;
  }
};
const validMinutes = (m) => Number.isFinite(m) && m >= 8 && m <= 48;
const copyOrders = (orders) => {
  if (!isRecord(orders)) return undefined;
  try {
    return { ...orders };
  } catch {
    return undefined;
  }
};

/** @returns {object|null} 只含手改字段；全是自动值则返回 null */
export function extractPlayerPrefs(p) {
  if (!isRecord(p)) return null;
  const out = {};
  const playPos = read(p, "playPos");
  if (read(p, "playPosManual") && typeof playPos === "string" && playPos) out.playPos = playPos;
  const orders = copyOrders(read(p, "orders"));
  if (read(p, "ordersManual") && orders) out.orders = orders;
  const role = read(p, "roleExpectation");
  if (read(p, "_roleManual") && typeof role === "string" && role) out.roleExpectation = role;
  const minutes = read(p, "targetMinutes");
  if (validMinutes(minutes)) {
    let suggested;
    try {
      suggested = suggestTargetMinutes(p);
    } catch {
      suggested = minutes; // cannot tell hand-set from auto: store nothing rather than freeze a guess
    }
    if (minutes !== suggested) out.targetMinutes = minutes;
  }
  return Object.keys(out).length ? out : null;
}

/** Re-attach saved prefs (and the "manual" flags that make recommendations leave them alone). */
export function applyPlayerPrefs(p, prefs) {
  if (!isRecord(p) || !isRecord(prefs)) return p;
  // Read and validate everything before writing, so a throwing getter or a
  // frozen/sealed player leaves no partial write behind.
  const playPos = read(prefs, "playPos");
  const orders = copyOrders(read(prefs, "orders"));
  const role = read(prefs, "roleExpectation");
  const minutes = read(prefs, "targetMinutes");
  const writes = [];
  if (typeof playPos === "string" && playPos) writes.push(["playPos", playPos], ["playPosManual", true]);
  if (orders) writes.push(["orders", orders], ["ordersManual", true]);
  if (typeof role === "string" && role) writes.push(["roleExpectation", role], ["_roleManual", true]);
  if (validMinutes(minutes)) writes.push(["targetMinutes", minutes]);
  if (!writes.length) return p;
  const prior = writes.map(([key]) => [key, Object.hasOwn(p, key), read(p, key)]);
  try {
    for (const [key, value] of writes) p[key] = value;
  } catch {
    for (const [key, had, value] of prior) {
      try {
        if (had) p[key] = value;
        else delete p[key];
      } catch {
        /* best-effort rollback of a corrupt player object */
      }
    }
  }
  return p;
}

/** Fold the current players' hand-set prefs into a stored map; a player back on auto is dropped. */
export function mergePlayerPrefs(stored, players) {
  const next = {};
  if (isRecord(stored)) {
    let entries = [];
    try {
      entries = Object.entries(stored);
    } catch {
      entries = [];
    }
    for (const [id, prefs] of entries) {
      if (id !== "__proto__") next[id] = prefs;
    }
  }
  for (const p of Array.isArray(players) ? players : []) {
    if (!isRecord(p)) continue;
    const id = read(p, "id");
    if (typeof id !== "string" || !id || id === "__proto__") continue;
    const prefs = extractPlayerPrefs(p);
    if (prefs) next[id] = prefs;
    else delete next[id];
  }
  return next;
}
