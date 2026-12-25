/**
 * Career History (Career 2.0, workstream A).
 *
 * The career record: everything the inbox decided, promised, and saw,
 * in order. This is the raw material workstream E's Legacy Archive
 * presents (My World honours wall, career retrospectives) — this module
 * only aggregates and renders one-line summaries; it owns no
 * presentation of its own beyond that.
 *
 * Record shapes (written by careerInbox.js / careerDecisions.js):
 *   { type: "story-choice", eventId, choiceId, year, gameIndex, effects, at }
 *   { type: "promise-settled", promiseId, fulfilled, avgCorePts,
 *     gamesObserved, year, gameIndex, effects, at }
 * News items live on inbox.news, not here.
 *
 * Pure functions; the inbox history array is the only input.
 */

import { inboxEventById } from "./careerInbox.js";

/** Resolve a story-choice entry to its event title + choice label. Unknown ids fall back to the raw ids. */
function eventChoiceLabels(entry, lang = "zh") {
  const en = lang === "en";
  try {
    const event = inboxEventById(entry.eventId);
    const choice = (event.choices || []).find((c) => c.id === entry.choiceId);
    return {
      title: en ? (event.titleEn || event.title) : event.title,
      choiceLabel: choice ? (en ? (choice.labelEn || choice.label) : choice.label) : entry.choiceId,
    };
  } catch {
    return { title: entry.eventId, choiceLabel: entry.choiceId };
  }
}

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

/** One-line rendering of a history entry (zh by default, en on request). */
export function describeHistoryEntry(entry, lang = "zh") {
  const zh = lang !== "en";
  if (!entry || typeof entry !== "object") return "";
  const year = Number.isInteger(entry.year) ? entry.year : "";
  const game = Number.isInteger(entry.gameIndex) && entry.gameIndex >= 0
    ? (zh ? `第 ${entry.gameIndex + 1} 场` : `game ${entry.gameIndex + 1}`) : "";
  if (entry.type === "story-choice") {
    const trustDelta = entry.effects?.trust;
    const trust = Number.isFinite(trustDelta) && trustDelta !== 0
      ? (zh ? `（信任 ${trustDelta >= 0 ? "+" : ""}${trustDelta}）` : ` (trust ${trustDelta >= 0 ? "+" : ""}${trustDelta})`)
      : "";
    const labels = eventChoiceLabels(entry, lang);
    const title = typeof labels.title === "string" ? labels.title : "";
    const choiceLabel = typeof labels.choiceLabel === "string" ? labels.choiceLabel : "";
    return zh
      ? `${year} 赛季${game ? ` ${game}` : ""}：决定「${title} → ${choiceLabel}」${trust}`
      : `${year} season${game ? ` ${game}` : ""}: chose ${title} → ${choiceLabel}${trust}`;
  }
  if (entry.type === "promise-settled") {
    // Only a real boolean adjudicates: a corrupt fulfilled ("false")
    // fabricates neither 兑现 nor 违约.
    const verdict = entry.fulfilled === true ? (zh ? "兑现" : "kept")
      : entry.fulfilled === false ? (zh ? "违约" : "broken")
        : (zh ? "已结算" : "settled");
    const avgCorePts = finiteOr(entry.avgCorePts, 0);
    const gamesObserved = count(entry.gamesObserved);
    return zh
      ? `${year} 赛季${game ? ` ${game}` : ""}：承诺${verdict}（核心场均 ${avgCorePts} 分，观察 ${gamesObserved} 场）`
      : `${year} season${game ? ` ${game}` : ""}: promise ${verdict} (core ${avgCorePts} pts, ${gamesObserved} games observed)`;
  }
  if (typeof entry.type !== "string" || !entry.type) return "";
  return `${year} ${entry.type}`;
}

/** History entries of one kind, in order. kind: "story-choice" | "promise-settled" | null (all). */
export function historyFor(inbox, { kind = null } = {}) {
  const entries = Array.isArray(inbox?.history) ? inbox.history : [];
  return kind ? entries.filter((entry) => entry?.type === kind) : [...entries];
}

/** Choices made, with their event ids — the decision trail. */
export function choiceTrail(inbox) {
  return historyFor(inbox, { kind: "story-choice" }).map((entry) => ({
    eventId: entry.eventId,
    choiceId: entry.choiceId,
    gameIndex: Number.isInteger(entry.gameIndex) && entry.gameIndex >= 0 ? entry.gameIndex : null,
    year: Number.isInteger(entry.year) ? entry.year : null,
    trustDelta: finiteOr(entry.effects?.trust, 0),
  }));
}

/** Promises kept vs broken — the commitment record. */
export function promiseRecord(inbox) {
  const settled = historyFor(inbox, { kind: "promise-settled" });
  const promises = Array.isArray(inbox?.promises) ? inbox.promises : [];
  return {
    // Only a real boolean adjudicates: corrupt fulfilled counts neither way.
    kept: settled.filter((entry) => entry.fulfilled === true).length,
    broken: settled.filter((entry) => entry.fulfilled === false).length,
    open: promises.filter((entry) => entry?.status === "open").length,
  };
}

/**
 * The career summary: seasons played, decisions made, promises kept /
 * broken, timeline divergence — the seed of the Legacy Archive. The
 * W-L record comes from the caller's season log (the inbox does not own
 * game results); pass it in as { wins, losses, games }.
 */
export function careerSummary(inbox, state, opts = {}) {
  const choices = historyFor(inbox, { kind: "story-choice" });
  const promises = promiseRecord(inbox);
  const relationships = state?.relationships;
  return {
    games: count(opts?.games),
    wins: count(opts?.wins),
    losses: count(opts?.losses),
    choices: choices.length,
    promisesKept: promises.kept,
    promisesBroken: promises.broken,
    promisesOpen: promises.open,
    divergence: finiteOr(state?.divergence, 0),
    trust: finiteOr(state?.trust, 25),
    relationships: relationships && typeof relationships === "object" && !Array.isArray(relationships)
      ? { ...relationships }
      : {},
  };
}
