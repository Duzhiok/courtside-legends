/**
 * AS4 / AS5: the words for what a man can ask of his own offence (the glass, the screen he sets). Pure strings, both languages, no state.
 * What a move IS (basic for everybody, or the better version his skill gives) and what it costs are said in the option itself, as the defence's are.
 */
import { esc } from "../../core/html.js";
import { SKILL_PACKS } from "../../data/skills.js";
import { skillNameL } from "../../i18n.js";
import { OFFENSE_MOVES } from "../../reborn/activeSkills.js";
import { GOOD_SPACE, POOR_SPACE, SOLID_SCREEN, WEAK_SCREEN } from "../../reborn/offenseMoves.js";

const T = (zh, en, lang) => (lang === "en" ? en : zh);
const nameOf = (x, lang) => esc(lang === "en" ? x.nameEn || x.name : x.name);

/** "Basic move · anyone" or "Skill · "Name"" */
function tagOf(skill, lang) {
  if (!skill) return T("基础操作 · 所有球员可用", "Basic move · anyone", lang);
  const zh = `「${skillNameL(SKILL_PACKS[skill]?.name || skill, "zh")}」`;
  const en = `"${skillNameL(SKILL_PACKS[skill]?.name || skill, "en")}"`;
  return T(`专业主动技能 · ${zh}`, `Skill · ${en}`, lang);
}

const priceOf = (move, lang) => {
  const f = OFFENSE_MOVES[move];
  return T(`体力 −${f.fatigue} · 冷却 ${f.cooldown} 个回合`, `−${f.fatigue} stamina · ${f.cooldown}-possession cooldown`, lang);
};

/** [title, description] of the option, for the dialog and the bubble's tooltip. */
export function offenseOptionLabel(id, context, lang) {
  const skill = (context.moves || []).find((m) => m.move === id)?.skill ?? null;
  const tag = tagOf(skill, lang);
  if (id === "crash") {
    return [T("冲抢进攻篮板", "Crash the glass", lang), T(`${tag}。这回合投丢时，球队更可能抢到前场板（队友抢到也算你的）。${priceOf(id, lang)}`, `${tag}. If this one is missed, your side is likelier to get the offensive board (a teammate's counts for you). ${priceOf(id, lang)}`, lang)];
  }
  if (id === "cut") {
    const o = context.cutOffer;
    const who = nameOf(o, lang);
    return [T("空切篮下", "Cut to the rim", lang), T(`${tag}。${who} 持球打挡拆，你无球切向篮下，等他把球找给你；不保证传到你手里。${priceOf(id, lang)}`, `${tag}. ${who} runs the pick and roll and you cut to the rim for his pass; it may not find you. ${priceOf(id, lang)}`, lang)];
  }
  if (id === "space") {
    const o = context.spaceOffer || {};
    const q = Number(o.quality) || 0;
    const how = q >= GOOD_SPACE ? T("擅长", "good at it", lang) : q <= POOR_SPACE ? T("不擅长", "not your game", lang) : T("一般", "ordinary", lang);
    return [T("拉开接应", "Space the floor", lang), T(`${tag}。你不持球，拉到外线找位置等接球（${how}）：越擅长，球越容易找到你、你接球时越空；不保证传给你，也不保证进球。${priceOf(id, lang)}`, `${tag}. You stay off the ball and relocate for the catch (${how}): the better you are at it, the likelier the ball finds you and the more open you are when it does; no promise of a pass or a make. ${priceOf(id, lang)}`, lang)];
  }
  if (id === "organize") {
    const q = Number(context.organizeOffer?.quality) || 0; // the passer's own part of the setup (engine/organizePlan.js); same words as the screen's
    const how = q >= SOLID_SCREEN ? T("出色", "sharp", lang) : q <= WEAK_SCREEN ? T("偏弱", "weak", lang) : T("一般", "ordinary", lang);
    return [T("组织进攻", "Run the offence", lang), T(`${tag}。这回合球在你手上，先把球分给队友，自己不出手。你的传球视野${how}：越好，接球队友的出手越好；视野偏弱时，球队反而不如自然打。不保证进球，助攻也不保证。${priceOf(id, lang)}`, `${tag}. The ball is yours and it goes to a teammate; you take no shot. Your passing eye is ${how}: the better it is, the better the shot the man you find gets; with a weak one the team does worse than playing it naturally. No guarantee of a basket or an assist. ${priceOf(id, lang)}`, lang)];
  }
  const o = context.screenSetOffer;
  const who = nameOf(o, lang);
  const after = o.afterScreen === "pop" ? T("你外弹", "you pop", lang) : T("你顺下", "you roll", lang);
  const q = Number(o.quality) || 0;
  const how = q >= SOLID_SCREEN ? T("扎实", "solid", lang) : q <= WEAK_SCREEN ? T("偏弱", "weak", lang) : T("一般", "ordinary", lang);
  return [T("主动掩护", "Set a screen", lang), T(`${tag}。给 ${who} 掩护，让他持球打挡拆并终结（${after}）。你的掩护${how}：越扎实，他的出手越好；不保证进球。${priceOf(id, lang)}`, `${tag}. Screen for ${who}: he runs the pick and roll and takes the finish, ${after}. Your screen is ${how}: the better it is, the better his shot; no promise. ${priceOf(id, lang)}`, lang)];
}

const byWhat = (skill, lang) => (skill ? T(`「${skillNameL(SKILL_PACKS[skill]?.name || skill, "zh")}」`, `"${skillNameL(SKILL_PACKS[skill]?.name || skill, "en")}"`, lang) : T("基本功", "the basics", lang));

/**
 * After the game: what the glass did. A request that never met a miss spent nothing and says so; a board the team got is his even when a teammate took it. The screen he set is told by
 * the teamplay feedback (it carries the chemistry too), not here.
 */
function crashFeedback(offense, lang) {
  const crashes = (offense || []).filter((d) => d.move === "crash");
  if (!crashes.length) return [];
  const by = byWhat(crashes[0].skill, lang);
  if (crashes.length === 1) {
    const d = crashes[0];
    if (!d.used) return [T(`你想用${by}冲抢进攻篮板，这一回合没有出现篮板：没有消耗体力，也没有进入冷却。`, `You went for the offensive glass with ${by}; there was no miss to fight for: no stamina spent, no cooldown.`, lang)];
    if (d.rebounded) return [T(`你用${by}冲抢进攻篮板，自己抢到了（体力 −5，冷却中）。`, `You crashed the glass with ${by} and got the board yourself (stamina −5, cooling down).`, lang)];
    if (d.boardMine) return [T(`你用${by}冲抢进攻篮板，队友抢到了，这次二次进攻有你的一份（体力 −5，冷却中）。`, `You crashed the glass with ${by}; a teammate took it, and the second chance is partly yours (stamina −5, cooling down).`, lang)];
    return [T(`你用${by}冲抢进攻篮板，球还是被对手拿到了（体力 −5，冷却中）。`, `You crashed the glass with ${by}; they still got the rebound (stamina −5, cooling down).`, lang)];
  }
  const used = crashes.filter((d) => d.used);
  const mine = used.filter((d) => d.boardMine).length;
  const own = used.filter((d) => d.rebounded).length;
  const idle = crashes.length - used.length;
  return [T(
    `你用${by}冲抢进攻篮板 ${used.length} 次，球队拿到 ${mine} 次（你自己 ${own} 次）（每次体力 −5）。${idle ? `（另有 ${idle} 次没有出现篮板，不消耗）` : ""}`,
    `You crashed the glass with ${by} ${used.length} times and your side got ${mine} of the boards (you took ${own} yourself) (stamina −5 each).${idle ? ` (${idle} more never met a miss and cost nothing)` : ""}`,
    lang,
  )];
}

/** After the game: what running the offence did. A request that never became a kick-out spent nothing and says so; the pass is judged clean or not, never on the teammate's shot. */
function organizeFeedback(offense, lang) {
  return (offense || []).filter((d) => d.move === "organize").map((d) => {
    if (!d.used) return T("你想组织进攻，但这回合没有走成传导：没有消耗体力，也没有进入冷却。", "You tried to run the offence, but the possession never became a kick-out: no stamina spent, no cooldown.", lang);
    if (d.turnover) return T("你组织进攻，这个传球出现了失误（体力 −5，冷却中）。", "You ran the offence and the pass was turned over (stamina −5, cooling down).", lang);
    if (d.assisted) return T("你组织进攻，传出了一次助攻（体力 −5，冷却中）。", "You ran the offence and set up a basket (stamina −5, cooling down).", lang);
    if (d.points > 0) return T(`你组织进攻，球分了出去，球队拿到 ${d.points} 分（体力 −5，冷却中）。`, `You ran the offence and the team got ${d.points} (stamina −5, cooling down).`, lang);
    return T("你组织进攻，球传了出去，这个回合没有得分——传球本身没有问题（体力 −5，冷却中）。", "You ran the offence and moved the ball; it did not fall - the pass was fine (stamina −5, cooling down).", lang);
  });
}

/** After the game: what spacing the floor did. The ball not coming to him is the common case and no blame; the stamina is paid either way. */
function spaceFeedback(offense, lang) {
  return (offense || []).filter((d) => d.move === "space").map((d) => {
    if (d.turnover) return T("你拉开接应，这个回合出现了失误（体力 −5，冷却中）。", "You spaced the floor and the possession was turned over (stamina −5, cooling down).", lang);
    if (d.touched) return T(`你拉开接应，球找到了你${d.points > 0 ? `，球队拿到 ${d.points} 分` : ""}（体力 −5，冷却中）。`, `You spaced the floor and the ball found you${d.points > 0 ? `; the team got ${d.points}` : ""} (stamina −5, cooling down).`, lang);
    return T("你拉开接应，这个回合球没有传到你手里：这是常有的事，不算失误（体力 −5，冷却中）。", "You spaced the floor; the ball did not come to you this time, which happens and is no mistake (stamina −5, cooling down).", lang);
  });
}

export function describeOffenseFeedback(offense, lang = "zh") {
  return [...crashFeedback(offense, lang), ...organizeFeedback(offense, lang), ...spaceFeedback(offense, lang)];
}

/** The teammate-feedback line for a cut he made: whether the ball found him, and what came of it. */
export function cutLine(i, lang) {
  const who = nameOf(i, lang);
  if (i.reason === "turnover") return T(`${who} 打挡拆、你空切，这个回合出现了失误。`, `${who} ran the pick and roll and you cut; the possession ended in a turnover.`, lang);
  if (i.points > 0) return T(`${who} 打挡拆，你空切，他把球找到了你（${i.points} 分）。`, `${who} ran the pick and roll, you cut, and he found you (${i.points} pts).`, lang);
  if (i.reached) return T(`${who} 打挡拆，你空切，球找到了你，这次没进，空切本身没有问题。`, `${who} ran the pick and roll and the ball found you on the cut; it did not fall, but the cut itself was fine.`, lang);
  return T(`${who} 打挡拆，你空切，但球没有传到你手里。`, `${who} ran the pick and roll and you cut, but the ball never came to you.`, lang);
}

/** The teammate-feedback line for a screen he set (the possession's points, a turnover). */
export function setScreenLine(i, lang) {
  const who = nameOf(i, lang);
  if (i.reason === "turnover") return T(`你给 ${who} 做掩护，这个回合出现了失误。`, `You screened for ${who}; the possession ended in a turnover.`, lang);
  if (i.points > 0) return T(`你给 ${who} 做的掩护换来了得分（${i.points} 分）。`, `Your screen for ${who} paid off (${i.points} pts).`, lang);
  return T(`你给 ${who} 做了掩护，这回合没有得分，配合本身没有问题。`, `You screened for ${who}; it did not fall, but the play itself was fine.`, lang);
}
