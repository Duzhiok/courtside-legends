/**
 * Custom Player builder — the creation panel for "create my player" (Reborn destiny `custom`).
 *
 * Two halves, both pure so they can be tested without a browser:
 *   reduceBuilder(spec, action) -> next spec. Every edit is repaired so the spec never overspends: a slider simply stops at what the
 *     budget allows (the rules live in reborn/customPlayer.js; this file never restates them).
 *   customBuilderHtml(spec, lang) -> the panel. The view re-renders on `change`, so sliders keep focus while dragging.
 */
import {
  ARCHETYPES, ORIGINS, POSITIONS, CUSTOM_ATTRIBUTES, FLOOR, HEIGHT_RANGE, WEIGHT_RANGE, AGE_RANGE, DEFAULT_ARCHETYPE, DEFAULT_ORIGIN,
  attributeCap, spendOf, templateBuild, validateSpec,
} from "../../reborn/customPlayer.js";
import { overall } from "../../data/players.js";
import { positionFitScore } from "../../data/franchises.js";
import { completeProspectCard } from "../../data/prospectCard.js";
import { clamp } from "../../core/seededRandom.js";
import { esc } from "../../core/html.js";
import { ROLE_LABEL, roleForTrust } from "../../reborn/trust.js";
import { TL } from "../../i18n.js";

const whole = (value, fallback) => (Number.isFinite(Number(value)) ? Math.round(Number(value)) : fallback);

export const ATTRIBUTE_LABEL = Object.freeze({
  scoring: ["得分", "Scoring"], three: ["三分", "Three"], mid: ["中距离", "Mid-range"], paint: ["禁区", "Paint"], defense: ["防守", "Defense"],
  rebound: ["篮板", "Rebound"], pass: ["传球", "Passing"], speed: ["速度", "Speed"], strength: ["力量", "Strength"], stamina: ["体力", "Stamina"],
  iq: ["篮球智商", "IQ"], clutch: ["关键球", "Clutch"], steal: ["抢断", "Steal"], block: ["盖帽", "Block"],
});

/** A fresh spec: the archetype's recommended build for an origin — a starting point, not a template to stay inside. */
export function newSpec({ origin = DEFAULT_ORIGIN, archetype = DEFAULT_ARCHETYPE, heightCm = 198, name = "" } = {}) {
  const template = ARCHETYPES[archetype] || ARCHETYPES[DEFAULT_ARCHETYPE];
  return {
    name, origin, archetype, pos: template.pos, pos2: null, heightCm, weightKg: 95, age: 20,
    ...templateBuild({ archetype, origin, heightCm }),
  };
}

const budgetsOf = (spec) => {
  const origin = ORIGINS[spec.origin] || ORIGINS[DEFAULT_ORIGIN];
  return { origin, ...spendOf(spec) };
};

/** After a change to `key`: keep the rating inside the budget (lower it if needed), then keep that attribute's ceiling inside the potential budget. */
function repair(spec, key) {
  const { origin } = budgetsOf(spec);
  const cap = attributeCap(key, spec.heightCm, origin);
  const ceilingCap = attributeCap(key, spec.heightCm, origin, "ceiling");
  spec.attrs[key] = clamp(spec.attrs[key], FLOOR, cap);
  while (spec.attrs[key] > FLOOR && spendOf(spec).rating > origin.budget) spec.attrs[key] -= 1;
  spec.ceilings[key] = clamp(Math.max(spec.ceilings[key] ?? 0, spec.attrs[key]), spec.attrs[key], ceilingCap);
  while (spec.ceilings[key] > spec.attrs[key] && spendOf(spec).potential > origin.potentialBudget) spec.ceilings[key] -= 1;
}

export function reduceBuilder(spec, action) {
  const next = structuredClone(spec);
  switch (action.type) {
    case "origin":
      if (!ORIGINS[action.value]) return spec;
      return { ...newSpec({ origin: action.value, archetype: spec.archetype, heightCm: spec.heightCm, name: spec.name }), pos: spec.pos, pos2: spec.pos2, weightKg: spec.weightKg, age: spec.age };
    case "archetype":
      if (!ARCHETYPES[action.value]) return spec;
      return { ...newSpec({ origin: spec.origin, archetype: action.value, heightCm: spec.heightCm, name: spec.name }), weightKg: spec.weightKg, age: spec.age };
    case "template":
      return { ...next, ...templateBuild({ archetype: spec.archetype, origin: spec.origin, heightCm: spec.heightCm }) };
    case "name":
      next.name = String(action.value ?? "").slice(0, 24);
      return next;
    case "pos":
      if (!POSITIONS.includes(action.value)) return spec;
      next.pos = action.value;
      if (next.pos2 === next.pos) next.pos2 = null;
      return next;
    case "pos2":
      next.pos2 = POSITIONS.includes(action.value) && action.value !== spec.pos ? action.value : null;
      return next;
    case "weightKg":
      next.weightKg = clamp(whole(action.value, spec.weightKg), WEIGHT_RANGE.min, WEIGHT_RANGE.max);
      return next;
    case "age":
      next.age = clamp(whole(action.value, spec.age), AGE_RANGE.min, AGE_RANGE.max);
      return next;
    case "heightCm":
      next.heightCm = clamp(whole(action.value, spec.heightCm), HEIGHT_RANGE.min, HEIGHT_RANGE.max);
      CUSTOM_ATTRIBUTES.forEach((key) => repair(next, key));   // a new body can lower a cap; the refund is automatic
      return next;
    case "attr":
      if (!CUSTOM_ATTRIBUTES.includes(action.key)) return spec;
      next.attrs[action.key] = whole(action.value, spec.attrs[action.key]);
      repair(next, action.key);
      return next;
    case "ceil":
      if (!CUSTOM_ATTRIBUTES.includes(action.key)) return spec;
      next.ceilings[action.key] = whole(action.value, spec.ceilings[action.key]);
      repair(next, action.key);
      return next;
    default:
      return spec;
  }
}

/** Reads a DOM target (click or change) into an action; null when it is not part of the builder. Kept apart from the reducer so the reducer stays pure. */
export function actionFromTarget(target) {
  const hit = (attribute) => target?.closest?.(`[${attribute}]`);
  const pick = (selector, type) => {
    const node = hit(selector);
    return node ? { type, value: node.getAttribute(selector) } : null;
  };
  const clicked = pick("data-cb-origin", "origin") || pick("data-cb-archetype", "archetype") || pick("data-cb-pos", "pos") || pick("data-cb-pos2", "pos2");
  if (clicked) return clicked;
  if (hit("data-cb-template")) return { type: "template" };
  const field = hit("data-cb-field");
  if (field) return { type: field.dataset.cbField, value: field.value };
  const attr = hit("data-cb-attr");
  if (attr) return { type: "attr", key: attr.dataset.cbAttr, value: attr.value };
  const ceil = hit("data-cb-ceil");
  if (ceil) return { type: "ceil", key: ceil.dataset.cbCeil, value: ceil.value };
  return null;
}

/** What the chosen career start actually changes, in numbers the player can compare (all read from the ORIGINS table). */
function originBlurb(origin, lang) {
  const role = ROLE_LABEL[roleForTrust(origin.trust)];
  const budget = origin.sandbox
    ? TL(lang, "能力和潜力都没有预算，只有 99 的上限；这是自定义规则，不是标准成长。", "No budget for ratings or potential, only the 99 wall; custom rules, not the standard growth.")
    : TL(lang, `能力预算 ${origin.budget}、潜力预算 ${origin.potentialBudget}；现在最高 ${origin.cap}，潜力最高 ${origin.ceilingCap}。`, `Rating budget ${origin.budget}, potential budget ${origin.potentialBudget}; ratings up to ${origin.cap}, potential up to ${origin.ceilingCap}.`);
  return `${budget} ${TL(lang, `开局教练信任 ${origin.trust}，起步角色：${role.zh}。高起点不保证首发，表现差一样会失去信任。`, `Opening coach trust ${origin.trust}, starting role: ${role.en}. A high start does not guarantee a starting spot — poor play still costs trust.`)}`;
}

const btn = (attribute, id, label, active) => `<button type="button" class="cb-chip${active ? " is-active" : ""}" ${attribute}="${id}" aria-pressed="${active}">${label}</button>`;
const numberField = (field, value, range, label) => `<label class="cb-field"><span>${label}</span><input type="number" data-cb-field="${field}" min="${range.min}" max="${range.max}" value="${value}" /></label>`;
const fmt = (n) => (Number.isFinite(n) ? String(n) : "∞");

function attributeRowHtml(spec, key, cap, ceilingCap, lang) {
  const [zh, en] = ATTRIBUTE_LABEL[key];
  const label = TL(lang, zh, en);
  const now = spec.attrs[key];
  const ceil = spec.ceilings[key];
  return `<div class="cb-attr"><span class="cb-attr-name">${label}</span>
    <input type="range" data-cb-attr="${key}" min="${FLOOR}" max="${cap}" value="${now}" aria-label="${label} ${TL(lang, "当前", "current")}" />
    <output>${now}</output>
    <span class="cb-cap-label">${TL(lang, "上限", "cap")}</span>
    <input type="range" class="cb-ceil" data-cb-ceil="${key}" min="${FLOOR}" max="${ceilingCap}" value="${ceil}" aria-label="${label} ${TL(lang, "潜力上限", "ceiling")}" />
    <output>${ceil}</output></div>`;
}

/** The part that depends on the numbers: budget summary and the rating rows. Refreshed in place on every slider/field change, so the buttons and inputs around it are never rebuilt mid-click. */
function dynamicHtml(spec, lang) {
  const { origin, rating, potential } = budgetsOf(spec);
  const card = completeProspectCard({ ...spec.attrs, pos: spec.pos, heightCm: spec.heightCm, weightKg: spec.weightKg });
  const fit = spec.pos2 ? Math.round(positionFitScore(spec.pos, spec.pos2, card)) : null;
  const rows = CUSTOM_ATTRIBUTES.map((key) => attributeRowHtml(spec, key, attributeCap(key, spec.heightCm, origin), attributeCap(key, spec.heightCm, origin, "ceiling"), lang)).join("");
  return `<div class="cb-summary" role="status">
      <span>${TL(lang, "当前能力预算", "Rating budget")} <strong>${rating} / ${fmt(origin.budget)}</strong></span>
      <span>${TL(lang, "潜力预算", "Potential budget")} <strong>${potential} / ${fmt(origin.potentialBudget)}</strong></span>
      <span>OVR <strong>${overall(card)}</strong> → ${TL(lang, "理论潜力上限", "theoretical cap")} <strong>${overall(completeProspectCard({ ...card, ...spec.ceilings }))}</strong></span>
      ${fit == null ? "" : `<span>${TL(lang, "副位置适配度", "Second-position fit")} <strong>${fit}</strong></span>`}
    </div>
    <p class="cb-note">${TL(lang, "左边的条是现在的能力，右边的条是未来最多能成长到哪里（只是上限，成长要靠训练、比赛和年龄）。身高会影响各项能力能到多高。", "The first bar is what he is now; the second is how far he may grow (a cap only — growth is earned through training, minutes and age). Height changes how high each rating can go.")}</p>
    <div class="cb-attr cb-head" aria-hidden="true"><span></span><span>${TL(lang, "现在", "Now")}</span><span></span><span>${TL(lang, "潜力上限", "Potential cap")}</span><span></span></div>
    ${rows}`;
}

/** After a slider or field change: refresh only the numbers, and the confirm button. Nothing the player is touching is replaced. */
export function refreshBuilder(root, spec, lang = "zh") {
  const dynamic = root.querySelector(".cb-dynamic");
  if (dynamic) dynamic.innerHTML = dynamicHtml(spec, lang);
  const valid = validateSpec(spec).ok;
  const section = root.querySelector(".cb");
  if (section) section.dataset.cbValid = String(valid);
  const confirm = root.querySelector(".reborn-create-confirm");
  if (confirm) confirm.disabled = !valid;
}

export function customBuilderHtml(spec, lang = "zh") {
  const originButtons = Object.values(ORIGINS).map((o) => btn("data-cb-origin", o.id, TL(lang, o.zh, o.en), o.id === spec.origin)).join("");
  const archetypeButtons = Object.entries(ARCHETYPES).map(([id, a]) => btn("data-cb-archetype", id, TL(lang, a.zh, a.en), id === spec.archetype)).join("");
  const posButtons = POSITIONS.map((p) => btn("data-cb-pos", p, p, p === spec.pos)).join("");
  const pos2Buttons = [btn("data-cb-pos2", "none", TL(lang, "无", "None"), !spec.pos2), ...POSITIONS.filter((p) => p !== spec.pos).map((p) => btn("data-cb-pos2", p, p, p === spec.pos2))].join("");
  return `<section class="cb" data-cb-valid="${validateSpec(spec).ok}">
    <h4>${TL(lang, "创造我的球员", "Create my player")}</h4>
    <div class="cb-group"><h5>${TL(lang, "职业起点", "Career start")}</h5>${originButtons}<p class="cb-note cb-origin-note">${originBlurb(ORIGINS[spec.origin], lang)}</p></div>
    <div class="cb-group"><h5>${TL(lang, "球员类型（推荐，可随意改）", "Archetype (a suggestion — change anything)")}</h5>${archetypeButtons}
      <button type="button" class="cb-chip" data-cb-template="1">${TL(lang, "按推荐重新分配", "Re-apply the suggestion")}</button></div>
    <div class="cb-group cb-identity">
      <label class="cb-field"><span>${TL(lang, "球员姓名", "Name")}</span><input type="text" data-cb-field="name" maxlength="24" value="${esc(spec.name)}" placeholder="${TL(lang, "输入名字", "Enter a name")}" /></label>
      ${numberField("heightCm", spec.heightCm, HEIGHT_RANGE, TL(lang, "身高 cm", "Height cm"))}
      ${numberField("weightKg", spec.weightKg, WEIGHT_RANGE, TL(lang, "体重 kg", "Weight kg"))}
      ${numberField("age", spec.age, AGE_RANGE, TL(lang, "年龄", "Age"))}
    </div>
    <div class="cb-group"><h5>${TL(lang, "主位置", "Position")}</h5>${posButtons}<h5>${TL(lang, "副位置", "Second position")}</h5>${pos2Buttons}</div>
    <div class="cb-dynamic">${dynamicHtml(spec, lang)}</div>
  </section>`;
}
