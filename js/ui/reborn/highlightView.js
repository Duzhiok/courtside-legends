// B183 / B3: the hero's last five games, one line each, on the Reborn home: the numbers first, the type's name second, never a grade. A closed <details>
// like the rotation panel. Everything comes from engine/highlights.js (derived from his own log, nothing stored); this file only renders it, per language.
import { esc } from "../../core/html.js";
import { teamNameL } from "../../i18n.js";
import { cleanHighlights, recentHighlights } from "../../engine/highlights.js";
import { teammateHighlightsOf } from "../../reborn/teammateHighlights.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

const TYPE = Object.freeze({
  limited: ["出场有限", "Limited minutes"], dnp: ["没上场", "Did not play"], all_round: ["全能爆发", "All-around night"], offense_only: ["进攻强防守弱", "Offence only"],
  scoring_hot: ["得分大火", "Scoring burst"], orchestrator: ["组织统治", "Ran the offence"], rim: ["护框统治", "Rim protection"], glass: ["篮板统治", "Glass work"],
  lockdown: ["防守锁死", "Lockdown defence"], defense_only: ["防守强进攻弱", "Defence over offence"], volume_inefficient: ["高产低效", "High volume, low efficiency"],
  efficient: ["进攻高效", "Efficient scoring"], connector: ["串联出色", "Connected the team"], defensive_duty: ["防守尽责", "Solid defence"], cold: ["进攻哑火", "Cold shooting night"],
  sloppy: ["传导不顺", "Loose with the ball"], poor: ["表现低迷", "Quiet night"], steady: ["平稳的一晚", "Steady night"],
  q4_burst: ["末节爆发", "Fourth-quarter burst"], sig_moment: ["招牌时刻", "Signature moments"], go_ahead: ["反超球", "Go-ahead basket"], takeover: ["接管时刻", "Takeover"],
  // secondary stories reuse glass / rim / lockdown, and add these
  scoring: ["得分", "scoring"], playmaking: ["组织", "playmaking"], q4burst: ["末节爆发", "fourth-quarter burst"], sigmoment: ["招牌时刻", "signature moments"], goahead: ["反超球", "go-ahead basket"], streak: ["接管时刻", "takeover"],
});
const FACT = Object.freeze({
  pts: ["分", "pts"], reb: ["篮板", "reb"], ast: ["助攻", "ast"], stl: ["抢断", "stl"], blk: ["盖帽", "blk"], tov: ["失误", "TO"], fg: ["投篮", "FG"], min: ["分钟", "min"],
  q4pts: ["末节分", "Q4 pts"], otpts: ["加时分", "OT pts"], sig: ["招牌发动", "signature moves"], goahead: ["次末节/加时反超", "Q4/OT go-ahead baskets"], streak: ["连中", "straight makes"],
});
// Corrupt-input guards (B439): only real records/strings/booleans/finite numbers count, table
// lookups are own-key (a prototype key is just an unknown id, never an inherited label), scans
// are capped, and a throwing getter drops just its field. Valid input renders byte-identically;
// corrupt input falls back to the existing "?"/legacy/empty shape and never fabricates a line.
const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);
const field = (o, k) => { try { return o?.[k]; } catch { return undefined; } };
const str = (v) => (typeof v === "string" && v ? v : null);
const list = (v, cap) => { try { return Array.isArray(v) ? v.slice(0, cap) : []; } catch { return []; } };
const word = (table, id, lang) => (Object.hasOwn(table, id) ? L(table[id][0], table[id][1], lang) : id);
const factOf = (f) => {
  if (!record(f)) return null;
  const k = field(f, "k"), v = field(f, "v");
  if (!str(k) || !Object.hasOwn(FACT, k)) return null;
  if (k === "fg") return typeof v === "string" && /^\d{1,3}\/\d{1,3}$/.test(v) ? { k, v } : null;
  return Number.isFinite(v) && v >= 0 ? { k, v } : null;
};
const factText = (f, lang) => (lang === "en" ? `${f.v} ${FACT[f.k][1]}` : `${f.v} ${FACT[f.k][0]}`);

export function highlightLineHtml(input, lang = "zh") {
  const h = record(input);
  if (!h) return "";
  // Rows store the opponent as the display name of the day (a Chinese team name); translate it when read, here once, for every reader.
  // A name that is not in the table (a custom team, a hosted "2008 SuperSonics" label) passes through unchanged.
  const opp = str(field(h, "opp"));
  const where = `${L("对", "vs", lang)} ${esc(opp ? teamNameL(opp, lang) || "?" : "?")}`;
  const result = field(h, "won") === true ? L("胜", "W", lang) : L("负", "L", lang);
  const facts = list(field(h, "facts"), 100).map(factOf).filter(Boolean).map((f) => factText(f, lang)).join(" · ");
  const type = str(field(h, "type"));
  const name = type ? word(TYPE, type, lang) : L("（早期记录，只有基本数据）", "(older game: basic line only)", lang);
  const secondary = list(field(h, "secondary"), 100).filter((id) => str(id));
  const also = secondary.length ? ` · ${L("另外：", "also: ", lang)}${secondary.map((id) => esc(word(TYPE, id, lang))).join(L("、", ", ", lang))}` : "";
  return `<li data-testid="highlight" data-type="${esc(type || "legacy")}" data-played="${field(h, "played") === true ? 1 : 0}"><b>${result}</b> ${where}`
    + ` — ${facts ? `${facts} ` : ""}<small>${esc(name)}${also}</small></li>`;
}

/** Sort key of a stored row's game (`game:<seed>:<year>:<n>`): [year, n], so the latest settled game is findable. */
const gameOrder = (gameId) => {
  const parts = (typeof gameId === "string" ? gameId : "").split(":");
  const year = Number(parts.at(-2)), n = Number(parts.at(-1));
  return Number.isFinite(year) && Number.isFinite(n) ? year * 1000 + n : -1;
};

/**
 * B183 slice 6: the current teammates' last five games, next to the hero's panel (there is no other general
 * teammate surface — the locker-room panel is ?exp=glue only). Only men from the latest settled game are
 * shown (that is tonight's roster, absent men included); departed teammates' rows stay stored, unshown.
 * Same row rendering as every other slice: facts first, type name second, never a grade.
 */
const seasonLogOf = (reborn) => field(record(field(record(reborn) || {}, "player")) || {}, "seasonLog");
const logPlayed = (reborn) => { try { const log = seasonLogOf(reborn); return Array.isArray(log) && log.length > 0; } catch { return false; } };

export function teammateHighlightsHtml(input = {}) {
  const params = record(input) || {};
  const reborn = field(params, "reborn");
  const lang = field(params, "lang") ?? "zh";
  const entries = Object.values(teammateHighlightsOf(reborn));
  const played = logPlayed(reborn);
  if (!entries.length) {
    if (!played) return "";
    return `<details class="reborn-highlights" data-testid="teammate-highlights"><summary>${L("队友最近五场", "Teammates' last five games", lang)}</summary>`
      + `<p>${L("还没有队友记录——从下一场比赛开始记。", "No teammate games recorded yet — recording starts with the next game.", lang)}</p></details>`;
  }
  const latest = Math.max(...entries.map((e) => gameOrder(e.rows.at(-1)?.gameId)));
  const current = entries
    .filter((e) => gameOrder(e.rows.at(-1)?.gameId) === latest)
    .sort((a, b) => (b.rows.at(-1).min - a.rows.at(-1).min) || String(a.name).localeCompare(String(b.name)));
  const men = current.map((e) => {
    const name = esc(lang === "en" ? e.nameEn || e.name : e.name);
    const rows = cleanHighlights(e.rows);
    return `<details data-testid="teammate-highlight"><summary>${name}${e.pos ? ` · ${esc(e.pos)}` : ""}</summary>`
      + `<ul>${rows.map((h) => highlightLineHtml(h, lang)).join("")}</ul></details>`;
  }).join("");
  return `<details class="reborn-highlights" data-testid="teammate-highlights"><summary>${L("队友最近五场", "Teammates' last five games", lang)}</summary>${men}</details>`;
}

export function highlightsHtml(input = {}) {
  const params = record(input) || {};
  const card = record(field(params, "card"));
  const lang = field(params, "lang") ?? "zh";
  // Only real log rows in the last-five window count: a corrupt entry fabricates no legacy/DNP line.
  let log = [];
  try { const raw = seasonLogOf(field(params, "reborn")); if (Array.isArray(raw)) log = raw.slice(-5).filter((row) => record(row)); } catch { log = []; }
  if (!log.length || !card) return "";
  const list = recentHighlights(card, log);
  const wins = list.filter((h) => h.won).length;
  return `<details class="reborn-highlights" data-testid="highlights"><summary>${L("最近五场", "Last five games", lang)} · ${wins}${L("胜", "W", lang)} ${list.length - wins}${L("负", "L", lang)}</summary>`
    + `<ul>${list.map((h) => highlightLineHtml(h, lang)).join("")}</ul></details>`;
}
