// B160 C3: the "rotation" panel of the Reborn home. A closed <details> whose summary is the one line worth glancing at (role, target,
// recent minutes); open, it lists the real teammates at his position and the coach's reading of him. All numbers come from competition.js.
import { esc } from "../../core/html.js";
import { competitionNotes, competitionSummary, competitionView } from "../../reborn/competition.js";
import { absentTonight } from "../../reborn/availability.js";
import { rosterCards, rosterRows } from "../../reborn/rosters.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const read = (obj, key) => { try { return obj[key]; } catch { return undefined; } };
const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isName = (v) => typeof v === "string" && v.length > 0;

export function competitionHtml(params = {}) {
  // Corrupt input (B407): the panel states a role, a target and real rivals, so its headline facts
  // must be real — a record run/card, a finite trust, an integer year, a string team. Anything else
  // is the existing no-panel "". A corrupt rows/season/log only loses that part, never throws.
  if (!isRecord(params)) return "";
  const reborn = read(params, "reborn");
  const card = read(params, "card");
  const year = read(params, "year");
  const lang = read(params, "lang") ?? "zh";
  if (!isRecord(reborn) || !isRecord(card) || !Number.isInteger(year)) return "";
  const player = read(reborn, "player");
  if (!isRecord(player) || !isName(read(card, "id")) || !isName(read(card, "pos"))) return "";
  const teamId = read(player, "teamId");
  const trust = read(player, "coachTrust");
  if (!isName(teamId) || typeof trust !== "number" || !Number.isFinite(trust)) return "";
  const rawRows = read(params, "rows");
  const rows = Array.isArray(rawRows) ? rawRows : [];
  const rawSeason = read(params, "season");
  const season = isRecord(rawSeason) && Array.isArray(read(rawSeason, "games")) && Number.isInteger(read(rawSeason, "index")) ? rawSeason : null;
  const rawLog = read(player, "seasonLog");
  const seasonLog = Array.isArray(rawLog) ? rawLog.filter(isRecord) : [];
  let v;
  try {
    const run = { ...reborn, player: { ...player, seasonLog } };
    const teamRows = rosterRows(rows, teamId, year);
    // Who is really out in the next game (the same call the game makes), and the cards that will be dressed: the panel and the game agree.
    const out = new Set(season ? absentTonight(run, season, year, teamRows, card.id).map((r) => r.id) : []);
    const cards = [...rosterCards(rows, teamId, year).filter((c) => c.id !== card.id && !out.has(c.id)), card];
    v = competitionView({ reborn: run, rows: teamRows, year, card, out, cards });
  } catch {
    return ""; // an unreadable row/card deep in the data degrades to no panel, not a throw
  }
  const you = `<li class="reborn-rival-you"><b>${L("你", "You", lang)}</b> <small>${esc(v.you.pos)} · OVR ${v.you.ovr} · ${L("目标约 ", "target about ", lang)}${v.target}${L(" 分钟", " min", lang)}</small></li>`;
  const rivals = v.rivals.map((r) =>
    `<li><b>${esc(r.name)}</b> <small>${esc(r.pos)} · OVR ${r.ovr} · ${L("场均", "", lang)} ${r.mpg} ${L("分钟", "min a game", lang)}${r.same ? "" : L("（相邻位置）", " (neighbouring position)", lang)}${r.out ? L("（今晚缺阵）", " (out tonight)", lang) : ""}</small></li>`).join("");
  const notes = competitionNotes(v, lang).map((n) => `<p>${esc(n)}</p>`).join("");
  return `<details class="reborn-competition" data-testid="competition"><summary>${esc(competitionSummary(v, lang))}</summary>`
    + `<ul class="reborn-rivals">${you}${rivals}</ul>${notes}</details>`;
}
