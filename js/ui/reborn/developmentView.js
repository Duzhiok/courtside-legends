/**
 * "Offseason development": what the summer buys a hero who has no real later cards, shown before the rollover (a preview: the rollover applies exactly this,
 * reborn/contract.js seasonDevelopment) and again when the new season opens. Pure HTML; nothing here changes a rule. Hidden for a hero whose next real
 * card brings his growth (no summer for him).
 */
import { ATTRIBUTE_LABEL } from "./customBuilder.js";
import { CUSTOM_ATTRIBUTES } from "../../reborn/customPlayer.js";
import { DIRECTIONS, MAINTENANCE_RELIEF } from "../../reborn/development.js";
import { UPKEEP_RELIEF } from "../../reborn/upkeep.js";
import { summerOfferHtml } from "./summerBoostView.js";
import { careerPhase, PHASE_LABEL } from "../../data/careerArc.js";
import { esc } from "../../core/html.js";
import { TL } from "../../i18n.js";

const VETERAN_AGE = 28;

const listOf = (spent, lang) => Object.entries(spent)
  .sort((a, b) => b[1] - a[1])
  .map(([attribute, n]) => `${TL(lang, ...(ATTRIBUTE_LABEL[attribute] || [attribute, attribute]))} +${n}`)
  .join(" · ");

// The life stages are the project's own (careerArc.js careerPhase / PHASE_LABEL); this only says what matters in each.
const STAGE_TEXT = {
  prospect: ["Rookie development", "争取出场、身体成长、学好基本功。", "Fight for minutes, grow into your body, learn the basics."],
  ascending: ["Rising", "形成自己的打法，争取首发。", "Build your game and fight for the starting job."],
  prime: ["Prime", "技术成熟，冲击冠军和个人荣誉。", "Your craft matures: titles and honours."],
  veteran: ["Veteran", "守住身体，或者换一种打法：依靠技术和经验。", "Protect the body, or change your game and win with craft and experience."],
  twilight: ["Late career", "每个赛季都是额外的：守住还剩下的。", "Every season is a bonus: protect what is left."],
};
const stageHtml = (age, lang) => {
  const phase = careerPhase(age);
  const [en, zhHint, enHint] = STAGE_TEXT[phase];
  return `<p class="reborn-stage"><strong>${esc(TL(lang, `${PHASE_LABEL[phase]}（${age} 岁）`, `${en} (${age})`))}</strong> ${esc(TL(lang, zhHint, enHint))}</p>`;
};

const DIRECTION_TEXT = {
  auto: ["均衡发展（自动）", "Balanced (automatic)", "点数跟着你这个赛季的比赛行为和你的强项走。", "Points follow what you did this season and what you are good at."],
  skill: ["专项技术", "Skill work", "把约 60% 的点数锁定在你选的 1–3 项能力上。", "About 60% of the points are locked on the 1–3 abilities you pick."],
  body: ["身体强化", "Body work", "约 60% 的点数用在速度、力量和体能上。", "About 60% of the points go to speed, strength and stamina."],
  maintain: ["老将维护", "Maintenance", "约 80% 的点数用来守住身体：体能、速度、力量、篮板、抢断，哪项掉得快就多给哪项。", "About 80% of the points keep the body: stamina, speed, strength, rebounding, steals, the faster one is going the more it gets."],
  transition: ["转型（技术型）", "Change your game", "约 70% 的点数用在投篮、传球和判断上：身体慢下来，仍然靠技术赢球。", "About 70% go to shooting, passing and judgement: keep winning as the body slows."],
};

const UPKEEP_WHY = {
  short: (price) => [`需要 ${price} 个碎片`, `Needs ${price} fragments`],
  "not-maintain": () => ["先选上面的「老将维护」", "Choose Maintenance above first"],
};
const pct = (x) => `${Math.round(x * 100)}%`;

/** B234 P1: the veteran upkeep offer, drawn only under the Maintenance plan (the one plan that uses it). `upkeep` = { price, bought, blocker } from reborn/upkeep.js upkeepOffer. */
function upkeepHtml(upkeep, chosen, lang) {
  if (!upkeep) return "";
  const head = `<h4>${esc(TL(lang, "加强保养", "Extra upkeep"))}</h4>`;
  if (upkeep.bought) {
    return `${head}<p class="reborn-fragments-on" data-upkeep-on>${esc(TL(lang, `已买：今年夏天维护会挡住明年身体下滑的 ${pct(UPKEEP_RELIEF)}${chosen === "maintain" ? "" : "（选「老将维护」才生效）"}`, `Bought: this summer's maintenance holds back ${pct(UPKEEP_RELIEF)} of next season's body slide${chosen === "maintain" ? "" : " (only with Maintenance chosen)"}`))}</p>`;
  }
  if (chosen !== "maintain") return "";
  const why = upkeep.blocker ? UPKEEP_WHY[upkeep.blocker]?.(upkeep.price) : null;
  return `${head}<p class="muted">${esc(TL(lang, `每个赛季一次：维护挡住的身体下滑从 ${pct(MAINTENANCE_RELIEF)} 提到 ${pct(UPKEEP_RELIEF)}（−${upkeep.price} 碎片）。只是慢下来，不会让你变得比去年更好。`, `Once a season: what maintenance holds back goes from ${pct(MAINTENANCE_RELIEF)} to ${pct(UPKEEP_RELIEF)} of the body's slide (−${upkeep.price} fragments). It slows the decline, never makes you better than last year.`))}</p><button type="button" class="btn small" data-upkeep ${upkeep.blocker ? "disabled" : ""} title="${esc(why ? TL(lang, ...why) : "")}">${esc(TL(lang, `买下 (−${upkeep.price})`, `Buy (−${upkeep.price})`))}</button>`;
}

/** The summer plan: the directions that apply at his age, the abilities to pick for skill work, and what is saved for next summer. */
function planHtml({ plan, dev, lang, upkeep, boost }) {
  const chosen = DIRECTIONS[plan?.direction] ? plan.direction : "auto";
  const options = Object.keys(DIRECTION_TEXT).filter((id) => !DIRECTIONS[id].minAge || dev.age >= DIRECTIONS[id].minAge);
  const button = (id) => `<button type="button" class="reborn-mode-chip" data-offseason="${id}" aria-pressed="${id === chosen}">${esc(TL(lang, DIRECTION_TEXT[id][0], DIRECTION_TEXT[id][1]))}</button>`;
  const picked = chosen === "skill" ? plan.attributes || [] : [];
  const attributes = chosen === "skill"
    ? `<div class="reborn-mode reborn-plan-attributes" role="group">${CUSTOM_ATTRIBUTES.map((a) => `<button type="button" class="reborn-mode-chip" data-offseason-attr="${a}" aria-pressed="${picked.includes(a)}"${!picked.includes(a) && picked.length >= DIRECTIONS.skill.pick[1] ? " disabled" : ""}>${esc(TL(lang, ...(ATTRIBUTE_LABEL[a] || [a, a])))}</button>`).join("")}</div>`
      + (picked.length ? "" : `<p class="muted">${esc(TL(lang, "至少选 1 项（最多 3 项），否则按均衡发展处理。", "Pick at least one (three at most), or it is handled as balanced."))}</p>`)
    : "";
  const saved = Object.keys(dev.bank || {}).filter((a) => dev.bank[a] >= 0.5).map((a) => TL(lang, ...(ATTRIBUTE_LABEL[a] || [a, a])));
  return `<div class="reborn-plan" role="group" aria-label="${esc(TL(lang, "你的休赛期计划", "Your summer plan"))}">`
    + `<h4>${esc(TL(lang, "你的休赛期计划", "Your summer plan"))}</h4>`
    + `<div class="reborn-mode reborn-plan-options">${options.map(button).join("")}</div>`
    + `<p class="muted">${esc(TL(lang, DIRECTION_TEXT[chosen][2], DIRECTION_TEXT[chosen][3]))}</p>${attributes}${upkeepHtml(upkeep, chosen, lang)}${summerOfferHtml(boost, lang)}`
    + (saved.length ? `<p class="muted">${esc(TL(lang, `还买不起一整步的点数会留到下个夏天：${saved.join("、")}。`, `Points that cannot buy a whole step yet are kept for next summer: ${saved.join(", ")}.`))}</p>` : "")
    + `</div>`;
}

/** @param {{ summer?: object|null, last?: object|null, lang?: string, plan?: object|null, choose?: boolean }} args  `summer` = the preview, `last` = the stored record of the summer just gone; `choose` shows the summer plan (the preview only); `upkeep` the veteran upkeep offer, `boost` the bigger-summer offer */
export function developmentHtml({ summer = null, last = null, lang = "zh", plan = null, choose = false, upkeep = null, boost = null } = {}) {
  const dev = summer || last;
  if (!dev) return "";
  const past = !summer;
  const bought = dev.spent || {};
  const held = Object.keys(dev.held || {}).length > 0;
  const saved = Object.keys(dev.bank || {}).length > 0;
  const nothing = !Object.keys(bought).length && !held && !saved;   // at his ceilings: nothing bought, nothing held back, nothing kept for later
  const keptOnly = !Object.keys(bought).length && !nothing;   // the points could not buy a whole step yet
  const f = dev.factors || {};
  const title = past ? TL(lang, "去年夏天的成长", "Last summer's development") : TL(lang, "休赛期成长（预览）", "Offseason development (preview)");
  const lead = nothing
    ? TL(lang, "你已经到了当前的潜力上限，这个夏天没有更多可买的。", "You are at your potential: there was nothing more to buy this summer.")
    : keptOnly
      ? TL(lang, `${past ? "这个夏天" : "这个夏天"}的 ${dev.points} 点成长点数还买不起整整一步，会留到下个夏天。`, `This summer's ${dev.points} growth points cannot buy a whole step yet: they are kept for next summer.`)
      : past
        ? TL(lang, `这个夏天的 ${dev.points} 点成长点数买到了：${listOf(bought, lang)}。`, `This summer's ${dev.points} growth points bought: ${listOf(bought, lang)}.`)
        : TL(lang, `换季时，你的 ${dev.points} 点成长点数会买到：${listOf(bought, lang)}。`, `At the rollover your ${dev.points} growth points will buy: ${listOf(bought, lang)}.`);
  // Points are not steps: a higher rating costs more points a step, and what cannot buy a whole step yet is kept for next summer.
  const steps = Object.values(bought).reduce((sum, n) => sum + n, 0);
  const priced = !nothing && steps < dev.points
    ? `<p class="muted">${esc(TL(lang, "属性越高，每提升 1 点要花更多成长点数；暂时买不起的点数会留到下个夏天。", "The higher a rating, the more points a step costs; points that cannot buy a step yet are kept for next summer."))}</p>`
    : "";
  const basis = TL(
    lang,
    `依据：场均 ${f.mpg} 分钟、出场 ${f.games} 场、完成了 ${Math.round((f.trained || 0) * 100)}% 的训练周。`,
    `Based on ${f.mpg} minutes a game over ${f.games} games and ${Math.round((f.trained || 0) * 100)}% of your training weeks finished.`,
  );
  const hint = (f.trained || 0) < 0.5 && !past
    ? `<p>${esc(TL(lang, "训练周能多给约 35% 的成长点，并让你决定往哪里长；不训练也会按你的比赛行为自动成长。", "Finished training weeks add up to 35% more points and let you steer where they go; without them you still grow from what you do in games."))}</p>`
    : "";
  const holds = held
    ? `<p>${esc(TL(lang, `老将维护还挡住了一部分身体的下滑：${listOf(dev.held, lang)}。`, `Maintenance also held back part of the body's slide: ${listOf(dev.held, lang)}.`))}</p>`
    : "";
  const planned = past && dev.direction && dev.direction !== "auto" && DIRECTION_TEXT[dev.direction]
    ? `<p>${esc(TL(lang, `你的计划：${DIRECTION_TEXT[dev.direction][0]}。`, `Your plan: ${DIRECTION_TEXT[dev.direction][1]}.`))}</p>`
    : "";
  const veteran = dev.age >= VETERAN_AGE && ["auto", "maintain", "body", undefined].includes(dev.direction)   // not after he chose craft or his own abilities
    ? `<p>${esc(TL(lang, `你 ${dev.age} 岁了：这些点主要用来延缓身体的下滑，而不是学新东西。`, `At ${dev.age} these points mostly slow the decline of the body rather than build something new.`))}</p>`
    : "";
  // What the choice is worth when the rating barely moves: how long his legs let him play (the engine caps a man's minutes by stamina).
  const legs = summer && dev.legs && dev.age >= VETERAN_AGE
    ? `<p class="reborn-legs">${esc(TL(lang, `明年体能约 ${dev.legs.stamina}：每晚大约能稳打 ${dev.legs.minutes} 分钟。`, `Next season: stamina about ${dev.legs.stamina}, enough to carry about ${dev.legs.minutes} minutes a night.`))}</p>`
    : "";
  return `<section class="reborn-development" data-testid="development">`
    + `<h3>${esc(title)}</h3>${summer ? stageHtml(dev.age, lang) : ""}<p>${esc(lead)}</p><p class="muted">${esc(basis)}</p>${priced}${holds}${planned}${hint}${veteran}${legs}`
    + (summer && choose ? planHtml({ plan, dev, lang, upkeep, boost }) : "")
    + `<p class="muted">${esc(TL(lang, "潜力是上限，不是承诺：出场、表现和训练决定你能走多远。", "Potential is a ceiling, not a promise: playing time, performance and training decide how far you get."))}</p>`
    + `</section>`;
}
