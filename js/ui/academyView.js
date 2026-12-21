// Academy AC1 (?exp=academy): the 3D base on top of the Training Center. It is a VIEW of the real account (Wibey's js/engine/academy3d/, contract in docs/design/ACADEMY-AC1-INTEGRATION.md):
// who is training, who is done, who is free - and a tap turns into the Training Center's own action (preselect a player or a camp, claim a finished session). It settles nothing, charges
// nothing and writes nothing itself: start / claim / cancel stay the Training Center's functions, so there is one training system and one economy. No WebGL -> the host is hidden
// and the 2D page below works exactly as before.
import { ownedEquipment } from "../data/trainingEquipment.js";
import { academyCounts, activityLine, residentsFromAccount } from "../engine/academy3d/academyActivities.js";
import { areaOf } from "../engine/academy3d/academyCamera.js";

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
    if (r.activity === "ready" && r.sessionId) return { type: "claim", sessionId: r.sessionId };
    if (r.activity === "train") return { type: "look", target: "slots" };
    return { type: "schedule", playerId: r.cardId };
  }
  const area = event?.area;
  if (CAMP_AREAS.includes(area)) return { type: "camp", campId: area };
  if (area === "ready") return { type: "look", target: "slots" };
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
  return pick(lang, "全景：点设施或球员，直接操作。", "Overview: tap a facility or a player to act.");
}

const defaultMount = async (...args) => (await import("../engine/academy3d/academyScene.js")).mountAcademy3D(...args);

export function createAcademy({ root, getAccount, getLang = () => "zh", getTraining, now = () => Date.now(), mount = defaultMount }) {
  const host = root.querySelector("[data-academy]");
  const q = (s) => host?.querySelector(s);
  let room = null;
  let opening = 0; // a token: a slow mount that finishes after the page was left must not draw into a closed page

  const lookAt = (target) => root.querySelector(target === "slots" ? "[data-tc-slots]" : "[data-tc-form]")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  const say = (text) => { const el = q("[data-academy-status]"); if (el) el.textContent = text; };

  function refresh() {
    const acc = getAccount();
    if (!host || host.hidden || !acc) return;
    q("[data-academy-counts]").textContent = countsLine(academyCounts(acc, now()), getLang());
    room?.update(residentsFromAccount(acc, now()));
    room?.setEquipment?.(ownedEquipment(acc));
    paintTools();
  }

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
    if (action.type === "claim") { training.claim(action.sessionId); label = pick(getLang(), "已领取，结果见上方。", "Claimed - the result is at the top."); } // never leave the pre-claim "ready to claim" line standing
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
        onSelect: (r) => run(actionFor({ kind: "resident", resident: r }), activityLine(r, now(), lang())),
        onFacility: (area) => { run(actionFor({ kind: "facility", area }), undefined, { scroll: !room?.focus }); lookCloser(area); },
        onDue: () => refresh(),
      });
      if (token !== opening || host.hidden) { made?.dispose?.(); return; }
      room = made;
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
      room?.dispose?.();
      room = null;
      if (host) host.hidden = true;
    },
  };
}
