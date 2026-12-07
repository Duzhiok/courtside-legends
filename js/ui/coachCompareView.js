/**
 * Coach comparison (B213): the style of two or three coaches side by side, from the same facts the coach card shows (coachStyleView.js: the same traits, the same
 * wording, the same source tags). It describes STYLE, never strength: no score, no ranking, no "better", and no column is picked for you. A coach's ability is
 * his buffs and a personality changes who plays and how fast (docs/implementation/coach-personality-design.md found no squad where one wins). What it is for:
 * seeing, before you pay, how the men differ in the things you can feel (who plays, how deep, how fast, how hard the defence presses), and against the coach you have.
 */
import { esc } from "../core/html.js";
import { coachName } from "../data/coaches.js";
import { STYLE_ENTRIES, coachStyleFor } from "../data/coachStyle.js";
import { LEAN, SOURCE, TRAITS, sourceOf } from "./coachStyleView.js";

export const MAX_COMPARED = 3; // offers at a time (the coach you have is added as its own column)
const pick = (lang, zh, en) => (lang === "en" ? en : zh);
const ROW_KEYS = ["coreLoad", "depth", "tempoLean", "defenseAggression", "fatigueTolerance", "rookieTrust"];

/** `"high" | "low" | "mid"` for one dial: a lean only when it is far enough from 50 to be worth saying (the same threshold as the card). */
export const levelOf = (value) => (!Number.isFinite(value) || Math.abs(value - 50) < LEAN ? "mid" : value >= 50 ? "high" : "low");

/**
 * @param {{ coach: object, tag?: string }[]} entries  the coaches to line up, in column order
 * @returns {{ columns: { id, coach, tag, history }[], rows: { key, cells: { level, source }[], differs: boolean }[] }}  `differs`: the columns do not all read the same here
 */
export function compareFacts(entries) {
  const list = (entries || []).filter((e) => e?.coach);
  const columns = list.map(({ coach, tag }) => ({ id: coach.id, coach, tag: tag || "", history: STYLE_ENTRIES.get(coach.id)?.measured || null }));
  const profiles = list.map(({ coach }) => coachStyleFor(coach));
  const rows = ROW_KEYS.map((key) => {
    const cells = profiles.map((p, i) => {
      const level = p ? levelOf(p[key]) : "mid";
      return { level, source: level === "mid" ? null : sourceOf(list[i].coach.id, key) };
    });
    return { key, cells, differs: new Set(cells.map((c) => c.level)).size > 1 };
  });
  return { columns, rows };
}

const wording = (key, level, lang) => {
  const def = TRAITS.find((t) => t.key === key);
  if (level === "mid") return pick(lang, "与常规相近", "about like everyone");
  const [zh, en] = def[level];
  return pick(lang, zh, en);
};
const traitLabel = (key, lang) => {
  const L = { coreLoad: ["主力使用", "Star minutes"], depth: ["轮换深度", "Rotation depth"], tempoLean: ["节奏", "Pace"], defenseAggression: ["防守", "Defence"], fatigueTolerance: ["疲劳容忍", "Fatigue"], rookieTrust: ["新秀", "Rookies"] }[key];
  return pick(lang, L[0], L[1]);
};
const one = (n) => Number(n).toFixed(1);

/** The comparison table, or "" when there is nothing to compare (fewer than two coaches). */
export function coachCompareHtml(entries, lang = "zh") {
  const { columns, rows } = compareFacts(entries);
  if (columns.length < 2) return "";
  // the coach's name (and "Current" for the one you have): each cell carries it, because the phone layout stacks the table and the column heads are gone
  const labels = columns.map((c) => `${coachName(c.coach, lang)}${c.tag ? (lang === "en" ? ` (${c.tag})` : `（${c.tag}）`) : ""}`); // a bracket, not " · ": the dot is already inside Chinese names
  const head = columns.map((c) => `<th scope="col" data-compare-col="${esc(c.id)}">${c.tag ? `<small>${esc(c.tag)}</small> ` : ""}${esc(coachName(c.coach, lang))}</th>`).join("");
  const body = rows.map((r) => {
    const cells = r.cells.map((c, i) => {
      const src = c.source ? `<i>${esc(pick(lang, SOURCE[c.source][0], SOURCE[c.source][1]))}</i>` : "";
      return `<td data-level="${c.level}" data-label="${esc(labels[i])}">${esc(wording(r.key, c.level, lang))}${src}</td>`;
    }).join("");
    return `<tr data-trait="${r.key}" data-differs="${r.differs ? 1 : 0}"><th scope="row">${esc(traitLabel(r.key, lang))}</th>${cells}</tr>`;
  }).join("");
  const hist = columns.some((c) => c.history)
    ? `<tr data-trait="history"><th scope="row">${esc(pick(lang, "历史实测", "Measured"))}</th>${columns.map((c, i) => `<td data-label="${esc(labels[i])}">${c.history ? esc(pick(lang,
      `${c.history.season} ${c.history.team}：第一核心 ${one(c.history.top1Mpg)} 分钟（联盟 ${one(c.history.leagueTop1Mpg)}）`,
      `${c.history.season} ${c.history.team}: first man ${one(c.history.top1Mpg)} min (league ${one(c.history.leagueTop1Mpg)})`)) : "—"}</td>`).join("")}</tr>`
    : "";
  const diff = rows.filter((r) => r.differs).map((r) => traitLabel(r.key, lang));
  const summary = diff.length
    ? pick(lang, `不同之处：${diff.join("、")}`, `Where they differ: ${diff.join(", ")}`)
    : pick(lang, "这几位的用人风格几乎一样", "These coaches run things almost the same way");
  const note = pick(lang, "只比较风格，不比较强弱：风格改变谁打多久、打多快，教练的能力在他的加成里。", "Style only, not strength: it changes who plays how long and how fast; a coach's ability is in his buffs.");
  return `<section class="coach-compare" data-coach-compare aria-label="${esc(pick(lang, "教练风格对比", "Coach style comparison"))}">
    <div class="coach-compare-head"><strong>${esc(pick(lang, "教练风格对比", "Coach style comparison"))}</strong><span class="tiny" data-compare-summary>${esc(summary)}</span>${compareCloseHtml(lang)}</div>
    <div class="coach-compare-scroll"><table><thead><tr><th></th>${head}</tr></thead><tbody>${body}${hist}</tbody></table></div>
    <small class="coach-style-note">${esc(note)}</small>
  </section>`;
}

/** The toggle on a coach card: pressed = in the comparison. */
export function compareToggleHtml(id, on, lang = "zh") {
  // Both labels are always in the button, stacked in one grid cell and the unused one hidden by CSS: the button keeps the width of the longer one,
  // so pressing it does not widen its column and reflow the card around it.
  const yes = pick(lang, "✓ 已加入对比", "✓ In comparison");
  const no = pick(lang, "加入对比", "Compare");
  return `<button type="button" class="btn small ghost coach-compare-toggle" data-compare-coach="${esc(id)}" aria-pressed="${on ? "true" : "false"}"><span class="ct-on">${esc(yes)}</span><span class="ct-off">${esc(no)}</span></button>`;
}

/** The new selection after tapping a coach: add it, or remove it if it was in; at the limit the oldest drops out. Ids not in `available` are forgotten (a coach who left the shelf). */
export function toggleCompared(selected, id, available) {
  const have = (selected || []).filter((x) => available.includes(x));
  if (!available.includes(id)) return have;
  if (have.includes(id)) return have.filter((x) => x !== id);
  return [...have, id].slice(-MAX_COMPARED);
}

/** Shown while one coach is picked and there is nobody to put beside him. */
export const compareHintHtml = (lang = "zh") => `<p class="tiny coach-compare-hint" data-compare-hint>${esc(pick(lang, "再选一位教练，就能并排看他们的用人风格。", "Pick one more coach to see their styles side by side."))}</p>`;

/** Closes the comparison (empties the selection). */
export const compareCloseHtml = (lang = "zh") => `<button type="button" class="btn small ghost coach-compare-close" data-compare-close>${esc(pick(lang, "关闭对比", "Close comparison"))}</button>`;
