// The pick-and-roll roles panel of the tactics board (tactics-pnr-roles-design.md §3). Pure view model: no DOM, no storage, no dice.
//
// A choice the coach has not made is shown as the recommendation (`recommended`) and is NOT written to the plan: it plays the engine's own
// automatic behaviour, which is where the recommendation comes from. A choice he has made is `changed`.
// No option is flagged as a risk: with every handler really on the pick and roll, slip and ghost measure within noise of "roll" (design doc section 8),
// so the hints say only what the engine does.
import { PNR_AFTER, PNR_FINISH, cleanPnrPlan, recommendPnrPlan, recommendedOffBall } from "../../engine/pnrPlan.js";
import { normalizePos } from "../../data/positions.js";
import { ovr } from "../../myteam/playerRoleFit.js";
import { pnrIsActive } from "./tacticalDraft.js";

const pick = (lang, zh, en) => (lang === "en" ? en : zh);
const posOf = (p) => normalizePos(p?.playPos || p?.pos);
const shortName = (p) => {
  const parts = String(p.name || "").trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(" ") : parts[0];
};

const AFTER = {
  roll: { zh: "下顺", en: "Roll", hintZh: "掩护后切向篮下，持球人按他的终结能力（禁区、速度、力量）找他；终结差的人拿到的球更少。", hintEn: "Rolls to the rim; the handler looks for him in proportion to how well he finishes (rim, speed, strength). A poor finisher gets fewer balls." },
  pop: { zh: "外拆", en: "Pop", hintZh: "掩护后拉到外线接球投篮：出手从篮下移向中远距离，球按他的投射能力找他。不会投的人弹出去也拿不到球。", hintEn: "Pops out for the jumper: his shots move from the rim to mid-range and three, and the ball finds him in proportion to his shooting. A man who cannot shoot gets nothing for stepping out." },
  slip: { zh: "假掩护", en: "Slip", hintZh: "掩护没做完就切走：没有掩护带来的传球加成，持球人少一部分中距离出手；他接球时更空，球找他的次数看速度和球商。", hintEn: "Leaves before the screen: no screen pass bonus and the handler loses part of his mid-range look; he catches the ball more open, and how often it finds him depends on his speed and feel." },
  ghost: { zh: "幽灵跑位", en: "Ghost", hintZh: "根本不设掩护：挡拆的加成全部没有，只剩他的投射威胁。他会投时，球队按突破分球的方式拉开空间，但测量里这个选择平均仍每场少约 0.7 分，只有个别顶级投手搭档时接近持平；对换防的球队代价最小。", hintEn: "No screen at all: every pick-and-roll bonus is gone and only his shooting threat is left. If he can shoot, the team spaces the floor like a drive-and-kick, but measured it still costs about 0.7 points a game on average, close to even only beside a few elite shooters; it costs least against a switching defence" },
};
const FINISH = {
  mid: { zh: "中投", en: "Pull-up", hintZh: "持球人拉起投中距离。", hintEn: "The handler pulls up for the mid-range shot." },
  drive: { zh: "突破", en: "Drive", hintZh: "持球人突破上篮。", hintEn: "The handler attacks the rim." },
  fake_kick: { zh: "假突真传", en: "Fake & kick", hintZh: "先做突破假动作再分球：更常把球分给队友，不会被推荐。", hintEn: "Fakes the drive, then kicks out: passes more often; never recommended." },
};
const OFF_BALL = { spot: { zh: "定点", en: "Spot up" }, cut: { zh: "空切", en: "Cut" } };

const option = (table, id, lang, { eff, rec, explicit }) => ({
  id, label: pick(lang, table[id].zh, table[id].en), hint: pick(lang, table[id].hintZh, table[id].hintEn),
  selected: id === eff, recommended: id === rec, changed: id === explicit,
});

/** null unless the ball handler's play is the pick and roll (the roles do nothing for any other play). */
export function buildPnrBoardModel({ team, draft, starters, lang = "zh" }) {
  if (!pnrIsActive(draft, team)) return null;
  const handler = (team.players || []).find((p) => p.id === draft.ballHandlerId);
  const men = starters.filter((p) => p.id !== handler.id);
  const rec = recommendPnrPlan(starters, handler);
  const ex = cleanPnrPlan(draft.pnr) || { screenerId: null, afterScreen: null, offBall: {}, finish: null };
  const screenerId = men.some((p) => p.id === ex.screenerId) ? ex.screenerId : rec.screenerId;
  const afterScreen = ex.afterScreen || rec.afterScreen;
  const chip = (p) => ({ id: p.id, name: p.name, short: shortName(p), pos: posOf(p), ovr: ovr(p) });
  // A ghosting screener is just another man off the ball, so he gets an off-ball choice too.
  const offMen = men.filter((p) => p.id !== screenerId || afterScreen === "ghost");
  return {
    handlerName: handler.name,
    screener: men.map((p) => ({ ...chip(p), selected: p.id === screenerId, recommended: p.id === rec.screenerId, changed: p.id === ex.screenerId })),
    afterScreen: PNR_AFTER.map((id) => option(AFTER, id, lang, { eff: afterScreen, rec: rec.afterScreen, explicit: ex.afterScreen })),
    offBall: offMen.map((p) => {
      const recommended = rec.offBall[p.id] || recommendedOffBall(p);
      const value = ex.offBall[p.id] || recommended;
      return { ...chip(p), changed: !!ex.offBall[p.id], choices: Object.keys(OFF_BALL).map((id) => ({ id, label: pick(lang, OFF_BALL[id].zh, OFF_BALL[id].en), selected: id === value, recommended: id === recommended })) };
    }),
    finish: PNR_FINISH.map((id) => option(FINISH, id, lang, { eff: ex.finish || rec.finish, rec: rec.finish, explicit: ex.finish })),
    anyChanged: !!draft.pnr,
  };
}
