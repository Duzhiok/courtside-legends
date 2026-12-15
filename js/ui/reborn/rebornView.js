/**
 * Player Reborn — the public entry view (Career Player card, or ?reborn=1).
 *
 * A new run starts in the creation flow (year, destiny, identity); an
 * existing run resumes on the season screen. The view:
 *   - loads the identity from root.reborn (created once, survives refresh)
 *   - plays the 1996-97 season game by game, never bulk-simming silently
 *   - offers one training focus per week, at the week's first game
 *   - opens the takeover dialog when the driver reaches the window
 *   - settles the contract at season end and rolls the timeline over
 * Persistence is the app's root save (root.reborn, additive, v3 stays).
 */
import { mountScreen } from "../screenShell.js";
import { esc } from "../../core/html.js";
import { competitionHtml } from "./competitionView.js";
import { highlightsHtml, teammateHighlightsHtml } from "./highlightView.js";
import { recoveryHtml } from "./recoveryView.js";
import { askHtml } from "./askView.js";
import { tradeClick, tradeHtml } from "./tradeView.js";
import { offersClick, offersHtml } from "./offersView.js";
import { negotiationClick, negotiationHtml } from "./negotiationView.js";
import { mentorshipClick, mentorshipHtml, mentorStudyClick, mentorStudyProps } from "./mentorshipView.js";
import { mentorshipRecord, mirrorMentorshipToAccount } from "../../reborn/mentorship.js";
import { applyAsk, askContext, assessAsk } from "../../reborn/ask.js";
import { applyStart } from "../../reborn/start.js";
import { reviewOutcomeText } from "./reviewView.js";
import { playTryout } from "../../reborn/tryout.js";
import { tryoutBlocker } from "../../reborn/tryoutRules.js";
import { confirmAction } from "../confirmModal.js";
import { isRetired, legendsOf, mirrorRetirementToAccount, retireCareer } from "../../reborn/retirement.js";
import { legendsRoomHtml, retirementHtml } from "./legacyView.js";
import { buildPlayerCard } from "../../reborn/identity.js";
import { creationHtml, createRebornFromChoice, seedFromSearch, newCustomSpec, lookSnapshotFor } from "./creation.js";
import { actionFromTarget, reduceBuilder, refreshBuilder } from "./customBuilder.js";
import { createAvatarSlot, customProfileHtml } from "./customProfile.js";
import { createAvatarChips } from "./avatarChip.js";
import { developmentHtml } from "./developmentView.js";
import { buyUpkeep, upkeepOffer } from "../../reborn/upkeep.js";
import { summerBoostOffer } from "../../reborn/summerBoost.js";
import { summerBoostGain } from "../../reborn/summerGain.js";
import { REBORN_GAMES_PER_WEEK, buildSeason, playGame } from "../../reborn/season.js";
import {
  fastForward,
  nextFastForwardTarget,
  describeFastForwardTarget,
  describeFastForwardEvent,
} from "../../reborn/fastForward.js";
import { latestRevealHint, revealLine } from "../../reborn/reveal.js";
import { ROLE_LABEL, TRAINING_TRUST, roleForTrust, trainingTrust, describeTrustChange, describeNextTier, TRUST_START } from "../../reborn/trust.js";
import { describeVacancy } from "../../reborn/availability.js";
import { describeDecided } from "../../reborn/decided.js";
import { settleRebornPromises } from "../../reborn/promiseSettle.js";
import { challengeRival, mirrorRivalriesToAccount, rivalryLedger, rivalryTimelineEvent } from "../../reborn/rivalry.js";
import { rivalryPregameHtml, rivalryReportHtml, rivalryTimelineLine, rivalsPanelHtml } from "./rivalryView.js";
import { acceptJerseyExchange, declineJerseyExchange, jerseyState } from "../../collectibles/jerseyExchange.js";
import { mirrorJerseysToAccount } from "../../collectibles/jerseyCollection.js";
import { jerseyOffersHtml } from "./jerseyOfferView.js";
import { promiseBannerHtml } from "../promiseBannerView.js";
import { chooseFocus, TRAINING_FOCI, TRAINING_FOCUS_LABEL, describeGrowth } from "../../reborn/training.js";
import { aimClick, fragmentsPanelHtml, fragmentsReportLines, intensiveClick, legacyClick, specializeClick, studyClick, summerClick, unlockClick } from "./fragmentsView.js";
import { mirrorUnlocksToAccount, runUnlockIds } from "../../collectibles/legacyCosmetics.js";
import { readAutoDefense, readParticipation, writeAutoDefense, writeParticipation } from "../../reborn/participation.js";
import { settleSkills } from "../../reborn/skillSettle.js";
import { activeStudy } from "../../reborn/study.js";
import { levelUpBannerHtml, loadoutClick, loadoutHtml } from "./loadoutView.js";
import { shelfClick, shelfHtml } from "./shelfView.js";
import { trainingBriefHtml } from "./trainingBrief.js";
import { effectiveExtras } from "../../reborn/skillShelf.js";
import { buildLabelHtml, skillTreeClick, skillTreeHtml } from "./skillTreeView.js";
import { emptySkillNotes, skillMasteryBannerHtml } from "./skillStageView.js";
import { skillStage } from "../../reborn/skillStage.js";
import { paidOf } from "../../reborn/skillPrep.js";
import { treeSkillIds } from "../../reborn/skillTree.js";
import { createSurgeHook, createTakeoverHook, describeTakeoverOutcome } from "./takeover.js";
import { activeExperiments, experimentOn, setExperiment } from "../../core/experiments.js";
import { labClick, labCopyClick, labCopyMessage, labHtml } from "./labView.js";
import { playtestRecord, recordedErrors, watchErrors } from "../../reborn/playtestRecord.js";

watchErrors(); // the lab's record lists what broke on this page load, so the listener starts when the view loads, not when the lab opens
import { describeSurge } from "../../reborn/surge.js";
import { describeProgress, describeStatus, describeStatusChange, statusProgress } from "../../reborn/tacticalStatus.js";
import { describeOffenseFeedback } from "./offenseMovesView.js";
import { describeAgencyFeedback, describeDefenseFeedback, describeGlueFeedback, describeSignatureFeedback, describeTeamplayFeedback, gluePanelHtml, participationBarHtml } from "./agencyView.js";
import { mirrorTeammatesToAccount, teamplayOf } from "../../reborn/teamplay.js";
import { AUTONOMY_START, autonomyTier } from "../../reborn/agency.js";
import { watchBracketLinks } from "../bracketLinks.js";
import { playoffReportLine, playoffsPanelHtml, playoffsTimelineLine, standingsHtml } from "./playoffsView.js";
import { mirrorHonorsToAccount } from "../../reborn/honors.js";
import { describeMilestones, milestonesFor, milestoneText, milestoneTimelineLine, mirrorMilestonesToAccount } from "../../reborn/milestones.js";
import { describeTeamStyle, teamStyleTitle } from "./teamStyleView.js";
import { reputationLine, reputationReadout } from "../../reborn/reputation.js";
import { endorsementLine } from "../../reborn/endorsement.js";
import { enterPlayoffs, playPlayoffGame, regularGames } from "../../reborn/playoffFlow.js";
import { chooseOffseason, toggleOffseasonAttribute } from "../../reborn/development.js";
import { settleContract, rolloverSeason, seasonDevelopment, describeContract, seasonSummary, contractDecision, contractStatusLabel, nextSeasonCard } from "../../reborn/contract.js";
import { overall } from "../../data/players.js";
import { readIdentity } from "../../data/profile.js";
import { createRootState } from "../../data/saveRoot.js";
import { clubCode } from "../../reborn/clubLabel.js";
import { setIdentity } from "../../career/careerIdentity.js";
// Signature Awakening (workstream D): evidence-based skill awakening for the
// Player career — no skill books, no purchases, no dice.
import {
  awakeningProgressHtml,
  awakeningBannerHtml,
  awakeningTimelineLine,
} from "../awakeningView.js";

let ROWS_CACHE = null;
async function loadRows() {
  if (ROWS_CACHE) return ROWS_CACHE;
  const { fetchRosterJson } = await import("../../data/rosterCache.js");
  const { data } = await fetchRosterJson("./js/data/roster.json");
  ROWS_CACHE = data.players || [];
  return ROWS_CACHE;
}

/** The page title, rendered once by the shell in the current language. */
export const REBORN_TITLE = Object.freeze({ zh: "球员重生", en: "Player Reborn" });

/**
 * Mount the Player Reborn screen on the shared Screen Shell (screenShell.js) —
 * the shell owns the panel head (one back button, one single-language title),
 * the focus/scroll lifecycle and the language switch; this view keeps its own
 * business state and renders into the shell body.
 * Host "app" (the default): the creation flow and the season screen are plain
 * long-form page screens that scroll with the page, as before — nothing about
 * them needs to cover the viewport or scroll on its own, so no overlay
 * behaviour. Mounting moves the screen from document.body into the #app
 * column, like the museum / inbox / coaching / gamble / duel / network /
 * relationships screens before it.
 * The back button used to be wired once by wire() behind a __rebornWired
 * guard; that wiring is gone — the shell wires it to onBack, so the
 * goBack-or-home fallback now lives in the factory's mount() instead.
 */
export function ensureRebornScreen({ getLang = () => "zh", onBack, onRelocalize } = {}) {
  const el = mountScreen({ id: "reborn", title: REBORN_TITLE, getLang, onBack, onRelocalize }).el;
  el.classList.add("arena"); // 2026-11 visual upgrade: the career dashboard uses the dark arena look (css/arena.css)
  return el;
}

// `lang` may be the language or the view's getLang function: render() passed the function in 22 places, so the
// whole Reborn screen (play button, season line, training, restart) stayed Chinese in English mode.
const L = (zh, en, lang) => ((typeof lang === "function" ? lang() : lang) === "en" ? en : zh);

/** The identity card: who you are, your trust, your role. */
/** The score as the player reads it: his team first (the sim keeps home and away, and an away win used to print as "70–91 W"). */
/** What the training pays, the condition and the weekly limit; only the rule's own numbers (nothing about how the games will go). */
const trainingPayLine = (reborn, lang) => {
  const pay = trainingTrust(roleForTrust(reborn.player.coachTrust));
  return L(
    `完成本周训练（打满这一周的 ${REBORN_GAMES_PER_WEEK} 场）：信任 +${pay}，每周最多一次${pay > TRAINING_TRUST ? "（目前没有上场机会，所以是双倍补偿）" : ""}。`,
    `Finish the week (play its ${REBORN_GAMES_PER_WEEK} games): trust +${pay}, once a week${pay > TRAINING_TRUST ? " (the catch-up bonus: you are not playing yet)" : ""}.`, lang);
};

const ownScore = (report) => (report.home ? `${report.score.home}–${report.score.away}` : `${report.score.away}–${report.score.home}`);

function autonomyLine(reborn, lang) {
  const a = reborn.player.autonomy ?? AUTONOMY_START;
  const tier = autonomyTier(a);
  return `<p class="reborn-autonomy" data-testid="autonomy">${L("战术自主权", "Tactical autonomy", lang)} ${a} / 100 · ${lang === "en" ? tier.en : tier.zh}</p>`;
}

export function rebornIdentityHtml({ reborn, card, lang = "zh", mode = null, autoDefense = null, experiments = {}, rows = null } = {}) {
  const name = reborn.identity.revealed ? reborn.identity.name : L("无名试训球员", "Unnamed camp player", lang);
  const trust = reborn.player.coachTrust;
  const role = roleForTrust(trust);
  const roleLabel = ROLE_LABEL[role][lang === "en" ? "en" : "zh"]; // the one set of role names (trust.js), as the rotation panel and the coach's lines use
  const status = reborn.player.contractStatus;
  // Foreshadowing before the trust-40 reveal: the latest unlocked hint.
  // It never names the player — the reveal module pins that.
  const hint = latestRevealHint(reborn.identity, trust);
  const hintLine = hint ? `<p class="reborn-hint">${hint[lang === "en" ? "en" : "zh"]}</p>` : "";
  const ladder = describeNextTier(trust, lang);
  const ladderLine = ladder ? `<p class="reborn-ladder" data-testid="trust-ladder">${ladder}</p>` : "";
  return `<section class="reborn-identity"><h3>${esc(name)}</h3>`
    + `<p>${clubCode(reborn.player.teamId, reborn.player.seasonYear ?? reborn.startYear + 1)} · ${card?.pos || ""} · OVR ${card ? overall(card) : "—"}</p>`
    + `<p>${L("教练信任", "Coach trust", lang)} ${trust} / 100 · ${roleLabel} · ${contractStatusLabel(status, lang)}</p>`
    + `<div class="reborn-trust-bar" role="progressbar" aria-valuenow="${trust}" aria-valuemin="0" aria-valuemax="100"><span style="width:${trust}%"></span></div>`
    + ladderLine
    + autonomyLine(reborn, lang)
    + (experiments.status ? `<p class="reborn-status" data-testid="tactical-status">${esc(describeStatus(reborn, { card, lang }))}</p>` : "")
    + (experiments.rep ? `<p class="reborn-reputation" data-testid="reputation">${esc(reputationLine(reborn, lang))}</p>` : "")
    + (experiments.endorse ? `<p class="reborn-endorsement" data-testid="endorsement">${esc(endorsementLine(reborn, lang, rows))}</p>` : "")
    + (experiments.skilltree ? buildLabelHtml({ reborn, card, lang }) : "")
    + (mode ? participationBarHtml(mode, lang, { autoDefense }) : "")
    + (experiments.surge ? `<p class="reborn-hint" data-testid="exp-surge">${esc(L("实验玩法已开启：球星爆发。打得好能量槽就会充满，满了会问你要不要接管比赛——球在你手里，但会更累。（地址里加 ?exp=off 关闭）", "Experiment on: Star Surge. Play well and the meter fills; when it is full you are asked whether to take the game over: the ball is yours, and it tires you. (Add ?exp=off to the address to turn it off)", lang))}</p>` : "")
    + (experiments.milestones ? `<p class="reborn-hint" data-testid="exp-milestones">${esc(L("实验玩法已开启：里程碑。第一次、单场表现和生涯累积会记在这里，赛后立刻告诉你。（地址里加 ?exp=off 关闭）", "Experiment on: Milestones. Firsts, single-game marks and career totals are recorded here and told to you right after the game. (Add ?exp=off to the address to turn it off)", lang))}</p>` : "")
    + (experiments.status ? `<p class="reborn-hint" data-testid="exp-status">${esc(L("实验玩法已开启：战术地位。按你的打法打好比赛，球队会越来越围绕你打球——地位只决定球队怎么用你，不决定上场时间。（地址里加 ?exp=off 关闭）", "Experiment on: Tactical status. Play your game well and the team will run through you more and more — status only decides how the team uses you, never your minutes. (Add ?exp=off to the address to turn it off)", lang))}</p>` : "")
    + (experiments.glue ? `<p class="reborn-hint" data-testid="exp-glue">${esc(L("实验玩法已开启：更衣室化学。一起打得越久、配合越顺，队友越愿意找你配合；换队后老队友的默契会慢慢淡去，重逢恢复得更快。（地址里加 ?exp=off 关闭）", "Experiment on: Locker-room chemistry. The longer you play together and the smoother the cooperation, the more teammates look for you; after a team change the old rapport slowly fades, and a reunion brings it back faster. (Add ?exp=off to the address to turn it off)", lang))}</p>` : "")
    + (experiments.offers ? `<p class="reborn-hint" data-testid="exp-offers">${esc(L("实验玩法已开启：球队报价。休赛期里，缺你这类球员、而你又打出了表现的球队会主动找你——接受就是球队的决定，不用再掷骰子。（地址里加 ?exp=off 关闭）", "Experiment on: Team offers. In the offseason, teams that lack what you do — and you proved it this season — will come to you. Accepting is the team's decision, no second roll. (Add ?exp=off to the address to turn it off)", lang))}</p>` : "")
    + (experiments.negotiate ? `<p class="reborn-hint" data-testid="exp-negotiate">${esc(L("实验玩法已开启：合同谈判。休赛期里，你可以跟球队谈起步角色和合同保障——谈成的是起步信任，不是保证首发；谈崩了原报价还在。（地址里加 ?exp=off 关闭）", "Experiment on: Contract negotiation. In the offseason you can haggle over your starting role and contract security — a deal buys starting trust, not a promised start, and a failed ask leaves the base offer standing. (Add ?exp=off to the address to turn it off)", lang))}</p>` : "")
    + (experiments.mentor ? `<p class="reborn-hint" data-testid="exp-mentor">${esc(L("实验玩法已开启：师徒传承。休赛期里，你可以拜一位同队老将为师——他会的招牌里，你能学的那些可以跟他学：占每周一次的专项训练名额，门槛不变。（地址里加 ?exp=off 关闭）", "Experiment on: Mentorship. In the offseason you can take a veteran teammate as your mentor — the signatures of his you can study, you can learn from him: it takes the week's one study slot, gates unchanged. (Add ?exp=off to the address to turn it off)", lang))}</p>` : "")
    + (experiments.rivalry ? `<p class="reborn-hint" data-testid="exp-rivalry">${esc(L("实验玩法已开启：宿敌深化。宿敌之夜赛前会给你一个对位目标——按你的打法和角色定，得分、Game Score 或者超过角色预期；赢了对位有碎片，系列落后或打平时是复仇场或天王山。（地址里加 ?exp=off 关闭）", "Experiment on: Rivalry deepening. On a rivalry night the pre-game card sets you a matchup goal — picked for your Build and role: points, Game Score, or beating your role's expectation. Win the duel and it pays a fragment; a trailing or tied series makes it a revenge game or a pivotal one. (Add ?exp=off to the address to turn it off)", lang))}</p>` : "")
    + (experiments.rep ? `<p class="reborn-hint" data-testid="exp-rep">${esc(L("实验玩法已开启：声望。你打出来的故事会被外面记住——角色、总冠军、里程碑和宿敌拼成一句“他现在是谁”，只展示，不影响任何比赛。（地址里加 ?exp=off 关闭）", "Experiment on: Reputation. The story you play your way into is remembered outside — your role, titles, milestones and rivals add up to one line about who you are now. Display only; it changes no game. (Add ?exp=off to the address to turn it off)", lang))}</p>` : "")
    + (experiments.endorse ? `<p class="reborn-hint" data-testid="exp-endorse">${esc(L("实验玩法已开启：代言。你打出来的故事在市场上值多少钱——身价和本季够得上的代言档，只展示，不发任何东西。（地址里加 ?exp=off 关闭）", "Experiment on: Endorsement. What the story you play your way into is worth on the market — your value and the endorsement tier this season qualifies for. Display only; it pays nothing. (Add ?exp=off to the address to turn it off)", lang))}</p>` : "")
    + hintLine
    + `</section>`;
}

/** The career timeline: season-end contracts and season starts, in order. */
export function careerTimelineHtml({ reborn, lang = "zh" } = {}) {
  const events = (reborn?.timeline?.events || []).filter((e) => e && e.event);
  if (!events.length) return "";
  const lines = events.map((event) => {
    if (event.event === "contract") {
      const label = contractStatusLabel(event.outcome, lang);
      return lang === "en"
        ? `<p>${event.year} season: ${label} (trust ${event.trust}, ${event.games} games, ${event.avgMin} min/game)</p>`
        : `<p>${event.year} 赛季：${label}（信任 ${event.trust}，出战 ${event.games} 场，场均 ${event.avgMin} 分钟）</p>`;
    }
    if (event.event === "season_start") {
      return lang === "en"
        ? `<p>${event.year} season starts (trust ${event.trust})</p>`
        : `<p>${event.year} 赛季开始（信任 ${event.trust}）</p>`;
    }
    if (event.event === "awakening") {
      return awakeningTimelineLine({ event, lang });
    }
    if (event.event === "rivalry") {
      return rivalryTimelineLine({ event, lang });
    }
    if (event.event === "playoffs") {
      return playoffsTimelineLine({ event, lang });
    }
    if (event.event === "milestone") {
      return milestoneTimelineLine({ event, lang });
    }
    if (event.event === "offer_accepted") {
      return lang === "en"
        ? `<p>${event.year} offseason: accepted ${clubCode(event.to, event.year + 1)}'s offer</p>`
        : `<p>${event.year} 休赛期：接受了 ${clubCode(event.to, event.year + 1)} 的报价</p>`;
    }
    if (event.event === "offer_declined") {
      return lang === "en"
        ? `<p>${event.year} offseason: turned down ${clubCode(event.to, event.year + 1)}'s offer</p>`
        : `<p>${event.year} 休赛期：婉拒了 ${clubCode(event.to, event.year + 1)} 的报价</p>`;
    }
    return "";
  }).filter(Boolean);
  if (!lines.length) return "";
  return `<section class="reborn-timeline"><h3>${L("生涯", "Career", lang)}</h3>${lines.join("")}</section>`;
}

/** The milestones panel: every milestone the log supports, grouped by kind — the same facts as the timeline and the museum. */
export function milestonesPanelHtml({ reborn, lang = "zh" } = {}) {
  const all = milestonesFor(reborn);
  if (!all.length) return "";
  const groups = [
    ["first", L("首次", "Firsts", lang)],
    ["game", L("单场表现", "Single-game", lang)],
    ["career", L("生涯累积", "Career totals", lang)],
    ["team", L("球队成就", "Team", lang)],
  ];
  const sections = groups.map(([kind, title]) => {
    const items = all.filter((m) => m.kind === kind);
    if (!items.length) return "";
    return `<h4>${esc(title)}</h4><ul>${items.map((m) => `<li>${esc(milestoneText(m, lang))}</li>`).join("")}</ul>`;
  }).filter(Boolean).join("");
  if (!sections) return "";
  return `<section class="reborn-milestones" data-testid="milestones"><h3>${L("里程碑", "Milestones", lang)}</h3>${sections}</section>`;
}

/**
 * The reputation panel: the same derived readout as the identity line,
 * broken out — honours, milestones, rivals. Empty sections are omitted; a
 * run with nothing yet but a role shows no panel (the identity line already
 * carries the role). Pure render of reputationReadout, no stored state.
 */
export function reputationPanelHtml({ reborn, lang = "zh" } = {}) {
  const r = reputationReadout(reborn);
  const en = lang === "en";
  const sections = [];
  if (r.championships.length || r.finalsLosses.length) {
    const lines = [];
    for (const h of r.championships) lines.push(en ? `${h.year} champion` : `${h.year} 年总冠军`);
    for (const h of r.finalsLosses) lines.push(en ? `${h.year} Finals loss` : `${h.year} 年总决赛落败`);
    sections.push(`<h4>${esc(L("荣誉", "Honours", lang))}</h4><ul>${lines.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
  }
  if (r.firsts.length || r.totals.games > 0) {
    const lines = r.firsts.map((m) => milestoneText(m, lang));
    if (r.totals.games > 0) lines.push(en ? `${r.totals.games} career games · ${r.totals.pts} points` : `生涯 ${r.totals.games} 场 · ${r.totals.pts} 分`);
    sections.push(`<h4>${esc(L("里程碑", "Milestones", lang))}</h4><ul>${lines.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
  }
  if (r.rivals.length) {
    const lines = r.rivals.map((v) => {
      const name = en ? v.nameEn : v.name;
      return en ? `${name} — ${v.wins}-${v.losses} in ${v.meetings} meetings` : `${name}——${v.meetings} 次交手 ${v.wins}胜${v.losses}负`;
    });
    sections.push(`<h4>${esc(L("宿敌", "Rivals", lang))}</h4><ul>${lines.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
  }
  if (!sections.length) return "";
  return `<section class="reborn-reputation-panel" data-testid="reputation-panel"><h3>${L("声望", "Reputation", lang)}</h3>${sections.join("")}</section>`;
}

/**
 * The tactics panel for tactical status (#8, ?exp=status): how the coach sees him now, the next rung, his form against its bar, EVERY condition a climb
 * needs (met or not), one piece of advice from the first unmet one, and the line he must hold; the technical name of the number comes last. All of it from
 * statusProgress, i.e. from the rules assessStatus really applies. Rendered only with the experiment on; the career card above carries the one-line version.
 */
export function statusPanelHtml({ reborn, card, report, lang = "zh" } = {}) {
  const d = describeProgress(statusProgress(reborn, { card }), lang);
  const L2 = (zh, en) => L(zh, en, lang);
  const change = describeStatusChange(report?.status, lang);
  const conditions = d.conditions.length
    ? `<ul class="reborn-status-conditions">${d.conditions.map((c) => `<li data-met="${c.met}">${esc(`${c.met ? L2("已满足", "Met") : L2("未满足", "Not yet")}${L2("：", ": ")}${c.text}`)}</li>`).join("")}</ul>`
    : "";
  const lines = [
    `<p class="reborn-status-now"><strong>${esc(d.now)}</strong></p>`,
    `<p>${esc(d.effect)}</p>`,
    d.next ? `<p>${esc(d.next)}</p>` : "",
    `<p>${esc(d.performance)}</p>`,
    conditions,
    d.advice ? `<p>${esc(d.advice)}</p>` : "",
    d.hold ? `<p class="tiny">${esc(d.hold)}</p>` : "",
    ...d.notes.map((n) => `<p class="tiny">${esc(n)}</p>`),
    change ? `<p>${esc(change)}</p>` : "",
    `<p class="tiny">${esc(d.detail)}</p>`,
  ].filter(Boolean);
  return `<section class="reborn-status-panel" data-testid="tactical-status-panel"><h3>${L2("战术地位", "Tactical status")}</h3>${lines.join("")}</section>`;
}

/** One settled game's report: the line, the trust change, the growth, the takeover. */
/**
 * B160 C1/C2: what last game's chance (a teammate's absence lifted him a tier, or he was on the floor once it was decided) means for
 * him. Its own card, drawn next to the play button instead of at the bottom of the report: on a phone the report sits about four screens
 * down, below the awakening and fragment panels, and a chance nobody sees is no chance. "" when there was nothing to say.
 */
export function rebornOpportunityHtml({ report, lang = "zh" } = {}) {
  const lines = [
    ...describeVacancy(report, lang).map((l) => `<p class="reborn-teamplay-feedback" data-testid="vacancy-feedback">${esc(l)}</p>`),
    ...(report?.review ? [`<p class="reborn-teamplay-feedback" data-testid="review-outcome">${esc(reviewOutcomeText(report.review, lang))}</p>`] : []),
    ...describeDecided(report, lang).map((l) => `<p class="reborn-teamplay-feedback" data-testid="decided-feedback">${esc(l)}</p>`),
    ...describeSurge(report?.surge, lang).map((l) => `<p class="reborn-teamplay-feedback" data-testid="surge-feedback">${esc(l)}</p>`),
  ];
  if (!lines.length) return "";
  return `<section class="reborn-opportunity" data-testid="opportunity"><h3>${L("上一场的机会", "Last game's chance", lang)}</h3>${lines.join("")}</section>`;
}

export function rebornReportHtml({ report, lang = "zh" } = {}) {
  if (!report) return "";
  const parts = describeTrustChange(
    // The role he was JUDGED as tonight names the expectation ("rotation expected 7"): roleAfter is next game's role, and an opening
    // makes the two differ every time. (An older report without roleBefore falls back to roleAfter, as it always did.)
    { trust: report.trustAfter, delta: report.trustDelta, role: report.roleBefore || report.roleAfter, parts: report.trustParts },
    lang,
  );
  const growth = describeGrowth(report.growth, lang);
  const takeover = report.takeover
    ? describeTakeoverOutcome(
        { attempted: report.takeover.attempted, made: report.takeover.made, zone: report.takeover.zone, points: report.takeover.points, reason: report.takeover.reason },
        lang,
      )
    : null;
  const lines = [
    report.po ? `<p>${playoffReportLine(report, lang)} · ${report.home ? L("主场", "Home", lang) : L("客场", "Away", lang)} vs ${clubCode(report.opp, report.year)} · ${ownScore(report)} ${report.won ? "W" : "L"}</p>` : `<p>${L("第", "Game ", lang)}${report.game} ${L("场", "", lang)}· ${report.home ? L("主场", "Home", lang) : L("客场", "Away", lang)} vs ${clubCode(report.opp, report.year)} · ${ownScore(report)} ${report.won ? L("胜", "W", lang) : L("负", "L", lang)}</p>`,
    `<p>${L("你的数据：", "Your line: ", lang)}${report.line.min} ${L("分钟", "min", lang)} · ${report.line.pts} ${L("分", "pts", lang)} · ${report.line.reb} ${L("板", "reb", lang)} · ${report.line.ast} ${L("助", "ast", lang)}</p>`,
    `<p>${parts}</p>`,
    ...[...growth, ...fragmentsReportLines(report, lang)].map((g) => `<p>${g}</p>`),
    ...(takeover ? [`<p>${takeover}</p>`] : []),
    ...(report.agency ? [`<p class="reborn-agency-feedback" data-testid="agency-feedback">${describeAgencyFeedback(report.agency, lang)}</p>`] : []),
    ...describeTeamplayFeedback(report.teamplay, lang).map((l) => `<p class="reborn-teamplay-feedback" data-testid="teamplay-feedback">${l}</p>`),
    ...describeGlueFeedback(report.glue, lang).map((l) => `<p class="reborn-teamplay-feedback" data-testid="glue-feedback">${l}</p>`),
    ...describeOffenseFeedback(report.offense, lang).map((l) => `<p class="reborn-teamplay-feedback" data-testid="offense-feedback">${l}</p>`),
    ...describeDefenseFeedback(report.defense, lang).map((l) => `<p class="reborn-teamplay-feedback" data-testid="defense-feedback">${l}</p>`),
    ...describeSignatureFeedback(report.signature, lang).map((l) => `<p class="reborn-teamplay-feedback" data-testid="signature-feedback">${l}</p>`),
    ...describeMilestones(report.milestones, lang).map((l) => `<p class="reborn-teamplay-feedback" data-testid="milestone-feedback">${esc(l)}</p>`),
    ...describeTeamStyle(report.team, lang).map((l) => `<details class="reborn-team-style" open><summary>${teamStyleTitle(report.team, lang)}</summary><p data-testid="team-style">${l}</p></details>`), // collapsible, open by default: the report is where he reads it, folding it is his call
  ];
  return `<section class="reborn-report">${lines.join("")}</section>`;
}

/**
 * R7: stamp the PLAYER identity for a newly created reborn run. Pure —
 * returns a new root; the input is untouched. The stamp is the save-level
 * identity only: a leagueCareer already in this root keeps its own role
 * (a coach career must not turn PLAYER because a player run was created
 * alongside it — the design's "互不干扰"). The M4-C snapshot on the
 * reborn run is untouched by the stamp. Exported for the Node tests —
 * the screen wiring itself needs a DOM and is covered by the Mac
 * browser QA.
 */
export function stampRebornIdentity(root) {
  const leagueCareer = root?.leagueCareer;
  const stamped = setIdentity(root, "PLAYER");
  if (leagueCareer) stamped.leagueCareer = leagueCareer;
  return stamped;
}

export function createRebornView({ getLang, readRootSave, writeRootSave, show, goBack, getAccount = () => null, saveAccount = () => {} } = {}) {
  const lang = () => (typeof getLang === "function" ? getLang() : "zh");
  let el = null;
  let rows = null;
  let reborn = null;
  let season = null;
  let lastReport = null;
  let lastCoach = null; // this session's answer from the coach { kind, result, facts }, until the next game
  let lastTryout = null; // this session's tryout report, shown in the recovery card for its week
  let contractOutcome = null;
  // Star Surge is an experiment (?exp=surge): off, a game has no meter at all. On, the meter fills and the player is asked when it is full.
  // `?surge-start=12` (a dev/QA entry, like ?reborn-seed=) starts every game with the meter at that level, so a smoke test does not wait for a lucky night.
  const surgeStart = () => Number(new URLSearchParams(globalThis.location?.search ?? "").get("surge-start")) || 0;
  // `?surge-kind=glass` (a dev/QA entry too) forces the kind of the takeover; without it the hero's own ratings decide (reborn/takeoverKind.js).
  const surgeKind = () => new URLSearchParams(globalThis.location?.search ?? "").get("surge-kind") || undefined;
  const surgeOption = () => (experimentOn("surge") ? { onSurge: createSurgeHook({ getLang: lang }), startLevel: surgeStart(), kind: surgeKind() } : null);
  const tradeUi = { motive: null, pick: null }; // the offseason trade card: what he is looking at (not saved)
  const negotiationUi = { ask: "role:rotation", last: null }; // the offseason negotiation card: the ask picked, and this session's last answer (not saved)
  const tradeCard = () => nextSeasonCard(reborn, { year: season.year + 1, players: rows }); // his card in the season he would join
  let busy = false;
  // Skills awakened in the last run of games (manual or fast-forward) — the
  // banner shows them until the next run starts.
  let lastAwakened = [];
  let lastSkillNotes = emptySkillNotes(); // Task B: this game's / this click's skill-preparation lines; dropped with the next game, never persisted
  let lastLeveled = [];
  let lastPromises = [];
  // The creation flow's selection state (null once a run exists). The seed
  // is fixed when creation opens so the random draw is stable while the
  // player browses the lists.
  let creating = null;
  const avatarSlot = createAvatarSlot();
  const avatarChips = createAvatarChips();   // his face on the report, the coach's questions, training: one portrait, drawn once
  // The last fast-forward run: { event, reports, trustBefore } — shown as a
  // summary until the next manual game. Null when nothing was simmed yet.
  let ffState = null;
  // True while a fast-forward run is in flight (progress line in render).
  let ffRunning = false;
  let poProgress = false;   // the league schedule is being caught up before the playoffs

  const currentWeek = () => Math.floor((season?.index || 0) / 4) + 1;

  /**
   * The root to write this run into: the visible root save, or a fresh valid
   * one when none is visible (a new account, or after switching accounts). A
   * bare `{ reborn }` is not a valid root and fails the save validator.
   * `stampPlayer` (R7, creation only): stamp the PLAYER identity in the
   * same write that stores the reborn run — never a half-stamped save.
   * Later persists read the stamped root back and never re-stamp.
   */
  function rootWithReborn({ stampPlayer = false } = {}) {
    let root = readRootSave() || createRootState();
    root.reborn = reborn;
    if (stampPlayer) root = stampRebornIdentity(root);
    return root;
  }

  function persist(options) {
    writeRootSave(rootWithReborn(options));
  }

  /** Give the account its copy of a retired run (idempotent). True once the account holds it. */
  function keepLegend() {
    const account = getAccount();
    if (!account || !isRetired(reborn)) return false;
    if (mirrorRetirementToAccount(account, reborn)) {
      try { saveAccount(account); } catch { return false; }
    }
    return legendsOf(account).some((r) => r.id === reborn.retired.id);
  }

  /**
   * Signature Awakening (workstream D): feed one settled game's report into
   * the awakening ledger. The card is rebuilt from the post-game state so
   * the ability gate + grant checks see the ratings the player actually had.
   * Newly fired skills are recorded in the career timeline (source:
   * "awakened") and staged for the banner. Mutates `rebornState` in place —
   * the caller persists afterwards.
   */
  /**
   * Sync the account after a game: mirror the run's rivals, then settle the
   * account's due promises against this run (same
   * in-place pattern as applyAwakening). The unified engine does the
   * settling and moves coach trust; this only persists the account and keeps
   * the results for the banner.
   */
  function syncAccount(rebornState) {
    const account = getAccount();
    if (!account || !rebornState) return [];
    // Rivalries: the run's ledger is the truth; the account gets an idempotent copy.
    const hasRivals = rivalryLedger(rebornState).rivals.length > 0;
    if (hasRivals) mirrorRivalriesToAccount(account, rebornState);
    // Teammates (PA3): same rule, the run is the truth and the account's relationship ledger gets an idempotent integer copy.
    const hasMates = Object.keys(teamplayOf(rebornState).mates).length > 0;
    if (hasMates) mirrorTeammatesToAccount(account, rebornState);
    // Mentorship (#7): same rule — the run's record is the truth; the account's ledger gets an idempotent copy
    // with source tag "reborn-mentor" (shared with Academy). A paused mentor stays: history is never deleted.
    const hasMentor = mentorshipRecord(rebornState) !== null;
    if (hasMentor) mirrorMentorshipToAccount(account, rebornState);
    // Kept jerseys: the run is the truth, the account gets an idempotent copy (deduped by instance id).
    const jerseysAdded = mirrorJerseysToAccount(account, jerseyState(rebornState));
    // Titles and Finals losses: the run is the truth, the account's legacy gets an idempotent copy (deduped by id).
    const honorsAdded = mirrorHonorsToAccount(account, rebornState);
    // Milestones: same rule — the run is the truth, the account's legacy gets an idempotent copy (deduped by id).
    const milestonesAdded = mirrorMilestonesToAccount(account, rebornState);
    // Career honours redeemed with fragments: same rule, the run is the truth (deduped by id).
    const unlocksAdded = mirrorUnlocksToAccount(account, runUnlockIds(rebornState));
    const out = settleRebornPromises(account, rebornState);
    if (!out.settled.length) {
      if (hasRivals || hasMates || hasMentor || jerseysAdded || honorsAdded || milestonesAdded || unlocksAdded) { try { saveAccount(account); } catch { /* guest */ } }
      return [];
    }
    if (out.reborn !== rebornState) {
      rebornState.player.coachTrust = out.reborn.player.coachTrust;
      rebornState.player.rotationRole = out.reborn.player.rotationRole;
    }
    try { saveAccount(account); } catch { /* a guest has no account store; trust already moved */ }
    lastPromises = [...lastPromises, ...out.settled];
    return out.settled;
  }

  /** The player's card as the game sees it in `year`: growth deltas + awakened skills (one recipe for every reader). */
  function playerCardFor(rebornState, year) {
    return buildPlayerCard(rebornState.identity, rows, {
      growth: rebornState.player.growth,
      season: year,
      // Signature Awakening (workstream D): awakened skills ride on the card.
      // Skill tree (S2/S3, behind `?exp=skilltree`): unlocked nodes ride the same way.
      extraSkills: effectiveExtras(rebornState, { tree: experimentOn("skilltree") }), // the one recipe (season.js builds the same card for the game)
    });
  }

  /** Task B: what one tree click changed, in lines for the banner: a skill taken (and what the preparation covered), or the last prepared fragment going in. */
  function noteSkillTreeClick(before, after) {
    const card = playerCardFor(after, season.year);
    const had = new Set(treeSkillIds(before));
    for (const skillId of treeSkillIds(after)) {
      if (!had.has(skillId)) lastSkillNotes.mastered.push({ skillId, source: "tree", paid: paidOf(before, skillId) });
    }
    for (const skillId of Object.keys(after.player?.skillPrep?.byId || {})) {
      const s = skillStage(after, card, skillId);
      if (s.cost > 0 && s.paid >= s.cost && paidOf(before, skillId) < s.cost) lastSkillNotes.completed.push({ skillId, ready: s.stage === "ready" });
    }
  }

  function applyAwakening(rebornState, report) {
    if (!rebornState || !report) return [];
    // One settlement of the game's real evidence into awakening, loadout and proficiency (js/reborn/skillSettle.js).
    // Skill tree (S2/S3): behind `?exp=skilltree` the awakening gate + evidence ledger apply; off, settle is as before.
    const out = settleSkills(rebornState, report, playerCardFor, { skillTree: experimentOn("skilltree") });
    if (out.levelUps.length) lastLeveled = [...lastLeveled, ...out.levelUps];
    if (out.prepRefunded?.length) lastSkillNotes.refunded = [...lastSkillNotes.refunded, ...out.prepRefunded];
    if (out.prepReady?.length) lastSkillNotes.ready = [...lastSkillNotes.ready, ...out.prepReady];
    if (out.awakened.length) {
      const events = [...(rebornState.timeline?.events || [])];
      for (const a of out.awakened) {
        events.push({
          year: report.year,
          event: "awakening",
          skillId: a.skillId,
          source: a.source || "awakened",
          game: a.game,
          evidence: a.evidence,
        });
      }
      rebornState.timeline = { ...(rebornState.timeline || {}), events };
      lastAwakened = [...lastAwakened, ...out.awakened];
    }
    return out.awakened;
  }

  function rebuildSeason() {
    season = buildSeason(reborn, rows);
    // Resume: the log already records the played games of this year.
    season.index = regularGames(reborn, season.year).length;   // playoff games are logged too, but they are not one of the 82
  }

  let labOpen = false; // the lab panel is shut until he opens it, and stays open after a switch is pressed
  /** B232: the lab's "Copy record": the text, to the clipboard; if the browser refuses, into a box he can select by hand. No re-render: the line under the button is set in place. */
  async function copyRecord() {
    const mode = readParticipation();
    const text = playtestRecord({
      reborn, card: playerCardFor(reborn, season.year), experiments: [...activeExperiments()], participation: mode, autoDefense: mode === "auto" ? readAutoDefense() : null,
      page: { styles: [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute("href")).filter((h) => /(?:reborn|arena)\.css\?v=/.test(h || "")).map((h) => h.split("/").pop()).join(" "), lang: lang(), viewport: `${globalThis.innerWidth}x${globalThis.innerHeight}` },
      errors: recordedErrors(),
    });
    let ok = false;
    try { await globalThis.navigator.clipboard.writeText(text); ok = true; } catch { /* no clipboard permission (a file:// page, an old webview): fall through to the box */ }
    const status = el.querySelector("[data-testid=lab-copy-status]");
    if (status) status.textContent = labCopyMessage(ok, lang());
    el.querySelectorAll(".reborn-lab-record").forEach((old) => old.remove()); // pressing it twice must not stack boxes
    if (!ok && status) {
      const box = Object.assign(document.createElement("textarea"), { value: text, readOnly: true, rows: 8, className: "reborn-lab-record" });
      box.setAttribute("aria-label", lang() === "en" ? "Playtest record" : "试玩记录");
      status.after(box);
      box.select();
    }
  }

  function render() {
    const body = el.querySelector("#reborn-body");
    if (creating) {
      body.innerHTML = creationHtml({
        rows,
        seed: creating.seed,
        lang: lang(),
        startYear: creating.startYear,
        destiny: creating.destiny,
        pickedBref: creating.pickedBref,
        customSpec: creating.custom,
      }) + legendsRoomHtml({ legends: legendsOf(getAccount()), lang: lang() });
      const viewed = creating.viewLegend && legendsOf(getAccount()).find((r) => r.id === creating.viewLegend);
      if (viewed) {
        body.innerHTML = retirementHtml({ record: viewed, lang: lang(), actions: `<button type="button" class="btn" data-reborn-legend-close="1">${L("返回", "Back", lang)}</button>` });
        avatarSlot.mountInto(body, viewed.look);
      }
      return;
    }
    // A retired run is read-only: its review, and the way to the next career (the account already holds the record).
    if (isRetired(reborn)) {
      body.innerHTML = retirementHtml({ record: reborn.retired, lang: lang(), actions: `<div class="reborn-legacy-actions"><button type="button" class="btn" data-reborn-new-career="1">${L("开始新的职业生涯", "Start a new career", lang)}</button></div>` });
      avatarSlot.mountInto(body, reborn.retired.look);
      return;
    }
    const card = playerCardFor(reborn, season.year);
    const summary = seasonSummary(reborn, season.year);
    const done = season.index >= season.games.length;
    const poState = reborn.playoffs?.year === season.year ? reborn.playoffs : null;
    const poOver = !!poState && poState.status !== "active";   // eliminated, champion, missed or unavailable: the season is over
    const week = currentWeek();
    const training = reborn.player.training;
    const canTrain = !done && (!training || training.week < week);
    const trainPay = trainingTrust(roleForTrust(reborn.player.coachTrust)); // what a finished week pays (doubled while he is not playing)
    const nextGame = done ? null : season.games[season.index];
    const ffTarget = done ? null : nextFastForwardTarget(reborn, season, rows);
    const ffLabel = ffTarget ? describeFastForwardTarget(ffTarget, lang()) : null;
    const revealBanner = lastReport?.revealedNow
      ? `<section class="reborn-reveal"><p>${revealLine(reborn.identity, lang())}</p></section>`
      : "";
    const ffSummary = ffRunning
      ? `<p class="reborn-ff-progress">${L("模拟中……", "Simming…", lang)}${L("第", " game ", lang)}${season.index + 1}${L(" 场", "", lang)}</p>`
      : ffState
        ? `<section class="reborn-ff"><p>${describeFastForwardEvent(ffState.event, lang())}</p><p>${L("模拟了", "Simmed ", lang)}${ffState.reports.length}${L(" 场", " games", lang)} · ${ffState.reports.filter((r) => r.won).length}${L("胜", "W", lang)}${ffState.reports.length - ffState.reports.filter((r) => r.won).length}${L("负", "L", lang)} · ${L("信任", "Trust", lang)} ${ffState.trustBefore} → ${reborn.player.coachTrust}</p></section>`
        : "";
    const summerPreview = contractOutcome ? seasonDevelopment(reborn, { year: season.year, players: rows }) : null;   // the summer the contract card previews (null for a hero whose next card is real)
    const html = [
      rebornIdentityHtml({ reborn, card, lang: lang(), mode: readParticipation(), autoDefense: readAutoDefense(), rows, experiments: { surge: experimentOn("surge"), skilltree: experimentOn("skilltree"), milestones: experimentOn("milestones"), status: experimentOn("status"), glue: experimentOn("glue"), offers: experimentOn("offers"), negotiate: experimentOn("negotiate"), mentor: experimentOn("mentor"), rivalry: experimentOn("rivalry"), rep: experimentOn("rep"), endorse: experimentOn("endorse") } }),
      customProfileHtml({ reborn, card, lang: lang() }),
      revealBanner,
      awakeningBannerHtml({ awakened: lastAwakened, lang: lang() }),
      experimentOn("skilltree") ? skillMasteryBannerHtml({ notes: lastSkillNotes, reborn, lang: lang() }) : "",
      levelUpBannerHtml({ levelUps: lastLeveled, lang: lang() }),
      promiseBannerHtml({ settled: lastPromises, lang: lang() }),
      `<p>${L("赛季", "Season", lang)} ${season.year} · ${L("第", "Game ", lang)}${Math.min(season.index + 1, season.games.length)}/${season.games.length} ${L("场", "", lang)} · ${summary.wins}${L("胜", "W", lang)}${summary.games - summary.wins}${L("负", "L", lang)}</p>`,
      !done ? recoveryHtml({ reborn, year: season.year, week, card, report: lastTryout?.week === week && lastTryout?.year === season.year ? lastTryout : null, lang: lang() }) : "",
      !done ? competitionHtml({ reborn, rows, year: season.year, card, season, lang: lang() }) : "",
      !done ? trainingBriefHtml({ canTrain, focusLabel: training ? TRAINING_FOCUS_LABEL[training.focus][lang() === "en" ? "en" : "zh"] : null, pay: trainPay, catchUp: trainPay > TRAINING_TRUST, lang: lang() }) : "",
      !done
        ? rivalryPregameHtml({ reborn, rows, nextGame, year: season.year, lang: lang(), card, rivalry: experimentOn("rivalry") })
        : "",
      !done
        ? `<button type="button" class="btn" data-play="1" ${busy ? "disabled" : ""}>${L("打下一场", "Play next game", lang)}${nextGame ? ` (${nextGame.homeId === reborn.player.teamId ? L("主场", "Home", lang) : L("客场", "Away", lang)} vs ${clubCode(nextGame.homeId === reborn.player.teamId ? nextGame.awayId : nextGame.homeId, season.year)})` : ""}</button>`
        : "",
      !done && ffLabel
        ? `<button type="button" class="btn" data-ff="1" ${busy ? "disabled" : ""}>${ffLabel}</button>`
        : "",
      done ? playoffsPanelHtml({ reborn, year: season.year, lang: lang(), busy, progress: poProgress }) : "",
      done && poOver && !contractOutcome
        ? `<button type="button" class="btn" data-settle="1">${L("赛季结束，结算合同", "Season over — settle contract", lang)}</button>`
        : "",
      // The summer's growth, recalled when the new season opens (the PREVIEW lives inside the contract card below, next to the button that applies it).
      developmentHtml({ last: !contractOutcome && season.index === 0 && reborn.player.development?.year === season.year ? reborn.player.development : null, lang: lang() }),
      contractOutcome
        ? `<section class="reborn-contract"><p>${describeContract(contractOutcome, lang())}</p>${developmentHtml({ summer: summerPreview, plan: reborn.player.offseasonPlan, choose: true, upkeep: summerPreview ? upkeepOffer(reborn, { plan: reborn.player.offseasonPlan, age: summerPreview.age }) : null, boost: summerPreview ? summerBoostOffer(reborn, { applies: true, age: summerPreview.age, gain: summerBoostGain(reborn, { year: season.year, players: rows }) }) : null, lang: lang() })}${experimentOn("offers") ? offersHtml({ reborn, year: season.year, rows, card: tradeCard(), lang: lang() }) : ""}${experimentOn("negotiate") ? negotiationHtml({ reborn, year: season.year, rows, card: tradeCard(), ui: negotiationUi, offersOn: experimentOn("offers"), lang: lang() }) : ""}${experimentOn("mentor") ? mentorshipHtml({ reborn, year: season.year, rows, card: tradeCard(), lang: lang() }) : ""}${tradeHtml({ reborn, year: season.year, rows, card: tradeCard(), ui: tradeUi, lang: lang() })}<button type="button" class="btn" data-rollover="1">${L("开始下赛季", "Start next season", lang)}</button></section>`
        : "",
      ffSummary,
      rebornReportHtml({ report: lastReport, lang: lang() }),
      // Right after the report in the DOM: both are in the play group of the arena layout, so it is read next, before the awakening panel.
      !done ? askHtml({ reborn, facts: askContext(reborn, { rows, year: season.year, week, card }), last: lastCoach, lang: lang() }) : "",
      rebornOpportunityHtml({ report: lastReport, lang: lang() }),
      !done && experimentOn("status") ? statusPanelHtml({ reborn, card, report: lastReport, lang: lang() }) : "",
      !done && experimentOn("glue") ? gluePanelHtml({ reborn, lang: lang() }) : "",
      rivalryReportHtml({ report: lastReport, reborn, lang: lang() }),
      canTrain
        ? `<section class="reborn-training"><h3>${L(`第 ${week} 周训练`, `Week ${week} training`, lang)}</h3><p>${L("每周选一个训练方向。", "Pick one training focus per week.", lang)}</p><p><small>${trainingPayLine(reborn, lang)}</small></p><div class="reborn-training-options">${TRAINING_FOCI.map((f) => {
          const label = TRAINING_FOCUS_LABEL[f][lang() === "en" ? "en" : "zh"];
          return `<button type="button" class="btn" data-train="${f}">${label}</button>`;
        }).join("")}</div></section>`
        : "",
      loadoutHtml({ reborn, card, lang: lang() }),
      shelfHtml({ reborn, card, lang: lang() }), // B219 C: only when a free awakening waits behind a full card, or something is shelved
      experimentOn("skilltree") ? skillTreeHtml({ reborn, card, lang: lang() }) : "",
      awakeningProgressHtml({ awakening: reborn.player.awakening, card, lang: lang(), study: ["learn", "mentor"].includes(activeStudy(reborn, week)?.kind) ? activeStudy(reborn, week).skillId : null }),
      done ? "" : fragmentsPanelHtml({ reborn, week, card, year: season.year, lang: lang(), summerApplies: seasonDevelopment(reborn, { year: season.year, players: rows }) !== null, mentor: experimentOn("mentor") ? mentorStudyProps({ reborn, rows, year: season.year, card }) : null }),
      highlightsHtml({ reborn, card, lang: lang() }),
      teammateHighlightsHtml({ reborn, lang: lang() }),
      labHtml({ reborn, lang: lang(), on: activeExperiments(), open: labOpen }),
      standingsHtml({ reborn, year: season.year, lang: lang() }),
      jerseyOffersHtml({ reborn, lang: lang() }),
      rivalsPanelHtml({ reborn, lang: lang() }),
      careerTimelineHtml({ reborn, lang: lang() }),
      experimentOn("milestones") ? milestonesPanelHtml({ reborn, lang: lang() }) : "",
      experimentOn("rep") ? reputationPanelHtml({ reborn, lang: lang() }) : "",
      `<button type="button" class="btn" data-retire="1" ${busy ? "disabled" : ""}>${L("选择退役", "Retire", lang)}</button>`,
      `<button type="button" class="btn" data-reset="1">${L("换一个身份（重新开始）", "New identity (restart)", lang)}</button>`,
    ].join("");
    body.innerHTML = html;
    avatarSlot.mountInto(body, reborn.identity?.look);   // his own frozen look, not the account's current one
    avatarChips.decorate(body, reborn.identity?.look);
    watchBracketLinks(body); // the joins of the playoff bracket, once it is on the page
  }

  async function playNext() {
    if (busy || !season || season.index >= season.games.length) return;
    busy = true;
    ffState = null;
    lastAwakened = [];
    lastSkillNotes = emptySkillNotes();
    lastCoach = null;
    lastLeveled = [];
    lastPromises = [];
    render();
    try {
      const week = currentWeek();
      const out = await playGame(reborn, season, rows, {
        onTakeover: createTakeoverHook({ root: readRootSave(), getLang: lang, getMode: readParticipation, onMode: writeParticipation }),
        participation: { getMode: readParticipation },
        autoStyle: { defense: readAutoDefense() },
        surge: surgeOption(),
        activeSkills: experimentOn("askills"),
        status: experimentOn("status"),
        skillTree: experimentOn("skilltree"),
        milestones: experimentOn("milestones"),
        glue: experimentOn("glue"),
        rivalry: experimentOn("rivalry"),
        trainingDone: reborn.player.training?.week === week,
      });
      if (!out) return;
      reborn = out.reborn;
      lastReport = out.report;
      applyAwakening(reborn, out.report);
      syncAccount(reborn);
      persist();
    } finally {
      busy = false;
      render();
    }
  }

  /** Start the playoffs once the 82 games are in (a save that never advanced the league is caught up first, a slice at a time). */
  async function enterPlayoffsNow() {
    if (busy || !season || season.index < season.games.length) return;
    busy = true;
    poProgress = true;
    render();
    try {
      reborn = await enterPlayoffs(reborn, rows, { year: season.year, onProgress: () => render() });
      persist();
    } finally {
      busy = false;
      poProgress = false;
      render();
    }
  }

  /** The player's next playoff game: the same real GameSim game and takeover as the regular season, recorded on its series. */
  async function playPlayoffNext() {
    if (busy || !reborn.playoffs) return;
    busy = true;
    lastAwakened = [];
    lastSkillNotes = emptySkillNotes();
    lastCoach = null;
    lastLeveled = [];
    lastPromises = [];
    ffState = null;
    render();
    try {
      const week = currentWeek();
      const out = await playPlayoffGame(reborn, rows, {
        onTakeover: createTakeoverHook({ root: readRootSave(), getLang: lang, getMode: readParticipation, onMode: writeParticipation }),
        participation: { getMode: readParticipation },
        autoStyle: { defense: readAutoDefense() },
        surge: surgeOption(),
        activeSkills: experimentOn("askills"),
        status: experimentOn("status"),
        skillTree: experimentOn("skilltree"),
        milestones: experimentOn("milestones"),
        glue: experimentOn("glue"),
        rivalry: experimentOn("rivalry"),
        trainingDone: reborn.player.training?.week === week,
      });
      if (!out) return;
      reborn = out.reborn;
      lastReport = out.report;
      applyAwakening(reborn, out.report);
      syncAccount(reborn);
      persist();
    } finally {
      busy = false;
      render();
    }
  }

  /** Simulate to the next meaningful event (fastForward); the takeover dialog may pause the run mid-game. */
  async function playFastForward() {
    if (busy || !season || season.index >= season.games.length) return;
    busy = true;
    ffRunning = true;
    lastAwakened = [];
    lastSkillNotes = emptySkillNotes();
    lastCoach = null;
    lastLeveled = [];
    lastPromises = [];
    const trustBefore = reborn.player.coachTrust;
    render();
    try {
      const out = await fastForward(reborn, season, rows, {
        onTakeover: createTakeoverHook({ root: readRootSave(), getLang: lang, getMode: readParticipation, onMode: writeParticipation }),
        participation: { getMode: readParticipation },
        autoStyle: { defense: readAutoDefense() },
        surge: surgeOption(),
        activeSkills: experimentOn("askills"),
        status: experimentOn("status"),
        skillTree: experimentOn("skilltree"),
        milestones: experimentOn("milestones"),
        glue: experimentOn("glue"),
        rivalry: experimentOn("rivalry"),
        // The second arg is the reborn state after that game: record the
        // awakening evidence live, so a skill fired mid-run is on the card
        // from the next simmed game on.
        onGame: (report, currentReborn) => {
          if (currentReborn) { applyAwakening(currentReborn, report); syncAccount(currentReborn); }
          render();
        },
      });
      reborn = out.reborn;
      lastReport = out.reports.length ? out.reports[out.reports.length - 1] : lastReport;
      ffState = { event: out.stoppedAt, reports: out.reports, trustBefore };
      persist();
    } finally {
      busy = false;
      ffRunning = false;
      render();
    }
  }

  function wire() {
    // Builder sliders and fields: apply, then refresh only the numbers (never the buttons around them, so a click that follows is not lost).
    const applyField = (event) => {
      const action = creating?.custom ? actionFromTarget(event.target) : null;
      if (!action) return;
      const focusKey = ["data-cb-attr", "data-cb-ceil"].find((a) => event.target.hasAttribute(a));
      const focusValue = focusKey && event.target.getAttribute(focusKey);
      creating.custom = reduceBuilder(creating.custom, action);
      refreshBuilder(el.querySelector("#reborn-body"), creating.custom, lang());
      if (focusKey) el.querySelector(`#reborn-body [${focusKey}="${focusValue}"]`)?.focus();
    };
    el.querySelector("#reborn-body").addEventListener("change", applyField);
    el.querySelector("#reborn-body").addEventListener("input", (event) => {
      if (event.target.dataset?.cbField === "name") applyField(event);   // typing a name enables Start at once
    });
    el.querySelector("#reborn-body").addEventListener("click", async (event) => {
      if (creating) {
        const yearBtn = event.target.closest("[data-reborn-year]");
        if (yearBtn) {
          creating.startYear = Number(yearBtn.dataset.rebornYear);
          creating.pickedBref = null; // the pool changes with the year
          render();
          return;
        }
        const destinyBtn = event.target.closest("[data-reborn-destiny]");
        if (destinyBtn) {
          creating.destiny = destinyBtn.dataset.rebornDestiny;
          creating.pickedBref = null;
          if (creating.destiny === "custom" && !creating.custom) creating.custom = newCustomSpec();
          render();
          return;
        }
        // Builder buttons (origin, archetype, position). Sliders and fields act on `change`, so a drag is never interrupted by a re-render.
        const builderAction = event.target.closest("button") && creating.custom ? actionFromTarget(event.target) : null;
        if (builderAction) {
          creating.custom = reduceBuilder(creating.custom, builderAction);
          render();
          return;
        }
        const legendBtn = event.target.closest("[data-reborn-legend]");
        if (legendBtn || event.target.closest("[data-reborn-legend-close]")) {
          creating.viewLegend = legendBtn ? legendBtn.dataset.rebornLegend : null;
          render();
          return;
        }
        const pickBtn = event.target.closest("[data-reborn-pick]");
        if (pickBtn) {
          creating.pickedBref = pickBtn.dataset.rebornPick;
          render();
          return;
        }
        if (event.target.closest("[data-reborn-confirm]")) {
          try {
            reborn = createRebornFromChoice({
              seed: creating.seed,
              rows,
              choice: {
                startYear: creating.startYear,
                destiny: creating.destiny || "random",
                bref: creating.pickedBref,
                spec: creating.custom,
                look: creating.custom ? lookSnapshotFor(getAccount(), creating.custom.heightCm) : null,
              },
              // M4-C: freeze the account's identity places as they are at
              // creation (readIdentity covers guests too); later account
              // edits never rewrite this career's snapshot.
              identityPlaces: readIdentity(getAccount()).identityPlaces,
            });
          } catch (e) {
            console.warn(e);
            return;
          }
          creating = null;
          // R7: stamp PLAYER at creation, in the same save as the reborn
          // run itself — later resume / fast-forward persists never re-stamp.
          persist({ stampPlayer: true });
          rebuildSeason();
          contractOutcome = null;
          lastReport = null;
          render();
          return;
        }
        return;
      }
      const challenge = event.target.closest("[data-rival-challenge]");
      if (challenge && lastReport) {
        const out = challengeRival(rivalryLedger(reborn), lastReport, challenge.dataset.rivalChallenge);
        if (out.rival) {
          reborn.rivalries = out.ledger;
          reborn.timeline = { ...(reborn.timeline || {}), events: [...(reborn.timeline?.events || []), rivalryTimelineEvent(out.rival)] };
          syncAccount(reborn);
          persist();
        }
        render();
        return;
      }
      const jersey = event.target.closest("[data-jersey-accept], [data-jersey-decline]");
      if (jersey) {
        const accept = jersey.dataset.jerseyAccept;
        const out = accept ? acceptJerseyExchange(jerseyState(reborn), accept) : declineJerseyExchange(jerseyState(reborn), jersey.dataset.jerseyDecline);
        if (out.ok) {
          reborn.jerseys = out.state;
          syncAccount(reborn);
          persist();
        }
        render();
        return;
      }
      if (event.target.closest("[data-train-jump]")) { document.querySelector("#reborn-body .reborn-training")?.scrollIntoView({ block: "start" }); return; }
      const swapped = loadoutClick(event, reborn, playerCardFor(reborn, season.year));
      if (swapped) { reborn = swapped; persist(); render(); return; }
      const shelved = shelfClick(event, reborn, playerCardFor(reborn, season.year));
      if (shelved) { reborn = shelved; persist(); render(); return; }
      const tree = experimentOn("skilltree") ? skillTreeClick(event, reborn, playerCardFor(reborn, season.year)) : null;
      if (tree) { noteSkillTreeClick(reborn, tree); reborn = tree; persist(); render(); return; }
      const bought = intensiveClick(event, reborn, currentWeek())
        || specializeClick(event, reborn, currentWeek(), playerCardFor(reborn, season.year))
        || aimClick(event, reborn, currentWeek(), playerCardFor(reborn, season.year))
        || studyClick(event, reborn, currentWeek(), playerCardFor(reborn, season.year))
        || summerClick(event, reborn, playerCardFor(reborn, season.year), seasonDevelopment(reborn, { year: season.year, players: rows }) !== null, contractOutcome ? () => summerBoostGain(reborn, { year: season.year, players: rows }) : undefined)
        || (experimentOn("mentor") ? mentorStudyClick(event, reborn, currentWeek(), playerCardFor(reborn, season.year), mentorStudyProps({ reborn, rows, year: season.year, card: playerCardFor(reborn, season.year) })?.mentorCard) : null);
      if (bought) { reborn = bought; persist(); render(); return; }
      const askBtn = event.target.closest("[data-ask]");
      if (askBtn && !busy && !askBtn.disabled) {
        const week = currentWeek();
        const facts = askContext(reborn, { rows, year: season.year, week, card: playerCardFor(reborn, season.year) });
        if (askBtn.dataset.ask === "talk") {
          lastCoach = { kind: "talk", result: assessAsk(facts), facts };
        } else if (askBtn.dataset.ask === "start") {
          const out = applyStart(reborn, { year: season.year, card: playerCardFor(reborn, season.year), facts });
          if (out.reborn !== reborn) { reborn = out.reborn; persist(); }
          lastCoach = { kind: "start", result: out.result, facts };
        } else {
          const out = applyAsk(reborn, { year: season.year, week, facts });
          if (out.reborn !== reborn) { reborn = out.reborn; persist(); }
          lastCoach = { kind: "ask", result: out.result, facts };
        }
        render();
        return;
      }
      if (event.target.closest("[data-tryout]")) {
        if (busy || tryoutBlocker(reborn, { year: season.year, week: currentWeek() })) return;
        busy = true;
        render();
        try {
          const out = await playTryout(reborn, season, rows, currentWeek());
          reborn = out.reborn;
          lastTryout = out.report;
          persist();
        } catch (e) {
          console.warn(e);
        } finally {
          busy = false;
        }
        render();
        return;
      }
      const legacy = legacyClick(event, reborn, season.year, currentWeek()) || unlockClick(event, reborn, season.year);
      if (legacy) { reborn = legacy; syncAccount(reborn); persist(); render(); return; }   // the jersey reaches the account collection now
      if (labCopyClick(event)) { await copyRecord(); return; }
      const lab = labClick(event);
      if (lab) {
        setExperiment(lab.name, lab.on);
        // A page opened with ?exp=name asks for the name again on every read: drop the parameter so the switch the player just pressed holds.
        try { const url = new URL(globalThis.location.href); if (url.searchParams.has("exp")) { url.searchParams.delete("exp"); globalThis.history.replaceState(null, "", url); } } catch { /* no page to tidy (a test): the storage already holds the answer */ }
        labOpen = true; // the panel stays open under the finger that pressed it
        render();
        return;
      }
      const train = event.target.closest("[data-train]");
      if (train) {
        try {
          // R7: personal training is the Player career's own play — the
          // guard refuses a coach/GM root (the handler warns, no crash).
          reborn = chooseFocus(reborn, train.dataset.train, currentWeek(), readRootSave());
          persist();
          render();
        } catch (e) {
          console.warn(e);
        }
        return;
      }
      const defendChip = event.target.closest("[data-auto-defense]");
      if (defendChip) { // B216: the opt-in; the next game reads it
        writeAutoDefense(defendChip.dataset.autoDefense === "on");
        render();
        return;
      }
      const modeChip = event.target.closest("[data-mode]");
      if (modeChip) {
        writeParticipation(modeChip.dataset.mode);
        render();
        return;
      }
      if (event.target.closest("[data-play]")) {
        await playNext();
        return;
      }
      if (event.target.closest("[data-po-enter]")) {
        await enterPlayoffsNow();
        return;
      }
      if (event.target.closest("[data-po-play]")) {
        await playPlayoffNext();
        return;
      }
      if (event.target.closest("[data-ff]")) {
        await playFastForward();
        return;
      }
      const trade = event.target.closest("[data-trade-motive], [data-trade-pick], [data-trade-ask]") ? tradeClick(event, { reborn, year: season.year, rows, card: tradeCard(), ui: tradeUi }) : null;
      if (trade) {
        if (trade.reborn) {
          reborn = trade.reborn;
          syncAccount(reborn); // an accepted request is a trade event, evidence for a "trade me" promise
          persist();
        }
        render();
        return;
      }
      const offer = event.target.closest("[data-offer-accept], [data-offer-decline]") ? offersClick(event, { reborn, year: season.year, rows, card: tradeCard() }) : null;
      if (offer) {
        if (offer.reborn) {
          reborn = offer.reborn;
          persist(); // an accepted offer is an `offer_accepted` event, not a `trade` event: no promise evidence to mirror
        }
        render();
        return;
      }
      const neg = event.target.closest("[data-neg-ask], [data-neg-ask-now], [data-neg-take]") ? negotiationClick(event, { reborn, year: season.year, rows, card: tradeCard(), ui: negotiationUi }) : null;
      if (neg) {
        if (neg.reborn) {
          reborn = neg.reborn;
          persist(); // a struck deal is an `offer_accepted` event (never a `trade` event) or a re-sign record: no promise evidence to mirror
        }
        render();
        return;
      }
      const mentor = event.target.closest("[data-mentor-pick]") ? mentorshipClick(event, { reborn, year: season.year, rows, card: tradeCard() }) : null;
      if (mentor) {
        if (mentor.reborn) {
          reborn = mentor.reborn;
          syncAccount(reborn); // a new mentorship is a relationship-ledger event, mirrored like rivals and teammates
          persist();
        }
        render();
        return;
      }
      if (event.target.closest("[data-upkeep]")) {
        const dev = seasonDevelopment(reborn, { year: season.year, players: rows });
        try {
          if (dev) { reborn = buyUpkeep(reborn, { plan: reborn.player.offseasonPlan, age: dev.age }); persist(); render(); }
        } catch (e) { console.warn(e); }
        return;
      }
      const planButton = event.target.closest("[data-offseason], [data-offseason-attr]");
      if (planButton) {
        reborn = planButton.dataset.offseasonAttr
          ? toggleOffseasonAttribute(reborn, planButton.dataset.offseasonAttr)
          : chooseOffseason(reborn, planButton.dataset.offseason, reborn.player.offseasonPlan?.attributes);
        persist();
        render();
        return;
      }
      if (event.target.closest("[data-settle]")) {
        const settled = settleContract(reborn, { year: season.year });
        reborn = settled.reborn;
        contractOutcome = settled.outcome;
        syncAccount(reborn); // the contract event is evidence for contract promises
        persist();
        render();
        return;
      }
      if (event.target.closest("[data-rollover]")) {
        const rolled = rolloverSeason(reborn, { year: season.year, players: rows });
        reborn = rolled.reborn;
        syncAccount(reborn); // the new season passes every old deadline
        contractOutcome = null;
        tradeUi.motive = null;
        tradeUi.pick = null;
        negotiationUi.ask = "role:rotation";
        negotiationUi.last = null;
        lastReport = null;
        ffState = null;
        rebuildSeason();
        persist();
        render();
        return;
      }
      if (event.target.closest("[data-retire]") && !busy && !isRetired(reborn)) {
        if (!(await confirmAction(L("确定退役？这段职业生涯会在这里结束，并永久保存为退役档案。退役后不能回来继续这段生涯。", "Retire now? This career ends here and is kept for good as a retired record. A retired career cannot be resumed.", lang())))) return;
        reborn = retireCareer(reborn, { players: rows, year: season.year });   // idempotent: a second click returns the same run
        persist();
        keepLegend();
        render();
        el.scrollTo?.(0, 0);
        return;
      }
      if (event.target.closest("[data-reborn-new-career]") && isRetired(reborn)) {
        // The record must be in the account before the run slot is freed; a guest (no account store) is told it will be lost.
        if (!keepLegend() && !(await confirmAction(L("这个账号无法保存退役档案，开始新生涯后它会丢失。继续？", "This account cannot keep the retired record; it will be lost when a new career starts. Continue?", lang())))) return;
        const root = readRootSave() || {};
        delete root.reborn;
        writeRootSave(root);
        await open(true);
        return;
      }
      if (event.target.closest("[data-reset]")) {
        if (!(await confirmAction(L("确定换一个身份？现在的重生进度会被清除。", "Start over with a new identity? Current progress will be cleared.", lang())))) return;
        const root = readRootSave() || {};
        delete root.reborn;
        writeRootSave(root);
        await open(true);
      }
    });
  }

  async function open(forceNew = false) {
    el = ensureRebornScreen();
    if (!el.__rebornWired) {
      wire();
      el.__rebornWired = true;
    }
    rows = await loadRows();
    const root = readRootSave() || {};
    if (forceNew || !root.reborn) {
      // No run yet: the creation flow (year, destiny, identity). The seed
      // is fixed here so the random draw is stable while the player
      // browses the lists; the run is created only on confirm. A
      // `?reborn-seed=` URL param pins the seed (QA scripts; see
      // seedFromSearch) — normal play always generates a fresh one.
      creating = {
        seed: seedFromSearch(typeof location !== "undefined" ? location.search : "")
          || `reborn-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
        startYear: 1996,
        destiny: null,
        pickedBref: null,
      };
      reborn = null;
      season = null;
      lastReport = null;
      ffState = null;
      contractOutcome = null;
      tradeUi.motive = null;
      tradeUi.pick = null;
      negotiationUi.ask = "role:rotation";
      negotiationUi.last = null;
      render();
      if (typeof show === "function") show("reborn");
      return;
    }
    creating = null;
    reborn = root.reborn;
    if (isRetired(reborn)) keepLegend();   // a retirement whose account write was lost (closed tab) is healed here, once
    if (typeof reborn.player.coachTrust !== "number") reborn.player.coachTrust = TRUST_START;
    rebuildSeason();
    // Re-opening a settled season shows the rollover button, not settle again.
    const done = season.index >= season.games.length;
    contractOutcome = done && ["resign", "minimum", "cut"].includes(reborn.player.contractStatus)
      ? contractDecision(reborn, season.year)
      : null;
    lastReport = null;
    render();
    if (typeof show === "function") show("reborn");
  }

  /** Mount once (boot) so the screen registry has the element; open() only renders and shows. */
  function mount() {
    return ensureRebornScreen({
      getLang: lang,
      onBack: () => {
        if (typeof goBack === "function") goBack();
        else if (typeof show === "function") show("home");
      },
      // The creation flow and the season screen are both pure renders from
      // state, so a language toggle re-renders the body; before open the
      // body is empty (and the roster is not loaded yet) and relocalize
      // leaves it alone.
      onRelocalize: () => {
        if (el?.querySelector("#reborn-body")?.hasChildNodes?.()) render();
      },
    });
  }

  return { open, render, mount };
}
