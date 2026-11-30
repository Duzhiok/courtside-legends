/**
 * My Team lineup editor view (ADR-010 T1): a pure string renderer. No DOM access, no storage, no state.
 * Every user-controlled string is escaped; copy is bilingual at the source (the static phrase table is for index.html only).
 */
import { overall } from "../data/players.js";
import { photoImg } from "../data/photo.js";
import { MY_TEAM_RULES } from "../myteam/lineup.js";
import { playerSlotPos } from "../engine/gameplan.js";
import { subAttrChipsHtml } from "./rotationBoard.js";
import { esc } from "../core/html.js";
import { TL } from "../i18n.js";
import { leagueTierPickerHtml } from "./leagueTierPicker.js";

/** Plain-language text for a validation issue (or a blocked editor action). */
export function issueText(issue, lang = "zh") {
  switch (issue.code) {
    case "guest": return TL(lang, "登录或创建账号后，才能用你的收藏组建 My Team 球队。", "Sign in or create an account to build a My Team lineup from your collection.");
    case "not_owned": return TL(lang, "名单里有不属于你收藏的球员卡。", "The roster contains cards that are not in your collection.");
    case "duplicate_person": return TL(lang, "同一位球员只能选一张赛季卡。", "Only one season card per player.");
    case "roster_small": return TL(lang, `名单还差 ${issue.min - issue.have} 人（至少 ${issue.min} 人才能开赛季，现有 ${issue.have}）。`, `Add ${issue.min - issue.have} more (a season needs at least ${issue.min}; you have ${issue.have}).`);
    case "roster_large": return TL(lang, `名单最多 ${issue.max} 人，现有 ${issue.have}。`, `At most ${issue.max} players; you have ${issue.have}.`);
    case "starters_count": return TL(lang, `需要正好 ${issue.need} 名首发，现有 ${issue.have}。`, `Exactly ${issue.need} starters needed; you have ${issue.have}.`);
    case "starter_not_in_roster": return TL(lang, "有首发不在名单内。", "A starter is not on the roster.");
    case "coach_not_owned": return TL(lang, "当前教练不在你的收藏里，请到收藏页重新选择教练。", "The selected coach is not in your collection; pick a coach in the collection.");
    case "position_stack": return TL(lang, `首发里有 ${issue.count} 人挤在 ${issue.slot}，可能不平衡（不影响开赛）。`, `${issue.count} starters share ${issue.slot}; may feel lopsided (does not block).`);
    case "no_guard": return TL(lang, "首发里没有后卫，持球和外线可能吃紧（不影响开赛）。", "No guard in the starting five; ball handling may suffer (does not block).");
    case "roster_full": return TL(lang, `名单已满（最多 ${MY_TEAM_RULES.maxRoster} 人），先移出一人。`, `Roster is full (max ${MY_TEAM_RULES.maxRoster}); remove someone first.`);
    case "starters_full": return TL(lang, `首发已满 ${MY_TEAM_RULES.starters} 人，先取消一人。`, `Starting five is full; unmark someone first.`);
    case "not_on_roster": return TL(lang, "先把他加入名单，才能设为首发。", "Add him to the roster before making him a starter.");
    default: return "";
  }
}

const SOURCE_NOTE = {
  auto: ["当前是自动推荐阵容（还没有保存过）。", "This is the automatic lineup (nothing saved yet)."],
  saved: ["已载入你保存的阵容。", "Loaded your saved lineup."],
  repaired: ["你收藏变了，已自动移除失效的卡；点保存才会写入。", "Your collection changed; stale cards were dropped. Save to keep it."],
};

function rowHtml(card, { inRoster, isStarter, lang }) {
  const en = lang === "en";
  const name = en ? card.nameEn || card.name : card.name;
  return `<li class="mtl-row${inRoster ? " in" : ""}${isStarter ? " start" : ""}" data-card="${esc(card.id)}">
    <button type="button" class="mtl-pick" data-act="roster" aria-pressed="${inRoster}" aria-label="${esc(en ? `${inRoster ? "Remove" : "Add"} ${name}` : `${inRoster ? "移出" : "加入"} ${name}`)}">
      <span class="mtl-photo">${photoImg(card, "headshot")}</span>
      <span class="mtl-name"><strong>${esc(name)}</strong><small>${esc(card.season)} · ${esc(card.team)} · ${esc(playerSlotPos(card))}</small></span>
      <span class="mtl-ovr">${overall(card)}</span>
    </button>
    <button type="button" class="mtl-star" data-act="starter" aria-pressed="${isStarter}" ${inRoster ? "" : "disabled"} aria-label="${esc(en ? `Starter: ${name}` : `首发：${name}`)}">${isStarter ? "★" : "☆"}</button>
    <div class="rot-attrs sub-attrs mtl-attrs">${subAttrChipsHtml(card, lang)}</div>
  </li>`;
}

/** Start / continue a My Team season. Starting reads the SAVED lineup, so unsaved edits must be saved first. */
function seasonPanel({ eligible, dirty, resume, lang }) {
  const can = eligible && !dirty;
  const hint = !eligible ? "" : dirty ? TL(lang, "先点「保存阵容」，赛季会使用已保存的阵容。", "Save the lineup first: a season uses the saved lineup.") : "";
  return `<div class="mtl-season">
    <h4>${TL(lang, "用这套阵容打赛季", "Play a season with this lineup")}</h4>
    ${leagueTierPickerHtml(lang)}
    <div class="mtl-actions">
      <button type="button" class="btn primary" data-act="start-quick" ${can ? "" : "disabled"}>${TL(lang, "快速赛季 · 20 场", "Quick season · 20 games")}</button>
      <button type="button" class="btn" data-act="start-full" ${can ? "" : "disabled"}>${TL(lang, "完整赛季 · 82 场", "Full season · 82 games")}</button>
      ${resume ? `<button type="button" class="btn continue" data-act="resume-season"><span>${TL(lang, "继续我的赛季", "Continue my season")}</span><small class="mtl-resume-meta">${esc(resume)}</small></button>` : ""}
    </div>
    ${hint ? `<p class="tiny mtl-note">${esc(hint)}</p>` : ""}
    <p class="tiny mtl-note">${TL(lang, "开赛后阵容锁定；之后抽到或升级的卡不影响进行中的赛季。", "The lineup locks once the season starts; cards you pull or upgrade later don't affect it.")}</p>
  </div>`;
}

/**
 * @param {object} p
 * @param {string} p.lang
 * @param {object|null} p.account          null for a guest
 * @param {object[]} p.cards               owned cards, strongest first
 * @param {{rosterIds: string[], starterIds: string[]}} p.draft
 * @param {object} p.validation            validateMyTeamLineup() result
 * @param {"auto"|"saved"|"repaired"} p.source
 * @param {boolean} p.dirty                draft differs from what was loaded
 * @param {boolean} p.hasSaved             a saved preference exists on the account
 * @param {string} [p.notice]              last blocked-action / save message
 * @param {string|null} [p.resume]         label of this player's My Team season in progress (shows Continue)
 */
export function myTeamLineupHtml({ lang = "zh", account, cards = [], draft, validation, source = "auto", dirty = false, hasSaved = false, notice = "", resume = null }) {
  if (!account) {
    return `<section class="mtl-guest"><h3>${TL(lang, "我的阵容", "My lineup")}</h3>
      <p>${esc(issueText({ code: "guest" }, lang))}</p>
      <button type="button" class="btn primary" data-act="accounts">${TL(lang, "创建 / 登录账号", "Create / sign in")}</button></section>`;
  }
  if (!cards.length) {
    return `<section class="mtl-empty"><h3>${TL(lang, "我的阵容", "My lineup")}</h3>
      <p>${TL(lang, "你还没有球员卡。先去抽卡，抽到的球员会出现在这里。", "You have no player cards yet. Draw some and they will appear here.")}</p></section>`;
  }
  const inRoster = new Set(draft.rosterIds);
  const starters = new Set(draft.starterIds);
  const { counts, issues, eligible } = validation;
  const blocking = issues.filter((i) => i.level === "block");
  const warns = issues.filter((i) => i.level === "warn");
  const status = eligible
    ? `<p class="mtl-status ok" role="status">${TL(lang, "✓ 这份阵容可以开赛季", "✓ This lineup is ready for a season")}</p>`
    : `<p class="mtl-status todo" role="status">${TL(lang, "还不能开赛季，但可以继续编辑和保存：", "Not ready for a season yet, but you can keep editing and saving:")}</p>`;
  const list = (items) => (items.length ? `<ul class="mtl-issues">${items.map((i) => `<li class="${i.level}">${esc(issueText(i, lang))}</li>`).join("")}</ul>` : "");
  const [zh, en] = SOURCE_NOTE[source] || SOURCE_NOTE.auto;
  return `<section class="mtl">
    <header class="mtl-head">
      <div class="mtl-counts" aria-live="polite"><span>${TL(lang, "名单", "Roster")} <b>${counts.roster}</b>/${MY_TEAM_RULES.maxRoster}</span><span>${TL(lang, "首发", "Starters")} <b>${counts.starters}</b>/${MY_TEAM_RULES.starters}</span></div>
    </header>
    <p class="tiny mtl-note">${TL(lang, zh, en)} ${TL(lang, "点球员加入/移出名单，点星标设首发；同一球员只能选一张卡。", "Tap a player to add or remove; tap the star to start him. One card per player.")}</p>
    ${status}${list(eligible ? [] : blocking)}${list(warns)}
    ${notice ? `<p class="mtl-notice" role="status">${esc(notice)}</p>` : ""}
    <div class="mtl-actions">
      <button type="button" class="btn primary" data-act="save" ${dirty ? "" : "disabled"}>${TL(lang, "保存阵容", "Save lineup")}</button>
      <button type="button" class="btn ghost" data-act="auto">${TL(lang, "自动推荐", "Auto-pick")}</button>
      <button type="button" class="btn ghost" data-act="reset" ${hasSaved ? "" : "disabled"}>${TL(lang, "恢复自动并清除保存", "Clear saved lineup")}</button>
    </div>
    ${seasonPanel({ eligible, dirty, resume, lang })}
    <ul class="mtl-list">${cards.map((c) => rowHtml(c, { inRoster: inRoster.has(c.id), isStarter: starters.has(c.id), lang })).join("")}</ul>
  </section>`;
}
