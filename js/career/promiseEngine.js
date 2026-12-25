/**
 * Unified promise engine (Career 2.0 E, product ruling "one fact, one
 * settlement, one outcome").
 *
 * A promise the player makes lives in one of three existing stores, kept as-is
 * so no old save is rewritten:
 *   - inbox:        root.inbox.promises   (Career Inbox decisions; evidence is
 *                   the per-game core scoring line)
 *   - relationship: account.careerRelationships.promises (between two people)
 *   - coaching:     the coaching challenge's tactical state .promises (in-game
 *                   "star gets touches / defense holds / comeback"; evidence is
 *                   the live game log over the promise's window)
 * This module is the single layer over both:
 *   canonicalPromise()      one contract for either shape (read adapter)
 *   listCanonicalPromises() every promise, each promiseId exactly once
 *   settleGamePromises()    the ONE settlement entry for a game: settles both
 *                           stores, applies each promise's effect once, and
 *                           mirrors inbox outcomes into the account's legacy
 *                           record so the story system sees one history.
 *
 * Idempotence comes from the stores' own status machine (open -> fulfilled |
 * broken, never re-evaluated) plus a deterministic legacy id per promise
 * (`promise:<promiseId>`), so calling settleGamePromises twice for the same
 * game changes nothing. Effect sizes come from promiseEffects.js.
 *
 * Pure with respect to the inputs it is given: it clones the inbox/state and
 * mutates only the `account` object the caller passes (the same contract
 * careerRelationships.js already has).
 */
import { checkPromises } from "./careerDecisions.js";
import { appendLegacyEvent, resolveDuePromises, relationshipsStore } from "./careerRelationships.js";
import { effectsForType } from "./promiseEffects.js";

// Only a real finite number counts: a string/Infinity from a corrupt save is not a threshold or a count.
const finiteOr = (value, fallback) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const stringOrNull = (value) => (typeof value === "string" && value ? value : null);
// A corrupt status is unknown (null), never passed through as if it were a verdict.
const toCanonicalStatus = (status) => (status === "open" ? "pending"
  : status === "fulfilled" || status === "broken" ? status : null);

function fromInbox(raw) {
  const first = Number.isInteger(raw.madeAtGame) ? raw.madeAtGame : 0;
  const last = Number.isInteger(raw.dueGame) ? raw.dueGame : first;
  const gameIds = [];
  for (let g = first; g <= last && gameIds.length < 200; g += 1) gameIds.push(g);
  return {
    promiseId: raw.id,
    source: "inbox",
    promiseType: "inbox",
    kind: stringOrNull(raw.kind),
    targetId: null,
    createdAt: first,
    dueAt: last,
    status: toCanonicalStatus(raw.status),
    evidence: {
      gameIds,
      requiredCondition: {
        type: "core-pts",
        minCorePtsPerGame: finiteOr(raw.condition?.minCorePtsPerGame, 0),
        games: finiteOr(raw.condition?.games, 1),
      },
    },
    effects: effectsForType("inbox"),
  };
}

// Numeric check fields that must be real numbers; a corrupt string/NaN value is dropped, never passed through.
const NUMERIC_CHECK_FIELDS = new Set(["minOvr", "minGames", "minMpg", "dueAfterGames", "dueSeason", "threshold", "minCorePtsPerGame", "games"]);

function fromRelationship(raw) {
  const rawCheck = raw.check && typeof raw.check === "object" && !Array.isArray(raw.check) ? raw.check : {};
  const check = Object.fromEntries(Object.entries(rawCheck).filter(([key, value]) => (
    NUMERIC_CHECK_FIELDS.has(key) ? typeof value === "number" && Number.isFinite(value)
      : value === null || ["string", "boolean"].includes(typeof value) || (typeof value === "number" && Number.isFinite(value))
  )));
  const made = Number.isInteger(raw.madeGame) ? raw.madeGame : 0;
  const dueAt = Number.isInteger(check.dueAfterGames) ? made + check.dueAfterGames
    : Number.isInteger(check.dueSeason) ? check.dueSeason : null;
  return {
    promiseId: raw.id,
    source: "relationship",
    promiseType: "relationship",
    kind: stringOrNull(raw.kind),
    targetId: stringOrNull(raw.targetId),
    createdAt: made,
    dueAt,
    status: toCanonicalStatus(raw.status),
    evidence: { gameIds: [], requiredCondition: check },
    effects: effectsForType("relationship"),
  };
}

function fromCoaching(raw) {
  return {
    promiseId: raw.id,
    source: "coaching",
    promiseType: "coaching",
    kind: stringOrNull(raw.kind),
    targetId: stringOrNull(raw.targetId),
    createdAt: Number.isInteger(raw.madeAt) ? raw.madeAt : null,
    dueAt: Number.isInteger(raw.madeAt) && Number.isInteger(raw.duePossessions) ? raw.madeAt + raw.duePossessions : null,
    status: raw.status === "kept" ? "fulfilled" : toCanonicalStatus(raw.status),
    evidence: { gameIds: [], requiredCondition: { type: stringOrNull(raw.kind), threshold: finiteOr(raw.threshold, 0) } },
    effects: effectsForType("coaching"),
  };
}

/** One promise record -> the canonical contract. `source` is "inbox" | "relationship" | "coaching". */
export function canonicalPromise(raw, source) {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string") return null;
  if (source === "inbox") return fromInbox(raw);
  if (source === "relationship") return fromRelationship(raw);
  if (source === "coaching") return fromCoaching(raw);
  return null;
}

/**
 * Every promise from both stores as canonical records. A promiseId present in
 * both stores is reported once (first store wins) and counted in `duplicates`,
 * so a collision can never be settled twice.
 */
export function listCanonicalPromises(args = {}) {
  const { inbox = null, account = null, coaching = null } = args && typeof args === "object" ? args : {};
  const seen = new Set();
  const promises = [];
  let duplicates = 0;
  const add = (raw, source) => {
    const canon = canonicalPromise(raw, source);
    if (!canon) return;
    if (seen.has(canon.promiseId)) {
      duplicates += 1;
      return;
    }
    seen.add(canon.promiseId);
    promises.push(canon);
  };
  const list = (v) => (Array.isArray(v) ? v : []);
  for (const raw of list(inbox?.promises)) add(raw, "inbox");
  for (const raw of account && typeof account === "object" ? relationshipsStore(account).promises : []) add(raw, "relationship");
  for (const raw of list(coaching?.promises)) add(raw, "coaching");
  return { promises, duplicates };
}

function unifiedFromInbox(entry) {
  const p = entry.promise;
  const e = entry.effects || {};
  return {
    promiseId: p.id,
    source: "inbox",
    promiseType: "inbox",
    status: entry.fulfilled ? "fulfilled" : "broken",
    effects: { trust: e.trust ?? 0, relationship: e.relationship?.players ?? 0 },
    reason: entry.reason,
    reasonEn: entry.reasonEn,
  };
}

function unifiedFromRelationship(effect, account) {
  const promise = relationshipsStore(account).promises.find((p) => p.id === effect.promiseId);
  return {
    promiseId: effect.promiseId,
    source: "relationship",
    promiseType: "relationship",
    status: effect.outcome,
    effects: { trust: effect.trustDelta, relationship: effect.relationshipDelta },
    reason: `${effect.label}：${promise?.text ?? ""}`,
    reasonEn: `${effect.labelEn}: ${promise?.textEn || promise?.text || ""}`,
  };
}

/**
 * Settle everything that is due after one game, across both stores, once.
 *
 *   inbox, state       the career inbox + its state (required)
 *   gameIndex          games played so far (the inbox deadline clock)
 *   account            optional; enables relationship promises + legacy mirror
 *   relationshipState  optional; the target's snapshot for evaluatePromise —
 *                      an object, or a function (promise) => snapshot so each
 *                      promise is judged over its own window. Without it
 *                      relationship promises are left open (never guessed).
 *
 * Returns { inbox, state, account, settled } where `settled` lists every
 * promise settled by THIS call in one shape: { promiseId, source,
 * promiseType, status, effects: { trust, relationship }, reason, reasonEn }.
 */
export function settleGamePromises(args = {}) {
  const { inbox, state, gameIndex = 0, account = null, relationshipState = null } = args && typeof args === "object" ? args : {};
  // No inbox (e.g. a Reborn run, which only has relationship promises): nothing
  // to settle there, but the relationship store below still is. A corrupt inbox
  // (non-object / promises not a list) settles nothing rather than throwing.
  const usableInbox = inbox && typeof inbox === "object" && Array.isArray(inbox.promises) && Array.isArray(inbox.evidence);
  const inboxOut = usableInbox ? checkPromises(inbox, state, { gameIndex }) : { inbox, state, settled: [] };
  const settled = inboxOut.settled.map(unifiedFromInbox);

  if (account && typeof account === "object") {
    for (const entry of inboxOut.settled) {
      const p = entry.promise;
      appendLegacyEvent(account, {
        id: `promise:${p.id}`,
        type: "promise",
        year: p.year ?? null,
        summary: `${entry.fulfilled ? "承诺兑现" : "承诺落空"}：${p.text}`,
        summaryEn: `${entry.fulfilled ? "Promise kept" : "Promise broken"}: ${p.textEn || p.text}`,
        data: { promiseId: p.id, outcome: entry.fulfilled ? "fulfilled" : "broken", trustDelta: entry.effects?.trust ?? 0, source: "inbox" },
      });
    }
    if (relationshipState) {
      const { resolved } = resolveDuePromises(account, relationshipState);
      for (const effect of resolved) settled.push(unifiedFromRelationship(effect, account));
    }
  }
  return { inbox: inboxOut.inbox, state: inboxOut.state, account, settled };
}

// ---- coaching-challenge promises -------------------------------------------------------------------------------
/** What each in-game promise kind measures over its window (the live game log; never asserted). */
const COACHING_CHECKS = Object.freeze({
  "star-touches": (p, e) => finiteOr(e.starAttempts, 0) >= p.threshold,
  "defense-holds": (p, e) => finiteOr(e.opponentPoints, 99) <= p.threshold,
  comeback: (p, e) => finiteOr(e.deficitChange, 0) <= -p.threshold,
});

/**
 * The settlement entry for the coaching challenge's in-game promises, through the same lifecycle as the other
 * sources: only `open` promises are judged, each exactly once (open -> kept | broken, never re-evaluated), and the
 * settle mark is the caller's deterministic clock (`at`, the possession count), not wall time, so a replay settles
 * the same way. Store statuses stay "kept"/"broken" (old saves, promiseCounts); `unified` is the shared shape.
 *
 * Returns { state, settled: [store records], unified: [{ promiseId, source, promiseType, status, effects, reason, reasonEn }] }.
 */
export function settleCoachingPromises(state, evidence = {}, opts = {}) {
  const { at = null } = opts && typeof opts === "object" ? opts : {};
  const ev = evidence && typeof evidence === "object" ? evidence : {};
  const settled = [];
  const promises = (Array.isArray(state?.promises) ? state.promises : []).map((p) => {
    if (!p || typeof p !== "object") return p;
    // Own-key lookup: a corrupt kind like "constructor"/"toString" is an unknown kind (stays open),
    // never an inherited function whose truthy return would fabricate a "kept" ("__proto__" threw).
    const check = Object.hasOwn(COACHING_CHECKS, p.kind) ? COACHING_CHECKS[p.kind] : null;
    // A corrupt threshold (NaN/string/missing) can never be judged: it stays open, never a fabricated "broken".
    if (p.status !== "open" || !check || typeof p.threshold !== "number" || !Number.isFinite(p.threshold)) return p;
    const done = { ...p, status: check(p, ev) ? "kept" : "broken", settledAt: Number.isInteger(at) ? at : null };
    settled.push(done);
    return done;
  });
  const unified = settled.map((p) => {
    const status = p.status === "kept" ? "fulfilled" : "broken";
    return {
      promiseId: p.id, source: "coaching", promiseType: "coaching", status,
      effects: { ...effectsForType("coaching")[status] }, reason: p.text || "", reasonEn: p.textEn || p.text || "",
    };
  });
  return { state: { ...state, promises }, settled, unified };
}
