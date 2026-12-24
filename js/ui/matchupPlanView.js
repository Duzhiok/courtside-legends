/**
 * Opponent scouting + counter-plans for the season hub's next game. Pure string renderer, compact on purpose:
 * one collapsed <details>, two threat lines, four plan tabs, ONE selected plan at a time.
 */
import { tacticName, TACTICS } from "../data/coaches.js";
import { esc } from "./myTeamViewKit.js";
import { TL } from "../i18n.js";

const KIND = { interior: ["内线威胁", "Interior threat"], perimeter: ["外线威胁", "Perimeter threat"] };
const LEVEL = { extreme: ["极高", "Extreme"], high: ["高", "High"], medium: ["中", "Medium"], low: ["较低", "Low"] };
const NAME = { contain: ["限制核心", "Contain"], exhaust: ["消耗对手", "Exhaust"], spacing: ["外线拉开", "Go around"], outscore: ["主动对轰", "Outscore"] };
const FOCUS = {
  contain: ["防守：护框、控制篮板，按对手外线威胁决定协防强度。进攻：均衡，避免不必要的强攻。", "Defence: protect the rim and own the glass; help only as far as his shooters allow. Offence: balanced."],
  exhaust: ["进攻：多打挡拆、加快节奏，让他在防守端消耗体力。防守：保持常规。", "Offence: more pick-and-roll and pace to make him work on defence. Defence: normal."],
  spacing: ["进攻：拉开空间、增加外线出手，不正面挑战禁区。防守：保持常规。", "Offence: stretch the floor, shoot more from outside, stay out of his paint. Defence: normal."],
  outscore: ["进攻：把资源集中在我们最好的创造者和射手身上。防守：接受他得分，不为此牺牲进攻火力。", "Offence: put the resources into our best creators and shooters. Defence: accept his points; don't pay for them with offence."],
};
const SACRIFICE = {
  contain: ["协防过多会放空外线投手，内线球员也可能陷入犯规麻烦。", "Heavy help can leave shooters open and put bigs in foul trouble."],
  exhaust: ["效果取决于体能和节奏；他不一定会被拖垮。", "Depends on stamina and pace; he may not wear down."],
  spacing: ["禁区防守和篮板会变薄。", "Interior defence and rebounding get thinner."],
  outscore: ["我们很可能挡不住他：这是用进攻换比分差的赌注。", "We probably can't stop him: a bet that our offence outruns his."],
};
const METRIC = [["counterEffect", "克制效果", "Counter effect"], ["execution", "我方执行", "Our execution"], ["proficiency", "教练熟练度", "Coach comfort"]];
const STRENGTH = { interiorDefense: ["内线防守", "Interior D"], perimeterDefense: ["外线防守", "Perimeter D"], rebounding: ["篮板", "Rebounding"], shooting: ["外线投射", "Shooting"], creation: ["持球创造", "Creation"], athleticism: ["运动能力", "Athleticism"], benchDepth: ["替补深度", "Bench"] };

const CHANNEL = {
  perimeter: ["外线单打", "perimeter creation"], interior: ["内线进攻", "interior scoring"], speed: ["速度差", "speed edge"],
  height: ["身高差", "height edge"], strength: ["力量差", "strength edge"], spacing: ["投射空间", "shooting space"],
  rim: ["冲击篮筐", "rim pressure"], defenderQuality: ["对方防守弱点", "weak defender"], fatigue: ["体能差", "fatigue edge"],
  foulRisk: ["犯规风险", "foul risk"],
};

const STYLE = {
  speed: { fast: ["调整快", "adjusts fast"], patient: ["调整耐心", "adjusts patiently"], measured: ["调整节奏适中", "adjusts at a measured pace"] },
  magnitude: { big: ["球权偏移大", "big usage shifts"], small: ["球权偏移小", "small usage shifts"], standard: ["球权偏移适中", "standard usage shifts"] },
  cross: { eager: ["乐于错位主防", "eager to cross-match"], reluctant: ["不轻易错位主防", "reluctant to cross-match"], selective: ["选择性错位主防", "selective cross-matching"] },
  stickiness: { sticky: ["体系黏性强", "sticks with his system"], restless: ["体系换得勤", "restless with systems"], balanced: ["体系黏性适中", "balanced system stickiness"] },
};

const COVERAGE = {
  switch: ["换防", "switch"], drop: ["沉退护框", "drop"], hedge: ["上抢延误", "hedge"],
  blitz: ["夹击持球人", "blitz"], none: ["常规盯防（不设专门覆盖）", "regular man defence (no set coverage)"],
};

export function matchupPlanHtml({ scout, strategy, cards, selected, lang = "zh", applied = false, series = null, adaptive = [], crossMatch = [], oppOpening = null, oppStyle = null, oppCoverage = null, oppRotation = null }) {
  const pick = (pair) => (lang === "en" ? pair[1] : pair[0]);
  // Punctuation is language data too: a hard-coded "：" "。" "、" prints as Chinese punctuation in the English panel.
  const COLON = TL(lang, "：", ": ");
  const STOP = TL(lang, "。", ".");
  const LIST = TL(lang, "、", ", ");
  if (!scout || !strategy) return "";
  const nm = (id) => esc(cards.find((c) => c.id === id)?.name || id);
  const plan = strategy.plans.find((p) => p.id === (selected || strategy.recommended)) || strategy.plans[0];
  const seriesLine = series ? `<p class="msc-series">${series.conf === "finals" ? TL(lang, "总决赛", "Finals") : series.conf === "east" ? TL(lang, `东部 · R${series.round}`, `East · R${series.round}`) : series.conf === "west" ? TL(lang, `西部 · R${series.round}`, `West · R${series.round}`) : TL(lang, "季后赛", "Playoffs")} · ${TL(lang, `第 ${series.gameNumber} 场`, `Game ${series.gameNumber}`)} · ${series.myWins}-${series.theirWins} · ${series.atHome ? TL(lang, "主场", "Home") : TL(lang, "客场", "Away")}</p>` : "";
  const threats = scout.threats.map((t) => `<li><b>${esc(t.name)}</b> <small>${esc(t.pos)} · OVR ${t.ovr}</small> <span class="msc-pill">${pick(KIND[t.kind])} · ${pick(LEVEL[t.level])}</span><small class="msc-from">${TL(lang, "来源", "from")}: ${esc(t.from)}</small></li>`).join("");
  const tabs = strategy.plans.map((p) => `<button class="mti-sys${p.id === plan.id ? " on" : ""}" data-act="scout-plan" data-plan="${p.id}">${pick(NAME[p.id])}${p.id === strategy.recommended ? ` <small>★ ${TL(lang, "推荐", "pick")}</small>` : ""}</button>`).join("");
  const star = scout.threats[0];
  const cant = plan.id === "outscore" && !strategy.containViable && star
    ? `<p class="msc-warn">${TL(lang, `我们可能无法有效限制 ${esc(star.name)}。减少为他投入的防守资源，保留创造和得分，更高效地进攻是合理的选择。`, `We probably can't contain ${esc(star.name)}. Spending less on stopping him and more on efficient offence is a reasonable call.`)}</p>`
    : (!plan.viable ? `<p class="msc-warn">${TL(lang, "这个方案对这个对手很可能行不通：我方相关属性不足以抵消他的优势。", "This plan is unlikely to work against this opponent: our relevant attributes don't offset his edge.")}</p>` : "");
  const chips = METRIC.map(([k, zh, en]) => `<span class="msc-chip"><small>${TL(lang, zh, en)}</small><b>${plan[k]}</b></span>`).join("");
  const t = plan.tradeoffs;
  const gain = t?.gains?.length ? `<p class="mti-gain">＋ ${t.gains.map((g) => `${pick(STRENGTH[g.key])} ${g.from}→${g.to}`).join(LIST)}</p>` : "";
  const loss = t?.losses?.length ? `<p class="mti-loss">－ ${t.losses.map((g) => `${pick(STRENGTH[g.key])} ${g.from}→${g.to}`).join(LIST)}</p>` : "";
  const stars = t?.benchedStars?.length ? `<p class="mti-loss">${t.benchedStars.map((s) => TL(lang, `${esc(s.name)}（OVR ${s.ovr}）将离开首发。`, `${esc(s.name)} (OVR ${s.ovr}) leaves the five.`)).join(" ")}</p>` : "";
  const rot = plan.rotation;
  const defs = rot.defenders.filter((d) => d.defenderId).map((d) => TL(lang, `${esc(d.defenderName)} 盯防 ${esc(d.threatName)}`, `${esc(d.defenderName)} guards ${esc(d.threatName)}`)).join(TL(lang, "；", "; "));
  const sys = TACTICS[plan.tacticId] ? tacticName(TACTICS[plan.tacticId], lang) : plan.tacticId;
  // AC1/AC2: only real computed shifts, only when they are big enough to notice.
  // Wording states the control boundary: this runs when the coach controls offence.
  const shifted = [...(adaptive || [])].filter((r) => Math.abs(r.usageMultiplier - 1) >= 0.03)
    .sort((a, b) => Math.abs(b.usageMultiplier - 1) - Math.abs(a.usageMultiplier - 1)).slice(0, 3);
  const adaptiveHtml = shifted.length ? `<p><b>${TL(lang, "自适应球权", "Adaptive usage")}</b>${COLON}${shifted.map((r) => {
    const pct = Math.round((r.usageMultiplier - 1) * 100);
    const channel = pick(CHANNEL[r.bestChannel] || CHANNEL.perimeter);
    return TL(lang,
      `${esc(r.attackerName)} 对 ${esc(r.defenderName)}（${channel}）球权权重 ${pct > 0 ? "+" : ""}${pct}%`,
      `${esc(r.attackerName)} vs ${esc(r.defenderName)} (${channel}) usage weight ${pct > 0 ? "+" : ""}${pct}%`);
  }).join(TL(lang, "；", "; "))}${STOP}</p>
      <p class="mti-note">${TL(lang, "进攻交给教练托管（或快速模拟）时按对位在现有球权权重内重新分配；手动进攻不改，命中率不直接加成。", "When the coach runs the offence (or in fast sims), touches are redistributed inside the existing usage weights; manual offence is untouched and make probability gets no direct bonus.")}</p>` : "";
  // AC3: the planned cross-match from the saved five vs their starters, with
  // the channel that justifies it and who the displaced man falls to. Real
  // computed values only; no causal win claim.
  const crossHtml = (crossMatch || []).length ? `<p><b>${TL(lang, "错位主防", "Cross-match")}</b>${COLON}${crossMatch.map((c) => {
    const channel = pick(CHANNEL[c.channel] || CHANNEL.perimeter);
    return TL(lang,
      `${esc(c.defenderName)} 主防 ${esc(c.attackerName)}（${channel}，原对位 ${esc(c.nominalDefenderName)} 改防 ${esc(c.displacedAttackerName)}）`,
      `${esc(c.defenderName)} takes ${esc(c.attackerName)} (${channel}; ${esc(c.nominalDefenderName)} shifts to ${esc(c.displacedAttackerName)})`);
  }).join(TL(lang, "；", "; "))}${STOP}</p>
      <p class="mti-note">${TL(lang, "按首发赛前计算；防守交给教练托管（或快速模拟）时比赛中随阵容与体能重算，手动防守与你指定的对位不改。", "Computed pregame from the starters; when the coach runs the defence (or in fast sims) it is recomputed in-game from the floor and fatigue, and manual defence plus your named matchups are never rewritten.")}</p>` : "";
  // AC4: their coach's opening system against our saved five, computed the
  // same way the engine picks it at the first dead ball. He re-plans at
  // breaks and when the score demands it; your own system is never touched.
  const openingHtml = oppOpening?.tacticId ? `<p><b>${TL(lang, "对方开场体系", "Their opening system")}</b>${COLON}${esc(TACTICS[oppOpening.tacticId] ? tacticName(TACTICS[oppOpening.tacticId], lang) : oppOpening.tacticId)}${oppOpening.tacticId !== oppOpening.signatureId ? TL(lang, `（针对我们的首发，从招牌「${esc(TACTICS[oppOpening.signatureId] ? tacticName(TACTICS[oppOpening.signatureId], lang) : oppOpening.signatureId)}」调整）`, ` (adjusted from his signature "${esc(TACTICS[oppOpening.signatureId] ? tacticName(TACTICS[oppOpening.signatureId], lang) : oppOpening.signatureId)}" for our starters)`) : ""}${STOP}</p>
      <p class="mti-note">${TL(lang, "对方教练会按我们的阵容与比分在节间/暂停调整体系；你手动指挥的体系不被改写。", "Their coach re-plans his system against our lineup and the score at breaks and timeouts; a system you call yourself is never rewritten.")}</p>` : "";
  // AC5: adaptation discipline, stated once when any adaptive section shows.
  // The pregame plan stands; in-game changes wait for evidence, respect a
  // cooldown, and move in bounded steps — no possession-to-possession thrash.
  // AC6: their coach's adaptive style, from the same preference axes the
  // engine reads. Personality scales inside the existing bounds; it never
  // rewrites a manual side and gives no direct make-probability bonus.
  const styleHtml = oppStyle ? `<p><b>${TL(lang, "对方教练适应风格", "Their coach's adaptive style")}</b>${COLON}${[
    pick(STYLE.speed[oppStyle.speed] || STYLE.speed.measured),
    pick(STYLE.magnitude[oppStyle.magnitude] || STYLE.magnitude.standard),
    pick(STYLE.cross[oppStyle.cross] || STYLE.cross.selective),
    pick(STYLE.stickiness[oppStyle.stickiness] || STYLE.stickiness.balanced),
  ].join(LIST)}${STOP}</p>
      <p class="mti-note">${TL(lang, "个性只在既有上限内缩放调整的速度与幅度；手动指挥的一方不被改写，命中率不直接加成。", "Personality only scales how fast and how far he adjusts, inside the existing caps; a manually coached side is never rewritten and make probability gets no direct bonus.")}</p>` : "";
  // AC7: their coach's chosen PnR coverage against our saved five, with the
  // threat it answers and the control boundary. No causal win claim.
  const coverageHtml = oppCoverage ? `<p><b>${TL(lang, "对方挡拆覆盖", "Their pick-and-roll coverage")}</b>${COLON}${pick(COVERAGE[oppCoverage.coverage] || COVERAGE.none)}${oppCoverage.handlerName && oppCoverage.screenerName ? TL(lang, `（针对 ${esc(oppCoverage.handlerName)} 与 ${esc(oppCoverage.screenerName)} 的挡拆）`, ` (against the ${esc(oppCoverage.handlerName)} / ${esc(oppCoverage.screenerName)} pick-and-roll)`) : ""}${STOP}</p>
      <p class="mti-note">${TL(lang, "按首发赛前计算；对方教练比赛中随阵容、体能与产出调整覆盖（有冷却，不会每回合翻），夹击按包夹的同一代价计（放空其他射手）。你手动指挥的防守、体系与对位不被改写。", "Computed pregame from the starters; their coach adjusts coverage in-game with the floor, fatigue and production (paced by a cooldown, never flipping possession to possession), and a blitz pays the same price as a double-team (the other shooters are left). A defence, system or matchup you call yourself is never rewritten.")}</p>` : "";
  // AC8: their coach's targeted substitution against our saved five, with
  // the need it answers and the control boundary. No causal win claim.
  const rotationHtml = oppRotation ? `<p><b>${TL(lang, "对方定向换人", "Their targeted rotation")}</b>${COLON}${oppRotation.kind === "shooting"
    ? TL(lang, `若我们沉退护框，${esc(oppRotation.inName)} 可能上场拉开空间，换下 ${esc(oppRotation.outName)}`, `if we drop to the rim, ${esc(oppRotation.inName)} may check in for spacing, replacing ${esc(oppRotation.outName)}`)
    : TL(lang, `${esc(oppRotation.inName)} 可能上场对位 ${esc(oppRotation.threatName || "")}（${pick(CHANNEL[oppRotation.channel] || CHANNEL.perimeter)}），换下 ${esc(oppRotation.outName)}`, `${esc(oppRotation.inName)} may check in to guard ${esc(oppRotation.threatName || "our threat")} (${pick(CHANNEL[oppRotation.channel] || CHANNEL.perimeter)}), replacing ${esc(oppRotation.outName)}`)}${STOP}</p>
      <p class="mti-note">${TL(lang, "按首发与替补赛前计算；比赛中对方教练等比赛样本（对方产出/比分）后才换、两次之间有冷却、每场至多 3 次，疲劳/犯规/分钟轮换照旧。你手动指挥的轮换不被改写。", "Computed pregame from the starters and bench; in-game their coach waits for evidence (production, score), a cooldown separates swaps, at most 3 a game, and fatigue/foul/minute rotation runs as before. A rotation you call yourself is never rewritten.")}</p>` : "";
  const disciplineHtml = (adaptiveHtml || crossHtml || openingHtml)
    ? `<p class="mti-note">${TL(lang, "局内调整有纪律：赛前计划先站住，调整要等比赛样本（回合/比分/对方产出），两次调整之间有冷却，球权偏移逐步到位，不会每回合来回翻。", "In-game adjustments are paced: the pregame plan stands first, changes wait for in-game evidence (possessions, score, opponent production), a cooldown separates successive changes, and usage shifts ramp in gradually instead of flipping possession to possession.")}</p>`
    : "";
  return `<details class="msc"><summary>${TL(lang, "对手球探 · 比赛方案", "Opponent scouting · game plans")} <small>${esc(scout.name)}</small></summary>
    ${seriesLine}
    <ul class="msc-threats">${threats}</ul>
    <p class="mti-note">${TL(lang, "依据球员卡属性，不是今晚的真实轮换。", "Read from card attributes, not tonight's real rotation.")}</p>
    <div class="mti-systems" role="tablist">${tabs}</div>
    <div class="msc-plan">
      <p><b>${TL(lang, "首发", "Starters")}</b>${COLON}${plan.ids.map(nm).join(LIST)} ${plan.changesFive ? "" : `<small>(${TL(lang, "与当前相同", "same as now")})</small>`}</p>
      <p><b>${TL(lang, "体系", "System")}</b>${COLON}${esc(sys)}${plan.native ? "" : ` <small>(${TL(lang, "非教练专长", "not the coach's specialty")})</small>`}</p>
      <p>${pick(FOCUS[plan.id])}</p>
      ${adaptiveHtml}
      ${crossHtml}
      ${openingHtml}
      ${coverageHtml}
      ${rotationHtml}
      ${styleHtml}
      ${disciplineHtml}
      <div class="msc-chips">${chips}</div>
      ${cant}${gain}${loss}${stars}
      <p class="mti-note">${TL(lang, "代价", "Price")}${COLON}${pick(SACRIFICE[plan.id])}</p>
      <p>${defs ? `${TL(lang, "职责安排", "Assignments")}${COLON}${defs}${STOP}` : ""}${rot.secondUnitLeaderId ? TL(lang, `二阵容由 ${nm(rot.secondUnitLeaderId)} 带队。`, ` ${nm(rot.secondUnitLeaderId)} leads the second unit.`) : ""}</p>
      <p class="mti-note">${TL(lang, "应用方案只会设置首发与体系，并只在「亲自指挥」的比赛中生效；比赛中教练托管的轮换会按对位做有界定向换人，手动轮换不被改写。", "Applying sets starters and system, used in games you coach yourself; in-game, a coach-managed rotation may spend bounded matchup-targeted substitutions, and a manual rotation is never rewritten.")}</p>
      <div class="msc-actions"><button class="btn primary" data-act="scout-apply">${TL(lang, "应用此方案", "Apply plan")}</button><button class="btn" data-act="scout-keep">${TL(lang, "保持现状", "Keep current")}</button></div>
      ${applied ? `<p class="mti-note">${TL(lang, "已应用。", "Applied.")}</p>` : ""}
    </div></details>`;
}
