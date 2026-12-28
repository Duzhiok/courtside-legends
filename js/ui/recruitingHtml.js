/**
 * B400-R1: the manager's watch-list panel. Pure string builders over recruitingBoard(); leagueManagementView.js mounts it above the free-agent window.
 * It is a list you watch and learn from, not a market: no button here buys, signs, trades or moves anyone. What it shows about a man's character
 * is exactly what the bond with him allows (career/recruiting.js knownNeeds), and it says what is still unknown instead of guessing.
 */
import { esc as escapeHtml } from "../core/html.js";
import { teamNameL } from "../i18n.js";
import { foldedNoteHtml } from "./foldedNote.js";
import { needsLineHtml } from "./needsLine.js";

const say = (lang, zh, en) => (lang === "en" ? en : zh);
const club = (name, lang) => escapeHtml(teamNameL(name, lang));

const LEVEL = {
  stranger: ["陌生", "Stranger"],
  acquaintance: ["认识", "Acquaintance"],
  familiar: ["熟悉", "Familiar"],
  trusted: ["信任", "Trusted"],
  partner: ["长期合作", "Long-term partner"],
};
export const levelName = (id, lang) => say(lang, LEVEL[id]?.[0] ?? "—", LEVEL[id]?.[1] ?? "—");

const one = (value) => (Math.round(value * 10) / 10).toFixed(1);

function whereLine(entry, lang) {
  if (entry.status === "free") return say(lang, "自由球员", "free agent");
  return club(entry.teamName, lang);
}

function dealLine(entry, lang) {
  if (entry.yearsLeft == null) return "";
  const left = entry.yearsLeft;
  const span = say(lang, `合同剩余 ${left} 年`, `${left} year${left === 1 ? "" : "s"} left on his deal`);
  if (entry.status === "free") return "";
  return left <= 1 ? say(lang, `${span}：本赛季结束后到期，之后可能进入自由市场`, `${span}: it runs out after this season, and he may reach the market`) : span;
}

function formLine(entry, lang) {
  if (!entry.form) return say(lang, "本赛季还没有他的出场数据。", "No games of his this season yet.");
  const f = entry.form;
  return say(
    lang,
    `本赛季 ${f.gp} 场：${one(f.pts)} 分 ${one(f.reb)} 篮板 ${one(f.ast)} 助攻，场均 ${one(f.min)} 分钟`,
    `This season, ${f.gp} games: ${one(f.pts)} pts, ${one(f.reb)} reb, ${one(f.ast)} ast in ${one(f.min)} min`,
  );
}

function bondLine(entry, lang) {
  const met = entry.metYears.length
    ? say(lang, `，见过面的赛季：${entry.metYears.join("、")}`, `; seasons you met: ${entry.metYears.join(", ")}`)
    : "";
  return say(lang, `关系：${levelName(entry.levelId, lang)}${met}`, `Bond: ${levelName(entry.levelId, lang)}${met}`);
}

function knowLine(entry, lang) {
  const known = entry.needs.length ? needsLineHtml(entry.needs, lang) : "";
  if (!known) return say(lang, "你还不了解他看重什么：和他的球队真正交手之后才会知道。", "You do not know yet what he wants: you learn it by really playing his club.");
  const more = entry.needsHidden > 0 ? say(lang, "（还有更多要继续接触才会知道）", " (there is more you only learn by meeting him again)") : "";
  return `${known}${more}`;
}

function nextLine(entry, lang) {
  if (entry.status === "free") return say(lang, "他是自由球员：现在就是你能正式和他谈的时候（见自由球员窗口）。", "He is a free agent: the free-agent window is where you can talk terms.");
  if (entry.metThisYear) return say(lang, "本赛季你们已经见过面了。", "You have already met this season.");
  if (entry.gamesLeft > 0) return say(lang, `本赛季你的球队还会和他的球队交手 ${entry.gamesLeft} 次。`, `Your club still plays his ${entry.gamesLeft} time${entry.gamesLeft === 1 ? "" : "s"} this season.`);
  return say(lang, "本赛季没有更多和他的球队交手的机会，下个赛季继续。", "No more games against his club this season; next season you can meet again.");
}

function entryCard(entry, lang, extra) {
  const head = `<strong>${escapeHtml(entry.name)}</strong>`;
  const unfollow = `<button type="button" class="btn small" data-action="recruit-unfollow" data-bref="${escapeHtml(entry.bref)}">${say(lang, "取消关注", "Stop following")}</button>`;
  if (entry.status === "gone" || entry.status === "yours") {
    const text = entry.status === "yours"
      ? say(lang, "他现在在你的球队里：没有什么可招募的了。", "He is on your club now: there is nothing left to recruit.")
      : say(lang, "他已经不在联盟的任何名单里（退役或离开了联盟）：对他的招募结束。", "He is on no roster and not in the pool (retired or out of the league): recruiting him is over.");
    return `<article class="locker-card" data-recruit-card="${escapeHtml(entry.bref)}" data-status="${entry.status}">${head}<p class="tiny">${text}</p><p class="tiny">${bondLine(entry, lang)}</p>${unfollow}</article>`;
  }
  const deal = dealLine(entry, lang);
  return `<article class="locker-card" data-recruit-card="${escapeHtml(entry.bref)}" data-status="${entry.status}" data-level="${entry.levelId}">
    ${head}
    <p class="tiny">${escapeHtml(entry.pos || "—")} · OVR ${entry.overall} · ${say(lang, `${entry.age} 岁`, `age ${entry.age}`)} · ${whereLine(entry, lang)}${deal ? ` · ${deal}` : ""}</p>
    <p class="tiny">${formLine(entry, lang)}</p>
    <p class="tiny">${bondLine(entry, lang)}</p>
    <p class="tiny">${knowLine(entry, lang)}</p>
    <p class="tiny">${nextLine(entry, lang)}</p>
    ${extra?.(entry) ?? ""}
    ${unfollow}
  </article>`;
}

function picker(board, lang) {
  const groups = new Map();
  for (const man of board.options) {
    const key = man.teamId ?? "";
    if (!groups.has(key)) groups.set(key, { name: man.teamName, men: [] });
    groups.get(key).men.push(man);
  }
  const label = (group) => (group.name ? club(group.name, lang) : say(lang, "自由球员", "Free agents"));
  const html = [...groups.values()]
    .map((group) => `<optgroup label="${label(group)}">${group.men.map((man) => `<option value="${escapeHtml(man.bref)}">${escapeHtml(man.name)} · ${escapeHtml(man.pos || "—")} · OVR ${man.overall}</option>`).join("")}</optgroup>`)
    .join("");
  return `<div class="recruit-add"><label>${say(lang, "关注一位球员", "Follow a player")} <select class="recruit-pick"${board.full ? " disabled" : ""}>${html}</select></label>
    <button type="button" class="btn small primary" data-action="recruit-follow"${board.full || !board.options.length ? " disabled" : ""}>${say(lang, "关注", "Follow")}</button></div>`;
}

/** The whole panel, or "" when this career has no contracts rule (nothing to watch for). `extra(entry)` is markup the caller adds to a followed man's card (the R2 chat), kept out of this file so the panel does not depend on the chat rules. */
export function recruitingHtml(board, { lang = "zh", extra } = {}) {
  if (!board) return "";
  const note = foldedNoteHtml(
    say(lang, "这是什么", "What this is"),
    say(
      lang,
      "这是你提前一两个赛季物色球员的地方，不是市场：这里不能买人、不能签约、也不会改变任何球员的球队或合同。你关注一位别队球员之后，每个赛季只要你的球队和他的球队打过比赛、而且他这个赛季为那支球队出过场，就算和他见了一面（同一赛季多场比赛只算一次；游戏只记他这个赛季打过球，不保证他在你们交手的那一晚一定在场）。见面越多，你对他越了解：认识之后知道他最突出的一项需求，熟悉之后知道他所有突出的需求。他的合同到期后如果进入自由市场，你会在自由球员窗口里看到你早就知道的这些。和他的球队打完一场之后，你还可以选择和他聊几句（见他卡片上的“赛后交流”）：不聊也行，聊一次用掉那一晚，他愿不愿意说取决于他的性格和你们的关系。",
      "This is where you scout men a season or two ahead. It is not a market: you cannot buy, sign or move anyone here, and nothing changes a man's club or contract. Once you follow a man on another club, each season in which your club plays his and he has played for that club that season counts as one meeting (many games in a season still count once; the game only records that he played for them that season, not that he was on the floor that very night). The more you meet, the more you know: as acquaintances you learn the one thing that stands out most about what he wants, as familiar the whole of it. If his deal runs out and he reaches the market, the free-agent window shows you what you already knew. After a game against his club you may also have a word with him (see \"After the game\" on his card): you can skip it, a chat uses up that night, and whether he opens up depends on his character and how well you know each other.",
    ),
  );
  const list = board.entries.length
    ? board.entries.map((entry) => entryCard(entry, lang, extra)).join("")
    : `<p class="tiny">${say(lang, "你还没有关注任何球员。", "You are not following anyone yet.")}</p>`;
  const count = say(lang, `已关注 ${board.entries.length} / ${board.max}${board.full ? "（名单已满：先取消一位才能再关注）" : ""}`, `Following ${board.entries.length} / ${board.max}${board.full ? " (full: stop following someone first)" : ""}`);
  return `<section class="locker-room-panel" data-recruiting>
    <header><h4>${say(lang, "招募观察名单", "Recruiting watch-list")}</h4>${note}<p class="tiny">${count}</p></header>
    ${list}${picker(board, lang)}
  </section>`;
}
