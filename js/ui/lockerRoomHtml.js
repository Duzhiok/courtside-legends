/**
 * GM2-S1 (B274): the locker-room panel's HTML. Pure string builders over lockerBoard(); leagueManagementView.js owns the clicks.
 * It says only what the season's numbers say: his minutes, what he expects, what you promised and how it is going.
 */
import { esc as escapeHtml } from "../core/html.js";
import { LOCKER_RULE } from "../career/lockerRoom.js";
import { NEED_LABELS } from "../engine/playerNeeds.js";

const say = (lang, zh, en) => (lang === "en" ? en : zh);
const one = (value) => (Math.round(value * 10) / 10).toFixed(1);

const BLOCKS = {
  "too-many": ["已有两个未了结的承诺，先兑现再说", "Two promises are still open: keep them first"],
  "season-ending": [`本赛季剩余不足 ${LOCKER_RULE.windowGames} 场，来不及兑现`, `Fewer than ${LOCKER_RULE.windowGames} games left: no time to keep it`],
};

const OUTCOMES = {
  fulfilled: ["已兑现 · 士气 +", "Kept · morale +"],
  broken: ["已违约 · 士气 ", "Broken · morale "],
  void: ["作废（球员已离队）", "Void (he has left)"],
};

function askedCard(item, { lang, canPromise }) {
  const focus = item.focus.map((id) => say(lang, ...NEED_LABELS[id])).join(" · ");
  const block = canPromise ? item.block : "role";
  const reason = block === "role"
    ? say(lang, "只有能调整轮换的人才能许下上场时间的承诺", "Only whoever sets the rotation can promise minutes")
    : block ? say(lang, ...BLOCKS[block]) : "";
  return `<article class="locker-card" data-locker-asked="${escapeHtml(item.bref)}">
    <strong>${escapeHtml(item.name)}</strong>
    <p class="tiny">${say(
      lang,
      `想和你谈谈上场时间：他场均只打 <b class="nowrap">${one(item.actual)} 分钟</b>，他认为自己该有 <b class="nowrap">${item.wanted} 分钟</b>左右。`,
      `Wants a word about playing time: he averages only <b class="nowrap">${one(item.actual)} min</b> and thinks he should get about <b class="nowrap">${item.wanted} min</b>.`,
    )}</p>
    <p class="tiny">${say(lang, "性格倾向（游戏推断）", "Character (game inference)")}: ${escapeHtml(focus)}</p>
    <div class="btn-row">
      <button type="button" class="btn small primary" data-action="locker-promise" data-bref="${escapeHtml(item.bref)}"${block ? " disabled" : ""}>${say(
        lang,
        `承诺未来 ${LOCKER_RULE.windowGames} 场每场至少 ${item.promisedMpg} 分钟`,
        `Promise ${item.promisedMpg}+ min a game for the next ${LOCKER_RULE.windowGames}`,
      )}</button>
      <button type="button" class="btn small" data-action="locker-decline" data-bref="${escapeHtml(item.bref)}"${canPromise ? "" : " disabled"}>${say(lang, "婉拒", "Turn him down")}</button>
    </div>
    ${reason ? `<p class="tiny locker-reason">${escapeHtml(reason)}</p>` : ""}
    <p class="tiny">${say(
      lang,
      `承诺按他在窗口内每一场球队比赛的上场分钟平均（缺阵算 0）判定；婉拒后 ${LOCKER_RULE.cooldownGames} 场内他不会再提。`,
      `A promise is judged on his minutes over every team game in the window (a game he sits counts 0); if you turn him down he will not raise it again for ${LOCKER_RULE.cooldownGames} games.`,
    )}</p>
  </article>`;
}

function openLine(promise, lang) {
  const p = promise.progress;
  const progress = p
    ? say(
        lang,
        `进行中 ${Math.min(p.elapsed, LOCKER_RULE.windowGames)}/${LOCKER_RULE.windowGames} 场 · 目前每场 ${p.elapsed ? `${one(p.mpg)} 分钟` : "—"}`,
        `In progress ${Math.min(p.elapsed, LOCKER_RULE.windowGames)}/${LOCKER_RULE.windowGames} games · now ${p.elapsed ? `${one(p.mpg)} min` : "—"} a game`,
      )
    : say(lang, "进行中", "In progress");
  return `<li data-locker-open="${escapeHtml(promise.bref)}"><strong>${escapeHtml(promise.name)}</strong>: ${say(
    lang,
    `承诺每场至少 ${promise.check.minMpg} 分钟`,
    `promised ${promise.check.minMpg}+ min a game`,
  )} · ${progress}</li>`;
}

function settledLine(promise, lang) {
  const [zh, en] = OUTCOMES[promise.status] || ["", ""];
  const morale = promise.status === "fulfilled" ? "4" : promise.status === "broken" ? "−8" : "";
  const note = promise.pending ? say(lang, " · 士气在休赛期前记入", " · morale is applied before the offseason") : "";
  return `<li><strong>${escapeHtml(promise.name)}</strong>: ${say(lang, `${zh}${morale}`, `${en}${morale}`)}<span class="tiny"> (${escapeHtml(promise.madeYear)})${note}</span></li>`;
}

/** The whole panel. `canPromise` is whether the user may set the rotation (the one who can keep a minutes promise). */
export function lockerRoomHtml(board, { lang = "zh", canPromise = true } = {}) {
  const record = board.record.kept + board.record.broken
    ? `<p class="tiny">${say(lang, `你的承诺记录：守约 ${board.record.kept} · 违约 ${board.record.broken}`, `Your word so far: kept ${board.record.kept} · broken ${board.record.broken}`)}</p>`
    : "";
  const asked = board.asked.length
    ? board.asked.map((item) => askedCard(item, { lang, canPromise })).join("")
    : `<p class="tiny">${board.games < LOCKER_RULE.minTeamGames
      ? say(lang, `赛季刚开始（至少打满 ${LOCKER_RULE.minTeamGames} 场才看得出上场时间）。`, `The season is young (playing time only reads after ${LOCKER_RULE.minTeamGames} games).`)
      : say(lang, "目前没有球员找你谈话：主力和轮换球员的上场时间都在正常范围。", "Nobody is asking to talk: starters and rotation players are getting normal minutes.")}</p>`;
  const open = board.open.length ? `<h5>${say(lang, "未了结的承诺", "Open promises")}</h5><ul>${board.open.map((p) => openLine(p, lang)).join("")}</ul>` : "";
  const settled = board.settled.length
    ? `<h5>${say(lang, "已了结", "Settled")}</h5><ul>${board.settled.slice(0, 5).map((p) => settledLine(p, lang)).join("")}</ul>`
    : "";
  return `<section class="locker-room-panel" data-locker-room>
    <header><h4>${say(lang, "更衣室", "Locker room")}</h4>
      <p class="tiny">${say(lang, "球员只在真实的上场时间跟不上他的位置时才会来找你。承诺由之后的比赛兑现，兑现与否影响他的士气，不会直接改变能力。", "Players only come to you when real playing time lags their standing. Promises are judged by the games that follow; keeping or breaking one moves his morale and never his ratings directly.")}</p>
      ${record}</header>
    <div class="locker-asked">${asked}</div>${open}${settled}
  </section>`;
}
