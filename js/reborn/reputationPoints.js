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

/**
 * The readout: the five facts the account page renders. `level` is the
 * levelSnapshot the page already shows (so the level fact can never disagree
 * with the level card); `archive` is the normalized challenge archive
 * (readChallengeArchive); `coach` is the career root's coach, or null when
 * that save is not this account's to read. A fact with no stored source is
 * null — never a guessed zero.
 */
export function rpReadout({ level = null, account = null, archive = [], honours = null, coach = null } = {}) {
  const levelFact = level && Number.isFinite(level.level)
    ? { level: level.level, title: level.title ?? null, titleEn: level.titleEn ?? null }
    : null;
  const legacy = coach ? buildLegacy(coach) : null;
  const coachLegacy = legacy && legacy.seasons > 0 ? { score: legacy.score, tier: legacy.tier } : null;
  const list = Array.isArray(archive) ? archive : [];
  // B230 A1: the honours ledger is the source (it survives deleting a record and capping the list); the list is only the fallback for a caller that has no ledger
  const fromLedger = goldTitlesOf(honours);
  const titles = fromLedger !== null
    ? fromLedger
    : list.length
      ? list.filter((e) => e?.kind === "career" && e?.outcome === "champion").length
      : null;
  const rebornEnds = retiredCount(account);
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
  const levelPart = r?.level
    ? `Lv.${r.level.level} ${(en ? r.level.titleEn || r.level.title : r.level.title || r.level.titleEn) || ""}`.trim()
    : `${en ? "Account level" : "账号等级"}${sep}${noRecord}`;
  const legacyPart = r?.coachLegacy
    ? `${en ? "Coaching legacy" : "教练生涯"}${sep}${LEGACY_TIERS[r.coachLegacy.tier]?.[en ? "labelEn" : "label"] || r.coachLegacy.tier}`
    : `${en ? "Coaching legacy" : "教练生涯"}${sep}${noRecord}`;
  const goldPart = r?.goldTitles == null
    ? `${en ? "Gold Challenge titles" : "金币挑战赛夺冠"}${sep}${noRecord}`
    : `${en ? "Gold Challenge titles" : "金币挑战赛夺冠"} ×${r.goldTitles}`;
  const rebornPart = r?.rebornEnds == null
    ? `${en ? "Reborn careers ended" : "Reborn 生涯终结"}${sep}${noRecord}`
    : `${en ? "Reborn careers ended" : "Reborn 生涯终结"} ×${r.rebornEnds}`;
  return `${en ? "Hall Points readout: " : "殿堂积分读数："}${[levelPart, legacyPart, goldPart, rebornPart].join(" · ")}`;
}
