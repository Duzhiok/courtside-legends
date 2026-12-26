/**
 * Player Voice, client side (ADR-008a Q2). Until a server endpoint exists nothing can be submitted, so this module
 * only owns the draft: category, optional 1-5 rating and a note, kept per owner on this device. It never claims
 * anything was sent; the screen enables "Submit" only when a real submit function is injected.
 * A draft written before the module field existed simply reads as "game".
 */
const FEEDBACK_CATEGORIES = Object.freeze(["suggestion", "bug", "rating"]);
/** Which part of the game the feedback is about; "game" = the whole game. */
export const FEEDBACK_MODULES = Object.freeze(["game", "world", "myteam", "career", "gameplay", "custom", "account", "other"]);
export const FEEDBACK_NOTE_MAX = 600;
export const DRAFT_KEY_PREFIX = "cls_feedback_draft_v1:";

// B430: corrupt-input guards. Only real typed fields count: a coerced stars/owner or a
// throwing getter must not fabricate a rating or write into another owner's slot.
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const read = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };

const store = (storage) => storage ?? globalThis.localStorage ?? null;
// Falsy owner is the guest slot (existing shape); a truthy non-string owner is corrupt and
// gets no slot at all, rather than coercing into someone else's key.
const keyOf = (owner) => (!owner ? `${DRAFT_KEY_PREFIX}guest`
  : typeof owner === "string" ? `${DRAFT_KEY_PREFIX}${owner}` : null);
const method = (target, name) => {
  try { return target && typeof target[name] === "function" ? target[name].bind(target) : null; }
  catch { return null; }
};

export const emptyDraft = () => ({ category: "suggestion", module: "game", stars: 0, note: "" });

/** Anything stored or typed is coerced into the draft shape; unknown categories and out-of-range stars are dropped. */
export function normalizeDraft(raw) {
  const category = read(raw, "category");
  const module = read(raw, "module");
  const rawStars = read(raw, "stars");
  // A stored numeric string is still a rating (pinned contract); true/[5]/valueOf are not.
  const stars = typeof rawStars === "number" || typeof rawStars === "string" ? Number(rawStars) : NaN;
  const note = read(raw, "note");
  return {
    category: FEEDBACK_CATEGORIES.includes(category) ? category : "suggestion",
    module: FEEDBACK_MODULES.includes(module) ? module : "game",
    stars: Number.isInteger(stars) && stars >= 1 && stars <= 5 ? stars : 0,
    note: typeof note === "string" ? note.slice(0, FEEDBACK_NOTE_MAX) : "",
  };
}

export const isBlankDraft = (draft) => {
  const clean = normalizeDraft(draft);
  return !clean.note.trim() && !clean.stars;
};

export function readDraft(owner, storage) {
  try {
    const key = keyOf(owner);
    const getItem = key ? method(store(storage), "getItem") : null;
    const raw = getItem ? getItem(key) : null;
    return typeof raw === "string" && raw ? normalizeDraft(JSON.parse(raw)) : emptyDraft();
  } catch {
    return emptyDraft();
  }
}

/** A blank draft removes the key. Returns false when the browser refused the write (the player is told, nothing throws). */
export function writeDraft(owner, draft, storage) {
  try {
    const key = keyOf(owner);
    if (!key) return false;
    const target = store(storage);
    const clean = normalizeDraft(draft);
    const write = method(target, isBlankDraft(clean) ? "removeItem" : "setItem");
    if (!write) return false;
    if (isBlankDraft(clean)) write(key);
    else write(key, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(owner, storage) {
  try {
    const key = keyOf(owner);
    if (key) method(store(storage), "removeItem")?.(key);
  } catch {
    /* nothing to clear */
  }
}
