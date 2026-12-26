/**
 * Player Reborn reputation (#12, S1 first slice, ?exp=rep).
 *
 * The player's public face, as a pure readout: his role, his honours, his
 * milestones and his rivals — facts that already exist, composed into one
 * line about who he is now. Nothing is stored, nothing is settled, nothing
 * changes a rating, trust or a game. A rookie with nothing yet shows his
 * role only — never fabricated fame. An old save missing a field reads as
 * the honest default (camp trust, no honours, no log, no rivals), never a
 * crash. Read-only: this module never writes to `reborn`.
 *
 * NOT in this slice: the 0–100 field and the season settle (S2), media
 * timeline events and the fan count (S3) — both wait on the owner Q1–Q8.
 */
import { roleForTrust, ROLE_LABEL, TRUST_START } from "./trust.js";
import { championships } from "./honors.js";
import { careerTotals, milestonesFor } from "./milestones.js";
import { activeRivals, headToHead, rivalryLedger } from "./rivalry.js";

// B339: corrupt honours entries (null/non-object, string/NaN year,
// non-string team) read as missing facts, never a crash or a fabricated year.
// B385: arrays are not records — an array carrying player/honour/log/rival
// fields is corrupt input, not a save; corrupt log/rival entries are
// pre-cleaned here so the milestones/rivalry derives never throw on them
// or coerce string/Infinity/negative numbers into fabricated facts.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const cleanHonor = (h) => ({
  year: Number.isInteger(h?.year) && h.year > 0 ? h.year : null,
  teamId: typeof h?.teamId === "string" && h.teamId ? h.teamId : null,
});
const byYear = (a, b) => (a.year ?? 0) - (b.year ?? 0);
const honorFacts = (list) => (Array.isArray(list) ? list : []).filter(isRecord).map(cleanHonor).sort(byYear);

const countOr0 = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
/** One season-log line with only real numbers/flags; corrupt fields read as absent/zero. */
const cleanLogEntry = (e) => {
  const out = {
    ...e,
    min: Number.isFinite(e.min) && e.min >= 0 ? e.min : 0,
    pts: countOr0(e.pts), reb: countOr0(e.reb), ast: countOr0(e.ast), stl: countOr0(e.stl), blk: countOr0(e.blk),
    started: e.started === true,
    won: e.won === true,
    po: isRecord(e.po) ? e.po : null,
  };
  if (!Number.isInteger(out.year)) delete out.year;
  if (!Number.isInteger(out.game)) delete out.game;
  if (typeof out.opp !== "string") delete out.opp;
  return out;
};
/** One rival with a real name and only decided meetings (boolean `won`). */
const cleanRival = (r) => ({
  ...r,
  since: isRecord(r.since) ? { ...r.since, year: Number.isInteger(r.since.year) ? r.since.year : undefined } : undefined,
  games: (Array.isArray(r.games) ? r.games : [])
    .filter((g) => isRecord(g) && typeof g.won === "boolean")
    .map((g) => ({ ...g, year: Number.isInteger(g.year) ? g.year : undefined })),
});

/**
 * The reputation readout: the facts the player card and the panel both
 * render. `firsts` are the #13 firsts (kind "first"); `totals` the career
 * sums over the log; `rivals` the active rivals with their head-to-head.
 */
export function reputationReadout(reborn) {
  const root = isRecord(reborn) ? reborn : {};
  const player = isRecord(root.player) ? root.player : {};
  const trust = Number.isFinite(player.coachTrust) ? player.coachTrust : TRUST_START;
  const role = roleForTrust(trust);
  const year = Number.isInteger(player.seasonYear) ? player.seasonYear : null;
  const ledger = rivalryLedger(root);
  const cleanRivals = ledger.rivals
    .filter((r) => isRecord(r) && ((typeof r.name === "string" && r.name) || (typeof r.nameEn === "string" && r.nameEn)))
    .map(cleanRival);
  const rivals = activeRivals({ ...ledger, rivals: cleanRivals }, year).map((r) => ({
    name: typeof r.name === "string" && r.name ? r.name : r.nameEn,
    nameEn: typeof r.nameEn === "string" && r.nameEn ? r.nameEn : r.name,
    ...headToHead(r),
  }));
  // A malformed honours field on an old save reads as none (honors.js itself
  // assumes an array); the readout never crashes on a save it does not own.
  const honors = (Array.isArray(root.honors) ? root.honors : []).filter(isRecord);
  // The milestones/totals derives assume record log entries and a record
  // playoffs shape; hand them a pre-cleaned copy (valid saves unchanged).
  const clean = {
    ...root,
    player: { ...player, seasonLog: (Array.isArray(player.seasonLog) ? player.seasonLog : []).filter(isRecord).map(cleanLogEntry) },
    honors,
    playoffs: isRecord(root.playoffs) && Array.isArray(root.playoffs.series)
      ? { ...root.playoffs, series: root.playoffs.series.filter(isRecord) }
      : undefined,
  };
  const milestones = milestonesFor(clean);
  return {
    role,
    championships: honorFacts(championships(clean)),
    finalsLosses: honorFacts(honors.filter((h) => h?.type === "finalist")),
    firsts: milestones.filter((m) => m?.kind === "first"),
    totals: careerTotals(clean),
    rivals,
  };
}

const yearsOf = (list) => list.map((h) => h.year).filter((y) => Number.isFinite(y));

/**
 * One line for the identity card: the role always, then only what exists —
 * titles, Finals losses, career totals, rivals. A rookie with nothing yet
 * is just his role: "声望：垃圾时间".
 */
export function reputationLine(reborn, lang = "zh") {
  const r = reputationReadout(reborn);
  const en = lang === "en";
  const roleLabel = ROLE_LABEL[r.role]?.[en ? "en" : "zh"] || r.role;
  const parts = [roleLabel];
  if (r.championships.length) {
    const years = yearsOf(r.championships);
    parts.push(en
      ? `Champion ×${r.championships.length}${years.length ? ` (${years.join(", ")})` : ""}`
      : `总冠军 ×${r.championships.length}${years.length ? `（${years.join("、")}）` : ""}`);
  }
  if (r.finalsLosses.length) {
    parts.push(en ? `Finals loss ×${r.finalsLosses.length}` : `总决赛落败 ×${r.finalsLosses.length}`);
  }
  if (r.totals.games > 0) {
    parts.push(en ? `${r.totals.games} career games, ${r.totals.pts} pts` : `生涯 ${r.totals.games} 场 ${r.totals.pts} 分`);
  }
  for (const rival of r.rivals) {
    const name = en ? rival.nameEn : rival.name;
    parts.push(en ? `rival ${name} (${rival.wins}-${rival.losses})` : `宿敌${name}（${rival.wins}胜${rival.losses}负）`);
  }
  return (en ? "Reputation: " : "声望：") + parts.join(" · ");
}
