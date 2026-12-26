/**
 * Skills M1c: the signature-move collection and the three slots, on the Reborn career screen (between games, never in a decision
 * prompt: a loadout cannot be changed mid-game). Pure HTML + one click helper in the same shape as the other career-screen helpers:
 * `loadoutClick(event, reborn, card)` returns the next run, or null when the click was not a (valid) loadout change.
 */
import { esc } from "../../core/html.js";
import { SKILL_PACKS } from "../../data/skills.js";
import { skillNameL } from "../../i18n.js";
import { skillSourceOf } from "../../career/player/signatureAwakening.js";
import { SIGNATURE_BUDGET, signaturesOf } from "../../reborn/signature.js";
import { LOADOUT_SLOTS, equipSkill, loadoutOf, syncLoadout, unequipSkill, usageOf } from "../../reborn/loadout.js";
import { PROFICIENCY_BOOST_PER_LEVEL, MAX_LEVEL, PROFICIENCY_LEVELS, XP_GAME_CAP, progressOf } from "../../reborn/proficiency.js";

const L = (zh, en, lang) => (lang === "en" ? en : zh);

// B442 corrupt-input guards: own-key catalogue reads only (a "constructor"
// id/zone is not a skill or a zone), real integer levels, record run/player,
// and a click action must be exactly equip/unequip — anything else is the
// existing empty/no-panel/null shape, never a fabricated label or action.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const field = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const packOf = (id) => (typeof id === "string" && Object.hasOwn(SKILL_PACKS, id) && isRecord(SKILL_PACKS[id]) ? SKILL_PACKS[id] : null);
const ZONE = { paint: ["禁区", "Paint"], mid: ["中距离", "Mid-range"], three: ["三分", "Three"] };
const SOURCE = { innate: ["天生", "Innate"], awakened: ["觉醒", "Awakened"], purchased: ["购买", "Purchased"] };

/** A move's type line: always offense; the zone only when the catalogue says one (a few moves have none, so none is claimed). */
const typeLine = (pack, lang) => {
  const zone = typeof pack.zone === "string" && Object.hasOwn(ZONE, pack.zone) ? ZONE[pack.zone] : null;
  return `${L("进攻", "Offense", lang)}${zone ? ` · ${L(zone[0], zone[1], lang)}` : ""}`;
};

/** Skills M3a: the moment a move gains a proficiency level, announced next to the awakening banner (`levelUps` from settleSkills). */
export function levelUpBannerHtml(opts = {}) {
  if (!isRecord(opts)) return "";
  const levelUps = field(opts, "levelUps");
  const lang = field(opts, "lang") ?? "zh";
  if (!Array.isArray(levelUps)) return "";
  const lines = levelUps.slice(0, 16).map((entry) => {
    const skillId = field(entry, "skillId");
    const from = field(entry, "from");
    const to = field(entry, "to");
    if (typeof skillId !== "string" || !skillId) return "";
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to <= from || to > MAX_LEVEL) return "";
    const row = PROFICIENCY_LEVELS[to - 1];
    const boost = progressOf(row.xp).boost;
    const packName = packOf(skillId)?.name;
    const name = skillNameL(typeof packName === "string" && packName ? packName : skillId, lang === "en" ? "en" : "zh");
    return `<p data-testid="levelup" data-levelup-skill="${esc(skillId)}">✦ ${L("熟练度提升：", "Proficiency up: ", lang)}${esc(name)} Lv.${from} → Lv.${to} ${L(row.zh, row.en, lang)}${boost > 0 ? L(` · 命中 +${Math.round(boost * 100)}%`, ` · +${Math.round(boost * 100)}% to make`, lang) : ""}</p>`;
  }).join("");
  if (!lines) return "";
  return `<section class="reborn-awakening-banner reborn-levelup"><h3>${L("熟练度", "Proficiency", lang)}</h3>${lines}</section>`;
}

/** What the career screen shows: every owned offensive signature move, the slots, and the real engine counts per move. */
export function loadoutHtml(opts = {}) {
  if (!isRecord(opts)) return "";
  const reborn = field(opts, "reborn");
  const card = field(opts, "card");
  const lang = field(opts, "lang") ?? "zh";
  const player = field(reborn, "player");
  if (!isRecord(player)) return "";
  const owned = signaturesOf(card);
  if (!owned.length) return "";
  const loadout = syncLoadout(loadoutOf(player), owned);
  const sources = skillSourceOf(card, field(player, "awakening"));
  const sourceOf = (id) => Object.keys(SOURCE).find((k) => (sources[k] || []).includes(id)) || "innate";
  const full = loadout.equipped.length >= LOADOUT_SLOTS;
  const row = (id) => {
    const pack = packOf(id);
    if (!pack || typeof pack.name !== "string") return "";
    const on = loadout.equipped.includes(id);
    const use = usageOf(loadout, id);
    const [srcZh, srcEn] = SOURCE[sourceOf(id)];
    const pr = progressOf(loadout.xp[id]);
    const bonus = pr.boost > 0 ? L(` · 命中 +${Math.round(pr.boost * 100)}%`, ` · +${Math.round(pr.boost * 100)}% to make`, lang) : "";
    const prof = pr.maxed
      ? L(`Lv.${pr.level} ${pr.name.zh} · 已满级${bonus}`, `Lv.${pr.level} ${pr.name.en} · max level${bonus}`, lang)
      : L(`Lv.${pr.level} ${pr.name.zh} · ${pr.xp} 经验 · 距${pr.next.zh}还差 ${pr.toNext}${bonus}`, `Lv.${pr.level} ${pr.name.en} · ${pr.xp} XP · ${pr.toNext} to ${pr.next.en}${bonus}`, lang);
    const usage = use
      ? L(`使用 ${use.u} 次 · 命中 ${use.m}`, `Used ${use.u}× · ${use.m} made`, lang)
      : L("还没有使用记录", "No uses on record yet", lang);
    const button = on
      ? `<button type="button" class="btn" data-loadout="unequip" data-skill="${esc(id)}">${L("卸下", "Unequip", lang)}</button>`
      : `<button type="button" class="btn" data-loadout="equip" data-skill="${esc(id)}"${full ? ` disabled title="${esc(L("技能槽已满，先卸下一个", "Slots are full: unequip one first", lang))}"` : ""}>${full ? L("槽位已满", "Slots full", lang) : L("装备", "Equip", lang)}</button>`;
    return `<li data-skill="${esc(id)}" data-equipped="${on}"><strong>${esc(skillNameL(pack.name, lang))}</strong> `
      + `<small>${typeLine(pack, lang)} · ${L(srcZh, srcEn, lang)}</small> `
      + `<span class="reborn-loadout-status">${on ? L("已装备", "Equipped", lang) : L("未装备", "In collection", lang)}</span> `
      + `<small>${usage}</small> <small data-testid="proficiency" data-level="${pr.level}">${prof}</small> ${button}</li>`;
  };
  const empty = Array.from({ length: LOADOUT_SLOTS - loadout.equipped.length }, () => `<li class="reborn-loadout-empty" data-empty="true">${L("空技能槽", "Empty slot", lang)}</li>`);
  const collection = owned.filter((id) => !loadout.equipped.includes(id));
  // Everything on his card that is not an offensive signature move simply works as it always did (random procs, passives).
  const cardSkills = field(card, "skills");
  const others = (Array.isArray(cardSkills) ? cardSkills.slice(0, 100) : [])
    .filter((id) => !owned.includes(id) && typeof packOf(id)?.name === "string")
    .map((id) => esc(skillNameL(packOf(id).name, lang)));
  return `<section class="reborn-loadout" data-testid="loadout"><h3>${L("我的招牌动作", "My signature moves", lang)} · ${loadout.equipped.length}/${LOADOUT_SLOTS} ${L("已装备", "equipped", lang)}</h3>`
    + `<p>${L(`每场所有已装备的动作共享 ${SIGNATURE_BUDGET} 次主动发动机会。换装免费，但比赛中不能更换。没装备的招牌动作仍按原来的概率随机触发。`, `All equipped moves share ${SIGNATURE_BUDGET} on-purpose uses a game. Swapping is free but not allowed mid-game. A move left in the collection still fires at random as before.`, lang)}</p>`
    + `<details data-testid="proficiency-rules"><summary>${L("熟练度怎么算", "How proficiency works", lang)}</summary><p>${L(`每次发动 +2 经验、命中再 +1，单场每个动作最多 ${XP_GAME_CAP}；共 ${MAX_LEVEL} 级，每升一级这个动作的命中 +${Math.round(PROFICIENCY_BOOST_PER_LEVEL * 100)}%（满级 +${Math.round(PROFICIENCY_BOOST_PER_LEVEL * (MAX_LEVEL - 1) * 100)}%）。不改变每场 ${SIGNATURE_BUDGET} 次的预算。`, `+2 XP per use and +1 per make, at most ${XP_GAME_CAP} a game per move; ${MAX_LEVEL} levels, each adds +${Math.round(PROFICIENCY_BOOST_PER_LEVEL * 100)}% to that move's make chance (max +${Math.round(PROFICIENCY_BOOST_PER_LEVEL * (MAX_LEVEL - 1) * 100)}%). The ${SIGNATURE_BUDGET}-a-game budget does not change.`, lang)}</p></details>`
    + `<h4>${L("装备中", "Equipped", lang)}</h4><ul data-testid="loadout-slots">${loadout.equipped.map(row).join("")}${empty.join("")}</ul>`
    + (collection.length ? `<h4>${L("技能收藏", "Collection", lang)} · ${collection.length}</h4><ul data-testid="loadout-collection">${collection.map(row).join("")}</ul>` : "")
    + (others.length ? `<p data-testid="loadout-others">${L("其他技能（自动生效）：", "Other skills (automatic): ", lang)}${others.join(L("、", ", ", lang))}</p>` : "")
    + `</section>`;
}

/** An equip / unequip click -> the next run (the loadout lives on `reborn.player.loadout`), or null if it changed nothing. */
export function loadoutClick(event, reborn, card) {
  const player = field(reborn, "player");
  if (!isRecord(player)) return null;
  const target = field(event, "target");
  const closest = field(target, "closest");
  if (typeof closest !== "function") return null;
  let btn;
  try { btn = closest.call(target, "[data-loadout]"); } catch { return null; }
  const dataset = field(btn, "dataset");
  const action = field(dataset, "loadout");
  const skill = field(dataset, "skill");
  if ((action !== "equip" && action !== "unequip") || typeof skill !== "string") return null;
  const owned = signaturesOf(card);
  const current = loadoutOf(player);
  const out = action === "equip" ? equipSkill(current, owned, skill) : unequipSkill(current, owned, skill);
  if (!out.ok) return null;
  try {
    return { ...reborn, player: { ...player, loadout: out.loadout } };
  } catch {
    return null;
  }
}
