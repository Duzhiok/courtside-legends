/**
 * Skill tree + Build on the Reborn career screen (S3): the branch view, node states (locked / available / owned),
 * cost, unlock button, and the Build label for the identity card. Rules live in js/reborn/skillTree.js; this file
 * is HTML + one click helper in the same shape as loadoutView / fragmentsView.
 *
 * The panel only renders behind `?exp=skilltree` (the view decides that); with the experiment off the default
 * career screen is bit-for-bit what it was.
 */
import { esc } from "../../core/html.js";
import { SKILL_PACKS } from "../../data/skills.js";
import { skillNameL } from "../../i18n.js";
import { BRANCHES, BRANCH_ORDER, SKILL_TREE, TIER_COST } from "../../data/skillTree.js";
import { canUnlock, deriveBuild, gateMet, unlock } from "../../reborn/skillTree.js";
import { fragmentLedger } from "../../reborn/fragments.js";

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
  if (blocker === "retain") return L("这个年纪 / 身体条件留不住这个动作", "Can't keep this move at your age and athleticism", lang);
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
      const gate = gateMet(card, node) ? "" : ` · ${L("能力未达标", "ability gate unmet", lang)}`;
      const iface = node.tier === 3 ? ` · ${L("接口：", "Interface: ", lang)}${L(INTERFACE[node.interface]?.[0] || node.interface, INTERFACE[node.interface]?.[1] || node.interface, lang)}` : "";
      const button = state === "owned"
        ? `<span>${L("已拥有", "Owned", lang)}</span>`
        : `<button type="button" class="btn small" data-unlock-tree="${esc(node.id)}" ${state === "available" ? "" : "disabled"} title="${esc(reason || "")}">${L(`解锁（−${TIER_COST[node.tier]} 碎片）`, `Unlock (−${TIER_COST[node.tier]} fragments)`, lang)}</button>`;
      return `<li data-skill="${esc(node.id)}" data-state="${state}" data-tier="${node.tier}"><strong>${esc(skillName(node.id, lang))}</strong> `
        + `<small>${L(TIER[node.tier][0], TIER[node.tier][1], lang)}${node.requires ? ` · ${L("前置", "Needs", lang)} ${esc(skillName(node.requires, lang))}` : ""} · ${esc(gateLabel(node, card, lang))}${gate}${iface}</small> `
        + `${button}${state === "locked" && reason ? ` <small>${esc(reason)}</small>` : ""}</li>`;
    }).join("");
    const [branchZh, branchEn] = [BRANCHES[branch].zh, BRANCHES[branch].en];
    return `<details data-branch="${branch}" data-testid="skill-tree-branch"${available || build?.branch === branch ? " open" : ""}><summary>${L(branchZh, branchEn, lang)} · ${owned}/${nodes.length}</summary><ul>${rows}</ul></details>`;
  }).join("");
  return `<section class="reborn-skill-tree" data-testid="skill-tree"><h3>${L("技能树", "Skill tree", lang)}${build ? ` · ${esc(lang === "en" ? build.en : build.zh)}` : ""}</h3>`
    + `<p>${L(`职业碎片 <strong data-fragment-balance>${balance}</strong> 个。解锁一个动作把它加入你的收藏（熟练度 1 级），可以装备上场；每场能主动发动的次数不变。`, `Career fragments: <strong data-fragment-balance>${balance}</strong>. Unlocking a move adds it to your collection (proficiency Lv1) and it can be equipped; the number of on-purpose uses a game does not change.`, lang)}</p>`
    + sections
    + `</section>`;
}

/** Click on an unlock button: the new reborn state, or null when the click wasn't for it / it's blocked. */
export function skillTreeClick(event, reborn, card) {
  const button = event?.target?.closest?.("[data-unlock-tree]");
  if (!button || !reborn?.player) return null;
  try {
    return unlock(reborn, card, button.dataset.unlockTree);
  } catch (e) {
    console.warn(e);
    return null;
  }
}
