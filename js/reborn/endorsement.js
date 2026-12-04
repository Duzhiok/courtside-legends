/**
 * Player Reborn endorsement (#14, S1 first slice, ?exp=endorse).
 *
 * The player's market face, as a pure readout: his market value (the gold
 * price of "himself" plus the fiction salary the market already puts on
 * his card) and the endorsement tier this season's play qualifies him for
 * (local / regional / national). Nothing is issued, nothing is stored,
 * nothing is settled: no money, no deal, no timeline event. A rookie with
 * nothing yet shows his market value + role only — never a fabricated
 * deal. An old save missing a field reads as the honest default (no
 * honours, no log, no card → the value is omitted, never a crash).
 * Read-only: this module never writes to `reborn`.
 *
 * The tier uses the S0 candidate gates (scripts/measure/endorsement-s0.mjs
 * GATES) MINUS their standout clauses: the standout count is not persisted
 * anywhere the card can read. The fragments ledger keeps only the last 12
 * paid games (fragments.js HISTORY), and the season log keeps each game's
 * game score with the POST-game role — while the live rule uses the
 * pre-game role and drops the standout when rivalry-win + duel-win both
 * fire under the 2-per-game cap. Re-deriving a count from the log would
 * disagree with the live count, so S1 does not fabricate one: the tier is
 * computed from persisted signals only (10-pt games, 20-pt games,
 * honours). On the 6 S0 seasons the tiers come out the same (regional 6/6
 * via finalist, national 0/6, local 0/6), because the only standout-driven
 * qualification also cleared on honours.
 *
 * The market value is read the way S0 measured it: the hero's own card —
 * the roster row for his cardId, or the generated prospect for a fictional
 * draw — through playerPrice (gold price) and marketMeta (fiction salary /
 * league avg / salaryMult). estimateMarketContract is not exported, so the
 * numbers are parsed out of marketMeta's verbatim text, never re-derived.
 * No cleaner exported accessor exists.
 *
 * NOT in this slice: the fiction-$ deals and the season settle (S2), the
 * real gold payouts (S3) — both wait on the owner Q1–Q8.
 */
import { roleForTrust, ROLE_LABEL, TRUST_START } from "./trust.js";
import { playerPrice, marketMeta } from "../data/intangibles.js";

// S0 candidate gates, standout clauses dropped (see the header): a season
// qualifies for the highest tier whose gate it clears, from persisted
// signals only.
const GATES = {
  local: (s) => s.pts10 >= 10,
  regional: (s) => s.pts20 >= 5 || s.finalist > 0,
  national: (s) => s.champion > 0 || s.pts20 >= 15,
};

const TIER_LABEL = {
  local: { zh: "本地代言", en: "Local endorsement" },
  regional: { zh: "区域代言", en: "Regional endorsement" },
  national: { zh: "全国代言", en: "National endorsement" },
};

/** Parse "Est. salary 1.3M (league avg 2.4M · 0.56×)" into dollars + mult (S0's parseMarketMeta). */
function parseMarketMeta(text) {
  const sal = String(text || "").match(/salary ([\d.]+)(M|K)/);
  const avgM = String(text || "").match(/league avg ([\d.]+)(M|K)/);
  const mult = String(text || "").match(/· ([\d.]+)×/);
  const toDollars = (m) => (m ? parseFloat(m[1]) * (m[2] === "M" ? 1e6 : 1e3) : 0);
  return { salaryEst: toDollars(sal), leagueAvg: toDollars(avgM), mult: mult ? parseFloat(mult[1]) : 0 };
}

/** The hero's own card: the roster row for his cardId, or the generated prospect for a fictional draw (S0's fallback). */
function heroCard(reborn, rows) {
  const cardId = reborn?.identity?.cardId;
  if (cardId && Array.isArray(rows)) {
    const row = rows.find((p) => p?.id === cardId);
    if (row) return row;
  }
  return reborn?.identity?.generated || null;
}

/** The market value, or null when no card resolves or the salary text does not parse (never a crash, never a guess). */
function marketValue(reborn, rows) {
  const card = heroCard(reborn, rows);
  if (!card) return null;
  const parsed = parseMarketMeta(marketMeta(card, "en"));
  if (!(parsed.salaryEst > 0) || !(parsed.mult > 0)) return null;
  return { goldPrice: playerPrice(card), ...parsed, metaZh: marketMeta(card, "zh"), metaEn: marketMeta(card, "en") };
}

/**
 * The endorsement readout: the facts the player card renders. `signals`
 * are this season's persisted story signals (regular-season games only,
 * the same scope S0 measured the gates on); `tier` the highest gate they
 * clear, or null. An old save without a season year reads the whole log
 * and all honours — the season scope is unknown, not zero.
 */
export function endorsementReadout(reborn, rows) {
  const trust = Number.isFinite(reborn?.player?.coachTrust) ? reborn.player.coachTrust : TRUST_START;
  const role = roleForTrust(trust);
  const year = Number.isFinite(reborn?.player?.seasonYear) ? reborn.player.seasonYear : null;
  const log = (Array.isArray(reborn?.player?.seasonLog) ? reborn.player.seasonLog : [])
    .filter((e) => e && !e.po && (year === null || e.year === year));
  const honors = (Array.isArray(reborn?.honors) ? reborn.honors : [])
    .filter((h) => h && (year === null || h.year === year));
  const signals = {
    pts10: log.filter((e) => (e.pts || 0) >= 10).length,
    pts20: log.filter((e) => (e.pts || 0) >= 20).length,
    champion: honors.filter((h) => h.type === "champion").length,
    finalist: honors.filter((h) => h.type === "finalist").length,
  };
  const tier = GATES.national(signals) ? "national" : GATES.regional(signals) ? "regional" : GATES.local(signals) ? "local" : null;
  return { role, market: marketValue(reborn, rows), signals, tier };
}

/**
 * One line for the identity card: the role always, the market value when
 * the card resolves, then the tier with the signals that qualified him —
 * only what exists. A rookie with nothing yet is just his role + value:
 * "代言：垃圾时间 · 身价 ¤115 · 估年薪 1.3M（当季均薪 2.4M · 0.56×）".
 */
export function endorsementLine(reborn, lang = "zh", rows) {
  const r = endorsementReadout(reborn, rows);
  const en = lang === "en";
  const roleLabel = ROLE_LABEL[r.role]?.[en ? "en" : "zh"] || r.role;
  const parts = [roleLabel];
  if (r.market) {
    parts.push(en ? `Worth ¤${r.market.goldPrice}` : `身价 ¤${r.market.goldPrice}`);
    parts.push(en ? r.market.metaEn : r.market.metaZh);
  }
  if (r.tier) {
    parts.push(TIER_LABEL[r.tier][en ? "en" : "zh"]);
    if (r.signals.pts10 > 0) parts.push(en ? `10-pt games ${r.signals.pts10}` : `10分场 ${r.signals.pts10}`);
    if (r.signals.pts20 > 0) parts.push(en ? `20-pt games ${r.signals.pts20}` : `20分场 ${r.signals.pts20}`);
    if (r.signals.champion > 0) parts.push(en ? `Champion ×${r.signals.champion}` : `总冠军 ×${r.signals.champion}`);
    if (r.signals.finalist > 0) parts.push(en ? `Finals loss ×${r.signals.finalist}` : `总决赛落败 ×${r.signals.finalist}`);
  }
  return (en ? "Endorsement: " : "代言：") + parts.join(" · ");
}
