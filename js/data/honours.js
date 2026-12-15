/**
 * B230 A1 -- the gold-challenge honours ledger. Pure: no storage, no clock.
 *
 * Why it exists: the only trace of past titles was the history list (`challengeArchive`, once capped at 20, and the player can delete a
 * record). "Keep just the latest result per mode" and "delete this record" must not take the player's honours with them, so the
 * honours are counted ONCE, here, and the list becomes a view. A run is folded in at most once (by runId, or by the record id of
 * an old record), so the same run twice, a rebuild from the list, or a double tap never double counts.
 *
 * Honest limit: a ledger seeded from an existing list can only see what the list still holds (<= 20 records). Titles that were
 * already pushed out of that list before this ledger existed are gone and are not guessed back.
 *
 * Only gold-challenge runs (kind "career") count as honours. Duel games have no champion and are not honours; the archive
 * writer still remembers their ids here (`counted` + `latest`, B230 final step) so a superseded duel cannot resurrect either.
 */

export const HONOURS_VERSION = 1;
/** runIds remembered for idempotency. Plenty for a double tap / re-read; an older id re-appearing after this is not a real case. */
export const MAX_COUNTED = 300;
const MAX_TIERS = 8;
const TIER_KEY = /^[a-z0-9_]{1,20}$/;

const count = (n) => Math.max(0, Math.round(Number(n) || 0));
const tierSlot = () => ({ runs: 0, titles: 0, bestRound: 0 });

export function emptyHonours() {
  // `latest`: the runId/id of the one kept archive record per kind (B230 final step). Together with `counted` it tells
  // "already archived and since replaced/deleted" (a re-fire must stay a no-op) apart from "archived but the guest list
  // write failed" (the retry must still land). Optional in stored v1 ledgers: older ones read back with {}.
  return { v: HONOURS_VERSION, counted: [], latest: {}, runs: 0, titles: 0, finals: 0, bestRound: 0, bestRecord: null, byTier: {} };
}

function normalizeLatest(raw) {
  const latest = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const kind of ["career", "duel"]) if (typeof raw[kind] === "string" && raw[kind]) latest[kind] = raw[kind];
  }
  return latest;
}

function normalizeRecord(r) {
  if (!r || typeof r !== "object") return null;
  const wins = count(r.wins);
  const losses = count(r.losses);
  return wins + losses > 0 ? { wins, losses } : null;
}

/** Whatever is stored, only a well-formed ledger comes back (storage is user-editable). Anything else is "no ledger", which the caller rebuilds from the list. */
export function normalizeHonours(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || raw.v !== HONOURS_VERSION) return null;
  // the two counts are the ledger's whole point: junk in them is not 'zero titles', it is 'this ledger cannot be trusted' (the caller rebuilds from the list)
  for (const k of ["runs", "titles"]) if (typeof raw[k] !== "number" || !Number.isFinite(raw[k]) || raw[k] < 0) return null;
  const byTier = {};
  for (const [tier, slot] of Object.entries(raw.byTier && typeof raw.byTier === "object" ? raw.byTier : {})) {
    if (!TIER_KEY.test(tier) || Object.keys(byTier).length >= MAX_TIERS || !slot || typeof slot !== "object") continue;
    byTier[tier] = { runs: count(slot.runs), titles: count(slot.titles), bestRound: count(slot.bestRound) };
  }
  const counted = (Array.isArray(raw.counted) ? raw.counted : []).filter((k) => typeof k === "string" && k).slice(-MAX_COUNTED);
  return {
    v: HONOURS_VERSION,
    counted,
    latest: normalizeLatest(raw.latest),
    runs: count(raw.runs),
    titles: count(raw.titles),
    finals: count(raw.finals),
    bestRound: count(raw.bestRound),
    bestRecord: normalizeRecord(raw.bestRecord),
    byTier,
  };
}

/** The better of two records: more wins, then fewer losses. */
function betterRecord(a, b) {
  if (!b) return a;
  if (!a) return b;
  if (b.wins !== a.wins) return b.wins > a.wins ? b : a;
  return b.losses < a.losses ? b : a;
}

const keyOf = (entry) => (typeof entry?.runId === "string" && entry.runId ? entry.runId : typeof entry?.id === "string" ? entry.id : null);

/** Fold one finished run in. `changed:false` when it was not a gold-challenge run or was already counted. Never mutates its input. */
export function foldRun(honours, entry) {
  const base = normalizeHonours(honours) || emptyHonours();
  const key = keyOf(entry);
  if (!key || entry?.kind !== "career" || (entry.outcome !== "champion" && entry.outcome !== "eliminated")) return { honours: base, changed: false };
  if (base.counted.includes(key)) return { honours: base, changed: false };
  const champion = entry.outcome === "champion";
  const round = count(entry.round);
  const tier = TIER_KEY.test(String(entry.tier)) ? String(entry.tier) : "gold";
  const byTier = { ...base.byTier };
  // an unexpected extra tier still counts in the totals; it just has no row of its own
  if (byTier[tier] || Object.keys(byTier).length < MAX_TIERS) {
    const slot = { ...(byTier[tier] || tierSlot()) };
    slot.runs += 1;
    if (champion) slot.titles += 1;
    slot.bestRound = Math.max(slot.bestRound, round);
    byTier[tier] = slot;
  }
  return {
    changed: true,
    honours: {
      v: HONOURS_VERSION,
      counted: [...base.counted, key].slice(-MAX_COUNTED),
      latest: { ...base.latest, career: key }, // folding happens in play order (live, or oldest-first when seeding), so the last fold is the kept record
      runs: base.runs + 1,
      titles: base.titles + (champion ? 1 : 0),
      finals: base.finals + (entry.finals || champion ? 1 : 0), // a title is a finals win
      bestRound: Math.max(base.bestRound, round),
      bestRecord: betterRecord(base.bestRecord, normalizeRecord(entry)),
      byTier,
    },
  };
}

/** Seed a ledger from an existing history list (newest first, as stored): oldest folded first so the order matches real play. */
export function honoursFromArchive(list) {
  let honours = emptyHonours();
  for (const entry of [...(Array.isArray(list) ? list : [])].reverse()) honours = foldRun(honours, entry).honours;
  return honours;
}

/** Gold-challenge titles, or null when the ledger has seen no run at all (a blank must never read as a zero). */
export function goldTitles(honours) {
  const h = normalizeHonours(honours);
  return h && h.runs > 0 ? h.titles : null;
}
