/**
 * "Offseason development": what the summer buys a hero who has no real later cards, shown before the rollover (a preview: the rollover applies exactly this,
 * reborn/contract.js seasonDevelopment) and again when the new season opens. Pure HTML; nothing here changes a rule. Hidden for a hero whose next real
 * card brings his growth (no summer for him).
 */
import { ATTRIBUTE_LABEL } from "./customBuilder.js";
import { esc } from "../../core/html.js";
import { TL } from "../../i18n.js";

const VETERAN_AGE = 28;

const listOf = (spent, lang) => Object.entries(spent)
  .sort((a, b) => b[1] - a[1])
  .map(([attribute, n]) => `${TL(lang, ...(ATTRIBUTE_LABEL[attribute] || [attribute, attribute]))} +${n}`)
  .join(" · ");

/** @param {{ summer?: object|null, last?: object|null, lang?: string }} args  `summer` = the preview, `last` = the stored record of the summer just gone */
export function developmentHtml({ summer = null, last = null, lang = "zh" } = {}) {
  const dev = summer || last;
  if (!dev) return "";
  const past = !summer;
  const bought = dev.spent || {};
  const nothing = !Object.keys(bought).length;
  const f = dev.factors || {};
  const title = past ? TL(lang, "去年夏天的成长", "Last summer's development") : TL(lang, "休赛期成长（预览）", "Offseason development (preview)");
  const lead = nothing
    ? TL(lang, "你已经到了当前的潜力上限，这个夏天没有更多可买的。", "You are at your potential: there was nothing more to buy this summer.")
    : past
      ? TL(lang, `这个夏天你练出了 ${dev.points} 点：${listOf(bought, lang)}。`, `This summer's work bought ${dev.points} points: ${listOf(bought, lang)}.`)
      : TL(lang, `换季时你将得到 ${dev.points} 点成长：${listOf(bought, lang)}。`, `The rollover will give you ${dev.points} points of development: ${listOf(bought, lang)}.`);
  const basis = TL(
    lang,
    `依据：场均 ${f.mpg} 分钟、出场 ${f.games} 场、完成了 ${Math.round((f.trained || 0) * 100)}% 的训练周。`,
    `Based on ${f.mpg} minutes a game over ${f.games} games and ${Math.round((f.trained || 0) * 100)}% of your training weeks finished.`,
  );
  const hint = (f.trained || 0) < 0.5 && !past
    ? `<p>${esc(TL(lang, "训练周能多给约 35% 的成长点，并让你决定往哪里长；不训练也会按你的比赛行为自动成长。", "Finished training weeks add up to 35% more points and let you steer where they go; without them you still grow from what you do in games."))}</p>`
    : "";
  const veteran = dev.age >= VETERAN_AGE
    ? `<p>${esc(TL(lang, `你 ${dev.age} 岁了：这些点主要用来延缓身体的下滑，而不是学新东西。`, `At ${dev.age} these points mostly slow the decline of the body rather than build something new.`))}</p>`
    : "";
  return `<section class="reborn-development" data-testid="development">`
    + `<h3>${esc(title)}</h3><p>${esc(lead)}</p><p class="muted">${esc(basis)}</p>${hint}${veteran}`
    + `<p class="muted">${esc(TL(lang, "潜力是上限，不是承诺：出场、表现和训练决定你能走多远。", "Potential is a ceiling, not a promise: playing time, performance and training decide how far you get."))}</p>`
    + `</section>`;
}
