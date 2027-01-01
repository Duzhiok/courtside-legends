/**
 * GM2-S1 (B274): the locker-room panel's HTML. Pure string builders over lockerBoard(); leagueManagementView.js owns the clicks.
 * It says only what the season's numbers say: his minutes, what he expects, what you promised and how it is going.
 */
import { esc as escapeHtml } from "../core/html.js";
import { LOCKER_RULE, ROLE_GAP, TRUST_RULE } from "../career/lockerRoom.js";
import { foldedNoteHtml } from "./foldedNote.js";
import { needsLineHtml } from "./needsLine.js";

const say = (lang, zh, en) => (lang === "en" ? en : zh);

/** GM8: the reputations the club has earned, each with the real numbers behind it (js/career/teamReputation.js). Nothing earned yet = nothing shown. */
const REPUTATION = {
  keepsWord: ["言出必行", "Keeps its word", ({ kept, broken }) => [`已兑现 ${kept} 次、违约 ${broken} 次`, `kept ${kept}, broken ${broken}`]],
  breaksWord: ["不兑现承诺", "Breaks its word", ({ kept, broken, forgiven }) => [`兑现 ${kept} 次、违约 ${broken} 次${forgiven ? `（已用真实出场弥补 ${forgiven} 次）` : ""}`, `kept ${kept}, broken ${broken}${forgiven ? ` (${forgiven} made up for with real minutes)` : ""}`]],
  champion: ["冠军传统", "A title club", ({ seasons, postseason, titles }) => [`最近 ${seasons} 个赛季进入季后赛 ${postseason} 次、夺冠 ${titles} 次`, `last ${seasons} seasons: ${postseason} postseasons, ${titles} title${titles === 1 ? "" : "s"}`]],
  contender: ["常年争冠", "Perennial contender", ({ seasons, postseason }) => [`最近 ${seasons} 个赛季进入季后赛 ${postseason} 次`, `last ${seasons} seasons: ${postseason} postseasons`]],
  outside: ["长期缺席季后赛", "Shut out of the postseason", ({ seasons, postseason }) => [`最近 ${seasons} 个赛季只进入季后赛 ${postseason} 次`, `last ${seasons} seasons: only ${postseason} postseason${postseason === 1 ? "" : "s"}`]],
};

export function reputationHtml(reputation, lang) {
  const lines = (Array.isArray(reputation) ? reputation : []).filter((item) => Object.hasOwn(REPUTATION, item?.id)).map((item) => {
    const [zh, en, evidence] = REPUTATION[item.id];
    const [evZh, evEn] = evidence(item.evidence || {});
    return `<li data-team-reputation="${escapeHtml(item.id)}"><strong class="nowrap">${say(lang, zh, en)}</strong> <span class="tiny">${escapeHtml(say(lang, evZh, evEn))}</span></li>`;
  });
  return lines.length
    ? `<div class="team-reputation"><h5>${say(lang, "联盟里对你球队的看法", "What the league says of your club")}</h5><ul>${lines.join("")}</ul><p class="tiny">${say(lang, "来自长期真实行为，不能手选，也不会直接改变能力或合同。", "Earned from a long run of real behaviour: it cannot be picked and changes no rating or contract by itself.")}</p></div>`
    : "";
}
const one = (value) => (Math.round(value * 10) / 10).toFixed(1);
// "10 games" must not break between the number and its unit: on a phone the line would otherwise end on "10".
const games = (n, lang) => `<span class="nowrap">${say(lang, `${n} 场`, `${n} games`)}</span>`;

const BLOCKS = {
  "too-many": ["已有两个未了结的承诺，先兑现再说", "Two promises are still open: keep them first"],
  "season-ending": ["本赛季剩余场次不够兑现这个承诺", "Not enough games left this season to keep it"],
};
const REINFORCE = LOCKER_RULE.reinforce;

const OUTCOMES = {
  fulfilled: ["已兑现 · 士气 +", "Kept · morale +"],
  broken: ["已违约 · 士气 ", "Broken · morale "],
  void: ["作废（球员已离队）", "Void (he has left)"],
};

/** The words of each kind of talk: what he says, what you can promise, and how it is judged. */
/** The note under the answers when "explain his role" is a button he will refuse. Named after the button, because it sits under the whole row. */
function explainRefusalText(why, lang) {
  const button = say(lang, "「坦诚解释他的角色」", "“Explain his role honestly”");
  const because = why === "record"
    ? say(lang, "你对他违约多于守约", "you have broken your word to him more than you kept it")
    : say(lang, "他要的是实际的机会，不是解释", "he wants a real chance, not an explanation");
  const mend = why === "record"
    ? say(lang,
      ` 想挽回，靠真实出场：每 ${TRUST_RULE.windowGames} 场球队比赛里，他的场均分钟达到联盟同排名中位数的 ${Math.round(TRUST_RULE.ratio * 100)}%，就弥补一次违约。`,
      ` To win him back, play him: every ${TRUST_RULE.windowGames} team games in which his minutes reach ${Math.round(TRUST_RULE.ratio * 100)}% of the league median at his rank make up for one broken promise.`)
    : "";
  return say(lang, `${button}他不会接受：${because}。点了只会掉士气。${mend}`, `${button} will not land: ${because}. Pressing it only costs morale.${mend}`);
}

function talkWords(item, lang) {
  if (item.kind === "reinforce") {
    return {
      says: say(
        lang,
        `想知道球队的计划：球队 <b class="nowrap">${item.w} 胜 ${item.l} 负</b>，他是冲着冠军来的。`,
        `Wants to know the plan: the team is <b class="nowrap">${item.w}-${item.l}</b> and he is here to win titles.`,
      ),
      promise: say(
        lang,
        `承诺 ${REINFORCE.windowGames} 场内补强（引进一名 OVR ${item.minOvr}+ 的球员）`,
        `Promise a reinforcement within ${REINFORCE.windowGames} games (an OVR ${item.minOvr}+ player)`,
      ),
      rule: say(
        lang,
        `承诺按球队在窗口内真实的交易和签约判定：必须有一名 OVR ${item.minOvr}+（不低于你现在第 4 好的球员）的球员加入且仍在队中（窗口前完成的交易不算）；婉拒后 ${games(REINFORCE.cooldownGames, lang)}内他不会再提。`,
        `Judged on the team's real trades and signings in the window: an OVR ${item.minOvr}+ player (as good as your 4th-best man now) must join and still be on the roster (a deal done before the promise does not count); if you turn him down he will not raise it again for ${games(REINFORCE.cooldownGames, lang)}.`,
      ),
      role: say(lang, "只有能执行交易和签约的人才能许下补强的承诺", "Only whoever can trade and sign can promise a reinforcement"),
    };
  }
  return {
    says: item.kid
      ? say(
        lang,
        `想和你谈谈上场时间：他还年轻、想成长，却场均只打 <b class="nowrap">${one(item.actual)} 分钟</b>；联盟里和他同排名的球员平均 <b class="nowrap">${one(item.wanted)} 分钟</b>。`,
        `Wants a word about playing time: he is young and wants to grow, yet averages only <b class="nowrap">${one(item.actual)} min</b>; the league's men at his rank average <b class="nowrap">${one(item.wanted)} min</b>.`,
      )
      : say(
        lang,
        `想和你谈谈上场时间：他场均只打 <b class="nowrap">${one(item.actual)} 分钟</b>；联盟里和他同排名的球员平均 <b class="nowrap">${one(item.wanted)} 分钟</b>。`,
        `Wants a word about playing time: he averages only <b class="nowrap">${one(item.actual)} min</b>; the league's men at his rank average <b class="nowrap">${one(item.wanted)} min</b>.`,
      ),
    promise: say(lang, `承诺未来 ${LOCKER_RULE.windowGames} 场每场至少 ${item.promisedMpg} 分钟`, `Promise ${item.promisedMpg}+ min a game for the next ${LOCKER_RULE.windowGames}`),
    rule: say(
      lang,
      `承诺按他在窗口内每一场球队比赛的上场分钟平均（缺阵算 0）判定；婉拒后 ${games(LOCKER_RULE.cooldownGames, lang)}内他不会再提。`,
      `A promise is judged on his minutes over every team game in the window (a game he sits counts 0); if you turn him down he will not raise it again for ${games(LOCKER_RULE.cooldownGames, lang)}.`,
    ),
    role: say(lang, "只有能调整轮换的人才能许下上场时间的承诺", "Only whoever sets the rotation can promise minutes"),
  };
}

/** How his word-with-you stands (only once there is one): the record he judges your next answer by. */
function wordWithYouHtml(record, lang) {
  if (!record || record.kept + record.broken === 0) return "";
  // Real minutes since can make up for a broken promise (mendTrust): said only once one has, so the record never reads worse than it is.
  const mended = record.forgiven > 0;
  return `<p class="tiny" data-locker-record>${say(lang,
    `你对他的承诺记录：守约 ${record.kept} · 违约 ${record.broken}${mended ? ` · 已用真实出场弥补 ${record.forgiven}` : ""}`,
    `Your word to him so far: kept ${record.kept} · broken ${record.broken}${mended ? ` · made up for with real minutes ${record.forgiven}` : ""}`)}</p>`;
}

function askedCard(item, { lang, can, overCap }) {
  const words = talkWords(item, lang);
  const canPromise = can[item.kind] !== false;
  const block = canPromise ? item.block : "role";
  const reason = block === "role" ? words.role : block ? say(lang, ...BLOCKS[block]) : "";
  return `<article class="locker-card" data-locker-asked="${escapeHtml(item.bref)}" data-locker-kind="${item.kind}">
    <strong>${escapeHtml(item.name)}</strong>
    <p class="tiny">${words.says}</p>
    <p class="tiny">${needsLineHtml(item.focus, lang)}</p>
    ${wordWithYouHtml(item.record, lang)}
    ${item.kind === "reinforce" && overCap ? `<p class="tiny locker-reason">${say(lang, "提示：球队已超软工资帽，签自由球员只能用最低档合同，或先腾出空间。", "Heads up: the club is over the soft cap, so a free agent can only be signed on a minimum-level deal, or after you clear room.")}</p>` : ""}
    <div class="btn-row">
      <button type="button" class="btn small primary" data-action="locker-promise" data-bref="${escapeHtml(item.bref)}"${block ? " disabled" : ""}>${words.promise}</button>
      ${item.kind === "minutes" ? `<button type="button" class="btn small" data-action="locker-explain" data-bref="${escapeHtml(item.bref)}"${item.explainRefusal ? ` aria-describedby="locker-explain-hint-${escapeHtml(item.bref)}"` : ""}${canPromise ? "" : " disabled"}>${say(lang, "坦诚解释他的角色", "Explain his role honestly")}</button>` : ""}
      <button type="button" class="btn small" data-action="locker-decline" data-bref="${escapeHtml(item.bref)}"${canPromise ? "" : " disabled"}>${say(lang, "婉拒", "Turn him down")}</button>
    </div>
    ${item.explainRefusal ? `<p class="tiny" id="locker-explain-hint-${escapeHtml(item.bref)}" data-locker-explain-hint="${item.explainRefusal}">${explainRefusalText(item.explainRefusal, lang)}</p>` : ""}
    ${reason ? `<p class="tiny locker-reason">${escapeHtml(reason)}</p>` : ""}
    <p class="tiny">${words.rule}</p>
  </article>`;
}

function openLine(promise, lang) {
  const p = promise.progress;
  const reinforce = promise.kind === "reinforce";
  const window = reinforce ? REINFORCE.windowGames : LOCKER_RULE.windowGames;
  const live = reinforce
    ? say(lang, "尚未有合格的引援", "no qualifying arrival yet")
    : say(lang, `目前每场 ${p?.elapsed ? `${one(p.mpg)} 分钟` : "—"}`, `now ${p?.elapsed ? `${one(p.mpg)} min` : "—"} a game`);
  const progress = p
    ? say(lang, `进行中 ${Math.min(p.elapsed, window)}/${window} 场 · `, `In progress ${Math.min(p.elapsed, window)}/${window} games · `) + live
    : say(lang, "进行中", "In progress");
  const what = reinforce
    ? say(lang, `承诺补强（OVR ${promise.check.minOvr}+ 的球员）`, `promised a reinforcement (OVR ${promise.check.minOvr}+ player)`)
    : say(lang, `承诺每场至少 ${promise.check.minMpg} 分钟`, `promised ${promise.check.minMpg}+ min a game`);
  return `<li data-locker-open="${escapeHtml(promise.bref)}"><strong>${escapeHtml(promise.name)}</strong>: ${what} · ${progress}</li>`;
}

function settledLine(promise, lang) {
  const [zh, en] = OUTCOMES[promise.status] || ["", ""];
  const morale = promise.status === "fulfilled" ? "4" : promise.status === "broken" ? "−8" : "";
  const note = promise.pending ? say(lang, " · 士气在休赛期前记入", " · morale is applied before the offseason") : "";
  return `<li><strong>${escapeHtml(promise.name)}</strong>: ${say(lang, `${zh}${morale}`, `${en}${morale}`)}<span class="tiny"> (${escapeHtml(promise.madeYear)})${note}</span></li>`;
}

/** The whole panel. `can` says per kind of talk whether the user holds the powers to keep that promise ({minutes, reinforce}). */
const ANSWERS = {
  promise: (a, lang) => say(lang, `承诺每场至少 ${a.mpg} 分钟`, `promised ${a.mpg}+ min a game`),
  decline: (a, lang) => say(lang, "婉拒了他", "turned him down"),
  explain: (a, lang) => (a.accepted
    ? say(lang, "解释了他的角色，他接受了（会安静更久）", "explained his role; he took it (he will stay quiet longer)")
    : say(lang, "解释了他的角色，他不满意（士气 −3）", "explained his role; he was not satisfied (morale −3)")),
};

const watchingHtml = (board, lang) => (board.watching?.length
  ? `<h5>${say(lang, "开始落后（还没找你谈）", "Slipping (has not asked yet)")}</h5><ul>${board.watching.map((w) => `<li data-locker-watching="${escapeHtml(w.bref)}"><strong>${escapeHtml(w.name)}</strong>: ${say(lang, `场均 ${one(w.actual)} 分钟，同排名联盟平均 ${one(w.wanted)} 分钟`, `${one(w.actual)} min a game vs ${one(w.wanted)} for the league's men at his rank`)}</li>`).join("")}</ul>`
  : "");

const answersHtml = (board, lang) => (board.answers?.length
  ? `<h5>${say(lang, "你的回应", "Your answers")}</h5><ul>${board.answers.map((a) => `<li data-locker-answer="${escapeHtml(a.kind)}"><strong>${escapeHtml(a.name)}</strong>: ${(ANSWERS[a.kind] || (() => ""))(a, lang)}<span class="tiny"> (${escapeHtml(a.year)})</span></li>`).join("")}</ul>`
  : "");

export function lockerRoomHtml(board, { lang = "zh", can = {} } = {}) {
  const record = board.record.kept + board.record.broken
    ? `<p class="tiny">${say(lang, `你的承诺记录：守约 ${board.record.kept} · 违约 ${board.record.broken}`, `Your word so far: kept ${board.record.kept} · broken ${board.record.broken}`)}</p>`
    : "";
  const asked = board.asked.length
    ? board.asked.map((item) => askedCard(item, { lang, can, overCap: board.overCap })).join("")
    : `<p class="tiny">${board.games < ROLE_GAP.minGames
      ? say(lang, `赛季刚开始（球队打满 ${ROLE_GAP.minGames} 场后，才有联盟同排名的上场时间可以比较）。`, `The season is young (playing time is compared with the league's men at the same rank once the team has played ${ROLE_GAP.minGames} games).`)
      : say(lang, "目前没有球员找你谈话：上场时间都在正常范围，球队战绩也撑得住。", "Nobody is asking to talk: playing time is normal and the record is holding up.")}</p>`;
  const open = board.open.length ? `<h5>${say(lang, "未了结的承诺", "Open promises")}</h5><ul>${board.open.map((p) => openLine(p, lang)).join("")}</ul>` : "";
  const settled = board.settled.length
    ? `<h5>${say(lang, "已了结", "Settled")}</h5><ul>${board.settled.slice(0, 5).map((p) => settledLine(p, lang)).join("")}</ul>`
    : "";
  return `<section class="locker-room-panel" data-locker-room>
    <header><h4>${say(lang, "更衣室", "Locker room")}</h4>
      ${foldedNoteHtml(say(lang, "这是怎么判断的", "How this is decided"), say(lang, "球员只在真实数据支持时才会来找你：他的上场时间明显低于联盟里同排名球员的平均（想成长的年轻人迟迟得不到机会也算），或球队真的在输而他是冲着冠军来的。还没开口但已在落后的人会列在「开始落后」里，你可以先出手。你可以承诺最低分钟、坦诚解释他的角色（不承诺任何东西，他接不接受取决于他的性格和你过去是否守约），或婉拒。承诺由之后的比赛和交易记录兑现，兑现与否影响他的士气，不会直接改变能力。", "Players only come to you when the real numbers back it: playing time clearly below what the league's men at the same rank get (a young man who wants to grow and never gets a chance counts too), or a team that is really losing with a title-minded star on it. Men who are slipping but have not spoken up are listed under Slipping, so you can act first. You can promise a minutes floor, explain his role honestly (no promise; whether he takes it depends on his character and whether you have kept your word to him), or turn him down. Promises are judged by the games and deals that follow; keeping or breaking one moves his morale and never changes an attribute directly."))}
      ${record}</header>
    ${reputationHtml(board.reputation, lang)}
    <div class="locker-asked">${asked}</div>${watchingHtml(board, lang)}${open}${settled}${answersHtml(board, lang)}
  </section>`;
}
