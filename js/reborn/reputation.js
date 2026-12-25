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
const cleanHonor = (h) => ({ year: Number.isFinite(h?.year) ? h.year : null, teamId: typeof h?.teamId === "string" ? h.teamId : null });
const byYear = (a, b) => (a.year ?? 0) - (b.year ?? 0);
const honorFacts = (list) => (Array.isArray(list) ? list : []).filter((h) => h && typeof h === "object").map(cleanHonor).sort(byYear);

/**
 * The reputation readout: the facts the player card and the panel both
 * render. `firsts` are the #13 firsts (kind "first"); `totals` the career
 * sums over the log; `rivals` the active rivals with their head-to-head.
 */
export function reputationReadout(reborn) {
  const trust = Number.isFinite(reborn?.player?.coachTrust) ? reborn.player.coachTrust : TRUST_START;
  const role = roleForTrust(trust);
  const year = Number.isFinite(reborn?.player?.seasonYear) ? reborn.player.seasonYear : null;
  const rivals = activeRivals(rivalryLedger(reborn), year).map((r) => ({
    name: typeof r.name === "string" ? r.name : "",
    nameEn: typeof r.nameEn === "string" && r.nameEn ? r.nameEn : (typeof r.name === "string" ? r.name : ""),
    ...headToHead(r),
  }));
  // A malformed honours field on an old save reads as none (honors.js itself
  // assumes an array); the readout never crashes on a save it does not own.
  const honors = (Array.isArray(reborn?.honors) ? reborn.honors : []).filter((h) => h && typeof h === "object");
  const milestones = milestonesFor(reborn);
  return {
    role,
    championships: honorFacts(championships({ ...reborn, honors })),
    finalsLosses: honorFacts(honors.filter((h) => h?.type === "finalist")),
    firsts: milestones.filter((m) => m?.kind === "first"),
    totals: careerTotals(reborn),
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
