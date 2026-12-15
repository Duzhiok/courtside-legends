/**
 * Gold-challenge archive (B50): when a gold-challenge bracket ends for good (eliminated, or the last tier won) the
 * save slot is cleared, but the run must not just vanish. It leaves ONE read-only record that My World lists under
 * "My Games" (its own "History" section) with no way to continue it. The record lives on the account
 * (`account.challengeArchive`); a guest without an account gets a small device key. Pure entry builder + writer,
 * capped, newest first. Field set follows docs/implementation/b50-gold-archive-design.md: a summary only -- wins,
 * gold, finals score and the team that eliminated you; never a lineup (the first-five names/OVR the first version
 * stored are gone by design).
 *
 * B50 leftovers (2026-11-20): the same store also keeps one record per finished Duel game (kind "duel"). A duel
 * has no terminal state by design -- market -> game -> rematch loops until the player walks away -- so each
 * finished game is the archivable unit, keyed by the per-game id minted at market-done (`c.gameId`). The
 * budget-draft bracket (fromCustom) was already covered: it is a kind "career" run, so its ends already flow
 * through archiveFinishedChallenge with tier "custom".
 *
 * B230 final step (2026-12-14): one save per mode, so a finished mode keeps only its LATEST result -- the persisted
 * archive holds at most one "career" and one "duel" record. The cap is applied at WRITE time only (record/delete),
 * never on read: `normalizeArchive` still returns a legacy list whole (up to MAX_ARCHIVE) because honours seeding
 * reads through it, and capping there would silently drop titles before the ledger ever saw them. A long legacy
 * list therefore shrinks on its next archive write, after the ledger has been materialized from the full list;
 * reading alone never deletes anything. Honours, collection and gold are untouched by the cap.
 */
import { getAccount, trySaveAccount } from "./account.js";
import { MAX_COUNTED, foldRun, honoursFromArchive, normalizeHonours } from "./honours.js";

/** Legacy read bound only: pre-B230 lists held up to 20 records and reads still return them whole (honours seeding
 * depends on it). Writes keep just the latest record per kind -- see capArchivePerKind. */
export const MAX_ARCHIVE = 20;
const GUEST_KEY = "cls_challenge_archive_v1";
const GUEST_HONOURS_KEY = "cls_challenge_honours_v1"; // B230 A1: the honours ledger of a guest (an account keeps it on `account.honours`)
const OUTCOMES = ["champion", "eliminated", "duel"];

/** One run's stable key, minted when the bracket starts (bootCareerBracket) and stamped on legacy runs at archive time. */
export function makeRunId(now = Date.now()) {
  return `run-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Your finished matches, in play order: archived stages from bracketLog, then the current stage's pods. */
function yourMatches(c) {
  const out = [];
  for (const stage of c.bracketLog || []) {
    for (const m of stage?.matches || []) if (m?.yours) out.push(m);
  }
  return out;
}

function podMatches(c) {
  const out = [];
  for (const pod of c.pods || []) {
    for (const m of [pod?.openerA, pod?.openerB, pod?.winnersMatch, pod?.revivalMatch, pod?.deciderMatch]) {
      if (m?.yours && m.done) out.push(m);
    }
  }
  return out;
}

/**
 * Wins / losses across the whole run. Finals games are NOT in the pods until the series is decided (and the deciding
 * game is then counted in the series too), so a finals run counts bracketLog + the series, never the pods; any other
 * stage counts bracketLog + the current pods.
 */
function countYourResults(c) {
  const logged = yourMatches(c);
  const count = (list) => ({
    wins: list.filter((m) => m.winner?.bracketId === "you").length,
    losses: list.filter((m) => m.loser?.bracketId === "you").length,
  });
  if ((c.finals || c.stageSize === 2) && c.series) {
    const a = count(logged);
    return { wins: a.wins + (Number(c.series.wins) || 0), losses: a.losses + (Number(c.series.losses) || 0) };
  }
  const a = count(logged);
  const b = count(podMatches(c));
  return { wins: a.wins + b.wins, losses: a.losses + b.losses };
}

/** The team that ended the run, or null (champions are not eliminated by anyone). */
function eliminatedByName(c, outcome) {
  if (outcome !== "eliminated") return null;
  if ((c.finals || c.stageSize === 2) && c.series?.opp?.name) return String(c.series.opp.name);
  const all = [...podMatches(c), ...yourMatches(c).reverse()];
  const lost = all.find((m) => m.loser?.bracketId === "you");
  return lost?.winner?.name ? String(lost.winner.name) : null;
}

/** What a finished run keeps: no cards, no lineup, nothing that could resume it. Null when it was not a real finish. */
export function challengeArchiveEntry(c, outcome, now = Date.now()) {
  if (!c || !OUTCOMES.includes(outcome) || outcome === "duel") return null;
  const finals = !!(c.finals || c.stageSize === 2);
  const { wins, losses } = countYourResults(c);
  return {
    id: `gc_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    runId: typeof c.runId === "string" && c.runId ? c.runId : makeRunId(now),
    kind: "career",
    fieldSource: typeof c.fieldSource === "string" ? c.fieldSource : "random",
    tier: c.challengeTier || (c.fromCustom ? "custom" : "gold"),
    outcome,
    finals,
    round: Number(c.round) || 1,
    wins,
    losses,
    gold: Math.max(0, Math.round(Number(c.gold) || 0)),
    finalsScore: finals && c.series ? `${Number(c.series.wins) || 0}-${Number(c.series.losses) || 0}` : null,
    eliminatedBy: eliminatedByName(c, outcome),
    teamName: String(c.team?.name || ""),
    finishedAt: now,
  };
}

/** One finished Duel game (kind "duel", incl. the Custom hub entry -- same code path). The duel object carries the
 * per-game id minted at market-done (`c.gameId`), so a restored game archives under the same id and a double
 * fire of the result screen dedups instead of writing twice. A tie has no winner. Null when it was not a real
 * finish (wrong kind, no score). `teamName` is the winner for compat with career-shaped readers. */
export function duelArchiveEntry(c, snap, now = Date.now()) {
  if (!c || c.kind !== "duel" || !snap?.score) return null;
  const homeScore = Number(snap.score.home);
  const awayScore = Number(snap.score.away);
  if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore)) return null;
  const homeName = String(snap.home?.name || c.teamA?.name || "");
  const awayName = String(snap.away?.name || c.teamB?.name || "");
  const winnerName = homeScore === awayScore ? null : homeScore > awayScore ? homeName : awayName;
  return {
    id: `du_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    runId: typeof c.gameId === "string" && c.gameId ? c.gameId : makeRunId(now),
    kind: "duel",
    fieldSource: "random",
    tier: "duel",
    outcome: "duel",
    finals: false,
    round: Number(c.round) || 1,
    wins: 0,
    losses: 0,
    gold: 0,
    finalsScore: null,
    eliminatedBy: null,
    teamName: winnerName || homeName,
    homeName,
    awayName,
    homeScore,
    awayScore,
    winnerName,
    finishedAt: now,
  };
}

/** Whatever is stored, only well-formed records come back (storage is user-editable). Old records without a runId, or with the retired roster, still read fine. */
export function normalizeArchive(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e) => e && typeof e.id === "string" && OUTCOMES.includes(e.outcome) && Number.isFinite(e.finishedAt))
    .map((e) => {
      const kind = e.kind === "duel" || e.outcome === "duel" ? "duel" : "career";
      const base = {
        id: e.id,
        runId: typeof e.runId === "string" && e.runId ? e.runId : null,
        kind,
        fieldSource: typeof e.fieldSource === "string" ? e.fieldSource : "random",
        tier: typeof e.tier === "string" ? e.tier : "gold",
        outcome: e.outcome,
        finals: !!e.finals,
        round: Number(e.round) || 1,
        wins: Math.max(0, Math.round(Number(e.wins) || 0)),
        losses: Math.max(0, Math.round(Number(e.losses) || 0)),
        gold: Math.max(0, Math.round(Number(e.gold) || 0)),
        finalsScore: typeof e.finalsScore === "string" && e.finalsScore ? e.finalsScore : null,
        eliminatedBy: typeof e.eliminatedBy === "string" && e.eliminatedBy ? e.eliminatedBy : null,
        teamName: typeof e.teamName === "string" ? e.teamName : "",
        finishedAt: e.finishedAt,
      };
      if (kind !== "duel") return base;
      return {
        ...base,
        homeName: typeof e.homeName === "string" ? e.homeName : "",
        awayName: typeof e.awayName === "string" ? e.awayName : "",
        homeScore: Math.max(0, Math.round(Number(e.homeScore) || 0)),
        awayScore: Math.max(0, Math.round(Number(e.awayScore) || 0)),
        winnerName: typeof e.winnerName === "string" && e.winnerName ? e.winnerName : null,
      };
    })
    .slice(0, MAX_ARCHIVE);
}

const kindOf = (e) => (e?.kind === "duel" || e?.outcome === "duel" ? "duel" : "career");
const keyOf = (e) => (typeof e?.runId === "string" && e.runId ? e.runId : typeof e?.id === "string" ? e.id : null);

/** B230 final step: keep only the latest (first, newest-first) record of each kind. Applied to what a write
 * persists, never to what a read returns -- see the module header for why the read path stays tolerant. */
function capArchivePerKind(list) {
  const seen = new Set();
  return list.filter((e) => {
    const kind = kindOf(e);
    if (seen.has(kind)) return false;
    seen.add(kind);
    return true;
  });
}

/**
 * Before any record is dropped by the cap, make the ledger remember it: every id in the full pre-cap list joins
 * `counted` (duels included -- they earn no honours, but a superseded duel must not resurrect either), and
 * `latest` is rebuilt from the list that will actually be persisted. That pair is what lets recordChallengeArchive
 * tell a re-fire of a replaced/deleted run (counted, no longer latest: no-op) from a retry after a guest list
 * write failed (counted and still latest: the write must land). Never mutates its input.
 */
function rememberArchived(honours, fullList, persistedList) {
  const counted = [...honours.counted];
  for (const e of [...fullList].reverse()) { // oldest first, so the bounded tail keeps the newest ids
    const key = keyOf(e);
    if (key && !counted.includes(key)) counted.push(key);
  }
  const latest = {};
  for (const e of persistedList) {
    const key = keyOf(e);
    if (key && !(kindOf(e) in latest)) latest[kindOf(e)] = key;
  }
  return { ...honours, counted: counted.slice(-MAX_COUNTED), latest };
}

const store = () => (typeof localStorage === "undefined" ? null : localStorage);

export function readChallengeArchive(accountId) {
  if (accountId) return normalizeArchive(getAccount(accountId)?.challengeArchive);
  try {
    return normalizeArchive(JSON.parse(store()?.getItem(GUEST_KEY) || "[]"));
  } catch {
    return [];
  }
}

/**
 * The honours ledger (B230 A1). Stored apart from the list: deleting a record, or capping the list, never lowers it. A device with no
 * ledger yet gets one derived from the list as it stands (not stored here; the first write below stores it, so nothing is lost by it).
 */
export function readHonours(accountId) {
  if (accountId) return normalizeHonours(getAccount(accountId)?.honours) || honoursFromArchive(readChallengeArchive(accountId));
  try {
    return normalizeHonours(JSON.parse(store()?.getItem(GUEST_HONOURS_KEY) || "null")) || honoursFromArchive(readChallengeArchive(null));
  } catch {
    return honoursFromArchive(readChallengeArchive(null));
  }
}

/** The list and its honours are written together (one account save), so a crash cannot leave a list with no ledger behind it. */
function persistChallengeArchive(accountId, list, honours) {
  if (accountId) {
    const account = getAccount(accountId);
    if (!account) return false;
    account.challengeArchive = list;
    account.honours = honours;
    return trySaveAccount(account);
  }
  const storage = store();
  if (!storage) return false;
  storage.setItem(GUEST_HONOURS_KEY, JSON.stringify(honours)); // ledger first: if the list write fails the honours are still safe
  storage.setItem(GUEST_KEY, JSON.stringify(list));
  return true;
}

/**
 * Idempotent per run: the same runId twice is a no-op (a double tap on "back to home" leaves one record) -- also
 * after a newer finish of the same kind replaced it, or it was deleted: the ledger's `counted`/`latest` pair
 * remembers it, so a re-fire neither resurrects the record nor double-counts its honours. The one re-entry that
 * must still write is a retry after a guest list write failed (ledger saved first, still pointing at this run as
 * latest). Entries without a runId (written before runId existed) still dedup on their storage id. Recording a
 * finish replaces the previous record of the same kind only; the other kind is untouched. Never throws;
 * `ok:false` means it could not be saved (the caller still clears the slot).
 */
export function recordChallengeArchive(accountId, entry) {
  if (!entry?.id) return { ok: false };
  const list = readChallengeArchive(accountId); // full legacy list: honours seeding below must see every record before the cap drops any
  if (list.some((e) => (entry.runId && e.runId === entry.runId) || e.id === entry.id)) {
    return { ok: true, changed: false, list };
  }
  const seeded = readHonours(accountId); // read BEFORE the list changes: a ledger that does not exist yet is seeded from the list as it was
  const key = keyOf(entry);
  if (key && seeded.counted.includes(key) && seeded.latest[kindOf(entry)] !== key) {
    return { ok: true, changed: false, list }; // already archived once and since replaced or deleted: stay gone
  }
  const next = capArchivePerKind(normalizeArchive([entry, ...list]));
  const honours = rememberArchived(foldRun(seeded, entry).honours, [entry, ...list], next);
  try {
    if (!persistChallengeArchive(accountId, next, honours)) return { ok: false };
  } catch {
    return { ok: false };
  }
  return { ok: true, changed: true, list: next };
}

/** Delete one record (runId, or the storage id for pre-runId records). Never throws. The write also caps a legacy
 * list to the latest per kind, after the ledger has been seeded from the full list, so deleting the sole record
 * of a kind leaves the other kind and every honour intact. */
export function deleteChallengeArchive(accountId, key) {
  if (!key) return { ok: false, changed: false, list: readChallengeArchive(accountId) };
  const list = readChallengeArchive(accountId);
  const kept = list.filter((e) => e.runId !== key && e.id !== key);
  if (kept.length === list.length) return { ok: true, changed: false, list };
  const seeded = readHonours(accountId); // deleting a record never takes its honour with it (a missing ledger is seeded from the list BEFORE the record goes)
  const next = capArchivePerKind(kept);
  const honours = rememberArchived(seeded, list, next);
  try {
    if (!persistChallengeArchive(accountId, next, honours)) return { ok: false, changed: false, list };
  } catch {
    return { ok: false, changed: false, list };
  }
  return { ok: true, changed: true, list: next };
}
