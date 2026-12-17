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

/** Owned item ids: known ids only, each once, in shop order. Tolerates a missing or damaged record (old saves). */
export function ownedEquipment(account) {
  const raw = account?.academy?.equipment;
  const have = new Set(Array.isArray(raw) ? raw : []);
  return Object.keys(EQUIPMENT).filter((id) => have.has(id));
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
  return Math.round(DURATIONS[durationId].ms * (1 - equipmentEffect(account).timeCut));
}

/** Why `id` can't be bought, or null. */
export function buyBlocker(account, id) {
  const item = EQUIPMENT[id];
  if (!item) return refuse("没有这件器材", "No such equipment");
  const owned = ownedEquipment(account);
  if (owned.includes(id)) return refuse("已经拥有这件器材", "You already own this");
  if (item.needs && !owned.includes(item.needs)) {
    return refuse(`需要先拥有「${EQUIPMENT[item.needs].label}」`, `Needs "${EQUIPMENT[item.needs].labelEn}" first`);
  }
  if ((account?.gold || 0) < item.price) return refuse(`金币不足（需要 ¤${item.price}）`, `Not enough gold (need ¤${item.price})`);
  return null;
}

/** Spend gold and own the item, in the same save. Throws (bilingual) on refusal; a second call for the same item is refused, never charged. */
export function buyEquipment(account, id, { save = saveAccount } = {}) {
  const blocker = buyBlocker(account, id);
  if (blocker) throw blocker;
  account.gold -= EQUIPMENT[id].price;
  account.academy = { ...(account.academy || {}), equipment: [...ownedEquipment(account), id] };
  save(account);
  return { id, price: EQUIPMENT[id].price };
}
