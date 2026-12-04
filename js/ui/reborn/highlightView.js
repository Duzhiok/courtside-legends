// B183 / B3: the hero's last five games, one line each, on the Reborn home: the numbers first, the type's name second, never a grade. A closed <details>
// like the rotation panel. Everything comes from engine/highlights.js (derived from his own log, nothing stored); this file only renders it, per language.
import { esc } from "../../core/html.js";
import { recentHighlights } from "../../engine/highlights.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

const TYPE = Object.freeze({
  limited: ["出场有限", "Limited minutes"], dnp: ["没上场", "Did not play"], all_round: ["全能爆发", "All-around night"], offense_only: ["进攻强防守弱", "Offence only"],
  scoring_hot: ["得分大火", "Scoring burst"], orchestrator: ["组织统治", "Ran the offence"], rim: ["护框统治", "Rim protection"], glass: ["篮板统治", "Glass work"],
  lockdown: ["防守锁死", "Lockdown defence"], defense_only: ["防守强进攻弱", "Defence over offence"], volume_inefficient: ["高产低效", "High volume, low efficiency"],
  efficient: ["进攻高效", "Efficient scoring"], connector: ["串联出色", "Connected the team"], defensive_duty: ["防守尽责", "Solid defence"], cold: ["进攻哑火", "Cold shooting night"],
  sloppy: ["传导不顺", "Loose with the ball"], poor: ["表现低迷", "Quiet night"], steady: ["平稳的一晚", "Steady night"],
  // secondary stories reuse glass / rim / lockdown, and add these two
  scoring: ["得分", "scoring"], playmaking: ["组织", "playmaking"],
});
const FACT = Object.freeze({
  pts: ["分", "pts"], reb: ["篮板", "reb"], ast: ["助攻", "ast"], stl: ["抢断", "stl"], blk: ["盖帽", "blk"], tov: ["失误", "TO"], fg: ["投篮", "FG"], min: ["分钟", "min"],
});
const word = (table, id, lang) => (table[id] ? L(table[id][0], table[id][1], lang) : id);
const factText = (f, lang) => (lang === "en" ? `${f.v} ${FACT[f.k][1]}` : `${f.v} ${FACT[f.k][0]}`);

export function highlightLineHtml(h, lang = "zh") {
  const where = `${L("对", "vs", lang)} ${esc(h.opp || "?")}`;
  const result = h.won ? L("胜", "W", lang) : L("负", "L", lang);
  const facts = h.facts.map((f) => factText(f, lang)).join(" · ");
  const name = h.type ? word(TYPE, h.type, lang) : L("（早期记录，只有基本数据）", "(older game: basic line only)", lang);
  const also = h.secondary.length ? ` · ${L("另外：", "also: ", lang)}${h.secondary.map((id) => word(TYPE, id, lang)).join(L("、", ", ", lang))}` : "";
  return `<li data-testid="highlight" data-type="${esc(h.type || "legacy")}" data-played="${h.played ? 1 : 0}"><b>${result}</b> ${where}`
    + ` — ${facts ? `${facts} ` : ""}<small>${esc(name)}${also}</small></li>`;
}

export function highlightsHtml({ reborn, card, lang = "zh" } = {}) {
  const log = reborn?.player?.seasonLog || [];
  if (!log.length || !card) return "";
  const list = recentHighlights(card, log);
  const wins = list.filter((h) => h.won).length;
  return `<details class="reborn-highlights" data-testid="highlights"><summary>${L("最近五场", "Last five games", lang)} · ${wins}${L("胜", "W", lang)} ${list.length - wins}${L("负", "L", lang)}</summary>`
    + `<ul>${list.map((h) => highlightLineHtml(h, lang)).join("")}</ul></details>`;
}
