/**
 * Skills M1b: firing a signature move on purpose. Pure rules; the engine seam is `sim.requestedSignature`, the effect is the same
 * `signatureEffect` the random proc uses (data/skills.js), so a fired move is never stronger than a random one.
 *
 * - ONE budget per game, shared by every move he owns: SIGNATURE_BUDGET (owner-approved: 2). It lives on the sim
 *   (`sim.activeSignatureUses`), so pauses, substitutions and overtime cannot reset it, and it is saved with the game.
 * - A move he owns is "set to fire on purpose": its random proc is OFF for him (`card.activeSignatures`). When he is not asked
 *   (Auto mode, a question the gate skipped, a bubble nobody answered) the autopilot fires a move only when it is a clear
 *   edge, so nobody loses his move by not clicking.
 * - An attempt the engine refuses (the ball never reached him, a turnover first) spends nothing.
 */
import { SKILL_PACKS } from "../data/skills.js";

export const SIGNATURE_BUDGET = 2;
/** The autopilot needs this much more expected points than his best normal look: more when it is early (save the move), less in the 4th. */
export const AUTO_MARGIN_EARLY = 0.2;
export const AUTO_MARGIN_LATE = 0.05;
/** A refused attempt still makes him the ball handler for that possession, so the autopilot gives up after this many refusals a game. */
export const AUTO_MAX_REFUSALS = 3;

const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** The offensive signature moves a card owns, in a stable order. A damaged non-array `skills` is no skills, never a throw or a per-character spread; a non-record card or a throwing read is likewise no skills (B386). */
export const signaturesOf = (card) => {
  try {
    return [...new Set(isRecord(card) && Array.isArray(card.skills) ? card.skills : [])].filter((id) => typeof id === "string" && Object.hasOwn(SKILL_PACKS, id) && SKILL_PACKS[id]?.signature && SKILL_PACKS[id].kind === "offense");
  } catch {
    return [];
  }
};

/** Uses left in the shared budget. A damaged count (the restore only checks finite, so negatives/fractions can arrive) is cleaned to whole uses in [0, budget]: never more left than the budget, never a fraction. A non-record sim or a throwing read is a fresh budget (B386). */
export const signaturesLeft = (sim) => {
  let used;
  try {
    used = isRecord(sim) ? sim.activeSignatureUses : undefined;
  } catch {
    used = undefined;
  }
  const clean = Number.isFinite(used) ? Math.min(SIGNATURE_BUDGET, Math.max(0, Math.floor(used))) : 0;
  return SIGNATURE_BUDGET - clean;
};

/**
 * Would the autopilot fire this option now? (`margin` = its expected points minus his best normal look.)
 * Only real finite numbers count (B386): a string/boolean/Infinity margin or left, or a corrupt quarter
 * borrowing the late-game margin, must never fabricate a fired move; a non-record argument or a throwing
 * read simply does not fire.
 */
export const autoFires = (options) => {
  try {
    if (!isRecord(options)) return false;
    const { margin = 0, quarter = 1, left = 0 } = options;
    if (!Number.isFinite(margin) || !Number.isFinite(left) || left <= 0) return false;
    return margin >= (Number.isFinite(quarter) && quarter >= 4 ? AUTO_MARGIN_LATE : AUTO_MARGIN_EARLY);
  } catch {
    return false;
  }
};
