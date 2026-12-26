/**
 * Academy D1: training equipment. Owned items live at `account.academy.equipment` (a list of item ids from
 * trainingRules.EQUIPMENT). They change HOW FAST the existing Training Camp runs (more slots, shorter sessions) and nothing
 * else: no XP, no price, no growth budget, no match effect. A session freezes its own end time when it starts
 * (trainingCamp.startTraining), so buying never touches a session already running.
 *
 * One reader, `equipmentEffect`, applies both caps. Everything that needs a slot count or a duration goes through it.
 * `now`/`save` are injectable like the rest of the account modules.
 */
import { saveAccount } from "./account.js";
import { DURATIONS, EQUIPMENT, INITIAL_SLOTS, MAX_EXTRA_SLOTS, MAX_TIME_CUT } from "./trainingRules.js";

function refuse(zh, en) {
  const error = new Error(zh);
  error.en = en;
  return error;
}

// Corrupt-input guards (B429): catalog ids are real strings looked up own-key only (constructor/__proto__/
// toString and ["bay1"]-style coercion name no item and no duration), gold is a real finite number (a
// coerced/Infinity balance buys nothing), and a purchase that fails to install or save charges nothing.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const catalogItem = (table, id) => (typeof id === "string" && Object.hasOwn(table, id) ? table[id] : null);
const SCAN_CAP = 10000;

/** Owned item ids: known ids only, each once, in shop order. Tolerates a missing or damaged record (old saves). */
export function ownedEquipment(account) {
  try {
    if (!isRecord(account) || !isRecord(account.academy)) return [];
    const raw = account.academy.equipment;
    if (!Array.isArray(raw)) return [];
    const have = new Set();
    const n = Math.min(raw.length, SCAN_CAP);
    for (let i = 0; i < n; i += 1) {
      try {
        if (typeof raw[i] === "string") have.add(raw[i]);
      } catch { /* one damaged entry never loses the rest */ }
    }
    return Object.keys(EQUIPMENT).filter((id) => have.has(id));
  } catch {
    return [];
  }
}

/** The only place the caps are applied: `{ extraSlots, timeCut }`, never past MAX_EXTRA_SLOTS / MAX_TIME_CUT. */
export function equipmentEffect(account) {
  let extraSlots = 0;
  let timeCut = 0;
  for (const id of ownedEquipment(account)) {
    const item = EQUIPMENT[id];
    if (item.kind === "slot") extraSlots += 1;
    else if (item.kind === "time") timeCut += item.cut;
  }
  return { extraSlots: Math.min(MAX_EXTRA_SLOTS, extraSlots), timeCut: Math.min(MAX_TIME_CUT, timeCut) };
}

export const slotsFor = (account) => INITIAL_SLOTS + equipmentEffect(account).extraSlots;

/** How long a session of `durationId` runs for this account RIGHT NOW (whole milliseconds). Price and XP are not touched. */
export function sessionMs(account, durationId) {
  const duration = catalogItem(DURATIONS, durationId);
  if (!duration || typeof duration.ms !== "number" || !Number.isFinite(duration.ms) || duration.ms <= 0) {
    throw refuse("没有这个时长", "No such duration");
  }
  return Math.round(duration.ms * (1 - equipmentEffect(account).timeCut));
}

/** Why `id` can't be bought, or null. */
export function buyBlocker(account, id) {
  const item = catalogItem(EQUIPMENT, id);
  if (!item) return refuse("没有这件器材", "No such equipment");
  try {
    if (!isRecord(account) || (account.academy !== undefined && !isRecord(account.academy))) {
      return refuse("账号数据损坏", "Account data is damaged");
    }
    const owned = ownedEquipment(account);
    if (owned.includes(id)) return refuse("已经拥有这件器材", "You already own this");
    if (item.needs && !owned.includes(item.needs)) {
      return refuse(`需要先拥有「${EQUIPMENT[item.needs].label}」`, `Needs "${EQUIPMENT[item.needs].labelEn}" first`);
    }
    const gold = account.gold;
    if (typeof gold !== "number" || !Number.isFinite(gold) || gold < item.price) {
      return refuse(`金币不足（需要 ¤${item.price}）`, `Not enough gold (need ¤${item.price})`);
    }
    return null;
  } catch {
    return refuse("账号数据损坏", "Account data is damaged");
  }
}

/** Spend gold and own the item, in the same save. Throws (bilingual) on refusal; a second call for the same item is refused, never charged. */
export function buyEquipment(account, id, opts) {
  if (opts !== undefined && !isRecord(opts)) throw refuse("账号数据损坏", "Account data is damaged");
  const save = opts?.save === undefined ? saveAccount : opts.save;
  if (typeof save !== "function") throw refuse("账号数据损坏", "Account data is damaged");
  const blocker = buyBlocker(account, id);
  if (blocker) throw blocker;
  const goldBefore = account.gold;
  const academyBefore = account.academy;
  const hadAcademy = Object.hasOwn(account, "academy");
  try {
    account.gold -= EQUIPMENT[id].price;
    account.academy = { ...(account.academy || {}), equipment: [...ownedEquipment(account), id] };
    save(account);
  } catch (error) {
    // No half-purchase: a failed install/save restores the in-memory account before the error surfaces.
    try { account.gold = goldBefore; } catch { /* a frozen account was never charged */ }
    try { if (hadAcademy) account.academy = academyBefore; else delete account.academy; } catch { /* ditto */ }
    throw error;
  }
  return { id, price: EQUIPMENT[id].price };
}
