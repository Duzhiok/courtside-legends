/**
 * B400-FA1: the free-agent window's panel. Pure string builders over freeAgencyBoard(); leagueManagementView.js mounts it under the contracts panel.
 * It says only what the rules say: who walked, which clubs would bid and what they offer, what he would do with YOUR offer right now, and why. His
 * leaning is always WORDS first (data-lean is only for tests and styling), and no button buys his answer: you can only change the offer.
 */
import { esc as escapeHtml } from "../core/html.js";
import { teamNameL } from "../i18n.js";
import { foldedNoteHtml } from "./foldedNote.js";
import { needsLineHtml } from "./needsLine.js";
import { levelName } from "./recruitingHtml.js";

/** A club's name for the reader: the data keeps the Chinese name, English shows the English one (i18n.teamNameL). */
const club = (name, lang) => escapeHtml(teamNameL(name, lang));

const say = (lang, zh, en) => (lang === "en" ? en : zh);
const money = (n) => `¤${Math.round(n)}`;
const years = (n, lang) => say(lang, `${n} 年`, `${n} year${n === 1 ? "" : "s"}`);
const share = (winPct) => (winPct == null ? "—" : `${Math.round(winPct * 100)}%`);
const deal = (salary, n, lang) => `<b class="nowrap">${money(salary)} × ${years(n, lang)}</b>`;

const REASON = {
  title: ["想要冠军机会", "a chance at a title"],
  money: ["薪水", "the pay"],
  role: ["上场角色", "the role he would have"],
  stability: ["合同年限", "the length of the deal"],
  trust: ["对球队的信任", "trust in the club"],
};
const reasonOf = (code, lang) => (REASON[code] ? say(lang, REASON[code][0], REASON[code][1]) : "");

function refusalLine(man, lang) {
  if (man.refusal === "roster") {
    return say(
      lang,
      "你的名单已满（15 人）：先在「自由市场」页裁掉一个人腾出位置，否则窗口关闭时这份报价会作废。",
      "Your roster is full (15): release someone on the Free Market tab to make room first, or this offer lapses when the window closes.",
    );
  }
  const clear = Math.max(0, -man.roomToLimit);
  if (man.refusal === "apron") {
    return say(
      lang,
      `球队工资 ¤${man.payroll}，这份薪水会让它超过硬上限：要在「自由市场」页裁掉约 ¤${clear} 的工资，或降低报价，否则关窗时作废。`,
      `Your payroll is ¤${man.payroll} and this salary would put it over the hard limit: release about ¤${clear} on the Free Market tab, or lower the offer, or it lapses when the window closes.`,
    );
  }
  return say(
    lang,
    `球队工资 ¤${man.payroll}，已超过软上限，只能签小合同（¤90 以内）：降低报价或先腾出薪资空间。`,
    `Your payroll is ¤${man.payroll}, over the soft cap: only a small deal (up to ¤90) fits. Lower the offer or clear payroll first.`,
  );
}

/** What he would do with the offer as it stands, in one sentence. */
function leaning(man, lang) {
  if (man.refusal) return { state: "blocked", label: refusalLine(man, lang) };
  const because = man.reason ? say(lang, `，主要看重${reasonOf(man.reason, lang)}`, `, mostly for ${reasonOf(man.reason, lang)}`) : "";
  if (man.lean === "none") {
    return {
      state: "none",
      label: say(lang, "目前没有一份报价好到让他点头：现在结算，他会继续留在自由市场。", "No offer is good enough for him yet: if it closed now he would stay on the market."),
    };
  }
  if (man.lean === "close") {
    return {
      state: "close",
      label: say(lang, `在你和 ${club(man.runnerUp?.name || man.leader.name, lang)} 之间难分高下。`, `Neck and neck between you and ${club(man.runnerUp?.name || man.leader.name, lang)}.`),
    };
  }
  if (man.lean === "you") return { state: "you", label: say(lang, `现在结算，他会选你${because}。`, `If it closed now he would pick you${because}.`) };
  return { state: "rival", label: say(lang, `现在结算，他会去 ${club(man.leader.name, lang)}${because}。`, `If it closed now he would go to ${club(man.leader.name, lang)}${because}.`) };
}

function rivalsList(man, lang) {
  if (!man.rivals.length) {
    return `<p class="tiny">${say(lang, "没有别的球队有空间或理由报价：只有你能签他。", "No other club has the room or the reason to bid: only you can sign him.")}</p>`;
  }
  const rows = man.rivals.map((rival) => `<li data-fa-rival="${escapeHtml(rival.teamId)}"><strong>${club(rival.name, lang)}</strong>: ${say(
    lang,
    `上季胜率 ${share(rival.winPct)}，他会是第 ${rival.rank} 位，报价 ${deal(rival.salary, rival.years, lang)}`,
    `${share(rival.winPct)} win rate last season, he would be #${rival.rank} in the rotation, offering ${deal(rival.salary, rival.years, lang)}`,
  )}</li>`).join("");
  return `<ul class="tiny">${rows}</ul>`;
}

function options(values, selected, render) {
  return values.map((value) => `<option value="${value}"${value === selected ? " selected" : ""}>${render(value)}</option>`).join("");
}

/** A man you have been following: what that gave you (only said when you do follow him; the choice itself is the same for everyone). */
function recruitLine(recruit, lang) {
  if (!recruit) return "";
  const known = recruit.needs.length ? needsLineHtml(recruit.needs, lang) : say(lang, "你还不了解他看重什么", "you do not know yet what he wants");
  return `<p class="tiny" data-fa-recruit>${say(lang, `你早已关注他（关系：${levelName(recruit.levelId, lang)}）：`, `You have been following him (bond: ${levelName(recruit.levelId, lang)}): `)}${known}</p>`;
}

function manCard(man, lang, can) {
  const { state, label } = leaning(man, lang);
  const yours = man.yours
    ? `<p class="tiny">${say(lang, `你的球队：上季胜率 ${share(man.yours.winPct)}，他会是第 ${man.yours.rank} 位，你兑现承诺的信誉 ${share(man.yours.trust)}。`, `Your club: ${share(man.yours.winPct)} win rate last season, he would be #${man.yours.rank} in your rotation, your word-keeping record ${share(man.yours.trust)}.`)}</p>`
    : "";
  const offerRow = can
    ? `<div class="fa-offer" data-fa-offer-row="${escapeHtml(man.id)}">
        <label>${say(lang, "年薪", "Salary")} <select class="fa-salary">${options(man.range.salaries, man.shown.salary, money)}</select></label>
        <label>${say(lang, "年限", "Years")} <select class="fa-years">${options(man.range.years, man.shown.years, (n) => years(n, lang))}</select></label>
        <button type="button" class="btn small primary" data-action="fa-offer" data-id="${escapeHtml(man.id)}">${man.offer ? say(lang, "更新报价", "Update offer") : say(lang, "提出报价", "Make offer")}</button>
        ${man.offer ? `<button type="button" class="btn small" data-action="fa-withdraw" data-id="${escapeHtml(man.id)}">${say(lang, "撤回", "Withdraw")}</button>` : ""}
      </div>`
    : "";
  const status = man.offer
    ? say(lang, `你的报价：${deal(man.offer.salary, man.offer.years, lang)}`, `Your offer: ${deal(man.offer.salary, man.offer.years, lang)}`)
    : say(lang, "你还没有报价（不报价就不参与竞争）。", "You have not made an offer (without one you are not in the running).");
  return `<article class="locker-card" data-fa-card="${escapeHtml(man.id)}" data-lean="${state}">
    <strong>${escapeHtml(man.name)}</strong>
    <p class="tiny">${say(lang, `OVR ${man.overall} · ${man.age} 岁 · ${escapeHtml(man.pos || "—")}${man.fromName ? ` · 刚离开 ${club(man.fromName, lang)}` : ""} · 要价 ${deal(man.ask.salary, man.ask.years, lang)}`, `OVR ${man.overall} · age ${man.age} · ${escapeHtml(man.pos || "—")}${man.fromName ? ` · just left ${club(man.fromName, lang)}` : ""} · asking ${deal(man.ask.salary, man.ask.years, lang)}`)}</p>
    <p class="tiny"><b>${label}</b></p>
    <p class="tiny">${status}</p>
    ${offerRow}${yours}
    <h5>${say(lang, "其他球队的报价", "Offers from other clubs")}</h5>${rivalsList(man, lang)}
    <p class="tiny">${needsLineHtml(man.focus, lang)}</p>
    ${recruitLine(man.recruit, lang)}
  </article>`;
}

function resultLine(result, lang) {
  const who = `<strong>${escapeHtml(result.name)}</strong>`;
  if (result.outcome === "you") {
    return `<li data-fa-result="${escapeHtml(result.id)}" data-outcome="you">${who}: ${say(lang, `签约你的球队，${deal(result.salary, result.years, lang)}${result.reason ? `（主要看重${reasonOf(result.reason, lang)}）` : ""}`, `signed with you, ${deal(result.salary, result.years, lang)}${result.reason ? ` (mostly for ${reasonOf(result.reason, lang)})` : ""}`)}</li>`;
  }
  if (result.outcome === "club") {
    const beat = result.offered
      ? say(lang, "，你的报价没能打动他", ", your offer did not win him")
      : "";
    return `<li data-fa-result="${escapeHtml(result.id)}" data-outcome="club">${who}: ${say(lang, `去了 ${club(result.teamName, lang)}，${deal(result.salary, result.years, lang)}${beat}`, `went to ${club(result.teamName, lang)}, ${deal(result.salary, result.years, lang)}${beat}`)}</li>`;
  }
  const note = result.withdrawn
    ? say(lang, "，你的报价因为球队放不下而作废", ", your offer lapsed because your club could no longer fit it")
    : result.offered ? say(lang, "，你的报价没有达到他的要求", ", your offer was not enough for him") : "";
  return `<li data-fa-result="${escapeHtml(result.id)}" data-outcome="unsigned">${who}: ${say(lang, `没有签约，仍在自由球员市场（要价约 ${money(result.salary)}）${note}`, `unsigned, still on the free-agent market (asking about ${money(result.salary)})${note}`)}</li>`;
}

/** The whole panel, or "" when this career has no window (no contract rule, or nobody walked). `can` is whether the role may sign free agents. */
export function freeAgencyHtml(board, { lang = "zh", can = true } = {}) {
  if (!board) return "";
  const note = foldedNoteHtml(
    say(lang, "他们是怎么选的", "How they choose"),
    say(
      lang,
      "赛季开始前，本休赛期离队的球员（你的和别队的）会在各球队的报价之间选择。每个人按自己的性格给五件事打分：冠军机会（上季胜率）、薪水、他在这支球队的上场角色、合同年限、他对你兑现承诺的信任。分数最高的球队得到他；分数都不够高，他就继续留在自由球员市场。电脑球队只有在有名单空间、而且他能进入它的轮换前四时才会报价（目前电脑球队的报价不受它们自己的工资限制，你的受限制），并且不会去抢刚刚拒绝过自己的人。这里没有「买下他的选择」的按钮：你只能改报价。",
      "Before the season starts, the men who walked out this offseason (from your club and others) choose between the clubs' offers. Each scores five things by his own character: a title chance (last season's record), the pay, the role he would have, the length of the deal, and how much he trusts you to keep your word. The best-scoring club gets him; if none is good enough he stays on the market. A CPU club only bids with roster room and when he would be one of its four best (for now a CPU club's bid is not held back by its own payroll; yours is), and it does not chase the man who just walked out on it. No button buys his choice: you can only change the offer.",
    ),
  );
  if (!board.open) {
    const list = board.results.length ? `<ul>${board.results.map((result) => resultLine(result, lang)).join("")}</ul>` : "";
    return list ? `<section class="locker-room-panel" data-free-agency="resolved"><header><h4>${say(lang, `自由球员窗口的结果（${board.year}）`, `Free-agent window results (${board.year})`)}</h4>${note}</header>${list}</section>` : "";
  }
  const cards = board.men.map((man) => manCard(man, lang, can)).join("");
  const close = say(lang, "第一场比赛开打前窗口自动关闭，到时按上面的判断结算。", "The window closes by itself before the first game, and settles as judged above.");
  return `<section class="locker-room-panel" data-free-agency="open">
    <header><h4>${say(lang, "自由球员窗口", "Free-agent window")}</h4>${note}<p class="tiny">${close}</p></header>
    <div class="locker-asked">${cards}</div>
  </section>`;
}
