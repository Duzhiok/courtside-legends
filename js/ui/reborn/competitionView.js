// B160 C3: the "rotation" panel of the Reborn home. A closed <details> whose summary is the one line worth glancing at (role, target,
// recent minutes); open, it lists the real teammates at his position and the coach's reading of him. All numbers come from competition.js.
import { esc } from "../../core/html.js";
import { competitionNotes, competitionSummary, competitionView } from "../../reborn/competition.js";
import { absentTonight } from "../../reborn/availability.js";
import { rosterCards, rosterRows } from "../../reborn/rosters.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

export function competitionHtml({ reborn, rows, year, card, season = null, lang = "zh" } = {}) {
  if (!reborn || !card) return "";
  const teamRows = rosterRows(rows, reborn.player.teamId, year);
  // Who is really out in the next game (the same call the game makes), and the cards that will be dressed: the panel and the game agree.
  const out = new Set(season ? absentTonight(reborn, season, year, teamRows, card.id).map((r) => r.id) : []);
  const cards = [...rosterCards(rows, reborn.player.teamId, year).filter((c) => c.id !== card.id && !out.has(c.id)), card];
  const v = competitionView({ reborn, rows: teamRows, year, card, out, cards });
  const you = `<li class="reborn-rival-you"><b>${L("你", "You", lang)}</b> <small>${esc(v.you.pos)} · OVR ${v.you.ovr} · ${L("目标约 ", "target about ", lang)}${v.target}${L(" 分钟", " min", lang)}</small></li>`;
  const rivals = v.rivals.map((r) =>
    `<li><b>${esc(r.name)}</b> <small>${esc(r.pos)} · OVR ${r.ovr} · ${L("场均", "", lang)} ${r.mpg} ${L("分钟", "min a game", lang)}${r.same ? "" : L("（相邻位置）", " (neighbouring position)", lang)}${r.out ? L("（今晚缺阵）", " (out tonight)", lang) : ""}</small></li>`).join("");
  const notes = competitionNotes(v, lang).map((n) => `<p>${esc(n)}</p>`).join("");
  return `<details class="reborn-competition" data-testid="competition"><summary>${esc(competitionSummary(v, lang))}</summary>`
    + `<ul class="reborn-rivals">${you}${rivals}</ul>${notes}</details>`;
}
