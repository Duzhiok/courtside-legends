/**
 * B115④ reputation points (RP), S1 first slice, ?exp=rp.
 *
 * The account's hall line, as a pure derived readout: his account level +
 * title, his coach legacyScore tier, his gold-challenge title count and his
 * finished Reborn careers — facts that already exist, composed into one line
 * about how far he has played. Nothing is stored, nothing is settled, no RP
 * total, no RP number that could be mistaken for currency, no tier or grade
 * of its own (Q5 title-collision and Q6 number-vs-tier are UNANSWERED — the
 * readout shows the five facts and stops). A fresh account shows Lv.1 plus
 * honest "no record" lines — never a fabricated history. An old save missing
 * a field reads as no record, never a crash. Read-only: this module never
 * writes to the account, the archive, or the career root.
 *
 * Where each fact comes from (design §2, verified against the code):
 * - level + title: the levelSnapshot the account page already renders
 *   (js/data/accountLevel.js: levelForTotalXp + TITLE_TABLE).
 * - coach legacy tier: buildLegacy(root.coach) (js/career/legacy.js), tier
 *   scale 15/35/55/80 (js/career/balance.js LEGACY_TIER_MIN). A coach with
 *   no finished season has no legacy — never the "brief" tier for a career
 *   that never happened.
 * - gold-challenge titles: account.challengeArchive (B50), kind "career" +
 *   outcome "champion" (all ladder tiers: gold / playoff15 / champ7, plus
 *   the custom-bracket variant). The archive only holds runs finished after
 *   B50, so an empty archive is "no record", not zero titles; a non-empty
 *   archive with no champions is an honest zero.
 * - Reborn career ends: the account's retired-heroes list, read through
 *   the `retiredCount` accessor (js/reborn/retirement.js — the field itself
 *   is that module's store, and only it touches it directly). The count is
 *   null while the account has never recorded a retirement, never zero.
 *
 * NOT in this slice: rp.total and the settle points (S2), the RP shop (S3)
 * — both wait on the owner Q1–Q8.
 */
import { buildLegacy, LEGACY_TIERS } from "../career/legacy.js";
import { retiredCount } from "./retirement.js";
import { goldTitles as goldTitlesOf } from "../data/honours.js";

const NO_RECORD = { zh: "无记录", en: "No record" };

// B385: corrupt-input guards — arrays are not records, counts/levels are
// real non-negative integers, titles are real strings, and a legacy tier
// is an own key of LEGACY_TIERS. Anything else reads as no record, never
// a coerced/fabricated level, tier or count.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;
const countOr0 = (v) => (isCount(v) ? v : 0);
const cleanLevel = (level) => (isRecord(level) && Number.isInteger(level.level) && level.level > 0
  ? {
    level: level.level,
    title: typeof level.title === "string" ? level.title : null,
    titleEn: typeof level.titleEn === "string" ? level.titleEn : null,
  }
  : null);

/**
 * The readout: the five facts the account page renders. `level` is the
 * levelSnapshot the page already shows (so the level fact can never disagree
 * with the level card); `archive` is the normalized challenge archive
 * (readChallengeArchive); `coach` is the career root's coach, or null when
 * that save is not this account's to read. A fact with no stored source is
 * null — never a guessed zero.
 */
export function rpReadout(input = {}) {
  const { level = null, account = null, archive = [], honours = null, coach = null } = isRecord(input) ? input : {};
  const levelFact = cleanLevel(level);
  // buildLegacy coerces string/NaN stint numbers; hand it only real counts.
  const legacy = isRecord(coach)
    ? buildLegacy({
      reputation: Number.isFinite(coach.reputation) ? coach.reputation : 0,
      stints: (Array.isArray(coach.stints) ? coach.stints : []).filter(isRecord).map((s) => ({
        ...s,
        seasons: countOr0(s.seasons), wins: countOr0(s.wins),
        losses: countOr0(s.losses), championships: countOr0(s.championships),
      })),
    })
    : null;
  const coachLegacy = legacy && legacy.seasons > 0 && Number.isFinite(legacy.score) && Object.hasOwn(LEGACY_TIERS, legacy.tier)
    ? { score: legacy.score, tier: legacy.tier }
    : null;
  const list = Array.isArray(archive) ? archive : [];
  // B230 A1: the honours ledger is the source (it survives deleting a record and capping the list); the list is only the fallback for a caller that has no ledger
  const fromLedger = goldTitlesOf(honours);
  const titles = isCount(fromLedger)
    ? fromLedger
    : list.length
      ? list.filter((e) => isRecord(e) && e.kind === "career" && e.outcome === "champion").length
      : null;
  const ends = retiredCount(isRecord(account) ? account : null);
  const rebornEnds = isCount(ends) ? ends : null;
  return { level: levelFact, coachLegacy, goldTitles: titles, rebornEnds };
}

/**
 * One line for the account page: the level always, then only what exists —
 * the coach legacy tier, the title count, the finished Reborn careers.
 * A fact with no record says so out loud ("无记录"), so a blank never reads
 * as a zero and a zero never reads as a blank.
 */
export function rpLine(r, lang = "zh") {
  const en = lang === "en";
  const noRecord = NO_RECORD[en ? "en" : "zh"];
  const sep = en ? ": " : "：";
  const root = isRecord(r) ? r : {};
  const level = cleanLevel(root.level);
  const levelPart = level
    ? `Lv.${level.level} ${(en ? level.titleEn || level.title : level.title || level.titleEn) || ""}`.trim()
    : `${en ? "Account level" : "账号等级"}${sep}${noRecord}`;
  const tier = isRecord(root.coachLegacy) && typeof root.coachLegacy.tier === "string" && Object.hasOwn(LEGACY_TIERS, root.coachLegacy.tier)
    ? root.coachLegacy.tier
    : null;
  const legacyPart = tier
    ? `${en ? "Coaching legacy" : "教练生涯"}${sep}${LEGACY_TIERS[tier][en ? "labelEn" : "label"]}`
    : `${en ? "Coaching legacy" : "教练生涯"}${sep}${noRecord}`;
  const goldPart = !isCount(root.goldTitles)
    ? `${en ? "Gold Challenge titles" : "金币挑战赛夺冠"}${sep}${noRecord}`
    : `${en ? "Gold Challenge titles" : "金币挑战赛夺冠"} ×${root.goldTitles}`;
  const rebornPart = !isCount(root.rebornEnds)
    ? `${en ? "Reborn careers ended" : "Reborn 生涯终结"}${sep}${noRecord}`
    : `${en ? "Reborn careers ended" : "Reborn 生涯终结"} ×${root.rebornEnds}`;
  return `${en ? "Hall Points readout: " : "殿堂积分读数："}${[levelPart, legacyPart, goldPart, rebornPart].join(" · ")}`;
}
