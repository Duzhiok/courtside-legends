/**
 * Draft pick → OVR-equivalent estimate for trade decisions.
 *
 * Model (deliberately simple and explainable, not a hidden oracle):
 * 1. Expected draft slot from round + protection.
 * 2. Expected prospect current OVR / potential at that slot
 *    (matches leagueDraft scouting: potential ≈ current + 8..23).
 * 3. Conveyance chance (protected picks may roll over) and a time discount.
 * 4. Trade value = (potential − replacement level) × convey × discount × weight.
 */

const REPLACEMENT_POTENTIAL = 60;
const VALUE_WEIGHT = 0.25;
const YEARLY_DISCOUNT = 0.9;

const PICK_PROFILES = {
  "1:unprotected": { slot: 15, convey: 1, label: "首轮（无保护）", labelEn: "1st (unprotected)" },
  "1:lottery-protected": { slot: 22, convey: 0.55, label: "首轮（乐透保护）", labelEn: "1st (lottery-protected)" },
  "2:unprotected": { slot: 45, convey: 1, label: "次轮（无保护）", labelEn: "2nd (unprotected)" },
  "2:lottery-protected": { slot: 45, convey: 1, label: "次轮", labelEn: "2nd" },
};

function round1(n) {
  return Math.round(n * 10) / 10;
}

const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export function expectedProspectAtSlot(slot) {
  // B447: only a real finite slot projects a prospect; a finite slot
  // outside the draft clamps into it instead of fabricating a super-rookie.
  if (typeof slot !== "number" || !Number.isFinite(slot)) return { current: 0, potential: 0 };
  const clamped = Math.min(60, Math.max(1, slot));
  const current = Math.max(50, Math.round(73 - clamped * 0.4));
  const potential = Math.round(current + 12 - clamped * 0.08);
  return { current, potential };
}

/** B447: the honest shape for a pick that is not a pick — no value, no label. */
function zeroValue(round = 1, protection = "unprotected") {
  return {
    year: undefined,
    round,
    protection,
    label: "",
    expectedSlot: 0,
    prospectCurrent: 0,
    prospectPotential: 0,
    conveyChance: 0,
    ovrEquivalent: 0,
    explanation: "",
  };
}

export function estimateDraftPickValue(pick, options = {}) {
  // B447: a pick is a record with round exactly 1|2, an integer year (or no
  // year yet — the existing "future" shape) and a known protection. String
  // numbers, HTML years, throwing getters and non-record picks fabricate
  // no trade value; they fall back to the zero shape.
  if (!isRecord(options)) return zeroValue();
  const { currentYear, lang = "zh" } = options;
  let round;
  let protection;
  let year;
  try {
    if (!isRecord(pick)) return zeroValue();
    round = pick.round;
    protection = pick.protection;
    year = pick.year;
  } catch {
    return zeroValue();
  }
  if (round !== 1 && round !== 2) return zeroValue();
  if (protection === undefined || protection === null) protection = "unprotected";
  if (protection !== "unprotected" && protection !== "lottery-protected") return zeroValue(round);
  if (year !== undefined && year !== null && !Number.isInteger(year)) return zeroValue(round, protection);
  const profile = PICK_PROFILES[`${round}:${protection}`];
  const yearsOut = Math.max(1, (year ?? 0) - (typeof currentYear === "number" && Number.isFinite(currentYear) ? currentYear : 0));
  const discount = YEARLY_DISCOUNT ** (yearsOut - 1);
  const prospect = expectedProspectAtSlot(profile.slot);
  const ovrEquivalent = round1(
    Math.max(0, prospect.potential - REPLACEMENT_POTENTIAL) * profile.convey * discount * VALUE_WEIGHT,
  );
  const en = lang === "en";
  const conveyNote = profile.convey < 1
    ? en
      ? `; about ${Math.round(profile.convey * 100)}% chance it conveys this year (rolls over if it lands in the lottery)`
      : `；约 ${Math.round(profile.convey * 100)}% 概率当年兑现（进乐透则顺延）`
    : "";
  return {
    year,
    round,
    protection,
    label: en ? `${year ?? "Future"} ${profile.labelEn}` : `${year ?? "未来"} 年${profile.label}`,
    expectedSlot: profile.slot,
    prospectCurrent: prospect.current,
    prospectPotential: prospect.potential,
    conveyChance: profile.convey,
    ovrEquivalent,
    explanation: en
      ? `Projects around pick ${profile.slot}: a rookie at OVR ~${prospect.current} with potential ~${prospect.potential}${conveyNote}; works out to about +${ovrEquivalent} OVR in trade value.`
      : `预计第 ${profile.slot} 顺位左右，可选到当前 OVR ~${prospect.current}、潜力 ~${prospect.potential} 的新秀${conveyNote}；折算约 +${ovrEquivalent} OVR 交易价值。`,
  };
}

export function totalPickValue(picks, options) {
  // B447: only an array of picks totals; scan is capped and each row is
  // isolated by estimateDraftPickValue's own guards.
  const items = (Array.isArray(picks) ? picks.slice(0, 1024) : []).map((pick) => estimateDraftPickValue(pick, options));
  return {
    items,
    total: round1(items.reduce((sum, item) => sum + item.ovrEquivalent, 0)),
  };
}
