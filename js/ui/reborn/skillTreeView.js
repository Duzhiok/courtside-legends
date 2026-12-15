/**
 * Skill tree + Build on the Reborn career screen (S3): the branch view, node states (locked / available / owned),
 * cost, unlock button, and the Build label for the identity card. Rules live in js/reborn/skillTree.js; this file
 * is HTML + one click helper in the same shape as loadoutView / fragmentsView.
 *
 * The panel only renders behind `?exp=skilltree` (the view decides that); with the experiment off the default
 * career screen is bit-for-bit what it was.
 */
import { esc } from "../../core/html.js";
import { SKILL_PACKS, retentionGatesFor } from "../../data/skills.js";
import { skillNameL } from "../../i18n.js";
import { BRANCHES, BRANCH_ORDER, SKILL_TREE, TIER_COST } from "../../data/skillTree.js";
import { ACCESS, PERMANENT_ACCESS, canUnlock, deriveBuild, gateMet, nodeCost, prepare, prepareBlocker, skillAccess, unlock } from "../../reborn/skillTree.js";
import { paidOf } from "../../reborn/skillPrep.js";
import { fragmentLedger } from "../../reborn/fragments.js";
import { masterySourceOf, skillStage } from "../../reborn/skillStage.js";
import { sourceLabel, stageText } from "./skillStageView.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const TIER = { 1: ["一阶", "Tier 1"], 2: ["二阶", "Tier 2"], 3: ["三阶", "Tier 3"] };
const INTERFACE = {
  active: ["主动使用", "Active use"],
  organize: ["组织", "Organize"],
  defense: ["防守", "Defense"],
  rebound: ["篮板", "Rebound"],
};
const ATTR = {
  paint: ["禁区", "paint"], mid: ["中投", "mid-range"], three: ["三分", "three"], pass: ["传球", "passing"],
  strength: ["力量", "strength"], steal: ["抢断", "steals"], block: ["盖帽", "blocks"], defense: ["防守", "defense"],
  rebound: ["篮板", "rebounding"], handle: ["控球", "ball handling"], offDribble: ["持球投篮", "off-dribble shooting"],
};
const attrName = (a, lang) => (ATTR[a] ? L(ATTR[a][0], ATTR[a][1], lang) : a);
const skillName = (id, lang) => skillNameL(SKILL_PACKS[id]?.name || id, lang === "en" ? "en" : "zh");

const RETAIN_ATTR = {
  age: ["年龄", "Age"], height: ["身高", "Height"], speed: ["速度", "Speed"], stamina: ["体能", "Stamina"],
  block: ["盖帽", "Block"], strength: ["力量", "Strength"], athleticism: ["运动能力", "Athleticism"],
};
const retainGateText = (g, lang) => `${L(RETAIN_ATTR[g.key]?.[0] || g.key, RETAIN_ATTR[g.key]?.[1] || g.key, lang)} ${g.have} / ${g.max ? "≤" : ""}${g.need}`;

/** The body / age the skill needs to be kept, with the player's current value against each ("留住：年龄 22 / ≤35，速度 80 / 68，运动能力 78 / 60") — shown before any fragment goes in (B200 second slice). "" when the skill has no retention requirement. */
function retentionLabel(card, skillId, lang) {
  const gates = retentionGatesFor(card, skillId);
  if (!gates.length) return "";
  return `${L("留住：", "Keep: ", lang)}${gates.map((g) => retainGateText(g, lang)).join(lang === "en" ? ", " : "，")}`;
}

/**
 * Where this node stands for THIS hero (B204 Task 3, `skillAccess`): the one line the player needs before he spends anything. Only the states that change
 * what he should do get one: within reach later (prepare), out of reach (do not spend), ruled out by his body, or a chain that cannot be walked.
 * The numbers are not repeated here: the "Keep:" line and the gate already carry them.
 */
function accessLine(access, lang) {
  if (!access) return "";
  if (access.via) return L(`前置「${skillName(access.via, lang)}」对你不可达，这条路走不通`, `${skillName(access.via, lang)}, which this needs, is out of your reach: this road is closed`, lang);
  if (access.state === ACCESS.FUTURE) return L("未来可达：现在还差一些，但你的成长够得着，可以先投入碎片预研习", "Within reach later: not yet, but your growth gets you there, so you can prepare with fragments", lang);
  if (access.state === ACCESS.POTENTIAL) return L("潜力不足：以你的成长上限和剩余年份，达不到这个要求，不能投入碎片", "Out of reach: with your ceilings and the years left you will not get there, so no fragments can go in", lang);
  if (access.state === ACCESS.BODY) {
    const why = access.reasons.filter((r) => r.key === "age" || r.key === "height").map((r) => retainGateText(r, lang)).join(L("，", ", ", lang));
    return `${L("身体条件不适合", "Your body rules it out", lang)}${why ? `${L("：", ": ", lang)}${why}` : ""}`;
  }
  if (access.state === ACCESS.EXCLUSIVE) return L("人物专属技能", "A character-exclusive skill", lang);
  return "";
}

/** What the gate asks, in the player's language: "三分 42 / 45" (or the best of handle / off-dribble for the stepback). */
function gateLabel(node, card, lang) {
  return (node.gate || []).map((check) => {
    if (check.any) {
      const best = Math.max(...check.any.map((a) => Number(card?.[a]) || 0));
      return `${check.any.map((a) => attrName(a, lang)).join(lang === "en" ? " or " : "或")} ${best} / ${check.min}`;
    }
    return `${attrName(check.attr, lang)} ${Number(card?.[check.attr]) || 0} / ${check.min}`;
  }).join(lang === "en" ? ", " : "，");
}

/** Why a node can't be unlocked now, in the player's language (null when it can). */
function blockerLabel(reborn, card, node, lang) {
  const blocker = canUnlock(reborn, card, node.id);
  if (!blocker) return null;
  if (blocker === "owned") return L("已拥有", "Owned", lang);
  if (blocker === "prerequisite") return L(`先解锁${skillName(node.requires, lang)}`, `Unlock ${skillName(node.requires, lang)} first`, lang);
  if (blocker === "gate") return L(`需要${gateLabel(node, card, lang)}`, `Needs ${gateLabel(node, card, lang)}`, lang);
  if (blocker === "short") return L(`需要 ${TIER_COST[node.tier]} 个碎片`, `Needs ${TIER_COST[node.tier]} fragments`, lang);
  if (blocker === "slots-full") return L("技能槽已满（7 个），先等技能随年龄退役", "Skill slots are full (7); wait for a skill to age out", lang);
  if (blocker === "retain") {
    const unmet = retentionGatesFor(card, node.id).filter((g) => !g.met);
    if (unmet.length) return L(`留不住：${unmet.map((g) => retainGateText(g, lang)).join("，")}`, `Can't keep it: ${unmet.map((g) => retainGateText(g, lang)).join(", ")}`, lang);
    return L("这个年纪 / 身体条件留不住这个动作", "Can't keep this move at your age and athleticism", lang);
  }
  if (blocker === "no-interface") return L("三阶接口还没实装，暂不开放", "Tier-3 interface not live yet", lang);
  return blocker;
}

/** The Build label for the identity card: "" until the first tree node is owned (a label must be earned, not assumed). */
export function buildLabelHtml({ reborn, card, lang = "zh" } = {}) {
  const build = deriveBuild(reborn, card);
  if (!build) return "";
  return `<p data-testid="build-label">${L("打法", "Build", lang)}：${esc(lang === "en" ? build.en : build.zh)}</p>`;
}

/** The tree: six branches, chains in tier order, every node with its state, cost and gate. */
export function skillTreeHtml({ reborn, card, lang = "zh" } = {}) {
  const balance = fragmentLedger(reborn).balance;
  const build = deriveBuild(reborn, card);
  const byBranch = {};
  for (const node of SKILL_TREE) (byBranch[node.branch] = byBranch[node.branch] || []).push(node);
  const sections = BRANCH_ORDER.map((branch) => {
    const nodes = byBranch[branch] || [];
    const owned = nodes.filter((n) => canUnlock(reborn, card, n.id) === "owned").length;
    const available = nodes.some((n) => canUnlock(reborn, card, n.id) === null);
    const rows = nodes.map((node) => {
      const blocker = canUnlock(reborn, card, node.id);
      const state = blocker === "owned" ? "owned" : blocker === null ? "available" : "locked";
      const reason = blockerLabel(reborn, card, node, lang);
      const access = state === "owned" ? null : skillAccess(reborn, card, node.id);
      const accessText = state === "available" ? "" : accessLine(access, lang);
      // a node he can never hold must not also be told "unlock X first": the access line above already says why, and that advice is moot
      const permanent = !!access && PERMANENT_ACCESS.has(access.state);
      const gate = gateMet(card, node) ? "" : ` · ${L("能力未达标", "ability gate unmet", lang)}`;
      const iface = node.tier === 3 ? ` · ${L("接口：", "Interface: ", lang)}${L(INTERFACE[node.interface]?.[0] || node.interface, INTERFACE[node.interface]?.[1] || node.interface, lang)}` : "";
      // B185 skill preparation: what is already put in counts toward the price, and a skill whose gate is not met yet can still be prepared.
      const paid = paidOf(reborn, node.id);
      const left = nodeCost(node, "tree", paid);
      const price = left > 0 ? L(`−${left} 碎片`, `−${left} fragments`, lang) : L("已研习完成", "fully prepared", lang);
      const button = state === "owned"
        ? `<span>${L("已拥有", "Owned", lang)}</span> <small data-testid="skill-source">${L("来源：", "Source: ", lang)}${esc(sourceLabel(masterySourceOf(reborn, node.id), lang))}</small>`
        : `<button type="button" class="btn small" data-unlock-tree="${esc(node.id)}" ${state === "available" ? "" : "disabled"} title="${esc(reason || "")}">${L(`解锁（${price}）`, `Unlock (${price})`, lang)}</button>`;
      const prepBlock = state === "owned" ? "x" : prepareBlocker(reborn, card, node.id);
      // Its own line under the skill: the progress never breaks across lines, the button sits beside it, and when it is all paid the REAL blocker is named (the rating, the
      // prerequisite, the body - not always the rating).
      const stage = skillStage(reborn, card, node.id);
      const stageLine = stageText(stage, lang);
      // B200 second slice: the body / age the skill needs to be kept, on the row before any fragment goes in —
      // owned nodes need none (bought skills are never pruned), every other node shows it.
      const retain = state === "owned" ? "" : retentionLabel(card, node.id, lang);
      const prepBody = state === "owned" || (prepBlock && !paid) || (state === "available" && !paid)
        ? ""
        : (stageLine ? `<small data-testid="skill-stage" data-stage="${stage.stage}">${esc(stageLine)}</small> ` : "")
          + `<span data-testid="skill-prep" data-paid="${paid}" data-cost="${TIER_COST[node.tier]}">${L(`研习 ${paid} / ${TIER_COST[node.tier]}`, `Prep ${paid} / ${TIER_COST[node.tier]}`, lang)}</span>`
          + (prepBlock === null && state !== "available" ? `<button type="button" class="btn small" data-prep-tree="${esc(node.id)}">${L("投入 1 碎片", "Invest 1 fragment", lang)}</button>` : "")
          + (prepBlock === "full" && state !== "available" ? `<small>${L("研习已完成，还差：", "Fully prepared. Still missing: ", lang)}${esc(reason || "")}</small>` : "");
      const prep = prepBody ? `<div class="skill-prep-row">${prepBody}</div>` : "";
      return `<li data-skill="${esc(node.id)}" data-state="${state}" data-access="${access ? access.state : ACCESS.OWNED}" data-tier="${node.tier}"><strong>${esc(skillName(node.id, lang))}</strong> `
        + `<small>${L(TIER[node.tier][0], TIER[node.tier][1], lang)}${node.requires ? ` · ${L("前置", "Needs", lang)} ${esc(skillName(node.requires, lang))}` : ""} · ${esc(gateLabel(node, card, lang))}${gate}${iface}</small> `
        // its own line too (B215 item 3): inline after the gate text, the "Keep:" numbers squeezed
        // against the gate on mobile and wrapped mid-phrase
        + `${retain ? `<div class="skill-reason"><small data-testid="skill-retention">${esc(retain)}</small></div>` : ""}`
        // its own line (the row's existing skill-reason shape): inline it ran into the "Keep:" numbers and pushed the unlock button into the sentence
        + `${accessText ? `<div class="skill-reason"><small data-testid="skill-access" data-access="${access.state}">${esc(accessText)}</small></div>` : ""}`
        + `${button}${prep}${state === "locked" && reason && prepBlock !== "full" && !permanent ? `<div class="skill-reason"><small>${esc(reason)}</small></div>` : ""}</li>`;
    }).join("");
    const [branchZh, branchEn] = [BRANCHES[branch].zh, BRANCHES[branch].en];
    return `<details data-branch="${branch}" data-testid="skill-tree-branch"${available || build?.branch === branch ? " open" : ""}><summary>${L(branchZh, branchEn, lang)} · ${owned}/${nodes.length}</summary><ul>${rows}</ul></details>`;
  }).join("");
  return `<section class="reborn-skill-tree" data-testid="skill-tree"><h3>${L("技能树", "Skill tree", lang)}${build ? ` · ${esc(lang === "en" ? build.en : build.zh)}` : ""}</h3>`
    + `<p>${L(`职业碎片 <strong data-fragment-balance>${balance}</strong> 个。解锁一个动作把它加入你的收藏（熟练度 1 级），可以装备上场；每场能主动发动的次数不变。能力还没到的动作可以先研习，详见下方。`, `Career fragments: <strong data-fragment-balance>${balance}</strong>. Unlocking a move adds it to your collection (proficiency Lv1) and it can be equipped; the number of on-purpose uses a game does not change. A move your rating is not ready for can be prepared first, see below.`, lang)}</p>`
    + `<details data-testid="skill-prep-help"><summary>${L("研习怎么用", "How preparation works", lang)}</summary><p>${L("能力还没到的动作，可以先投入碎片研习：投入的碎片计入价格，不会再收第二次。研习完成后仍要达到能力要求和前置条件才算掌握，在那之前不产生任何效果。这个动作若先通过比赛或导师得到，碎片原数退回。身体条件现在就留不住的动作不收碎片。", "For a move your rating is not ready for, put fragments in ahead of time: what you invest counts toward the price and is never charged twice. Once it is fully prepared you still need the rating and the prerequisite to actually master it, and until then it does nothing. If the move comes through play or a mentor first, the fragments come back in full. A move your body cannot keep right now takes no fragments.", lang)}</p></details>`
    + sections
    + `</section>`;
}

/** Click on an unlock or an invest button: the new reborn state, or null when the click wasn't for it / it's blocked. */
export function skillTreeClick(event, reborn, card) {
  const prep = event?.target?.closest?.("[data-prep-tree]");
  const button = prep || event?.target?.closest?.("[data-unlock-tree]");
  if (!button || !reborn?.player) return null;
  try {
    return prep ? prepare(reborn, card, prep.dataset.prepTree) : unlock(reborn, card, button.dataset.unlockTree);
  } catch (e) {
    console.warn(e);
    return null;
  }
}
