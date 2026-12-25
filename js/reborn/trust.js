/**
 * Player Reborn PR2 — coach trust and rotation roles (ADR-005 §3, prep doc).
 *
 * Pure functions: trust 0-100, visible; the rotation role follows trust (and
 * a vacancy bump); good play earns more minutes, bad play earns fewer, and
 * the reason is on the card. No Math.random anywhere.
 */

const TRUST_MIN = 0;
const TRUST_MAX = 100;
/** A camp player starts at the end of the bench, fighting for minutes. */
export const TRUST_START = 25;

const ROTATION_ROLES = ["dnp", "garbage", "bench", "rotation", "starter"];

/** Target minutes per game for each role (aligns with data/playerMinutes.js PLAYER_ROLES). */
export const ROLE_MINUTES = Object.freeze({ dnp: 0, garbage: 4, bench: 10, rotation: 18, starter: 30 });

export const ROLE_LABEL = Object.freeze({
  dnp: Object.freeze({ zh: "未出场", en: "DNP" }),
  garbage: Object.freeze({ zh: "垃圾时间", en: "Garbage time" }),
  bench: Object.freeze({ zh: "轮换末端", en: "End of bench" }),
  rotation: Object.freeze({ zh: "轮换", en: "Rotation" }),
  starter: Object.freeze({ zh: "首发", en: "Starter" }),
});

/** What a finished training week pays: the one number the trust rule, the next-tier line and the training card all quote. */
export const TRAINING_TRUST = 2;
export const TRAINING_TRUST_DNP = 4; // a hero the coach is not playing gets the catch-up bonus
export const trainingTrust = (role) => (role === "dnp" ? TRAINING_TRUST_DNP : TRAINING_TRUST);

// B361: only a finite number is trust. Math.round coerced "80"/true/[80] into
// trust and passed NaN through (every tier comparison false -> "starter",
// fabricating minutes); corrupt trust reads as the floor 0.
const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

export const clampTrust = (value) =>
  Number.isFinite(value) ? Math.max(TRUST_MIN, Math.min(TRUST_MAX, Math.round(value))) : TRUST_MIN;

/** Trust tier -> role. A vacancy (injury / trade opening) bumps one tier. */
export function roleForTrust(trust, opts = {}) {
  const t = clampTrust(trust);
  let role = t < 15 ? "dnp" : t < 30 ? "garbage" : t < 50 ? "bench" : t < 75 ? "rotation" : "starter";
  if (opts?.vacancy === true) {
    const i = ROTATION_ROLES.indexOf(role);
    if (i >= 0 && i < ROTATION_ROLES.length - 1) role = ROTATION_ROLES[i + 1];
  }
  return role;
}

/** Where a role sits on the ladder, 0 (DNP) to 4 (starter); -1 for anything unknown. */
export const roleRank = (role) => ROTATION_ROLES.indexOf(role);

/** The Game Score a role is expected to produce (Hollinger Game Score). */
const EXPECTED_GAME_SCORE = Object.freeze({ dnp: 0, garbage: 2, bench: 4, rotation: 7, starter: 10 });
export function expectedGameScore(role) {
  // B361: own-key lookup -- "constructor"/"__proto__" used to return inherited values.
  return Object.hasOwn(EXPECTED_GAME_SCORE, role) ? EXPECTED_GAME_SCORE[role] : 4;
}

/**
 * Fewer minutes than this and the coach has nothing to judge: sitting is not a poor performance.
 * (Without this a player who is never used lost 2 trust a game, trained back +2 a week and sat in
 * the DNP/garbage band forever -- no minutes, so no evidence, so no trust, so no minutes.)
 */
export const MIN_JUDGED_MINUTES = 3;

/** Lowest trust of each role above DNP, in order (mirror of roleForTrust). */
const TIER_FLOOR = [["garbage", 15], ["bench", 30], ["rotation", 50], ["starter", 75]];

/** The trust a role starts at (0 for DNP, which has no floor). */
export const tierFloor = (role) => TIER_FLOOR.find(([r]) => r === role)?.[1] ?? 0;

/**
 * What the coach is waiting for: the next role up and how much trust it takes. Null for a starter.
 * Only describes the ladder -- minutes still come from the sim and the role, never from this.
 */
export function nextTier(trust) {
  const t = clampTrust(trust);
  const next = TIER_FLOOR.find(([, floor]) => t < floor);
  return next ? { role: next[0], at: next[1], missing: next[1] - t } : null;
}

/** What a decided-time (garbage time) performance counts for in the coach's trust, positive and negative alike. */
export const DECIDED_WEIGHT = 0.5;

/**
 * One game's trust update. Performance is Game Score vs the role's
 * expectation (bounded so one game never swings the whole season); training
 * completion adds trust (more when DNP — practice is how you get back);
 * a takeover that was attempted adds or costs trust by its outcome.
 * Returns the new trust, the total delta, and the parts so the card can
 * explain the change.
 */
export function updateTrust(trust, opts = {}) {
  // B361: corrupt opts/gameScore/flags fall back to the defaults below instead of
  // throwing (null opts), coercing ("20" Game Score, "false" training/takeover) or
  // writing NaN/Infinity trust back.
  const o = opts && typeof opts === "object" ? opts : {};
  const { minutes = null, decided = null } = o;
  // B362: a corrupt role reads as the default bench (the expectation
  // expectedGameScore already used) instead of passing through to the caller;
  // a corrupt standing reads as omitted, i.e. standing = role.
  const role = Object.hasOwn(ROLE_LABEL, o.role) ? o.role : "bench";
  const standing = Object.hasOwn(ROLE_LABEL, o.standing) ? o.standing : role;
  const gs = finiteOr(o.gameScore, 0);
  const trainingDone = o.trainingDone === true;
  const takeover = o.takeover && typeof o.takeover === "object" ? o.takeover : null;
  const agency = o.agency && typeof o.agency === "object" ? o.agency : null;
  const expected = expectedGameScore(role);
  // `minutes` omitted (null) keeps the old rule; a real game passes the minutes he actually played.
  const unplayed = Number.isFinite(minutes) && minutes < MIN_JUDGED_MINUTES;
  // B160 C2: what he did once the game was decided ({ minutes, gameScore }, decided.js) counts for DECIDED_WEIGHT, good or bad.
  // Game Score adds up over the game, so the decided part is taken out exactly: its surplus over the share of the expectation it was
  // owed (by minutes) is cut by (1 - weight). A game with no decided time is judged exactly as before.
  const dec =
    decided && typeof decided === "object" && Number.isFinite(minutes) && minutes > 0 &&
    Number.isFinite(decided.minutes) && decided.minutes > 0 && Number.isFinite(decided.gameScore)
      ? decided
      : null;
  const surplus = dec ? dec.gameScore - expected * Math.min(1, dec.minutes / minutes) : 0;
  const judged = gs - (1 - DECIDED_WEIGHT) * surplus;
  const perfDelta = unplayed ? 0 : Math.max(-5, Math.min(7, Math.round((judged - expected) * 1.2)));
  // Practice pays by where the coach really has him (`standing`), not by a one-night vacancy lift: a DNP who is handed minutes tonight
  // still earns the catch-up bonus, or an opening would cost him trust.
  const trainingDelta = trainingDone ? trainingTrust(standing) : 0;
  // A graded decision (agency.js: read before the action + what the sim did) replaces the old made/missed rule.
  const takeoverDelta = agency
    ? Math.round(finiteOr(agency.trustDelta, 0))
    : takeover?.attempted === true
      ? takeover.made === true
        ? 4
        : -2
      : 0;
  const delta = perfDelta + trainingDelta + takeoverDelta;
  const parts = [unplayed
    ? { kind: "unplayed", delta: 0, minutes }
    : { kind: "performance", delta: perfDelta, gameScore: gs, expected, ...(dec ? { decided: { minutes: dec.minutes, weight: DECIDED_WEIGHT } } : {}) }];
  if (trainingDone) parts.push({ kind: "training", delta: trainingDelta });
  if (agency) parts.push({ kind: "agency", delta: takeoverDelta, verdict: typeof agency.verdict === "string" ? agency.verdict : null });
  else if (takeover?.attempted === true) parts.push({ kind: "takeover", delta: takeoverDelta, made: takeover.made === true });
  return { trust: clampTrust(finiteOr(trust, 0) + delta), delta, role, parts };
}

/** The coach's ladder as one line for the header: what is next, how far, and what actually moves it. */
export function describeNextTier(trust, lang = "zh") {
  const next = nextTier(trust);
  if (!next) return "";
  const label = ROLE_LABEL[next.role];
  return lang === "en"
    ? `Next: ${label.en} at trust ${next.at} (${next.missing} to go). Finish the week's training (+${trainingTrust(roleForTrust(trust))} a week); good minutes move it faster.`
    : `下一档「${label.zh}」：信任 ${next.at}（还差 ${next.missing}）。每周完成训练 +${trainingTrust(roleForTrust(trust))}，上场表现好涨得更快。`;
}

/** Render a trust change as a card line. */
export function describeTrustChange(change, lang = "zh") {
  const zh = lang !== "en";
  // B361: a corrupt change/parts/part renders the neutral line instead of throwing
  // (null change, non-array parts, null entry, string gameScore) or printing NaN.
  const c = change && typeof change === "object" ? change : {};
  const roleLabel = Object.hasOwn(ROLE_LABEL, c.role) ? ROLE_LABEL[c.role] : null;
  const bits = [];
  for (const part of Array.isArray(c.parts) ? c.parts : []) {
    if (!part || typeof part !== "object") continue;
    const delta = finiteOr(part.delta, 0);
    if (part.kind === "performance") {
      const decidedMinutes =
        part.decided && typeof part.decided === "object" && Number.isFinite(part.decided.minutes)
          ? Math.round(part.decided.minutes)
          : null;
      bits.push(
        zh
          ? `表现 ${finiteOr(part.gameScore, 0).toFixed(1)} 分（${roleLabel?.zh || ""}预期 ${finiteOr(part.expected, 0)}${decidedMinutes !== null ? `，其中垃圾时间 ${decidedMinutes} 分钟只算一半` : ""}）${delta >= 0 ? "+" : ""}${delta}`
          : `Play ${finiteOr(part.gameScore, 0).toFixed(1)} (expected ${finiteOr(part.expected, 0)} for this role${decidedMinutes !== null ? `; ${decidedMinutes} decided-time minutes count half` : ""}) ${delta >= 0 ? "+" : ""}${delta}`,
      );
    } else if (part.kind === "unplayed") {
      bits.push(zh ? "没有上场，教练没法评价你，信任不扣" : "Didn't play — nothing for the coach to judge, no trust lost");
    } else if (part.kind === "training") {
      bits.push(zh ? `完成本周训练 +${delta}` : `Weekly training done +${delta}`);
    } else if (part.kind === "agency") {
      bits.push(`${zh ? "你在场上的判断" : "Your reads on court"} ${delta >= 0 ? "+" : ""}${delta}`);
    } else if (part.kind === "takeover") {
      bits.push(
        zh
          ? part.made === true
            ? `关键回合打成 +${delta}`
            : `关键回合没打成 ${delta}`
          : part.made === true
            ? `Takeover made +${delta}`
            : `Takeover missed ${delta}`,
      );
    }
  }
  const total = finiteOr(c.delta, 0);
  const sign = total >= 0 ? "+" : "";
  return zh ? `信任 ${sign}${total}：${bits.join("；")}` : `Trust ${sign}${total}: ${bits.join("; ")}`;
}
