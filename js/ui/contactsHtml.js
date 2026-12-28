/**
 * B400-R2: the after-game chat block on a followed man's card, the role line, and the contact network. Pure string builders over contactsBoard()
 * (modes/careerContacts.js). Nothing here buys, signs or moves anyone; every sentence is either a literal about what a choice does or a fact the game really
 * has (his minutes against his rank's, a need he really named). A chat that has nothing real behind it is shown disabled with the reason, never hidden.
 */
import { esc as escapeHtml } from "../core/html.js";
import { teamNameL } from "../i18n.js";
import { levelName } from "./recruitingHtml.js";
import { needsLineHtml } from "./needsLine.js";

const say = (lang, zh, en) => (lang === "en" ? en : zh);
const club = (name, lang) => escapeHtml(teamNameL(name, lang));

const CHOICE = {
  game: ["聊聊刚打完的比赛", "Talk about the game", "最稳妥，容易拉近关系，但问不出新东西。", "The safe one: the easiest way to grow the bond, but he tells you nothing new."],
  role: ["问问他在队里的角色", "Ask about his role", "他愿意说的话，你会知道他的出场分钟相对他这个排位通常得到的是偏少、相称还是偏多（来自真实数据）。", "If he opens up, you learn whether his minutes are low, fair or high for his rank (from the real numbers)."],
  future: ["聊聊他的职业目标", "Ask about his career goals", "他愿意说的话，会告诉你一件你还不知道的、他看重的事。", "If he opens up, he tells you one thing he wants that you did not know."],
  touch: ["提出保持联系", "Ask to stay in touch", "和陌生人很难答应，越熟悉越容易；答应了，关系更近一步。", "Hard to get from a stranger and easier the better you know him; if he agrees the bond grows."],
};
const WHY = {
  "nothing-new": ["他看重的事你已经都知道了。", "You already know everything that stands out about him."],
  "no-data": ["现在没有足够的出场数据能说明他的角色（联盟样本不足，或他受伤、出场太少）。", "Not enough real games to say anything about his role (too few games, hurt, or too small a sample)."],
  asked: ["这个赛季你已经问过他的角色了。", "You already asked about his role this season."],
};
const ROLE = {
  short: ["他的出场时间明显少于他这个排位的人通常得到的", "his minutes are well below what men at his rank usually get"],
  fair: ["他的出场时间和他这个排位相称", "his minutes are about what men at his rank get"],
  more: ["他的出场时间高于他这个排位的人通常得到的", "his minutes are above what men at his rank usually get"],
};

const roleText = (state, lang) => say(lang, ROLE[state]?.[0] ?? "", ROLE[state]?.[1] ?? "");

/** What a finished chat said, in one sentence. */
function resultText(last, lang) {
  const { choice, open, needs, role } = last;
  if (choice === "game") return open ? say(lang, "你们聊得很投机，关系更近了一步。", "You talked the game over and got on well: the bond grew.") : say(lang, "他客气地聊了几句，没有更多：关系没有变化。", "He was polite and brief: the bond did not change.");
  if (choice === "touch") return open ? say(lang, "他答应保持联系：关系更近了一步。", "He agreed to stay in touch: the bond grew.") : say(lang, "他还不太想这样：关系没有变化。", "He is not ready for that yet: the bond did not change.");
  if (choice === "role") return open && role ? say(lang, `他愿意谈：${roleText(role, lang)}。`, `He opened up: ${roleText(role, lang)}.`) : say(lang, "他不想谈自己的角色。", "He did not want to talk about his role.");
  const line = open && needs.length ? needsLineHtml(needs, lang) : "";
  return line ? say(lang, `他愿意谈他想要的：${line}`, `He told you what he wants: ${line}`) : say(lang, "他没有多说自己想要什么。", "He did not say much about what he wants.");
}

/** The role line of a followed man's card: read live once he trusts you, otherwise only what he told you (and when). */
export function roleLineHtml(role, lang) {
  if (!role) return "";
  if (role.live) return say(lang, `他现在的角色（据本赛季真实出场分钟）：${roleText(role.state, lang)}。`, `His role right now (from this season's real minutes): ${roleText(role.state, lang)}.`);
  return say(lang, `${role.year} 赛季他告诉你：${roleText(role.state, lang)}（那是当时的情况，之后可能变了）。`, `In ${role.year} he told you: ${roleText(role.state, lang)} (that was then; it may have changed).`);
}

/** The block under a followed man's card: the open chance with its four choices, or the last chat of this season. `person` is contactsBoard().people[bref]. */
export function chatBlockHtml(bref, person, lang) {
  if (!person) return "";
  const { chat, last } = person;
  const lastLine = last ? `<p class="tiny" data-chat-last>${say(lang, `上次交流（对 ${club(last.club, lang)} 之后）：`, `Last chat (after the game against ${club(last.club, lang)}): `)}${resultText(last, lang)}</p>` : "";
  if (!chat) return lastLine;
  const buttons = chat.choices.map((choice) => {
    const [zh, en, zhNote, enNote] = CHOICE[choice.id];
    const why = choice.why ? `<span class="tiny chat-why">${say(lang, WHY[choice.why][0], WHY[choice.why][1])}</span>` : `<span class="tiny">${say(lang, zhNote, enNote)}</span>`;
    return `<div class="chat-choice"><button type="button" class="btn small" data-action="recruit-chat" data-bref="${escapeHtml(bref)}" data-choice="${choice.id}"${choice.enabled ? "" : " disabled"}>${say(lang, zh, en)}</button>${why}</div>`;
  }).join("");
  return `${lastLine}<div class="chat-block" data-chat-open="${escapeHtml(bref)}">
    <p class="tiny"><strong>${say(lang, `赛后交流：第 ${chat.night + 1} 个比赛日你的球队和 ${club(chat.teamName, lang)} 打过比赛，你可以和他聊几句。`, `After the game: your club played ${club(chat.teamName, lang)} on day ${chat.night + 1}, and you can have a word with him.`)}</strong>
      ${say(lang, "不聊也行：这次机会会保留到你们下次交手。聊一次就用掉这一晚；他愿不愿意说，取决于他的性格和你们的关系，不保证每次都有收获。", "You may skip it: the chance stays until your clubs next meet. A chat uses up that night; whether he opens up depends on his character and how well you know each other, and a chat does not always get you something.")}</p>
    <div class="chat-choices">${buttons}</div>
  </div>`;
}

/** Everything the chat adds under a followed man's card: his role (if known) and the chat block. */
export function entryExtraHtml(bref, person, lang) {
  const role = roleLineHtml(person?.role, lang);
  return `${role ? `<p class="tiny">${role}</p>` : ""}${chatBlockHtml(bref, person, lang)}`;
}

const WHERE = { yours: ["现在在你的球队里", "now on your club"], gone: ["已不在联盟的任何名单里（退役或离开了联盟）", "on no roster and not in the pool (retired or out of the league)"], free: ["自由球员", "a free agent"] };

/** Everyone you have a bond with or something told by and are not following now. `board` is recruitingBoard() (for the follow limit). */
export function contactsHtml(contacts, board, lang) {
  if (!contacts?.length) return "";
  const rows = contacts.map((one) => {
    const where = one.status === "team" ? club(one.teamName, lang) : say(lang, WHERE[one.status][0], WHERE[one.status][1]);
    const needs = one.needs.length ? needsLineHtml(one.needs, lang) : say(lang, "你不知道他看重什么。", "You do not know what he wants.");
    const canFollow = (one.status === "team" || one.status === "free") && board && !board.full;
    const follow = canFollow ? `<button type="button" class="btn small" data-action="recruit-follow-contact" data-bref="${escapeHtml(one.bref)}">${say(lang, "重新关注", "Follow again")}</button>` : "";
    const last = one.lastYear ? say(lang, `，上次接触：${one.lastYear} 赛季`, `, last contact: ${one.lastYear}`) : "";
    return `<article class="locker-card" data-contact="${escapeHtml(one.bref)}" data-status="${one.status}"><strong>${escapeHtml(one.name)}</strong>
      <p class="tiny">${say(lang, `关系：${levelName(one.levelId, lang)}${last}`, `Bond: ${levelName(one.levelId, lang)}${last}`)} · ${where}</p>
      <p class="tiny">${needs}</p>${follow}</article>`;
  }).join("");
  return `<section class="locker-room-panel" data-contacts>
    <header><h4>${say(lang, "人脉", "Contacts")}</h4>
      <p class="tiny">${say(lang, "你认识的人，不论你现在是否关注他们：取消关注、他换了球队，关系都还在。他们和招募名单不是一回事，不占 8 人的名额；退役或不在联盟的人只作为历史联系人保留，不能再招募。", "Everyone you know, whether or not you follow him now: stopping, or his moving club, does not end the bond. This is not the watch-list and does not use its 8 places; a man who retired or left the league stays as a past contact and can no longer be recruited.")}</p></header>
    ${rows}
  </section>`;
}
