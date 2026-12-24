/**
 * Controller for the time-travel career screen: decides WHAT is visible from the career state and
 * runs the player's actions (accept offer, resolve story, sign/decline contract, re-employment,
 * finance). HOW things look lives in paint.js and the view modules next to it.
 *
 * Extracted from app.js (which had grown this screen inline); app.js injects the few pieces of
 * global state/behaviour it owns, everything else is imported directly.
 */
import { getLang, L, teamNameL, TL } from "../../i18n.js";
import { PLAYERS, overall, playersReady } from "../../data/players.js";
import { listHistoricalYears } from "../../data/historicalSeasons.js";
import { currentCareerRoot } from "../../data/saveRoot.js";
import { readIdentity } from "../../data/profile.js";
import { experimentOn } from "../../core/experiments.js";
import { DEFAULT_COACH_ORIGIN, listCoachOrigins } from "../../career/coachOrigins.js";
import { ensureCoachProfile } from "../../career/coachProfile.js";
import { acceptCareerContract, declineCareerContracts } from "../../modes/careerContract.js";
import { offerText } from "../../career/contractOffers.js";
import { hasExistingCareerRoot } from "../../modes/leagueCareer.js";
import { settleSeasonRollover } from "../../modes/seasonRollover.js";
import {
  acceptInterviewOffer, acceptReemploymentOffer, createTimeTravelPrologue, generateReemploymentOffers,
} from "../../modes/timeTravelCareer.js";
import {
  buildCareerReport, clearCorruptStoryPending, getStoryEvent, localizeStoryEvent,
  queueNextStoryEvent, resolveStoryEvent,
} from "../../story/eventEngine.js";
import { buildEndingShareCard, renderEndingShareCardHtml, shareCardText } from "../../story/endingShareCard.js";
import { confirmAction } from "../confirmModal.js";
import { $ } from "./dom.js";
import { choiceDeckHtml, confirmBarHtml, mountDeck } from "./choices.js";
import { paintStaticText } from "./copy.js";
import { contractOfferCardHtml, interviewOfferCardHtml, jobBoardHtml } from "./offers.js";
import { createFinanceCard } from "./financeCard.js";
import { createPerkCard } from "./perkCard.js";
import { createPoachCard } from "./poachCard.js";
import { createRetireCard } from "./retireCard.js";
import { createInterviewCard } from "./interviewCard.js";
import { renderProphecyCard } from "./prophecyCard.js";
import { createIntroCard } from "./introCard.js";
import {
  hideHq, paintEpilogue, paintGoal, paintHq, paintKpis, paintReport, paintWizard,
} from "./paint.js";
import { hqModel, kpiModel, teamColorsFor, teamCore } from "./viewModel.js";

/** Employment states that end a stint: no season left to coach on this career until you re-hire
 * (or, for "retired", ever: there is no job board after the last whistle). */
const CAREER_OVER_STATUSES = new Set(["fired", "departed", "retired"]);
export const careerIsOver = (story) => CAREER_OVER_STATUSES.has(story?.employment?.status);
const careerIsRetired = (story) => story?.employment?.status === "retired";

/** What the player should read when they come back to a career in a given employment state. */
/**
 * Resolve a status message for a language. A plain string passes through
 * (runtime error text has no translation); a { zh, en } pair picks its side.
 */
export function statusTextFor(message, lang) {
  if (typeof message === "string") return message;
  return (lang === "en" ? message?.en : message?.zh) ?? "";
}

export function careerStateNotice(story, lang = getLang()) {
  const tier = story?.ending?.narrativeTier;
  const suffix = tier ? TL(lang, ` 成绩评级：${tier.label}。`, ` Verdict: ${tier.labelEn || tier.label}.`) : "";
  switch (story?.employment?.status) {
    case "fired":
      return TL(
        lang,
        "你被解雇了。这段执教结束，但经验、声望和积蓄都还在 — 去找下一份工作吧。",
        "You were fired. That stint is over, but your experience, reputation and savings come with you — go find the next job.",
      ) + suffix;
    case "departed":
      return TL(
        lang,
        "你带着成果离开了这支球队。经验、声望和积蓄都还在 — 去找下一份工作吧。",
        "You left the team with your results in hand. Experience, reputation and savings come with you — go find the next job.",
      ) + suffix;
    case "retired":
      return TL(
        lang,
        "你已经挂靴退休。这一生的执教生涯封存在这里，下面是完整的总评。",
        "You've retired. Your coaching career is sealed here — the full verdict is below.",
      ) + suffix;
    case "renewed":
      return TL(lang, "续约已签署，薪资和特权已写入生涯记录。", "Contract renewed. Your salary and privileges are in the career record.") + suffix;
    default:
      return TL(lang, "生涯已经建立，可以继续进入赛季中心。", "Career established. Continue to the season center.");
  }
}

export function createTimeTravelScreen({
  state, show, saveLongCareer, currentRootState, renderSeasonHub, showSeasonTab,
  blockedByForeignSave = async () => false,
  onStoryEventResolved = () => {}, // Account Level hook, injected by app.js
  getAccount = () => null, // M4-C: snapshot the account's places at career creation
}) {
  let prologue = null;
  let wizardWired = false;
  let lastStatus = { text: "", isError: false };
  const lang = () => getLang();
  const hasCareer = () => state.leagueCareer?.kind === "timeTravel" && !!state.story;

  /**
   * Remember the last status message and show it. Callers pass a { zh, en }
   * pair for anything the player reads (so a language toggle can re-show it)
   * or a plain string for runtime error text, which has no translation.
   * repaint() must NOT recompute the message from state: one-time messages
   * (errors, "contract signed") would be overwritten by a generic notice.
   */
  function setStatus(message, isError = false) {
    lastStatus = { text: message || "", isError };
    paintStatus();
  }

  /** Re-display the last status in the current language (language toggle). */
  function paintStatus() {
    const el = $("#time-travel-status");
    if (!el) return;
    el.textContent = statusTextFor(lastStatus.text, lang());
    if (lastStatus.isError) el.dataset.tone = "error";
    else delete el.dataset.tone;
  }

  /** Mirror a new root into the app's live state; roll back and throw if it can't be saved. */
  function commit(root, failureMessage, { full = true } = {}) {
    const previous = { mode: state.mode, leagueCareer: state.leagueCareer, story: state.story, season: state.season, longCareerRoot: state.longCareerRoot };
    if (full) {
      state.mode = root.activeMode;
      state.leagueCareer = root.leagueCareer;
      state.season = root.leagueCareer?.season || state.season;
    }
    state.story = root.story;
    state.longCareerRoot = root;
    if (!saveLongCareer()) {
      Object.assign(state, previous);
      throw new Error(failureMessage);
    }
  }

  /** On a phone the decision sits below the HQ + HUD: bring it into view after each state change. */
  function focusDecision() {
    if (window.innerWidth > 900) return;
    const target = ["#time-travel-decision", "#time-travel-event", "#time-travel-contract", "#tt-jobs"]
      .map((selector) => $(selector)).find((el) => el && !el.hidden);
    target?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }

  // ---------------------------------------------------------------- wizard (no career yet)
  function ensureYears() {
    const select = $("#time-travel-year");
    if (!select || select.options.length) return;
    const years = listHistoricalYears().sort((a, b) => b - a);
    for (const year of years) select.add(new Option(String(year), String(year)));
    select.value = years.includes(1991) ? "1991" : String(years[0] || "");
  }

  /** Rebuilt on every open (not populate-once): labels are picked via L(), which applyStaticLang's
   * DOM walker will NOT retranslate on a language toggle. */
  function ensureOrigins() {
    const select = $("#time-travel-origin");
    if (!select) return;
    const previous = select.value;
    const origins = listCoachOrigins();
    select.innerHTML = "";
    for (const origin of origins) select.add(new Option(L(origin.label, origin.labelEn), origin.id));
    select.value = origins.some((origin) => origin.id === previous) ? previous : DEFAULT_COACH_ORIGIN;
  }

  function wireWizard() {
    if (wizardWired) return;
    wizardWired = true;
    const year = $("#time-travel-year");
    const philosophy = $("#time-travel-philosophy");
    const origin = $("#time-travel-origin");
    const repaint = () => paintWizard(lang());
    for (const select of [year, philosophy, origin]) select.addEventListener("change", repaint);
    const sortedYears = () => [...year.options].map((option) => option.value).sort((a, b) => a - b);
    $("#tt-year-range").addEventListener("input", (event) => {
      year.value = sortedYears()[Number(event.target.value)];
      repaint();
    });
    const delegate = (selector, attr, select) => $(selector).addEventListener("click", (event) => {
      const button = event.target.closest(`[${attr}]`);
      if (!button) return;
      select.value = button.getAttribute(attr);
      repaint();
    });
    delegate("#tt-decade-chips", "data-decade-year", year);
    delegate("#tt-philosophy-cards", "data-philosophy", philosophy);
    delegate("#tt-origin-chips", "data-origin", origin);
    // Back-button standard: step back from the offers list to the wizard
    // (choices are kept — the selects still hold what you picked).
    $("#btn-time-travel-offers-back").addEventListener("click", () => {
      $("#tt-offers-zone").hidden = true;
      $("#time-travel-create")?.scrollIntoView?.({ block: "start" });
    });
    $("#btn-time-travel-interview").addEventListener("click", async () => {
      if (await blockedByForeignSave("career")) return; // another account's career holds the slot: say so now
      await playersReady(); // perf-r3 gap: createTimeTravelPrologue reads PLAYERS synchronously to build every roster
      try {
        prologue = createTimeTravelPrologue({
          year: Number(year.value),
          philosophy: philosophy.value,
          origin: origin.value || DEFAULT_COACH_ORIGIN,
          seed: Date.now() >>> 0,
        });
        interviewCard.close();
        renderOffers();
        setStatus({ zh: "收到三份面试邀请，请选择你的历史起点。", en: "Three interview offers are in — pick your starting point in history." });
        $("#tt-offers-zone").scrollIntoView?.({ block: "start", behavior: "smooth" });
      } catch (error) {
        setStatus(error?.message || { zh: "无法生成面试邀请", en: "Couldn't generate interview offers" }, true);
      }
    });
  }

  // ---------------------------------------------------------------- offers (interview + job board)
  function renderOffers() {
    const zone = $("#tt-offers-zone");
    const deck = $("#time-travel-offers");
    if (!prologue || hasCareer()) {
      zone.hidden = true;
      deck.innerHTML = "";
      return;
    }
    const l = lang();
    zone.hidden = false;
    const rejected = prologue.rejectedOfferIds || [];
    deck.innerHTML = prologue.offers.slice(0, 3).map((offer) => interviewOfferCardHtml(offer, {
      colors: teamColorsFor(prologue.year, offer.teamId),
      core: teamCore({ players: PLAYERS, overall, year: prologue.year, teamId: offer.teamId }),
      rejected: rejected.includes(offer.id),
      lang: l,
    })).join("");
    zone.querySelector(".tt-confirm-slot").innerHTML = confirmBarHtml(l, { confirmLabel: TL(l, "去面试", "Go to the interview") });
    mountDeck(zone, {
      itemSelector: ".tt-offer:not(.tt-offer-locked):not(.tt-offer-rejected)",
      idOf: (el) => el.dataset.offerId,
      labelOf: (el) => el.dataset.team,
      confirmText: (team) => TL(l, `去 ${team} 面试？三个问题，答得契合开局更好。`, `Interview with ${team}? Three questions; a good fit starts you stronger.`),
      // D: an offer you already passed the interview for is accepted as is -- never re-scored.
      onConfirm: (offerId) => (prologue.offers.find((offer) => offer.id === offerId)?.interview
        ? acceptOffer(offerId)
        : interviewCard.open(offerId)),
    });
    interviewCard.repaint();
  }

  const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
  const interviewCard = createInterviewCard({
    lang,
    panel: $("#tt-interview"),
    getPrologue: () => prologue,
    setPrologue: (next) => { prologue = next; },
    onHired: (offerId, { score, effects }) => acceptOffer(offerId, {
      zh: `面试通过（契合度 ${signed(score)}）：开局信任 ${signed(effects.trust)}、压力 ${signed(effects.pressure)}。`,
      en: `Interview passed (fit ${signed(score)}): starting trust ${signed(effects.trust)}, pressure ${signed(effects.pressure)}. `,
    }),
    onRejected: (offerId, { score }) => {
      const offer = prologue.offers.find((candidate) => candidate.id === offerId);
      const left = prologue.offers.slice(0, 3).length - (prologue.rejectedOfferIds || []).length;
      setStatus({
        zh: `${teamNameL(offer.teamName, "zh")} 婉拒了你（契合度 ${signed(score)}）。还可以去另外 ${left} 家面试。`,
        en: `${teamNameL(offer.teamName, "en")} passed on you (fit ${signed(score)}). ${left} more club${left === 1 ? "" : "s"} to try.`,
      });
      renderOffers();
    },
    onClose: () => renderOffers(),
    // Q2: "跳过面试，直接接受" -- neutral terms, no rejection, prophecy still follows.
    onSkip: (offerId) => acceptOffer(offerId),
  });

  async function acceptOffer(offerId, note = { zh: "", en: "" }) {
    if (hasCareer()) return;
    if (await blockedByForeignSave("career")) return;
    const existing = currentCareerRoot(state.longCareerRoot);
    if (hasExistingCareerRoot(existing) && !(await confirmAction(
      TL(lang(), "接受新邀请将替换当前长期生涯存档，确定继续？", "Accepting will replace your current long-career save. Continue?"),
      { title: TL(lang(), "覆盖长期生涯？", "Overwrite your career?"), acceptLabel: TL(lang(), "覆盖并继续", "Overwrite and continue") },
    ))) {
      renderOffers(); // a passed interview stays passed: the card now says so, and accepts without a retake
      return;
    }
    try {
      // M4-C: freeze the account's identity places as they are at creation
      // (readIdentity covers guests too); later account edits never
      // rewrite this career's snapshot, and it never writes back.
      const root = acceptInterviewOffer(prologue, offerId, {
        identityPlaces: readIdentity(getAccount()).identityPlaces,
        contracts: experimentOn("contracts"), // GM4-S1: a career hired with ?exp=contracts on plays by deals that really expire
      });
      commit(root, TL(lang(), "存档写入失败，尚未接受球队邀请", "Save failed — the offer was not accepted"));
      prologue.selectedOfferId = offerId;
      const offer = prologue.offers.find((candidate) => candidate.id === offerId);
      const l = lang();
      const team = teamNameL(offer.teamName, l);
      setStatus({
        zh: `${note.zh}已接受 ${team} 的邀请，先决定如何使用未来知识。`,
        en: `${note.en}You accepted ${team}'s offer. First: how will you use your foresight?`,
      });
      renderScreen();
      focusDecision();
    } catch (error) {
      setStatus(error?.message || { zh: "无法接受球队邀请", en: "Couldn't accept the offer" }, true);
    }
  }

  const poachCard = createPoachCard({ state, lang, setStatus, commit, currentRootState, renderScreen });
  const financeCard = createFinanceCard({ lang, commit, currentRootState, getAccount });
  // Negotiator changes the salary line, so the finance card repaints with it.
  // A perk point changes more than the card: the salary line (finance card) and the "N points" badge in the HQ header.
  const perkCard = createPerkCard({
    lang,
    commit,
    currentRootState,
    onChange: () => {
      const root = currentRootState();
      financeCard.render(root);
      paintHq(hqModel(root, buildCareerReport(root), lang()), lang());
    },
  });
  const retireCard = createRetireCard({ lang, setStatus, commit, currentRootState, renderScreen });

  /** B5: after a firing / walk-out the coach lands on a job board sized by reputation. */
  function renderJobs(root) {
    const l = lang();
    const year = root.leagueCareer.season.year;
    const offers = generateReemploymentOffers(root);
    const reputation = Math.round(ensureCoachProfile(root).reputation ?? 0);
    $("#tt-jobs-board").innerHTML = jobBoardHtml(offers, {
      reputation,
      colorsOf: (teamId) => teamColorsFor(year, teamId),
      coreOf: (offer) => teamCore({ players: PLAYERS, overall, year, teamId: offer.teamId }),
      lang: l,
    });
    $("#tt-jobs-note").textContent = TL(
      l,
      `你的教练声望是 ${reputation}。声望越高，愿意见你的球队越多、档次越好；前东家不会再约你。`,
      `Your coaching reputation is ${reputation}. The higher it is, the more — and better — teams will meet you; your last employer won't call.`,
    );
    $("#tt-jobs .tt-confirm-slot").innerHTML = confirmBarHtml(l, { confirmLabel: TL(l, "接受邀请，重新出发", "Accept and start over") });
    mountDeck($("#tt-jobs"), {
      itemSelector: ".tt-offer:not(.tt-offer-locked)",
      idOf: (el) => el.dataset.offerId,
      labelOf: (el) => el.dataset.team,
      confirmText: (team) => TL(l, `接受 ${team} 的邀请，开始新的执教生涯？`, `Accept ${team}'s offer and start a new chapter?`),
      onConfirm: (offerId, el) => acceptReemployment(offerId, el.dataset.team),
    });
  }

  function acceptReemployment(offerId, teamName) {
    try {
      const root = acceptReemploymentOffer(currentRootState(), offerId);
      commit(root, TL(lang(), "存档写入失败，尚未接受新工作", "Save failed — the new job was not accepted"));
      setStatus({ zh: `已接受 ${teamName} 的邀请。新的执教生涯开始了，你的声望、积蓄和过往战绩都带在身上。`, en: `You joined ${teamName}. A new chapter begins — your reputation, savings and record come with you.` });
      renderScreen();
      window.scrollTo?.({ top: 0, behavior: "smooth" });
    } catch (error) {
      setStatus(error?.message || { zh: "无法接受这份工作", en: "Couldn't accept that job" }, true);
    }
  }

  // ---------------------------------------------------------------- decisions
  const introCard = createIntroCard({ state, lang, setStatus, commit, currentRootState, renderScreen, focusDecision });

  function renderEvent() {
    const l = lang();
    const card = $("#time-travel-event");
    const pending = state.story?.pendingDecision;
    card.hidden = pending?.type !== "story-event";
    if (card.hidden) return;
    let event;
    try {
      event = localizeStoryEvent(getStoryEvent(pending.eventId), l);
    } catch {
      // B288: unknown eventId (removed event / hand-edited save). renderScreen
      // clears and saves it before painting; if that save failed, hide the
      // card instead of crashing the whole screen render.
      card.hidden = true;
      return;
    }
    $("#time-travel-event-kicker").textContent = TL(l, "本季关键事件", "Key event this season");
    $("#time-travel-event-title").textContent = event.title;
    $("#time-travel-event-prompt").textContent = event.prompt;
    $("#time-travel-event-choices").innerHTML = choiceDeckHtml(event.choices, { attr: "data-event-choice", lang: l });
    card.querySelector(".tt-confirm-slot").innerHTML = confirmBarHtml(l);
    mountDeck(card, {
      idOf: (el) => el.dataset.eventChoice,
      labelOf: (el) => el.querySelector("strong").textContent,
      confirmText: (label) => TL(l, `就这么定：「${label}」。这个决定会写进历史。`, `Lock in "${label}". It goes into the record.`),
      onConfirm: resolveEvent,
    });
  }

  function resolveEvent(choiceId) {
    try {
      const pending = currentRootState()?.story?.pendingDecision;
      const resolved = resolveStoryEvent(currentRootState(), choiceId);
      const root = queueNextStoryEvent(resolved, { year: resolved.leagueCareer?.season?.year });
      commit(root, TL(lang(), "存档写入失败，这次事件尚未生效", "Save failed — the event did not take effect"));
      // Account Level: a resolved Reborn story event pays +30 XP (once per
      // event+year — the key in the callback makes replays no-ops).
      onStoryEventResolved({ eventId: pending?.eventId || null, year: pending?.year ?? null });
      setStatus({ zh: "事件已记录。你的选择会在赛季总结和后续时间线中留下痕迹。", en: "Event recorded. Your choice will leave a mark on the season recap and the timeline." });
      renderScreen();
      focusDecision();
    } catch (error) {
      setStatus(error?.message || { zh: "无法处理这个事件", en: "Couldn't process that event" }, true);
    }
  }

  function renderContract() {
    const l = lang();
    const card = $("#time-travel-contract");
    card.hidden = state.story?.pendingDecision?.type !== "contract-renewal";
    if (card.hidden) return;
    $("#time-travel-contract-title").textContent = TL(l, "球队愿意继续合作吗？", "Will the team keep you?");
    $("#time-travel-contract-prompt").textContent = TL(
      l,
      "你的冠军数、目标达成率和声望决定了桌上的合同。每份的年限、薪资、权限和特权都不同 — 选一份，或者离开。",
      "Your titles, goal record and reputation decided what is on the table. Years, salary, authority and perks all differ — pick one, or walk away.",
    );
    $("#time-travel-contract-options").innerHTML = (state.story.employment?.offers || []).map((offer) => contractOfferCardHtml(offer, l)).join("");
    card.querySelector(".tt-confirm-slot").innerHTML = confirmBarHtml(l, { confirmLabel: TL(l, "签署这份合同", "Sign this contract") });
    mountDeck(card, {
      itemSelector: ".tt-contract",
      idOf: (el) => el.dataset.offerId,
      labelOf: (el) => el.querySelector("strong").textContent,
      confirmText: (label) => TL(l, `签署「${label}」？`, `Sign "${label}"?`),
      onConfirm: signContract,
    });
  }

  function signContract(offerId) {
    try {
      const root = acceptCareerContract(currentRootState(), offerId);
      commit(root, TL(lang(), "续约保存失败", "Couldn't save the renewal"), { full: false });
      // B4: a signed contract keeps the career going (status back to "active"), so build the notice
      // straight from the offer just accepted rather than from a terminal-flavoured status.
      const offer = root.story.employment?.offer;
      setStatus(offer
        ? { zh: `续约已签署：${offerText(offer, "zh").title} · ${offer.years} 年 · 薪资 ${offer.salary}，继续征战。`, en: `Contract signed: ${offerText(offer, "en").title} · ${offer.years} years · salary ${offer.salary}. Back to work.` }
        : { zh: careerStateNotice(root.story, "zh"), en: careerStateNotice(root.story, "en") });
      renderScreen();
    } catch (error) {
      setStatus(error?.message || { zh: "无法完成续约", en: "Couldn't complete the renewal" }, true);
    }
  }

  async function declineContract() {
    if (state.story?.pendingDecision?.type !== "contract-renewal") return;
    const l = lang();
    if (!(await confirmAction(
      TL(l, "拒绝续约后，你将离开这支球队。经验和声望会跟着你，但这份合同不会再回来。", "If you decline, you leave this team. Experience and reputation come with you, but this contract won't return."),
      { title: TL(l, "离开球队？", "Leave the team?"), acceptLabel: TL(l, "确认离开", "Leave") },
    ))) return;
    try {
      const root = declineCareerContracts(currentRootState());
      commit(root, TL(l, "离队决定保存失败", "Couldn't save your decision to leave"), { full: false });
      setStatus({ zh: careerStateNotice(root.story, "zh"), en: careerStateNotice(root.story, "en") });
      renderScreen();
      focusDecision();
    } catch (error) {
      setStatus(error?.message || { zh: "无法处理离队决定", en: "Couldn't process leaving" }, true);
    }
  }

  // ---------------------------------------------------------------- side cards
  function renderReport(root, report) {
    const l = lang();
    const card = $("#time-travel-report");
    card.hidden = report.choices === 0;
    if (card.hidden) return;
    const latest = report.seasons.at(-1);
    const record = latest?.record ? TL(l, `${latest.record.w}胜${latest.record.l}负`, `${latest.record.w}-${latest.record.l}`) : TL(l, "赛季尚未结算", "season not settled yet");
    const tier = report.ending?.narrativeTier;
    const tierLabel = tier ? TL(l, tier.label, tier.labelEn || tier.label) : "";
    const endingLabel = report.ending ? TL(l, report.ending.label, report.ending.labelEn || report.ending.label) : "";
    const endingTail = tierLabel ? ` (${tierLabel})` : "";
    $("#time-travel-report-text").textContent = TL(
      l,
      `${report.currentYear} · ${record} · 已作出 ${report.choices} 个故事选择 · 时间线偏离 ${report.timelineDivergence} · 管理层信任 ${report.frontOfficeTrust}`,
      `${report.currentYear} · ${record} · ${report.choices} story choices · timeline drift ${report.timelineDivergence} · front-office trust ${report.frontOfficeTrust}`,
    );
    const lifetime = report.legacy;
    $("#time-travel-report-status").textContent = lifetime
      ? TL(
        l,
        `生涯已结束，共执教 ${lifetime.seasons} 个赛季 · 冠军 ${lifetime.titles} 次${endingLabel ? ` · 评级：${endingLabel}` : ""}（下面的逐季记录只是最后一份工作）`,
        `Career over: ${lifetime.seasons} seasons · ${lifetime.titles} titles${endingLabel ? ` · Verdict: ${endingLabel}` : ""} (the season list below is only the last job)`,
      )
      : report.finished
      ? TL(
        l,
        `这一段执教已结束，共 ${report.seasonCount} 个赛季 · 冠军 ${report.championships} 次${endingLabel ? ` · 结局：${endingLabel}${endingTail}` : ""}`,
        `Stint over after ${report.seasonCount} seasons · ${report.championships} titles${endingLabel ? ` · Ending: ${endingLabel}${endingTail}` : ""}`,
      )
      : TL(
        l,
        `本份合同进度：第 ${report.seasonsIntoContract}/${report.maxSeasons} 年（这段执教共 ${report.seasonCount} 季）`,
        `Current contract: year ${report.seasonsIntoContract}/${report.maxSeasons} (${report.seasonCount} seasons this stint)`,
      );
    paintReport(report, l);
  }

  function renderShareCard(root) {
    const section = $("#time-travel-share");
    const holder = $("#time-travel-share-card");
    const card = buildEndingShareCard(root);
    section.hidden = !card;
    holder.innerHTML = renderEndingShareCardHtml(card, lang());
    const copy = $("#btn-time-travel-share-copy");
    const status = $("#time-travel-share-status");
    status.textContent = "";
    if (!card) return;
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(shareCardText(card, lang()));
        status.textContent = TL(lang(), "已复制，可以直接粘贴分享。", "Copied — paste it anywhere.");
      } catch {
        status.textContent = TL(lang(), "浏览器不允许复制，请直接截图上方卡片。", "The browser blocked copying — screenshot the card above instead.");
      }
    };
  }

  // ---------------------------------------------------------------- orchestration
  /** The single place that maps career state -> which sections exist. Everything else is a painter. */
  function renderScreen() {
    const l = lang();
    paintStaticText($("#screen-time-travel"), l);
    paintWizard(l);
    renderOffers();
    const career = hasCareer();
    $("#time-travel-create").hidden = career;
    const sections = ["#tt-poach", "#tt-retire", "#time-travel-decision", "#tt-prophecy", "#time-travel-event", "#time-travel-contract", "#tt-over", "#tt-jobs", "#tt-goal", "#tt-perks", "#time-travel-finance", "#time-travel-report", "#time-travel-share", "#btn-time-travel-continue"];
    if (!career) {
      hideHq();
      for (const selector of sections) $(selector).hidden = true;
      return;
    }
    // B288: a pending story event that is no longer in the pool can never
    // render or resolve and hid the continue button -- a permanent soft-lock.
    // Clear and persist it once, before painting anything from pending state.
    const cleared = clearCorruptStoryPending(currentRootState());
    if (cleared !== currentRootState()) {
      try {
        commit(cleared, TL(l, "存档写入失败", "Save failed"));
        setCareerStatus();
      } catch { /* renderEvent's guard hides the card; next open retries */ }
    }
    const root = currentRootState();
    const report = buildCareerReport(root);
    const over = careerIsOver(root.story);
    paintHq(hqModel(root, report, l), l);
    paintKpis(kpiModel(root), l);
    introCard.render();
    renderEvent();
    renderContract();
    $("#tt-grid").dataset.over = over ? "1" : "";
    // The coaching record stays on screen after a re-hire or a poaching, not just in the epilogue:
    // a coach with past stints should always be able to see them.
    const hasPastStints = (root.coach?.stints || []).length > 0;
    $("#tt-over").hidden = !(over || hasPastStints);
    // A retired coach has nobody left to interview with: the job board is for fired / walked-away only.
    const retired = careerIsRetired(root.story);
    $("#tt-jobs").hidden = !over || retired;
    if (over || hasPastStints) paintEpilogue(root, report, l, { over });
    poachCard.render(root);
    retireCard.render(root);
    renderProphecyCard($("#tt-prophecy"), root.story, l);
    if (over && !retired) renderJobs(root);
    if (over) $("#tt-goal").hidden = true;
    else paintGoal(root, l);
    $("#tt-perks").hidden = over;
    if (!over) perkCard.render(root);
    $("#time-travel-finance").hidden = over;
    if (!over) financeCard.render(root);
    renderReport(root, report);
    renderShareCard(root);
    $("#btn-time-travel-continue").hidden = !!root.story.pendingDecision || over;
  }

  /** Called by the season flow between seasons: run the rollover pipeline (modes/seasonRollover.js)
   * on the saved career, persist the result, and hand the caller the facts to recap. */
  function queueNextTimeTravelEvent() {
    if (state.leagueCareer?.kind !== "timeTravel" || !state.story) return null;
    const root = state.longCareerRoot || currentRootState();
    const { root: result, ...recap } = settleSeasonRollover(root, { year: state.season?.year });
    if (result === root) return null;
    state.story = result.story;
    state.longCareerRoot = result;
    saveLongCareer();
    return recap;
  }

  /** The status line for a saved career: a waiting decision, or the notice for where the career stands (fired / left / retired...). */
  function setCareerStatus() {
    setStatus(state.story.pendingDecision
      ? { zh: "有一项决定在等你。", en: "A decision is waiting for you." }
      : { zh: careerStateNotice(state.story, "zh"), en: careerStateNotice(state.story, "en") });
  }

  function open() {
    ensureYears();
    ensureOrigins();
    wireWizard();
    if (hasCareer()) {
      setCareerStatus();
    } else {
      prologue = null;
      setStatus("");
    }
    renderScreen();
    show("timeTravel");
  }

  /** Resuming a save lands straight on a pending decision. */
  function resume() {
    prologue = null;
    ensureYears();
    ensureOrigins();
    wireWizard();
    // Same line open() writes: resuming a career that is OVER (fired / left / retired) lands here, and the player must be
    // told where it stands -- this path used to leave the status line empty.
    if (hasCareer()) setCareerStatus();
    renderScreen();
  }

  /** Language toggle: JS-rendered copy isn't touched by applyStaticLang, so repaint it ourselves. */
  function repaint() {
    if (!$("#screen-time-travel")?.classList.contains("active")) return;
    ensureOrigins();
    renderScreen();
    paintStatus();
  }

  $("#btn-time-travel-back")?.addEventListener("click", () => show("home"));
  $("#btn-time-travel-decline-contract")?.addEventListener("click", declineContract);
  poachCard.wire();
  retireCard.wire();
  financeCard.wire();
  perkCard.wire();
  $("#btn-time-travel-continue")?.addEventListener("click", () => {
    if (!state.leagueCareer?.season) return;
    state.season = state.leagueCareer.season;
    renderSeasonHub();
    show("season");
    showSeasonTab("standings");
  });
  return { open, resume, repaint, queueNextTimeTravelEvent };
}
