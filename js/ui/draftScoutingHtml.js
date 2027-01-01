/**
 * GM5-S1 (B271): the scouted draft board's HTML. Pure string builders, no DOM: leagueManagementView.js owns the clicks.
 * A row shows only what the front office knows (the bands of js/engine/draftScouting.js), never the truth.
 */
import { esc as escapeHtml } from "../core/html.js";
import { MAX_SCOUT_LEVEL, WEEKS_PER_POINT } from "../engine/draftScouting.js";
import { needsLineHtml } from "./needsLine.js";

const say = (lang, zh, en) => (lang === "en" ? en : zh);

const LEVEL_NAMES = [
  ["公开评估", "Public board"],
  ["球探观察", "Scouted"],
  ["深入调查", "Investigated"],
  ["完整档案", "Full file"],
];

const VISIBLE_ROWS = 24;

function band(range) {
  return range.min === range.max ? `${range.min}` : `${range.min}–${range.max}`;
}

/** Where a prospect comes from (the draft board, the picks list, the scouted board). */
export function sourceLabel(source, lang) {
  return source === "historical-debut"
    ? say(lang, "历史首秀班（非精确选秀史）", "Historical debut class (not an exact draft history)")
    : say(lang, "架空新秀", "Fictional prospect");
}

/** On a scouted card only the exception is tagged: the historical class is said once, in the board's header. */
function cardTag(source, lang) {
  return source === "historical-debut" ? "" : ` · ${say(lang, "架空", "Fictional")}`;
}

function levelPips(level, lang) {
  const pips = Array.from({ length: MAX_SCOUT_LEVEL }, (_, i) => (i < level ? "●" : "○")).join("");
  const [zh, en] = LEVEL_NAMES[level];
  return `<span class="draft-scout-level" aria-label="${escapeHtml(say(lang, `球探等级 ${level}/${MAX_SCOUT_LEVEL}：${zh}`, `Scouting level ${level}/${MAX_SCOUT_LEVEL}: ${en}`))}"><span aria-hidden="true">${pips}</span> ${escapeHtml(say(lang, zh, en))}</span>`;
}

/** The points line: what is left, what the season gave, how more arrive. */
export function scoutingBudgetHtml(board, lang) {
  const { available, earned } = board.budget;
  const broke = available < 1
    ? ` <span class="draft-scout-broke">${say(lang, "点数不足：打更多比赛可获得新点数。", "Not enough points: more games played earn more.")}</span>`
    : "";
  return `<p class="draft-scout-budget" aria-live="polite">${say(
    lang,
    `球探点数：剩余 <strong>${escapeHtml(available)}</strong>（本赛季共 ${escapeHtml(earned)}，每打 ${WEEKS_PER_POINT} 周比赛 +1）`,
    `Scouting points: <strong>${escapeHtml(available)}</strong> left (${escapeHtml(earned)} this season, +1 every ${WEEKS_PER_POINT} weeks of games)`,
  )}${broke}</p>`;
}

const AREA_NAMES = {
  shooting: ["投篮", "Shooting"],
  playmaking: ["组织", "Playmaking"],
  defense: ["防守", "Defense"],
  athleticism: ["身体", "Athleticism"],
};

/** The workout's result: his real 3v3 line and the four area reads. */
function workoutHtml(workout, lang) {
  const { line, areas } = workout;
  // Each stat is one unbreakable chunk ("7 板"), so a wrapped line breaks between stats, never inside one.
  const chunks = say(
    lang,
    [`${line.pts} 分`, `内线 ${line.fgm1}/${line.fga1}`, `外线 ${line.fgm2}/${line.fga2}`, `${line.reb} 板`, `${line.ast} 助`, `${line.stl} 断`, `${line.blk} 帽`, `${line.tov} 失误`],
    [`${line.pts} pts`, `inside ${line.fgm1}/${line.fga1}`, `arc ${line.fgm2}/${line.fga2}`, `${line.reb} reb`, `${line.ast} ast`, `${line.stl} stl`, `${line.blk} blk`, `${line.tov} tov`],
  );
  const lineText = chunks.map((chunk) => `<span class="nowrap">${escapeHtml(chunk)}</span>`).join(" · ");
  const reads = Object.entries(areas)
    .map(([area, range]) => `<span class="draft-workout-area">${say(lang, ...AREA_NAMES[area])} <b>${escapeHtml(band(range))}</b></span>`)
    .join("");
  const noise = say(lang, "单场试训有随机性，仅供参考；能力项区间来自他的真实属性。", "One workout game is a small sample; the area reads come from his real attributes.");
  return `<span class="draft-workout"><span class="tiny">${say(lang, "试训 3v3", "Workout 3v3")}: ${lineText}</span><span class="draft-workout-areas">${reads}</span><span class="tiny">${noise}</span></span>`;
}

function rowHtml(row, { lang, pickable, pickDisabled, budget, canScout, canWorkout }) {
  const { prospect, report, nextCost } = row;
  const name = escapeHtml(prospect.name || prospect.prospectId);
  const scoutButton = nextCost === null
    ? `<span class="tiny">${say(lang, "已调查完毕", "Fully scouted")}</span>`
    : `<button type="button" class="btn small ghost" data-action="scout" data-prospect-id="${escapeHtml(prospect.prospectId)}"${
        canScout && budget.available >= nextCost ? "" : " disabled"
      } aria-label="${escapeHtml(say(lang, `派球探调查 ${prospect.name}（${nextCost} 点）`, `Scout ${prospect.name} (${nextCost} pt)`))}">${say(lang, `派球探 · ${nextCost} 点`, `Scout · ${nextCost} pt`)}</button>`;
  const workoutBit = row.workout
    ? workoutHtml(row.workout, lang)
    : row.workoutCost === null
      ? ""
      : `<button type="button" class="btn small ghost" data-action="workout" data-prospect-id="${escapeHtml(prospect.prospectId)}"${
          canWorkout && budget.available >= row.workoutCost ? "" : " disabled"
        } aria-label="${escapeHtml(say(lang, `邀请 ${prospect.name} 试训（${row.workoutCost} 点）`, `Invite ${prospect.name} to a workout (${row.workoutCost} pt)`))}">${say(lang, `邀请试训 · ${row.workoutCost} 点`, `Workout · ${row.workoutCost} pt`)}</button>`;
  const interviewBit = row.interview
    ? `<span class="tiny draft-interview" data-interview-read>${say(lang, "私人访谈", "Interview")}: ${needsLineHtml(row.interview.focus, lang)}</span>`
    : row.interviewCost === null
      ? ""
      : `<button type="button" class="btn small ghost" data-action="interview" data-prospect-id="${escapeHtml(prospect.prospectId)}"${
          canScout && budget.available >= row.interviewCost ? "" : " disabled"
        } aria-label="${escapeHtml(say(lang, `私人访谈 ${prospect.name}（${row.interviewCost} 点）`, `Interview ${prospect.name} (${row.interviewCost} pt)`))}">${say(lang, `私人访谈 · ${row.interviewCost} 点`, `Interview · ${row.interviewCost} pt`)}</button>`;
  const pickButton = pickable
    ? `<button type="button" class="btn small primary" data-action="pick" data-prospect-id="${escapeHtml(prospect.prospectId)}"${pickDisabled ? " disabled" : ""}>${say(lang, `选择 ${name}`, `Draft ${name}`)}</button>`
    : "";
  return `<article class="draft-board-prospect draft-scout-card">
    <strong>${name}</strong>
    <span>${escapeHtml(prospect.pos || prospect.player?.pos || "—")} · ${say(lang, "年龄", "Age")} ${escapeHtml(prospect.player?.age ?? "—")}${cardTag(prospect.source, lang)}</span>
    <span>${say(lang, "当前能力", "Now")} <b>${escapeHtml(band(report.current))}</b> · ${say(lang, "潜力", "Ceiling")} <b>${escapeHtml(band(report.potential))}</b></span>
    ${levelPips(report.level, lang)}
    ${row.workout ? workoutBit : ""}
    ${row.interview ? interviewBit : ""}
    <div class="btn-row">${scoutButton}${row.workout ? "" : workoutBit}${row.interview ? "" : interviewBit}${pickButton}</div>
  </article>`;
}

/**
 * The scouted board. `pickable`: the user (or the coach, as a suggestion) is on the clock; `pickDisabled`: a roster spot must
 * be cleared first. Before the draft opens the same board is shown without pick buttons.
 */
export function scoutingBoardHtml(board, { lang, pickable = false, pickDisabled = false, expanded = false } = {}) {
  const sourceNote = `<p class="tiny">${say(lang, "历史新秀来自历史首秀班（非精确选秀史）；标注「架空」的是生成新秀。", "Unmarked prospects come from the historical debut class (not an exact draft history); \"Fictional\" ones are generated.")}</p>`;
  const intro = board.live
    ? ""
    : `<p class="tiny">${say(
        lang,
        "这是下一届选秀的新秀名单。区间是你掌握的信息，不是他们的真实能力；派球探只会让区间变窄，不会改变球员。电脑球队只看公开评估选人。",
        "This is the coming draft class. The ranges are what you know, not who they are: scouting narrows a range, it never changes the player. CPU teams draft on the public board.",
      )}</p>`;
  const scoutNote = board.canScout
    ? ""
    : `<p class="tiny">${say(lang, "你的职位不参与选秀，只能查看公开评估。", "Your role takes no part in the draft: you see the public board only.")}</p>`;
  const budgetArgs = { lang, pickable, pickDisabled, budget: board.budget, canScout: board.canScout, canWorkout: board.canWorkout };
  const shown = board.rows.slice(0, VISIBLE_ROWS).map((row) => rowHtml(row, budgetArgs)).join("");
  const hidden = board.rows.slice(VISIBLE_ROWS);
  // Native <details>: no handler, no state of ours; the view hands `expanded` back so a re-render keeps it open.
  const more = hidden.length
    ? `<details class="draft-scout-more"${expanded ? " open" : ""}><summary>${say(lang, `显示其余 ${hidden.length} 名新秀`, `Show the other ${hidden.length} prospects`)}</summary>
      <div class="draft-board-prospects">${hidden.map((row) => rowHtml(row, budgetArgs)).join("")}</div></details>`
    : "";
  return `<section class="draft-scout-board" aria-label="${escapeHtml(say(lang, "球探选秀板", "Scouted draft board"))}">
    ${intro}${sourceNote}${scoutingBudgetHtml(board, lang)}${scoutNote}
    <div class="draft-board-prospects">${shown || `<p class="tiny">${say(lang, "暂无新秀", "No prospects")}</p>`}</div>${more}
  </section>`;
}
