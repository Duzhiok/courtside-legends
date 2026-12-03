// Academy AC1 (?exp=academy): the 3D base on top of the Training Center. It is a VIEW of the real account (Wibey's js/engine/academy3d/, contract in docs/design/ACADEMY-AC1-INTEGRATION.md):
// who is training, who is done, who is free - and a tap turns into the Training Center's own action (preselect a player or a camp, claim a finished session). It settles nothing, charges
// nothing and writes nothing itself: start / claim / cancel stay the Training Center's functions, so there is one training system and one economy. No WebGL -> the host is hidden
// and the 2D page below works exactly as before.
import { academyCounts, activityLine, residentsFromAccount } from "../engine/academy3d/academyActivities.js";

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
  }

  function run(action, label) {
    const training = getTraining();
    if (action.type === "claim") { training.claim(action.sessionId); label = pick(getLang(), "已领取，结果见上方。", "Claimed - the result is at the top."); } // never leave the pre-claim "ready to claim" line standing
    else if (action.type === "schedule") { training.open({ playerId: action.playerId }); lookAt("form"); }
    else if (action.type === "camp") { training.open({ campId: action.campId }); lookAt("form"); }
    else lookAt(action.target);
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
        lang,
        onSelect: (r) => run(actionFor({ kind: "resident", resident: r }), activityLine(r, now(), lang())),
        onFacility: (area) => run(actionFor({ kind: "facility", area })),
        onDue: () => refresh(),
      });
      if (token !== opening || host.hidden) { made?.dispose?.(); return; }
      room = made;
      if (!room) { view.hidden = true; say(pick(lang(), "这台设备不支持 3D 基地视图，下面的训练中心照常使用。", "This device cannot draw the 3D base; the Training Center below works as usual.")); }
      else refresh();
    },
    tour() { room?.tour?.({}); },
    dispose() {
      opening += 1;
      room?.dispose?.();
      room = null;
      if (host) host.hidden = true;
    },
  };
}
