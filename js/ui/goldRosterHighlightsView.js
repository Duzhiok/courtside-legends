// B183 slice 8: gold roster-card highlights reader. Read-only panel for the last-five rows
// slice 3 stored on the run/save copy of each card (`career.team.players[].highlights`).
// Audit: the market roster (renderMarketRoster/marketOwnedCard) is the one gold surface that
// already receives those save-copy cards — the scout board only carries slim starter names,
// and collection/base-library cards never carry rows. The owned cards themselves are
// drag/drop + sell-button + position-editor heavy, so the panel sits after the position rows
// in the same roster box, outside every draggable card: expanding it cannot start a drag,
// hit a sell button, or disturb a position editor. No new storage, no writes.
import { esc } from "../core/html.js";
import { cleanHighlights } from "../engine/highlights.js";
import { highlightLineHtml } from "./reborn/highlightView.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

/**
 * The gold roster's last-five highlights, or null when they must not be shown.
 * Ownership mirrors slice 3's player-detail reader: the caller passes the session save's
 * visibility (`visible: !sessionHidden()` in app.js), so another account's or the guest's
 * run is never read. Duel / ranked / any kind other than "career" never shows gold rows.
 * Rows read through cleanHighlights (cap five, stored order, corrupt rows dropped, never thrown on).
 */
export function goldRosterHighlightsOf(career, { visible = false } = {}) {
  if (!visible || career?.kind !== "career") return null;
  const players = career.team?.players;
  if (!Array.isArray(players)) return null;
  return players.filter((p) => p && typeof p === "object").map((p) => ({
    id: p.id, name: p.name, nameEn: p.nameEn,
    pos: typeof (p.playPos || p.pos) === "string" ? (p.playPos || p.pos) : "",
    rows: cleanHighlights(p.highlights),
  }));
}

/** One expandable entry per roster player: facts first, type name second (shared row renderer), honest empty state. */
export function goldRosterHighlightsHtml(career, { visible = false, lang = "zh" } = {}) {
  const roster = goldRosterHighlightsOf(career, { visible });
  if (!roster?.length) return "";
  const men = roster.map((p) => {
    const name = esc(lang === "en" ? p.nameEn || p.name : p.name);
    const body = p.rows.length
      ? `<ul class="gold-highlights">${p.rows.map((h) => highlightLineHtml(h, lang)).join("")}</ul>`
      : `<p class="tiny gold-highlights-empty">${L("还没有记录——打完第一场后开始记。", "No games recorded yet — recording starts after the first game.", lang)}</p>`;
    return `<details data-testid="gold-roster-highlight" data-card="${esc(p.id)}"><summary>${name}${p.pos ? ` · ${esc(p.pos)}` : ""}</summary>${body}</details>`;
  }).join("");
  return `<details class="gold-roster-highlights" data-testid="gold-roster-highlights"><summary>${L("阵容最近五场（金币晋级赛）", "Roster's last five games (Gold Ladder)", lang)}</summary>${men}</details>`;
}
