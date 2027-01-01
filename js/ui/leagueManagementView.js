import { overall } from "../data/players.js";
import {
  buildCareerTimeline,
  filterCareerTimeline,
} from "../modes/careerTimeline.js";
import { esc as escapeHtml } from "../core/html.js";
import { getLang } from "../i18n.js";
import { canDo } from "../career/careerGuards.js";
import { lockerBoard } from "../modes/careerLockerRoom.js";
import { contractBoard } from "../modes/careerContracts.js";
import { freeAgencyBoard } from "../modes/careerFreeAgency.js";
import { contactsBoard } from "../modes/careerContacts.js";
import { recruitingBoard, settleRecruiting } from "../modes/careerRecruiting.js";
import { scoutingBoard } from "../modes/careerScouting.js";
import { playerNeeds } from "../engine/playerNeeds.js";
import { needsLineHtml } from "./needsLine.js";
import { scoutingBoardHtml, sourceLabel } from "./draftScoutingHtml.js";
import { lockerRoomHtml } from "./lockerRoomHtml.js";
import { contractsHtml } from "./contractsHtml.js";
import { freeAgencyHtml } from "./freeAgencyHtml.js";
import { contactsHtml, entryExtraHtml } from "./contactsHtml.js";
import { recruitingHtml } from "./recruitingHtml.js";

const say = (lang, zh, en) => (lang === "en" ? en : zh);


function teamName(career, teamNames, teamId) {
  return teamNames?.[teamId] || career?.season?.teams?.[teamId]?.name || teamId || "—";
}

function actionTarget(event) {
  return event?.target?.closest?.("[data-action]") || null;
}

function invoke(handler, button, ...args) {
  if (typeof handler !== "function" || button?.disabled) return undefined;
  button.disabled = true;
  let result;
  try {
    result = handler(...args);
  } catch (error) {
    button.disabled = false;
    throw error;
  }
  if (result && typeof result.finally === "function") {
    return result.finally(() => {
      button.disabled = false;
    });
  }
  queueMicrotask(() => {
    button.disabled = false;
  });
  return result;
}

function selectionRow(selection, career, teamNames, lang) {
  if (selection?.forfeited) {
    return `<div class="sm-row draft-board-selection">
    <div>
      <strong>#${escapeHtml(selection?.pickNumber)} ${escapeHtml(teamName(career, teamNames, selection?.teamId))}</strong>
      <div>${say(lang, "放弃此签 · 未选人，不占名单", "Passed · no player, no roster spot")}</div>
    </div>
  </div>`;
  }
  const contract = selection?.contract || {};
  const years = contract.yearsRemaining ?? contract.years ?? 4;
  const contractLength = Number(years) === 4
    ? say(lang, "四年", "4-year")
    : say(lang, `${escapeHtml(years)}年`, `${escapeHtml(years)}-year`);
  const waived = selection?.waived?.name
    ? say(lang, ` · 裁掉 ${escapeHtml(selection.waived.name)}`, ` · waived ${escapeHtml(selection.waived.name)}`)
    : "";
  return `<div class="sm-row draft-board-selection">
    <div>
      <strong>#${escapeHtml(selection?.pickNumber)} ${escapeHtml(teamName(career, teamNames, selection?.teamId))}</strong>
      <div>${escapeHtml(selection?.name || selection?.bref || "—")} · ${escapeHtml(sourceLabel(selection?.source, lang))}</div>
      <div class="tiny">${contractLength}${say(lang, "合同", " contract")} · ¤${escapeHtml(contract.salary ?? "—")}${waived}</div>
    </div>
  </div>`;
}

/** Was the "show the other prospects" fold open before this repaint? (A scout click must not fold it shut.) */
function moreIsOpen(container) {
  return !!container.querySelector?.(".draft-scout-more")?.open;
}

/** The board of a draft opened before B271 (no scouting stamp): unchanged, so an old save reads as it always did. */
function legacyProspectCards(draft, lang, waiverRequired) {
  const prospects = [...(draft.prospects || [])].sort(
    (left, right) =>
      Number(right.scoutingRange?.max || 0) - Number(left.scoutingRange?.max || 0) ||
      Number(right.scoutingRange?.min || 0) - Number(left.scoutingRange?.min || 0) ||
      String(left.name || "").localeCompare(String(right.name || "")),
  );
  return prospects
    .map((prospect) => `<button type="button" class="draft-board-prospect" data-action="pick" data-prospect-id="${escapeHtml(prospect.prospectId)}"${waiverRequired ? " disabled" : ""}>
      <strong>${escapeHtml(prospect.name)}</strong>
      <span>${escapeHtml(prospect.pos || prospect.player?.pos || "—")} · ${escapeHtml(sourceLabel(prospect.source, lang))}</span>
      <span>${say(lang, "球探区间", "Scout range")} ${escapeHtml(prospect.scoutingRange?.min ?? "—")}–${escapeHtml(prospect.scoutingRange?.max ?? "—")}</span>
      <span>${say(lang, "年龄", "Age")} ${escapeHtml(prospect.player?.age ?? "—")} · ${say(lang, "当前卡年", "Card year")} ${escapeHtml(prospect.player?.season ?? "—")}</span>
    </button>`)
    .join("");
}

export function renderDraftBoard(container, { career, teamNames = {}, lang = getLang() } = {}, handlers = {}) {
  if (!container) return container;
  container.onclick = null;
  container.onchange = null;
  const waiveFirst = say(lang, "请先选择要裁掉的球员。", "Choose a player to waive first.");

  if (!career?.management) {
    container.innerHTML = `<p class="tiny">${say(lang, "选秀属于长期生涯模式，请先创建或载入长期生涯。", "The draft belongs to a long career. Create or load one first.")}</p>`;
    return container;
  }

  const storedDraft = career.management.draft;
  const draft =
    storedDraft?.year === career.season?.year || career.phase === "draft"
      ? storedDraft
      : null;
  const seasonDone = career.season?.phase === "done";
  if (!draft) {
    const nextYear = Number(career.season?.year || 0);
    // B271: the coming class can be scouted all season, and still before the draft opens.
    const preview = scoutingBoard(career);
    const previewHtml = preview ? scoutingBoardHtml(preview, { lang, expanded: moreIsOpen(container) }) : "";
    container.innerHTML = seasonDone
      ? `<div class="draft-board-empty"><p>${say(lang, "赛季已经结束，可以进入休赛期选秀。", "The season is over. You can enter the offseason draft.")}</p>
          <button type="button" class="btn primary" data-action="prepare-draft">${say(lang, "进入休赛期选秀", "Enter the offseason draft")}</button></div>${previewHtml}`
      : `<div class="draft-board-empty"><p>${say(lang, `下一届选秀：${escapeHtml(nextYear)} 年。`, `Next draft: ${escapeHtml(nextYear)}.`)}</p>
          <p class="tiny">${say(lang, "完成总决赛后即可亲自做出选择。", "Finish the Finals to make the picks yourself.")}</p></div>${previewHtml}`;
  } else {
    const selections = (draft.selections || [])
      .map((selection) => selectionRow(selection, career, teamNames, lang))
      .join("");
    const userPicks = (draft.selections || []).filter(
      (selection) => selection.teamId === career.season?.userTeamId,
    );
    const pickJoiner = say(lang, "、", ", ");
    if (draft.status === "complete") {
      const pickList = userPicks.map((s) => (s.forfeited ? say(lang, "放弃此签", "Passed") : s.name)).join(pickJoiner);
      container.innerHTML = `<section class="draft-board-panel">
        <header class="draft-board-head"><div><h4>${say(lang, `${escapeHtml(draft.year)} 年选秀完成`, `${escapeHtml(draft.year)} draft complete`)}</h4>
        <p class="tiny">${say(lang, "你的选择：", "Your picks: ")}${escapeHtml(pickList || "—")}</p></div></header>
        <div class="draft-board-selections">${selections || `<p class="tiny">${say(lang, "暂无选择记录", "No picks recorded")}</p>`}</div>
        <div class="btn-row"><button type="button" class="btn primary" data-action="complete-offseason">${say(lang, "开始新赛季", "Start the new season")}</button></div>
      </section>`;
    } else {
      const currentTeamId = draft.order?.[draft.currentPick];
      const userTurn = currentTeamId === career.season?.userTeamId;
      const userRoster =
        career.season?.teams?.[career.season?.userTeamId]?.players || [];
      const waiverControl =
        userTurn && userRoster.length >= 15
          ? `<label class="draft-waiver-control">${say(lang, "为新秀腾位置", "Clear a roster spot")}
              <select class="draft-waiver-select">
                <option value="" disabled selected>${say(lang, "选择要裁掉的球员", "Choose a player to waive")}</option>${userRoster
                .map(
                  (player) =>
                    `<option value="${escapeHtml(player.id)}">${escapeHtml(player.name || player.bref || player.id)}</option>`,
                )
                .join("")}</select>
              <span class="draft-waiver-error" hidden></span>
            </label>`
          : "";
      const waiverRequired = userTurn && userRoster.length >= 15;
      // B271: a scouted draft shows the front office's bands; an unstamped one (opened before B271) keeps its legacy board.
      const scouted = scoutingBoard(career);
      const prospectsBlock = !userTurn
        ? `<div class="draft-board-prospects"><p class="draft-board-recovery">${say(lang, "电脑球队仍在选秀计时中，暂时不能代替其选人。请重新载入存档以恢复自动推进。", "The CPU team is still on the clock. You can't pick for them. Reload the save to resume the auto-pick.")}</p></div>`
        : scouted
          ? scoutingBoardHtml(scouted, { lang, pickable: true, pickDisabled: waiverRequired, expanded: moreIsOpen(container) })
          : `<div class="draft-board-prospects">${legacyProspectCards(draft, lang, waiverRequired)}</div>`;
      const userSlots = (draft.order || []).filter((id) => id === career.season?.userTeamId).length;
      const userSelections = (draft.selections || []).filter((s) => s.teamId === career.season?.userTeamId);
      const userPicked = userSelections.filter((s) => !s.forfeited).length;
      const userForfeited = userSelections.filter((s) => s.forfeited).length;
      const slotsLine =
        userSlots > 1
          ? `<p class="tiny">${say(
              lang,
              `我方本届签位共 ${userSlots} 个，已选 ${userPicked} 个${userForfeited ? `，放弃 ${userForfeited} 个` : ""}`,
              `Your picks this draft: ${userSlots}. Taken: ${userPicked}.${userForfeited ? ` Passed: ${userForfeited}.` : ""}`,
            )}</p>`
          : "";
      const forfeitControl = userTurn
        ? `<div class="btn-row"><button type="button" class="btn small ghost" data-action="forfeit">${say(lang, "放弃此签（不选人，不占名单）", "Pass (no player, no roster spot)")}</button></div>`
        : "";
      const roundBit = draft.round > 1
        ? say(lang, `第 ${escapeHtml(draft.round)} 轮 · `, `Round ${escapeHtml(draft.round)} · `)
        : "";
      const onClock = say(
        lang,
        `当前第 ${escapeHtml(Number(draft.currentPick) + 1)} 顺位 · ${escapeHtml(teamName(career, teamNames, currentTeamId))} 选择`,
        `Pick ${escapeHtml(Number(draft.currentPick) + 1)} · ${escapeHtml(teamName(career, teamNames, currentTeamId))} on the clock`,
      );
      container.innerHTML = `<section class="draft-board-panel">
        <header class="draft-board-head"><div><h4>${say(lang, `${escapeHtml(draft.year)} 年选秀`, `${escapeHtml(draft.year)} draft`)}</h4>
        <p>${roundBit}${onClock}</p>${slotsLine}</div></header>
        ${waiverControl}
        ${forfeitControl}
        ${prospectsBlock}
        <h4>${say(lang, "已完成选择", "Picks so far")}</h4>
        <div class="draft-board-selections">${selections || `<p class="tiny">${say(lang, "尚无选择", "No picks yet")}</p>`}</div>
      </section>`;
    }
  }

  container.onclick = (event) => {
    const button = actionTarget(event);
    if (!button) return undefined;
    if (button.dataset.action === "prepare-draft") {
      return invoke(handlers.prepareDraft, button);
    }
    if (button.dataset.action === "pick") {
      const waivePlayerId =
        container.querySelector?.(".draft-waiver-select")?.value || null;
      const waiverError = container.querySelector?.(".draft-waiver-error");
      if (container.querySelector?.(".draft-waiver-select") && !waivePlayerId) {
        if (waiverError) {
          waiverError.textContent = waiveFirst;
          waiverError.hidden = false;
        }
        return undefined;
      }
      return invoke(
        handlers.pickProspect,
        button,
        button.dataset.prospectId,
        waivePlayerId ? { waivePlayerId } : {},
      );
    }
    if (button.dataset.action === "forfeit") {
      return invoke(handlers.forfeitPick, button);
    }
    if (button.dataset.action === "workout") {
      return invoke(handlers.inviteWorkout, button, button.dataset.prospectId);
    }
    if (button.dataset.action === "interview") {
      return invoke(handlers.interviewProspect, button, button.dataset.prospectId);
    }
    if (button.dataset.action === "scout") {
      return invoke(handlers.scoutProspect, button, button.dataset.prospectId);
    }
    if (button.dataset.action === "complete-offseason") {
      return invoke(handlers.completeOffseason, button);
    }
    return undefined;
  };
  container.onchange = (event) => {
    if (!event?.target?.matches?.(".draft-waiver-select")
      && event?.target !== container.querySelector?.(".draft-waiver-select")) return;
    const selected = Boolean(container.querySelector?.(".draft-waiver-select")?.value);
    container.querySelectorAll?.('[data-action="pick"]').forEach((button) => {
      button.disabled = !selected;
    });
    const waiverError = container.querySelector?.(".draft-waiver-error");
    if (waiverError) {
      waiverError.textContent = selected ? "" : waiveFirst;
      waiverError.hidden = selected;
    }
  };
  return container;
}

const FOCUS_OPTIONS = [
  ["balanced", "均衡", "Balanced"],
  ["shooting", "投射", "Shooting"],
  ["playmaking", "组织", "Playmaking"],
  ["defense", "防守", "Defense"],
  ["conditioning", "体能", "Conditioning"],
];
const ROLE_OPTIONS = [
  ["alpha", "核心", "Alpha"],
  ["starter", "首发", "Starter"],
  ["sixth", "第六人", "Sixth man"],
  ["role", "角色球员", "Role player"],
  ["bench", "替补", "Bench"],
];
const LOAD_OPTIONS = [
  ["low", "低", "Low"],
  ["normal", "正常", "Normal"],
  ["high", "高", "High"],
];
const FOCUS_VALUES = new Set(FOCUS_OPTIONS.map(([value]) => value));
const ROLE_VALUES = new Set(ROLE_OPTIONS.map(([value]) => value));
const LOAD_VALUES = new Set(LOAD_OPTIONS.map(([value]) => value));

function isDisplayPlan(value, source = null) {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      FOCUS_VALUES.has(value.focus) &&
      ROLE_VALUES.has(value.role) &&
      LOAD_VALUES.has(value.load) &&
      (value.mentorBref === null || typeof value.mentorBref === "string") &&
      (!source || value.source === source),
  );
}

function options(entries, selected, lang) {
  return entries
    .map(([value, zh, en]) => `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(say(lang, zh, en))}</option>`)
    .join("");
}

function developmentEffects(player, lang) {
  const effect = player?._developmentEffects;
  if (!effect || typeof effect !== "object") return "";
  const reasons = Array.isArray(effect.reasons) ? effect.reasons.join(say(lang, "、", ", ")) : "";
  const points = escapeHtml(effect.totalPoints ?? 0);
  const morale = `${Number(effect.moraleDelta) >= 0 ? "+" : ""}${escapeHtml(effect.moraleDelta ?? 0)}`;
  const risk = `${Number(effect.injuryRiskDelta) >= 0 ? "+" : ""}${escapeHtml(effect.injuryRiskDelta ?? 0)}`;
  const body = say(
    lang,
    `上次休赛期：成长 ${points} 点 · 士气 ${morale} · 负荷/伤病风险 ${risk}`,
    `Last offseason: ${points} growth · morale ${morale} · load / injury risk ${risk}`,
  );
  return `<div class="development-plan-effects tiny">${body}${reasons ? ` · ${escapeHtml(reasons)}` : ""}</div>`;
}

/** B273: what stands out about this player's character. Always flagged as the game's inference, never a claim about the person. */
function needsLine(player, lang) {
  const { focus } = playerNeeds(player, { overall: overall(player) });
  return `<div class="tiny development-needs">${needsLineHtml(focus, lang)}</div>`;
}

export function renderDevelopmentPlans(container, { career, lang = getLang() } = {}, handlers = {}) {
  if (!container) return container;
  container.onclick = null;
  container.onchange = null;
  if (!career?.management) {
    container.innerHTML = `<p class="tiny">${say(lang, "发展方案属于长期生涯模式，请先创建或载入长期生涯。", "Development plans belong to a long career. Create or load one first.")}</p>`;
    return container;
  }
  const roster = career.season?.teams?.[career.season?.userTeamId]?.players || [];
  const manual = career.manualOverrides?.training || {};
  const recommendations = career.recommendations?.training || {};
  const executable = career.management?.developmentPlans || {};
  const rows = [...roster]
    .sort((left, right) => overall(right) - overall(left) || String(left.name || "").localeCompare(String(right.name || "")))
    .map((player) => {
      const ownsManual = Object.prototype.hasOwnProperty.call(manual, player.bref);
      const validManual = isDisplayPlan(manual[player.bref], "manual");
      const executablePlan = isDisplayPlan(executable[player.bref])
        ? executable[player.bref]
        : null;
      const recommendedPlan = isDisplayPlan(recommendations[player.bref])
        ? recommendations[player.bref]
        : null;
      const plan = ownsManual && !validManual
        ? {
            focus: "balanced",
            role: "role",
            mentorBref: null,
            load: "normal",
          }
        : executablePlan || recommendedPlan || {
        focus: "balanced",
        role: "role",
        mentorBref: null,
        load: "normal",
      };
      const marker = ownsManual
        ? validManual
          ? say(lang, "手动", "Manual")
          : say(lang, "手动（无效）", "Manual (invalid)")
        : recommendedPlan
          ? say(lang, "自动建议", "Suggested")
          : say(lang, "未设置", "Not set");
      const mentors = [
        ["", "无导师", "No mentor"],
        ...roster
          .filter((entry) => entry.bref !== player.bref)
          .map((entry) => [entry.bref, entry.name || entry.bref, entry.name || entry.bref]),
      ];
      return `<div class="development-plan-row" data-plan-row="${escapeHtml(player.bref)}">
        <div class="development-plan-player">
          <strong>${escapeHtml(player.pos || player.playPos || "—")} ${escapeHtml(player.name || player.bref)}</strong>
          <span class="development-plan-marker">${escapeHtml(marker)}</span>
          <div class="tiny">${say(
            lang,
            `OVR ${escapeHtml(overall(player))} · 年龄 ${escapeHtml(player.age ?? "—")} · 当前角色 ${escapeHtml(player.roleExpectation || "—")} / ${escapeHtml(player.targetMinutes ?? "—")} 分钟`,
            `OVR ${escapeHtml(overall(player))} · age ${escapeHtml(player.age ?? "—")} · current role ${escapeHtml(player.roleExpectation || "—")} / ${escapeHtml(player.targetMinutes ?? "—")} min`,
          )}</div>
          ${needsLine(player, lang)}
          ${developmentEffects(player, lang)}
        </div>
        <label>${say(lang, "重点", "Focus")}<select class="development-plan-focus">${options(FOCUS_OPTIONS, plan.focus, lang)}</select></label>
        <label>${say(lang, "角色", "Role")}<select class="development-plan-role">${options(ROLE_OPTIONS, plan.role, lang)}</select></label>
        <label>${say(lang, "导师", "Mentor")}<select class="development-plan-mentor">${options(mentors, plan.mentorBref || "", lang)}</select></label>
        <label>${say(lang, "负荷", "Load")}<select class="development-plan-load">${options(LOAD_OPTIONS, plan.load, lang)}</select></label>
        <button type="button" class="btn small primary" data-action="save-plan" data-bref="${escapeHtml(player.bref)}">${say(lang, "保存方案", "Save plan")}</button>
      </div>`;
    })
    .join("");

  const settled = settleRecruiting(career);
  const recruitBoard = recruitingBoard(settled);
  const contacts = contactsBoard(settled);
  const recruiting = recruitBoard
    ? recruitingHtml(recruitBoard, { lang, extra: (entry) => entryExtraHtml(entry.bref, contacts?.people[entry.bref], lang) }) + contactsHtml(contacts?.contacts, recruitBoard, lang)
    : "";
  const locker = lockerRoomHtml(lockerBoard(career), { lang, can: { minutes: canDo(career, "setRotation"), reinforce: canDo(career, "trade") && canDo(career, "signFreeAgent") } });
  container.innerHTML = `${locker}${contractsHtml(contractBoard(career), { lang })}${recruiting}${freeAgencyHtml(freeAgencyBoard(career), { lang, can: canDo(career, "signFreeAgent") })}<section class="development-plan-panel">
    <header class="development-plan-head"><div><h4>${say(lang, "球员发展方案", "Player development")}</h4>
      <p class="tiny">${say(lang, "手动方案拥有最高优先级，生成建议不会覆盖它。", "A manual plan wins. Generating suggestions will not replace it.")}</p></div>
      <button type="button" class="btn small" data-action="recommend-plans">${say(lang, "生成自动建议", "Suggest plans")}</button>
    </header>
    <div class="development-plan-list">${rows || `<p class="tiny">${say(lang, "当前阵容没有球员。", "No players on the roster.")}</p>`}</div>
  </section>`;

  container.onclick = (event) => {
    const button = actionTarget(event);
    if (!button) return undefined;
    if (button.dataset.action === "recommend-plans") {
      return invoke(handlers.recommendPlans, button);
    }
    if (button.dataset.action === "locker-promise") return invoke(handlers.lockerPromise, button, button.dataset.bref);
    if (button.dataset.action === "locker-decline") return invoke(handlers.lockerDecline, button, button.dataset.bref);
    if (button.dataset.action === "locker-explain") return invoke(handlers.lockerExplain, button, button.dataset.bref);
    if (button.dataset.action === "fa-offer") {
      const row = event.target.closest?.("[data-fa-offer-row]");
      return invoke(handlers.freeAgentOffer, button, button.dataset.id, Number(row?.querySelector(".fa-salary")?.value), Number(row?.querySelector(".fa-years")?.value));
    }
    if (button.dataset.action === "fa-withdraw") return invoke(handlers.freeAgentWithdraw, button, button.dataset.id);
    if (button.dataset.action === "recruit-follow") return invoke(handlers.recruitFollow, button, event.target.closest?.("[data-recruiting]")?.querySelector(".recruit-pick")?.value);
    if (button.dataset.action === "recruit-follow-contact") return invoke(handlers.recruitFollow, button, button.dataset.bref);
    if (button.dataset.action === "recruit-chat") return invoke(handlers.recruitChat, button, button.dataset.bref, button.dataset.choice);
    if (button.dataset.action === "recruit-unfollow") return invoke(handlers.recruitUnfollow, button, button.dataset.bref);
    if (button.dataset.action !== "save-plan") return undefined;
    const row = event.target.closest?.("[data-plan-row]");
    if (!row) return undefined;
    const plan = {
      focus: row.querySelector(".development-plan-focus")?.value,
      role: row.querySelector(".development-plan-role")?.value,
      mentorBref: row.querySelector(".development-plan-mentor")?.value || null,
      load: row.querySelector(".development-plan-load")?.value,
    };
    return invoke(handlers.savePlan, button, button.dataset.bref, plan);
  };
  return container;
}

const HISTORY_FILTERS = [
  ["all", "全部", "All"],
  ["seasons", "赛季", "Seasons"],
  ["drafts", "选秀", "Drafts"],
  ["transactions", "交易", "Transactions"],
];

const FINISH_LABELS = {
  champion: "总冠军",
  finals: "总决赛",
  playoffs: "季后赛",
  lottery: "乐透区",
};

const FINISH_LABELS_EN = {
  champion: "Champion",
  finals: "Finals",
  playoffs: "Playoffs",
  lottery: "Lottery",
};

function historyCard(entry, career, lang = "zh") {
  const en = lang === "en";
  const finishLabels = en ? FINISH_LABELS_EN : FINISH_LABELS;
  const awards = [
    ["MVP", entry.awards?.mvp],
    ["DPOY", entry.awards?.dpoy],
    ["ROY", entry.awards?.roy],
  ]
    .filter(([, award]) => award?.name)
    .map(([label, award]) => `<li>${label}：${escapeHtml(award.name)}</li>`)
    .join("");
  const transactions = entry.transactions
    .map(
      (transaction) =>
        `<li>${en ? `Day ${escapeHtml(Number(transaction.day) + 1)}` : `第 ${escapeHtml(Number(transaction.day) + 1)} 日`} · ${escapeHtml(en ? transaction.descriptionEn || transaction.description : transaction.description)}</li>`,
    )
    .join("");
  const events = entry.events
    .map(
      (event) =>
        `<li>${escapeHtml(event.label || event.description || event.choice || event.type)}</li>`,
    )
    .join("");
  const pick = entry.userDraftPick
    ? `<p><strong>${en ? "Your draft pick:" : "本队选秀："}</strong>#${escapeHtml(entry.userDraftPick.pickNumber)} ${escapeHtml(entry.userDraftPick.name || entry.userDraftPick.bref || "—")} · ${escapeHtml(sourceLabel(entry.userDraftPick.source, lang))}</p>`
    : "";
  const champion = entry.championId
    ? teamName(career, {}, entry.championId)
    : "—";
  return `<article class="career-history-card" data-history-year="${escapeHtml(entry.year)}">
    <header><div><h4>${escapeHtml(entry.year)} · ${escapeHtml(entry.teamName)}</h4>
      <p>${entry.record ? (en ? `${escapeHtml(entry.record.w)}W-${escapeHtml(entry.record.l)}L` : `${escapeHtml(entry.record.w)} 胜 ${escapeHtml(entry.record.l)} 负`) : (en ? "No season summary" : "无赛季总结")} · ${escapeHtml(finishLabels[entry.finish] || entry.finish || "—")}</p></div>
      <span>${en ? "Champion:" : "冠军："}${escapeHtml(champion)}</span></header>
    ${pick}
    <details><summary>${en ? "Awards, transactions & events" : "奖项、交易与大事记"}</summary>
      ${awards ? `<h5>${en ? "Awards" : "奖项"}</h5><ul>${awards}</ul>` : ""}
      ${transactions ? `<h5>${en ? "Transactions" : "交易记录"}</h5><ul>${transactions}</ul>` : ""}
      ${events ? `<h5>${en ? "Career events" : "生涯事件"}</h5><ul>${events}</ul>` : ""}
      ${!awards && !transactions && !events ? `<p class=\"tiny\">${en ? "No more records this year." : "本年暂无更多记录。"}</p>` : ""}
    </details>
  </article>`;
}

/**
 * v1 冠军墙：只列带 trophy 的赛季（夺冠时 annualSummary 记下的那张卡）。
 * 旧存档没有 trophy 字段时这里返回空串——历史面板本身不受影响。
 */
function trophyRoomHtml(career, lang = "zh") {
  const en = lang === "en";
  const trophies = (career.management?.seasonHistory || [])
    .filter((summary) => summary?.trophy)
    .sort((a, b) => b.year - a.year);
  if (!trophies.length) return "";
  const cards = trophies.map((summary) => {
    const trophy = summary.trophy;
    const fmvp = summary.awards?.finalsMvp;
    const roster = (trophy.roster || [])
      .map((player) => escapeHtml(player?.name || ""))
      .filter(Boolean)
      .join(en ? ", " : "、");
    return `<article class="career-trophy-card">
      <header><h4>${escapeHtml(summary.year)} · ${escapeHtml(summary.teamName)}</h4>
      <p>${en ? `Finals: beat ${escapeHtml(trophy.opponentName)} ${escapeHtml(trophy.seriesScore)}` : `总决赛 ${escapeHtml(trophy.seriesScore)} 击败 ${escapeHtml(trophy.opponentName)}`}</p></header>
      ${fmvp?.name ? `<p>${en ? "Finals MVP: " : "总决赛 MVP："}${escapeHtml(fmvp.name)}</p>` : ""}
      ${roster ? `<p>${en ? "Championship roster: " : "夺冠阵容："}${roster}</p>` : ""}
    </article>`;
  }).join("");
  return `<section class="career-trophy-room">
    <header><h4>${en ? "🏆 Trophy Room" : "🏆 冠军墙"}</h4>
    <p class="tiny">${en ? "Every championship season, with the Finals series and the roster that won it." : "历次夺冠赛季、总决赛比分与夺冠阵容。"}</p></header>
    <div class="career-trophy-list">${cards}</div>
  </section>`;
}

export function renderCareerHistory(container, { career, lang = "zh" } = {}) {
  const en = lang === "en";
  if (!container) return container;
  if (!career?.management) {
    container.onclick = null;
    container.innerHTML = `<p class=\"tiny\">${en ? "Career history belongs to long-career mode. Create or load a long career first." : "生涯历史属于长期生涯模式，请先创建或载入长期生涯。"}</p>`;
    return container;
  }
  const timeline = buildCareerTimeline(career);
  if (!HISTORY_FILTERS.some(([value]) => value === container.dataset.historyFilter)) {
    container.dataset.historyFilter = "all";
  }

  const render = () => {
    const activeFilter = container.dataset.historyFilter;
    const entries = filterCareerTimeline(timeline, activeFilter).reverse();
    const filterLabel =
      HISTORY_FILTERS.find(([value]) => value === activeFilter)?.[en ? 2 : 1] || (en ? "History" : "历史");
    const buttons = HISTORY_FILTERS.map(
      ([value, label, labelEn]) =>
        `<button type="button" class="btn small${value === activeFilter ? " active" : ""}" data-history-filter="${value}">${en ? labelEn : label}</button>`,
    ).join("");
    container.innerHTML = `<section class="career-history-panel">
      <header class="career-history-head"><div><h4>${en ? "Career History" : "长期生涯历史"}</h4><p class="tiny">${en ? "Compact seasons, drafts, transactions and milestones only." : "仅保留紧凑赛季、选秀、交易和大事记。"}</p></div>
        <div class="btn-row career-history-filters">${buttons}</div></header>
      ${trophyRoomHtml(career, lang)}
      <div class="career-history-list">${
        entries.length
          ? entries.map((entry) => historyCard(entry, career, lang)).join("")
          : `<p class="career-history-empty">${en ? `No ${escapeHtml(filterLabel)} records yet.` : `暂无${escapeHtml(filterLabel)}记录。`}</p>`
      }</div>
    </section>`;
  };

  container.onclick = (event) => {
    const button = event?.target?.closest?.("[data-history-filter]");
    if (!button || !HISTORY_FILTERS.some(([value]) => value === button.dataset.historyFilter)) {
      return;
    }
    container.dataset.historyFilter = button.dataset.historyFilter;
    render();
  };
  render();
  return container;
}
