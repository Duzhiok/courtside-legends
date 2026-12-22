// Academy AC1 (?exp=academy): the 3D base on top of the Training Center. It is a VIEW of the real account (Wibey's js/engine/academy3d/, contract in docs/design/ACADEMY-AC1-INTEGRATION.md):
// who is training, who is done, who is free - and a tap turns into the Training Center's own action (preselect a player or a camp, claim a finished session). It settles nothing, charges
// nothing and writes nothing itself: start / claim / cancel stay the Training Center's functions, so there is one training system and one economy. No WebGL -> the host is hidden
// and the 2D page below works exactly as before.
import { ownedEquipment } from "../data/trainingEquipment.js";
import { academyCounts, activityLine, residentsFromAccount } from "../engine/academy3d/academyActivities.js";
import { areaOf } from "../engine/academy3d/academyCamera.js";
import { facilityDetail, facilityHtml, tickFacility } from "./academyFacility.js";

const pick = (lang, zh, en) => (lang === "en" ? en : zh);
const CAMP_AREAS = ["shooting", "playmaking", "defense", "inside"];

/** The header numbers, in words (real ones only: academyCounts). */
export function countsLine(counts, lang) {
  const c = counts || {};
  return pick(lang, `训练中 ${c.training || 0} · 待领取 ${c.ready || 0} · 可安排 ${c.idle || 0} · 空位 ${c.freeSlots || 0}/${c.slots || 0}`, `Training ${c.training || 0} · Ready ${c.ready || 0} · Free ${c.idle || 0} · Slots ${c.freeSlots || 0}/${c.slots || 0}`);
}

/** What a tap on a player or a facility should do, as data (the page runs it): ready -> claim, idle -> schedule, a camp -> that camp, anything else -> just look at the list. */
export function actionFor(event) {
  if (event?.kind === "resident") {
    const r = event.resident || {};
    if (r.activity === "ready" && r.pairId) return { type: "claimDrill", pairId: r.pairId }; // a finished drill is claimed as a pair
    if (r.activity === "ready" && r.sessionId) return { type: "claim", sessionId: r.sessionId };
    if (r.activity === "train" || r.activity === "drill") return { type: "look", target: "slots" };
    return { type: "schedule", playerId: r.cardId };
  }
  const area = event?.area;
  if (CAMP_AREAS.includes(area)) return { type: "camp", campId: area };
  if (area === "ready") return { type: "look", target: "slots" };
  if (area === "drill") return { type: "look", target: "drill" }; // the Training Center's own partner drill form
  if (area === "film" || area === "recovery") return { type: "look", target: "equipment" }; // the Training Center's own equipment shop
  return { type: "look", target: "form" }; // the dorm: who can be scheduled is the player list of the form
}

const CAMP_NAME = { shooting: ["投篮", "Shooting"], playmaking: ["组织", "Playmaking"], defense: ["防守", "Defense"], inside: ["内线", "Inside"] };

/**
 * One sentence about the area the camera is on, from the REAL residents (who lives, trains or waits there): what is here and what a tap does next. Pure.
 * Said when a facility is tapped and at every stop of the tour, so the picture and the words never disagree.
 */
export function areaLine(area, residents, lang) {
  const n = (residents || []).filter((r) => areaOf(r) === area).length;
  if (CAMP_NAME[area]) {
    const [zh, en] = CAMP_NAME[area];
    return n
      ? pick(lang, `${zh}训练营：${n} 人正在训练。`, `${en} camp: ${n} training now.`)
      : pick(lang, `${zh}训练营：现在没人。到下面选一名球员，再开始训练。`, `${en} camp: nobody here now. Pick a player below, then start training.`);
  }
  if (area === "dorm") {
    return n
      ? pick(lang, `宿舍：${n} 名球员在休息，点一个就能安排训练。`, `Dorm: ${n} resting. Tap one to schedule training.`)
      : pick(lang, "宿舍里没人：大家都在训练或等着领取。", "The dorm is empty: everyone is training or waiting to be claimed.");
  }
  if (area === "ready") {
    return n
      ? pick(lang, `${n} 场训练已完成，点球员领取。`, `${n} finished. Tap a player to claim.`)
      : pick(lang, "没有待领取的训练。", "Nothing to claim.");
  }
  if (area === "drill") {
    const pairs = Math.floor(n / 2);
    return pairs
      ? pick(lang, `搭档练习：${pairs} 对正在一起练，只增进关系，不加经验。`, `Partner drill: ${pairs} pair${pairs === 1 ? "" : "s"} training together. It builds the bond, not XP.`)
      : pick(lang, "搭档练习：现在没人。到下面选两名球员一起练，只增进关系。", "Partner drill: nobody now. Pick two players below to train together; it builds their bond.");
  }
  if (area === "film") return pick(lang, "录像分析室：缩短全基地所有训练营的训练时间。详情在下面。", "Film room: shortens sessions in every camp. Details below.");
  if (area === "recovery") return pick(lang, "恢复理疗室：在录像分析室的基础上再缩短训练时间。详情在下面。", "Recovery suite: shortens sessions a second time, on top of the film room. Details below.");
  return pick(lang, "全景：点设施或球员，直接操作。", "Overview: tap a facility or a player to act.");
}

const defaultMount = async (...args) => (await import("../engine/academy3d/academyScene.js")).mountAcademy3D(...args);

export function createAcademy({ root, getAccount, getLang = () => "zh", getTraining, now = () => Date.now(), mount = defaultMount }) {
  const host = root.querySelector("[data-academy]");
  const q = (s) => host?.querySelector(s);
  let room = null;
  let area = null; // the facility whose detail panel is open (null until something is tapped)
  let ticker = 0;
  let opening = 0; // a token: a slow mount that finishes after the page was left must not draw into a closed page

  const lookAt = (target) => root.querySelector({ slots: "[data-tc-slots]", equipment: "[data-tc-equip]", drill: "[data-tc-drill]" }[target] || "[data-tc-form]")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  const say = (text) => { const el = q("[data-academy-status]"); if (el) el.textContent = text; };

  function refresh() {
    const acc = getAccount();
    if (!host || host.hidden || !acc) return;
    q("[data-academy-counts]").textContent = countsLine(academyCounts(acc, now()), getLang());
    room?.update(residentsFromAccount(acc, now()));
    room?.setEquipment?.(ownedEquipment(acc));
    paintTools();
    paintDetail();
  }

  /** The facility panel: re-read from the real account every time (start / claim / buy / a session finishing all end up here through refresh()). */
  function paintDetail() {
    const panel = q("[data-academy-detail]");
    const acc = getAccount();
    if (panel && acc) panel.innerHTML = facilityHtml(facilityDetail(acc, area, { now: now(), lang: getLang() }), getLang());
  }
  const showArea = (next) => { area = next; paintDetail(); };

  const residentsNow = () => residentsFromAccount(getAccount(), now());
  /** The two tool buttons, in the current language; "back to overview" only shows once the camera has left the overview. */
  function paintTools() {
    const tools = q("[data-academy-tools]");
    if (!tools) return;
    const away = room && room.area && room.area !== "overview";
    tools.innerHTML = `<button type="button" class="btn" data-academy-tour>${pick(getLang(), "一键巡视", "Tour the base")}</button>`
      + `<button type="button" class="btn" data-academy-overview ${away ? "" : "hidden"}>${pick(getLang(), "回到全景", "Back to overview")}</button>`;
  }
  function lookCloser(area) {
    if (!room?.focus) return;
    room.focus(area);
    paintTools();
    say(areaLine(area, residentsNow(), getLang()));
  }

  /** `scroll: false` = the camera zoom is the feedback, so the page stays where it is (scrolling to the form pushed the 3D view off a phone screen). */
  function run(action, label, { scroll = true } = {}) {
    const training = getTraining();
    if (action.type === "claimDrill") { training.claimDrill(action.pairId); label = pick(getLang(), "已领取，关系见上方。", "Claimed - the bond is at the top."); }
    else if (action.type === "claim") { training.claim(action.sessionId); label = pick(getLang(), "已领取，结果见上方。", "Claimed - the result is at the top."); } // never leave the pre-claim "ready to claim" line standing
    else if (action.type === "schedule") { training.open({ playerId: action.playerId }); lookAt("form"); }
    else if (action.type === "camp") { training.open({ campId: action.campId }); if (scroll) lookAt("form"); }
    else if (scroll) lookAt(action.target);
    if (label) say(label);
  }

  return {
    refresh,
    async open() {
      if (!host) return;
      host.hidden = false;
      refresh();
      if (room) return;
      const token = ++opening;
      const view = q("[data-academy-view]");
      const lang = () => getLang();
      const made = await mount(view, {
        residents: residentsFromAccount(getAccount(), now()),
        equipment: ownedEquipment(getAccount()),
        lang,
        onSelect: (r) => { showArea(areaOf(r)); run(actionFor({ kind: "resident", resident: r }), activityLine(r, now(), lang())); },
        onFacility: (tapped) => { showArea(tapped); run(actionFor({ kind: "facility", area: tapped }), undefined, { scroll: !room?.focus }); lookCloser(tapped); },
        onDue: () => refresh(),
      });
      if (token !== opening || host.hidden) { made?.dispose?.(); return; }
      room = made;
      // Panel buttons only call the Training Center's own functions (claim / preselect): one training system, one economy.
      q("[data-academy-detail]")?.addEventListener("click", (e) => {
        const t = e.target?.closest?.("button");
        if (!t || t.disabled) return;
        if (t.dataset.facClaimDrill) { t.disabled = true; run({ type: "claimDrill", pairId: t.dataset.facClaimDrill }); }
        else if (t.dataset.facClaim) { t.disabled = true; run({ type: "claim", sessionId: t.dataset.facClaim }); }
        else if (t.dataset.facDrill) run({ type: "look", target: "drill" });
        else if (t.dataset.facCamp) run({ type: "camp", campId: t.dataset.facCamp });
        else if (t.dataset.facEquipment) run({ type: "look", target: "equipment" });
        else if (t.dataset.facSchedule) run({ type: "schedule", playerId: t.dataset.facSchedule });
      });
      clearInterval(ticker);
      ticker = setInterval(() => { const acc = getAccount(); if (acc && !host.hidden) tickFacility(q("[data-academy-detail]"), acc, { now: now(), lang: getLang() }); }, 1000);
      ticker?.unref?.(); // a display-only countdown must never keep a Node process (the tests) alive; in a browser setInterval returns a number and this is a no-op
      q("[data-academy-tools]")?.addEventListener("click", (e) => {
        if (e.target?.closest?.("[data-academy-tour]")) this.tour();
        else if (e.target?.closest?.("[data-academy-overview]")) this.overview();
      });
      if (!room) { view.hidden = true; say(pick(lang(), "这台设备不支持 3D 基地视图，下面的训练中心照常使用。", "This device cannot draw the 3D base; the Training Center below works as usual.")); }
      else refresh();
    },
    /** The tour button is also its stop: while it runs, pressing it ends it and returns to the overview. */
    tour() {
      if (!room?.tour) return;
      if (room.touring) { room.stopTour?.(); lookCloser("overview"); return; }
      room.tour({ onStep: (area) => { paintTools(); say(areaLine(area, residentsNow(), getLang())); }, onEnd: () => paintTools() });
    },
    overview() { room?.stopTour?.(); lookCloser("overview"); },
    dispose() {
      opening += 1;
      clearInterval(ticker);
      room?.dispose?.();
      room = null;
      if (host) host.hidden = true;
    },
  };
}
