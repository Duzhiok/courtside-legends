// B160 C3: the "rotation" panel of the Reborn home. A closed <details> whose summary is the one line worth glancing at (role, target,
// recent minutes); open, it lists the real teammates at his position and the coach's reading of him. All numbers come from competition.js.
import { esc } from "../../core/html.js";
import { competitionNotes, competitionSummary, competitionView } from "../../reborn/competition.js";
import { rosterRows } from "../../reborn/rosters.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

export function competitionHtml({ reborn, rows, year, card, lang = "zh" } = {}) {
  if (!reborn || !card) return "";
  const v = competitionView({ reborn, rows: rosterRows(rows, reborn.player.teamId, year), year, card });
  const you = `<li class="reborn-rival-you"><b>${L("你", "You", lang)}</b> <small>${esc(v.you.pos)} · OVR ${v.you.ovr} · ${L("目标约 ", "target about ", lang)}${v.target}${L(" 分钟", " min", lang)}</small></li>`;
  const rivals = v.rivals.map((r) =>
    `<li><b>${esc(r.name)}</b> <small>${esc(r.pos)} · OVR ${r.ovr} · ${L("场均", "", lang)} ${r.mpg} ${L("分钟", "min a game", lang)}${r.same ? "" : L("（相邻位置）", " (neighbouring position)", lang)}</small></li>`).join("");
  const notes = competitionNotes(v, lang).map((n) => `<p>${esc(n)}</p>`).join("");
  return `<details class="reborn-competition" data-testid="competition"><summary>${esc(competitionSummary(v, lang))}</summary>`
    + `<ul class="reborn-rivals">${you}${rivals}</ul>${notes}</details>`;
}
