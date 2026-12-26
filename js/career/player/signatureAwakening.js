/**
 * Player Signature Awakening (Career 2.0, workstream D).
 *
 * The replacement for skill-book / epiphany acquisition in Player careers
 * (user principle 2026-11-10: skills come from talent, real game performance,
 * training and key events — never from drawing a book or buying a boost).
 *
 * A new skill is awarded only when the player shows the *action itself*,
 * repeatedly, in real games — plus one representative key performance:
 *
 *   - rim protection  <- blocks (a block IS the action)
 *   - rebounding      <- rebounds (a rebound IS the action)
 *   - playmaking      <- assists with a low-turnover quality gate
 *   - clutch          <- real takeover makes in the clutch window
 *
 * What is deliberately NOT evidence: points, field goals, or any unrelated
 * total. A 40-point game awakens nothing by itself — in particular it never
 * awakens stepback, because the engine records no stepback action at all
 * (see MISSING_EVIDENCE). No dice anywhere: the same evidence in always
 * produces the same awakening out. Each rule names exactly one skill, so
 * there is never a random pick from a family.
 *
 * Pure module: no DOM, no Math.random, no sim imports. The caller (the
 * Reborn view) feeds one playGame report per game and persists the returned
 * state on `reborn.player.awakening` (additive, optional).
 */
import {
  isLearnableSkill,
  canRetainSkill,
  unmetAthleticGates,
  skillSlotsFull,
} from "../../data/skills.js";

// B395 corrupt-input guards: only real records / finite numbers / real skill
// ids count as evidence, ability or ledger entries. A corrupt field falls
// back to the existing no-evidence / no-ability / empty shape, field by
// field, so one bad getter never takes the rest of the report with it.
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const read = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const count = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const rating = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const ratingLabel = (v) => (typeof v === "number" && Number.isFinite(v) ? v : "?");
const PROTO_KEYS = new Set(["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty"]);
const isSkillId = (v) => typeof v === "string" && v.length > 0 && !PROTO_KEYS.has(v);
const gameIdOf = (v) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.length > 0 ? v : null);
const seasonOf = (v) => (Number.isInteger(v) ? v : null);
function idList(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (let i = 0; i < v.length; i += 1) {
    let id;
    try { id = v[i]; } catch { continue; }
    if (isSkillId(id) && !out.includes(id)) out.push(id);
  }
  return out;
}
const CARD_NUMBERS = ["paint", "mid", "three", "handle", "offDribble", "strength", "block", "rebound", "pass", "clutch", "steal", "defense", "speed", "stamina", "age", "heightCm", "season"];
/** A typed view of a card: corrupt ratings/ids are absent, never coerced. null for a non-record card. */
function safeCard(card) {
  if (!isRecord(card)) return null;
  const view = { skills: idList(read(card, "skills")), purchasedSkills: idList(read(card, "purchasedSkills")) };
  for (const k of ["playPos", "pos", "bref", "team", "name", "nameEn", "id", "breakthroughSkill"]) {
    const v = read(card, k);
    if (typeof v === "string") view[k] = v;
  }
  for (const k of CARD_NUMBERS) {
    const v = read(card, k);
    if (typeof v === "number" && Number.isFinite(v)) view[k] = v;
  }
  const motor = read(read(card, "intangibles"), "motor");
  if (typeof motor === "number" && Number.isFinite(motor)) view.intangibles = { motor };
  return view;
}
const canRetain = (card, skillId) => { try { return !!card && canRetainSkill(card, skillId) === true; } catch { return false; } };

const AWAKENING_VERSION = 1;
/** A game only counts as evidence if the player actually played. Bench is ~10 min; garbage time is not. */
export const MIN_EVIDENCE_MINUTES = 8;
/** The rolling window: the last N played games of the season. */
export const FORM_KEEP = 5;
/** Qualifying games needed inside the window. */
const QUALIFYING_NEEDED = 3;
/** Skills M3a: while a skill is being STUDIED (career fragments, one week) its rule needs one qualifying game fewer. Everything else
 *  (the key game, the ability gate, 8 minutes, the per-season cap) is untouched: studying never creates evidence, it only asks for less. */
export const STUDY_QUALIFYING = 2;
const neededFor = (rule, study) => (study && rule.skillId === study ? STUDY_QUALIFYING : QUALIFYING_NEEDED);
/** At most this many skills awaken per player per season — special, not a faucet. */
const MAX_AWAKENED_PER_SEASON = 2;

const per36 = (stat, min) => (count(min) > 0 ? (count(stat) / count(min)) * 36 : 0);
// AS6 bars (measured, see GAMEPLAY-EXPLORATION-PLAN.md section 16): what a rotation big really does per game, and what a man who sets screens on purpose really gets out of them.
// (scripts/measure/skill-bars.mjs: rotation bigs with rebound >= 62 average 2.96 offensive boards per 36 and are over 4.0 in 22% of games, everybody who plays in 8%; a big who screens every time
// he can sets about 11 screens a game and the team scores on 4.8 of them - so 3 is a man who sets them on purpose about half the time, and 6 a game he lived on screens.)
/** AS9 bars for the playmaker (measured on real pass-qualified heroes, plan section 23): chances created per 36, the share of them a turnover may cost, and the key game. Mutable on purpose: the reach tool replays them. */
export const DIME = { per36: 11, tovShare: 1 / 3, key: 12 };
const OREB_PER36 = 4.0;
const SCREEN_SCORED = 3;
const SCREEN_KEY = 6;

// ---------------------------------------------------------------------------------------------------------- Skills M1a
// Three offensive signature moves, earned from the engine's own shot-zone log (`engine/shotLog.js`). The engine records no shot
// TYPE, so the evidence is the real fact that separates a move from a fed finish: SELF-CREATED makes in the zone (nobody passed him
// the ball this possession). That is a proxy for the move, not proof of it, and the UI says so. Fed dunks, catch-and-shoot threes
// and a single lucky bucket in a ten-minute game do not count; a rating gate keeps a low-rated scorer from earning the move.
// The numbers come from `scripts/measure/zone-evidence.mjs` and `scripts/measure/awakening-reach.mjs` (see PLAYER-SKILLS.md).
const isBig = (card) => ["C", "PF"].includes(read(card, "playPos") || read(card, "pos"));
const bestOf = (card, ...keys) => Math.max(...keys.map((k) => rating(read(card, k))));
/** Per zone: the per-game evidence, the key game, and the rating that makes him a specialist of this kind. */
export const ZONE_MOVES = Object.freeze({
  dream_shake: {
    zone: "paint", name: "梦幻脚步", nameEn: "Dream Shake",
    on: "SelfMade", minCount: 2, minPer36: 0, keyMakes: 3,
    gate: (card) => rating(read(card, "paint")) >= 66 && (isBig(card) || rating(read(card, "strength")) >= 55),
    gateLabel: (card) => `禁区 ${ratingLabel(read(card, "paint"))} / 66，且是内线或力量 ≥ 55`, gateLabelEn: (card) => `Paint ${ratingLabel(read(card, "paint"))} / 66, and a big or strength ≥ 55`,
    evidence: "单场自己创造的禁区命中（没人传球给他）≥ 2，最近 5 场中 3 场达标 + 一场 3+",
    evidenceEn: "≥ 2 SELF-CREATED paint makes (nobody passed him the ball), 3 of the last 5 games + one game with 3+",
    unlocks: "解锁梦幻脚步：禁区连续虚晃，把防守人晃开再出手", unlocksEn: "Unlocks Dream Shake: a string of fakes in the paint that shakes the defender off",
  },
  fadeaway: {
    zone: "mid", name: "后仰杀手", nameEn: "Fadeaway Killer",
    on: "SelfMade", minCount: 2, minPer36: 0, keyMakes: 4,
    gate: (card) => rating(read(card, "mid")) >= 64,
    gateLabel: (card) => `中投 ${ratingLabel(read(card, "mid"))} / 64`, gateLabelEn: (card) => `Mid-range ${ratingLabel(read(card, "mid"))} / 64`,
    evidence: "单场自己创造的中距离命中（没人传球给他）≥ 2，最近 5 场中 3 场达标 + 一场 4+",
    evidenceEn: "≥ 2 SELF-CREATED mid-range makes, 3 of the last 5 games + one game with 4+",
    unlocks: "解锁后仰杀手：中距离单打创造出手空间", unlocksEn: "Unlocks Fadeaway Killer: mid-range isolation that creates its own shooting room",
  },
  stepback: {
    zone: "three", name: "后撤步", nameEn: "Step-Back",
    on: "SelfAtt", minCount: 1, minPer36: 0, keyMakes: 1, keyAtt: 2,
    gate: (card) => rating(read(card, "three")) >= 56 && bestOf(card, "handle", "offDribble") >= 56,
    gateLabel: (card) => `三分 ${ratingLabel(read(card, "three"))} / 56，控球或持球投篮 ${bestOf(card, "handle", "offDribble")} / 56`, gateLabelEn: (card) => `Three ${ratingLabel(read(card, "three"))} / 56, ball handling or off-dribble shooting ${bestOf(card, "handle", "offDribble")} / 56`,
    evidence: "单场自己创造的三分出手（运球后自己投，不是接球就投）≥ 1，最近 5 场中 3 场 + 一场自创三分出手 2+ 且命中 1+",
    evidenceEn: "≥ 1 SELF-CREATED three attempt (off the dribble, not a catch-and-shoot), 3 of the last 5 games + one game with 2+ attempts and one that falls",
    unlocks: "解锁后撤步：持球拉开空间的三分", unlocksEn: "Unlocks Step-Back: the off-the-dribble three that makes its own space",
  },
  // AS8: the catch-and-shoot man. The mirror of the step-back: the evidence is the three he made when somebody ELSE created it (fed makes = made - self-created), and that is exactly the
  // off-ball work he did to get there (the engine has no run-off-a-screen stat, so the fed make is the real fact). A man who can only make threes he creates never qualifies.
  splash_spot: {
    zone: "three", name: "水花接投", nameEn: "Splash Spot-Up",
    on: "CatchMade", keyOn: "CatchMade", minCount: 1, minPer36: 0, keyMakes: 1, // measured (PLAYER-SKILLS / plan section 22): a real hero has a fed three in only 17% of his games, 2+ in 2%, so 1 is the habit; the key game is the same game
    gate: (card) => rating(read(card, "three")) >= 64,
    gateLabel: (card) => `三分 ${ratingLabel(read(card, "three"))} / 64`, gateLabelEn: (card) => `Three ${ratingLabel(read(card, "three"))} / 64`,
    evidence: "单场至少 1 个接球三分命中（队友创造的机会，不是自己运球出来的），最近 5 场中 3 场达标",
    evidenceEn: "≥ 1 CATCH-AND-SHOOT three make (a teammate made the shot, not you off the dribble) in 3 of the last 5 games",
    unlocks: "解锁水花接投：无球跑出空位后瞬间出手的三分", unlocksEn: "Unlocks Splash Spot-Up: the instant catch-and-shoot three after running into space off the ball",
  },
});

function zoneRules() {
  return Object.entries(ZONE_MOVES).map(([skillId, m]) => {
    const zcount = (ev, kind) => { const v = read(ev, `${m.zone}${kind}`); return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null; }; // null = unknown (an old report): never a zero
    return {
      id: skillId, skillId, name: m.name, nameEn: m.nameEn, window: "last5",
      unlocks: m.unlocks, unlocksEn: m.unlocksEn, evidenceLabel: m.evidence, evidenceLabelEn: m.evidenceEn,
      abilityMet: m.gate, abilityLabel: m.gateLabel, abilityLabelEn: m.gateLabelEn,
      // `on`: what makes a game count - his self-created MAKES, or (for the stepback, whose makes are rare) his self-created ATTEMPTS: the
      // habit of creating that shot. The key game is always a real make.
      qualifies: (ev) => zcount(ev, m.on) !== null && zcount(ev, m.on) >= m.minCount && per36(zcount(ev, m.on), read(ev, "min")) >= m.minPer36,
      keyGame: (ev) => zcount(ev, m.keyOn || "SelfMade") !== null && zcount(ev, m.keyOn || "SelfMade") >= m.keyMakes && (!m.keyAtt || (zcount(ev, "SelfAtt") ?? 0) >= m.keyAtt),
    };
  });
}

/**
 * One rule per shippable skill, in fixed firing order (also the tie-break
 * when several complete on the same game). `window` is "last5" (rolling) or
 * "season" (cumulative — clutch chances are too rare for a 5-game window).
 */
export const AWAKENING_RULES = [
  {
    id: "rim",
    skillId: "rim_protector",
    name: "护框神",
    nameEn: "Rim Protector",
    window: "last5",
    unlocks: "解锁高级护框策略：禁区盖帽与干扰更稳定",
    unlocksEn: "Unlocks advanced rim protection: steadier blocks and contests at the rim",
    evidenceLabel: "单场盖帽按 36 分钟 ≥ 2.0（出场 ≥ 8 分钟），最近 5 场中 3 场达标 + 一场 4+ 盖帽",
    evidenceLabelEn: "≥ 2.0 blocks per 36 min (≥ 8 min played), 3 of the last 5 games + one 4-block game",
    abilityMet: (card) => canRetain(safeCard(card), "rim_protector"),
    abilityLabel: (card) => `盖帽 ${ratingLabel(read(card, "block"))} / 68`,
    abilityLabelEn: (card) => `Block ${ratingLabel(read(card, "block"))} / 68`,
    qualifies: (ev) => per36(read(ev, "blk"), read(ev, "min")) >= 2.0,
    keyGame: (ev) => count(read(ev, "blk")) >= 4,
  },
  {
    id: "glass",
    skillId: "glass_cleaner",
    name: "篮板嗅觉",
    nameEn: "Glass Cleaner",
    window: "last5",
    unlocks: "解锁更积极的篮板争夺：篮板卡位与二次进攻更稳定",
    unlocksEn: "Unlocks aggressive rebounding: steadier box-outs and second efforts",
    evidenceLabel: "单场篮板按 36 分钟 ≥ 10（出场 ≥ 8 分钟），最近 5 场中 3 场达标 + 一场 14+ 篮板",
    evidenceLabelEn: "≥ 10 rebounds per 36 min (≥ 8 min played), 3 of the last 5 games + one 14-rebound game",
    abilityMet: (card) => rating(read(card, "rebound")) >= 60,
    abilityLabel: (card) => `篮板 ${ratingLabel(read(card, "rebound"))} / 60`,
    abilityLabelEn: (card) => `Rebound ${ratingLabel(read(card, "rebound"))} / 60`,
    qualifies: (ev) => per36(read(ev, "reb"), read(ev, "min")) >= 10,
    keyGame: (ev) => count(read(ev, "reb")) >= 14,
  },
  {
    id: "dime",
    skillId: "dime_dropper",
    name: "传球魔术",
    nameEn: "Dime Magician",
    window: "last5",
    unlocks: "解锁高级组织选择：助攻串联与空位创造更稳定",
    unlocksEn: "Unlocks advanced playmaking: steadier dimes and open looks created",
    evidenceLabel: `单场创造的出手机会（你的传球让队友出手，不管进没进）按 36 分钟 ≥ ${DIME.per36} 且失误 ≤ 机会的三分之一（出场 ≥ 8 分钟），最近 5 场中 3 场达标 + 一场 ${DIME.key}+ 次机会且失误 ≤ 2`,
    evidenceLabelEn: `≥ ${DIME.per36} chances created per 36 min (shots your teammates took off your pass, made or missed) with turnovers ≤ a third of them (≥ 8 min played), 3 of the last 5 games + one game with ${DIME.key}+ chances and ≤ 2 turnovers`,
    abilityMet: (card) => rating(read(card, "pass")) >= 60,
    abilityLabel: (card) => `传球 ${ratingLabel(read(card, "pass"))} / 60`,
    abilityLabelEn: (card) => `Pass ${ratingLabel(read(card, "pass"))} / 60`,
    // AS9: the evidence is the CHANCES he created (a teammate took a shot off a pass he ran), not assists: this engine rolls an assist on its own, independent of the kick-out
    // (assists vs chances created: correlation 0.09), and it makes the passer's credit depend on whether the teammate then made it. A report from before the counter has no
    // `createdAtt` at all: unknown, so no game counts - never a zero that qualifies and never the old assist rule filling in.
    qualifies: (ev) => { const c = read(ev, "createdAtt"); const tov = read(ev, "tov"); return typeof c === "number" && Number.isFinite(c) && c >= 0 && per36(c, read(ev, "min")) >= DIME.per36 && tov === count(tov) && tov <= c * DIME.tovShare; },
    keyGame: (ev) => { const c = read(ev, "createdAtt"); const tov = read(ev, "tov"); return typeof c === "number" && Number.isFinite(c) && c >= DIME.key && tov === count(tov) && tov <= 2; },
  },
  {
    id: "clutch",
    skillId: "clutch_killer",
    name: "杀手时刻",
    nameEn: "Clutch Killer",
    window: "season",
    unlocks: "解锁更丰富的关键球决策：胶着与末节投篮更稳定",
    unlocksEn: "Unlocks richer clutch decisions: steadier shooting in close and late games",
    evidenceLabel: "赛季内 3 次关键回合接管命中 + 一次制胜球（命中、球队获胜、最终分差 ≤ 本次得分）",
    evidenceLabelEn: "3 clutch takeover makes in the season + one game-winner (made, team won, final margin ≤ the shot's points)",
    abilityMet: (card) => rating(read(card, "clutch")) >= 55,
    abilityLabel: (card) => `关键球 ${ratingLabel(read(card, "clutch"))} / 55`,
    abilityLabelEn: (card) => `Clutch ${ratingLabel(read(card, "clutch"))} / 55`,
    qualifies: (ev) => read(ev, "clutchMade") === true,
    keyGame: (ev) => read(ev, "clutchGameWinner") === true,
  },
  {
    // AS3: the steal-side skill, so a defender who earns it has something to ask for (activeSkills.js: "press the ball"). Rim protectors already had theirs.
    id: "thief",
    skillId: "thief",
    name: "盗球鬼才",
    nameEn: "Pickpocket Pro",
    window: "last5",
    unlocks: "解锁持球压迫：可以主动盯上持球人，抢断概率大增",
    unlocksEn: "Unlocks pressing the ball: ask to pick up the ball handler, with a much better chance to take it",
    evidenceLabel: "单场抢断按 36 分钟 ≥ 2.0（出场 ≥ 8 分钟），最近 5 场中 3 场达标 + 一场 3+ 抢断",
    evidenceLabelEn: "≥ 2.0 steals per 36 min (≥ 8 min played), 3 of the last 5 games + one 3-steal game",
    abilityMet: (card) => rating(read(card, "steal")) >= 62 && canRetain(safeCard(card), "thief"),
    abilityLabel: (card) => `抢断 ${ratingLabel(read(card, "steal"))} / 62`,
    abilityLabelEn: (card) => `Steal ${ratingLabel(read(card, "steal"))} / 62`,
    qualifies: (ev) => per36(read(ev, "stl"), read(ev, "min")) >= 2.0,
    keyGame: (ev) => count(read(ev, "stl")) >= 3,
  },
  {
    // Skill Opportunities: the on-ball skill every hero can hold but none could earn. Pressure that does not foul (the engine has no "stops", so steals plus discipline is the honest proxy).
    id: "lockdown",
    skillId: "lockdown",
    name: "铁壁盯防",
    nameEn: "Lockdown",
    window: "last5",
    unlocks: "解锁持球压迫：可以主动盯上持球人，抢断概率大增",
    unlocksEn: "Unlocks pressing the ball: ask to pick up the ball handler, with a much better chance to take it",
    evidenceLabel: "单场抢断按 36 分钟 ≥ 1.5 且犯规 ≤ 3（出场 ≥ 8 分钟），最近 5 场中 3 场达标 + 一场 3+ 抢断且犯规 ≤ 2",
    evidenceLabelEn: "≥ 1.5 steals per 36 min with ≤ 3 fouls (≥ 8 min played), 3 of the last 5 games + one 3-steal, ≤ 2-foul game",
    abilityMet: (card) => rating(read(card, "defense")) >= 66 && canRetain(safeCard(card), "lockdown"),
    abilityLabel: (card) => `防守 ${ratingLabel(read(card, "defense"))} / 66`,
    abilityLabelEn: (card) => `Defense ${ratingLabel(read(card, "defense"))} / 66`,
    qualifies: (ev) => { const pf = read(ev, "pf"); return per36(read(ev, "stl"), read(ev, "min")) >= 1.5 && pf === count(pf) && pf <= 3; },
    keyGame: (ev) => { const pf = read(ev, "pf"); return count(read(ev, "stl")) >= 3 && pf === count(pf) && pf <= 2; },
  },
  {
    // The next step above the rim protector: a harder gate (block 80, the skill's own retention gate) and a harder bar.
    id: "block_artist",
    skillId: "block_artist",
    name: "火锅大师",
    nameEn: "Block Artist",
    window: "last5",
    unlocks: "解锁补防篮下：可以主动补位篮下，封盖概率提升",
    unlocksEn: "Unlocks rim help: ask to cover the rim, with a better chance to block the shot",
    evidenceLabel: "单场盖帽按 36 分钟 ≥ 3.0（出场 ≥ 8 分钟），最近 5 场中 3 场达标 + 一场 5+ 盖帽",
    evidenceLabelEn: "≥ 3.0 blocks per 36 min (≥ 8 min played), 3 of the last 5 games + one 5-block game",
    abilityMet: (card) => canRetain(safeCard(card), "block_artist"),
    abilityLabel: (card) => `盖帽 ${ratingLabel(read(card, "block"))} / 80`,
    abilityLabelEn: (card) => `Block ${ratingLabel(read(card, "block"))} / 80`,
    qualifies: (ev) => per36(read(ev, "blk"), read(ev, "min")) >= 3.0,
    keyGame: (ev) => count(read(ev, "blk")) >= 5,
  },
  {
    // AS6: the offensive glass. board_man (the Rodman-type skill the engine already reads on a rebound) is also what makes the "crash the glass" move his better version.
    id: "oreb",
    skillId: "board_man",
    name: "篮板狂魔",
    nameEn: "Board Man",
    window: "last5",
    unlocks: "解锁更强的冲抢：进攻篮板争抢更疯，冲抢操作的效果更大",
    unlocksEn: "Unlocks a harder crash: wilder fights for offensive boards, and the crash move hits harder",
    evidenceLabel: `单场进攻篮板按 36 分钟 ≥ ${OREB_PER36}（出场 ≥ 8 分钟），最近 5 场中 3 场达标 + 一场 5+ 进攻篮板`,
    evidenceLabelEn: `≥ ${OREB_PER36} offensive rebounds per 36 min (≥ 8 min played), 3 of the last 5 games + one 5-board game`,
    abilityMet: (card) => rating(read(card, "rebound")) >= 62,
    abilityLabel: (card) => `篮板 ${ratingLabel(read(card, "rebound"))} / 62`,
    abilityLabelEn: (card) => `Rebound ${ratingLabel(read(card, "rebound"))} / 62`,
    qualifies: (ev) => per36(read(ev, "oreb"), read(ev, "min")) >= OREB_PER36,
    keyGame: (ev) => count(read(ev, "oreb")) >= 5,
  },
  {
    // AS6: the screener's skill. The evidence is the screens he SET on purpose (the "set a screen" move) that the team scored on: a real possession, not his own points.
    id: "screen",
    skillId: "screen_master",
    name: "掩护大师",
    nameEn: "Screen Master",
    window: "last5",
    unlocks: "解锁更扎实的掩护：主动掩护的质量更高，被掩护的队友出手更好",
    unlocksEn: "Unlocks sturdier screens: the screens you set are better and the man you screen for gets a better shot",
    evidenceLabel: `单场主动掩护后球队得分 ≥ ${SCREEN_SCORED} 次，最近 5 场中 3 场达标 + 一场 ${SCREEN_KEY}+ 次`,
    evidenceLabelEn: `≥ ${SCREEN_SCORED} set-a-screen possessions the team scored on in a game, 3 of the last 5 games + one game with ${SCREEN_KEY}+`,
    abilityMet: (card) => rating(read(card, "strength")) >= 60,
    abilityLabel: (card) => `力量 ${ratingLabel(read(card, "strength"))} / 60`,
    abilityLabelEn: (card) => `Strength ${ratingLabel(read(card, "strength"))} / 60`,
    qualifies: (ev) => count(read(ev, "screenScored")) >= SCREEN_SCORED,
    keyGame: (ev) => count(read(ev, "screenScored")) >= SCREEN_KEY,
  },
  ...zoneRules(),
];

/**
 * Skills the user asked for that have NO measurable game evidence. They are
 * listed, not faked: the UI shows them as unmeasurable, and a future engine
 * change can enable them. Stepback needs sim.js to record a shot-type
 * (stepback attempts/makes) and defensive pressure per shot — neither exists
 * today (raw emits are coach/dunk/miss/reb/score; per-player stats are
 * totals only).
 */
export const MISSING_EVIDENCE = [];

/**
 * Extract the awakening evidence from one playGame report. Only the fields
 * the rules read are kept — points / field goals are deliberately absent:
 * scoring totals are not evidence for any skill.
 */
/**
 * B160 C2: a key game is judged on the line WITHOUT what he did once the game was decided (garbage time proves nothing under pressure);
 * ordinary evidence keeps the whole line. `key` is absent when there was no decided time, and in every older stored game.
 */
const keyView = (ev) => (isRecord(ev) && isRecord(read(ev, "key")) ? { ...ev, ...read(ev, "key") } : ev);
const minus = (whole, part) => Math.max(0, count(whole) - count(part));
/** AS8: the FED shots of a zone (a teammate created them: a catch-and-shoot, a fed finish) = everything that was not self-created. */
const fed = (z) => ({ made: minus(read(z, "m"), read(z, "sm")), att: minus(read(z, "a"), read(z, "sa")) });

/** The line minus the decided part, in the fields the key rules read. null when there was no decided time. */
function decidedKey(report, line) {
  const dec = read(read(report, "decided"), "counts");
  if (!isRecord(dec)) return null;
  // A decided count that is present but corrupt blocks that key field (0):
  // garbage-time evidence must never inflate a key game by being unreadable.
  const keyField = (whole, part) => (part === undefined ? minus(whole, 0) : typeof part === "number" && Number.isFinite(part) && part >= 0 ? minus(whole, part) : 0);
  const key = {
    blk: keyField(read(line, "blk"), read(dec, "blk")),
    reb: keyField(read(line, "reb"), read(dec, "reb")),
    ast: keyField(read(line, "ast"), read(dec, "ast")),
    tov: keyField(read(line, "tov"), read(dec, "tov")),
  };
  if (read(line, "created") !== undefined) key.createdAtt = keyField(read(read(line, "created"), "a"), read(dec, "createdAtt")); // AS9: chances created in garbage time do not make the key game
  const zones = read(line, "zones");
  if (isRecord(zones)) {
    for (const z of ["paint", "mid", "three"]) {
      key[`${z}SelfMade`] = keyField(read(read(zones, z), "sm"), read(dec, `${z}SelfMade`));
      key[`${z}SelfAtt`] = keyField(read(read(zones, z), "sa"), read(dec, `${z}SelfAtt`));
      key[`${z}CatchMade`] = keyField(fed(read(zones, z)).made, read(dec, `${z}CatchMade`));
      key[`${z}CatchAtt`] = keyField(fed(read(zones, z)).att, read(dec, `${z}CatchAtt`));
    }
  }
  return key;
}

function setScreens(report) {
  const offense = read(report, "offense");
  if (!Array.isArray(offense)) return [];
  const out = [];
  for (let i = 0; i < offense.length; i += 1) {
    let d;
    try { d = offense[i]; } catch { continue; }
    if (isRecord(d) && read(d, "move") === "setscreen" && read(d, "used") === true) out.push(d);
  }
  return out;
}

export function evidenceFromReport(report) {
  const line = isRecord(read(report, "line")) ? read(report, "line") : {};
  const takeover = isRecord(read(report, "takeover")) ? read(report, "takeover") : null;
  const score = isRecord(read(report, "score")) ? read(report, "score") : {};
  const home = read(score, "home");
  const away = read(score, "away");
  const margin = typeof home === "number" && Number.isFinite(home) && home >= 0 && typeof away === "number" && Number.isFinite(away) && away >= 0
    ? Math.abs(home - away) : null;
  const clutchMade = read(takeover, "attempted") === true && read(takeover, "made") === true;
  // Game-winner: the make landed, the team won, and the final margin is no
  // bigger than the shot itself — without this shot, the result flips.
  const points = read(takeover, "points");
  const clutchGameWinner =
    clutchMade &&
    read(report, "won") === true &&
    typeof points === "number" && Number.isFinite(points) && points > 0 &&
    margin !== null && margin <= points;
  const screens = setScreens(report);
  const created = read(line, "created");
  const zones = read(line, "zones");
  const key = decidedKey(report, line);
  return {
    game: gameIdOf(read(report, "game")),
    season: seasonOf(read(report, "year")),
    min: count(read(line, "min")),
    blk: count(read(line, "blk")),
    stl: count(read(line, "stl")),
    pf: count(read(line, "pf")),
    reb: count(read(line, "reb")),
    oreb: count(read(line, "oreb")),
    ast: count(read(line, "ast")),
    tov: count(read(line, "tov")),
    clutchMade,
    clutchGameWinner,
    // AS6: the screens he set on purpose (the Reborn move) and how many of those possessions the team scored on. The engine keeps no per-man screen stat: this is the possession's real result.
    screens: screens.length,
    screenScored: screens.filter((d) => count(read(d, "points")) > 0 && (read(d, "turnover") === false || read(d, "turnover") === undefined)).length,
    // AS9: the shots his teammates took off a pass HE ran (kick-out / hand-off / pick and roll), made or missed. A report from before the counter has no `created` key at all:
    // unknown, never a zero; a new report with null means "none". A corrupt `created` is unknown too.
    ...(created === null ? { createdAtt: 0, createdMade: 0 } : isRecord(created) ? { createdAtt: count(read(created, "a")), createdMade: count(read(created, "m")) } : {}),
    // Skills M1a: self-created makes per zone. Absent (not zero) when the report has no shot log: an old report, or a game he never shot in.
    ...(key ? { key } : {}),
    ...(isRecord(zones)
      ? {
          paintSelfMade: count(read(read(zones, "paint"), "sm")), midSelfMade: count(read(read(zones, "mid"), "sm")), threeSelfMade: count(read(read(zones, "three"), "sm")),
          paintSelfAtt: count(read(read(zones, "paint"), "sa")), midSelfAtt: count(read(read(zones, "mid"), "sa")), threeSelfAtt: count(read(read(zones, "three"), "sa")),
          paintCatchMade: fed(read(zones, "paint")).made, midCatchMade: fed(read(zones, "mid")).made, threeCatchMade: fed(read(zones, "three")).made,
          paintCatchAtt: fed(read(zones, "paint")).att, midCatchAtt: fed(read(zones, "mid")).att, threeCatchAtt: fed(read(zones, "three")).att,
        }
      : {}),
  };
}

const EVIDENCE_COUNTS = ["min", "blk", "stl", "pf", "reb", "oreb", "ast", "tov", "screens", "screenScored"];
const OPTIONAL_COUNTS = ["createdAtt", "createdMade", "paintSelfMade", "midSelfMade", "threeSelfMade", "paintSelfAtt", "midSelfAtt", "threeSelfAtt", "paintCatchMade", "midCatchMade", "threeCatchMade", "paintCatchAtt", "midCatchAtt", "threeCatchAtt"];
const KEY_COUNTS = ["blk", "reb", "ast", "tov", "createdAtt", ...["paint", "mid", "three"].flatMap((z) => [`${z}SelfMade`, `${z}SelfAtt`, `${z}CatchMade`, `${z}CatchAtt`])];
/** One stored evidence record, typed: corrupt fields are no evidence; unknown optional counts stay absent. null for a non-record. */
function sanitizeEvidence(ev) {
  if (!isRecord(ev)) return null;
  const out = { game: gameIdOf(read(ev, "game")), season: seasonOf(read(ev, "season")) };
  for (const k of EVIDENCE_COUNTS) out[k] = count(read(ev, k));
  out.clutchMade = read(ev, "clutchMade") === true;
  out.clutchGameWinner = read(ev, "clutchGameWinner") === true;
  for (const k of OPTIONAL_COUNTS) {
    const v = read(ev, k);
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) out[k] = v;
  }
  const key = read(ev, "key");
  if (isRecord(key)) {
    out.key = {};
    for (const k of KEY_COUNTS) {
      const v = read(key, k);
      if (v !== undefined) out.key[k] = count(v);
    }
  }
  return out;
}
/** Plain-data deep copy (cloneable by construction); functions/getters/proto keys are dropped. */
function plainCopy(v, depth = 0) {
  if (v === null || typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (depth > 4) return null;
  if (Array.isArray(v)) {
    const out = [];
    for (let i = 0; i < v.length; i += 1) { try { out.push(plainCopy(v[i], depth + 1)); } catch { out.push(null); } }
    return out;
  }
  if (isRecord(v)) {
    const out = {};
    let keys = [];
    try { keys = Object.keys(v); } catch { return {}; }
    for (const k of keys) {
      if (PROTO_KEYS.has(k)) continue;
      const val = plainCopy(read(v, k), depth + 1);
      if (val !== undefined) out[k] = val;
    }
    return out;
  }
  return undefined;
}
const sanitizeLedgerEvidence = (v) => {
  if (!isRecord(v)) return null;
  // The completion shape must be typed; other plain evidence shapes are kept as-is.
  if ("qualifying" in v || "keyGame" in v) {
    return Number.isInteger(read(v, "qualifying")) && read(v, "qualifying") >= 0
      ? { qualifying: read(v, "qualifying"), keyGame: gameIdOf(read(v, "keyGame")) } : null;
  }
  return plainCopy(v);
};
function sanitizeLedger(list, withRecord) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < list.length; i += 1) {
    let entry;
    try { entry = list[i]; } catch { continue; }
    if (typeof entry === "string" && !withRecord) entry = { skillId: entry, evidence: null };
    if (!isRecord(entry) || !isSkillId(read(entry, "skillId")) || seen.has(read(entry, "skillId"))) continue;
    seen.add(read(entry, "skillId"));
    out.push(withRecord
      ? { skillId: read(entry, "skillId"), source: read(entry, "source") === "mentor" ? "mentor" : "awakened", game: gameIdOf(read(entry, "game")), season: seasonOf(read(entry, "season")), evidence: sanitizeLedgerEvidence(read(entry, "evidence")) }
      : { skillId: read(entry, "skillId"), evidence: sanitizeLedgerEvidence(read(entry, "evidence")) });
  }
  return out;
}

/** Fresh awakening state (additive, stored on `reborn.player.awakening`). */
export function createAwakeningState(season = null) {
  return {
    version: AWAKENING_VERSION,
    season: seasonOf(season),
    form: [],
    clutchMakes: 0,
    clutchGameWinner: null,
    awakened: [],
    ready: [],
  };
}

/** Defensive copy with defaults; unknown / legacy shapes never throw. */
export function normalizeAwakeningState(state) {
  const s = isRecord(state) ? state : {};
  const form = Array.isArray(read(s, "form"))
    ? read(s, "form").map((ev) => { try { return sanitizeEvidence(ev); } catch { return null; } }).filter(Boolean).slice(-FORM_KEEP)
    : [];
  const clutchMakes = read(s, "clutchMakes");
  return {
    version: AWAKENING_VERSION,
    season: seasonOf(read(s, "season")),
    form,
    clutchMakes: Number.isInteger(clutchMakes) && clutchMakes > 0 ? clutchMakes : 0,
    clutchGameWinner: gameIdOf(read(s, "clutchGameWinner")),
    awakened: sanitizeLedger(read(s, "awakened"), true),
    ready: sanitizeLedger(read(s, "ready"), false),
  };
}

/** Skill ids this player has awakened (the extraSkills a card build merges). */
export function awakenedSkillIds(state) {
  return normalizeAwakeningState(state).awakened.map((a) => a.skillId);
}

/** How many skills awakened in the given season (the per-season cap counts these). */
function awakenedThisSeason(state, season) {
  return normalizeAwakeningState(state).awakened.filter((a) => a.season === season).length;
}

/**
 * Split a card's skills by source. Awakened = in the awakening ledger;
 * purchased = bought before the skill-book cancellation (preserved);
 * everything else is innate (the card's own talent). Computed on the fly so
 * the record can never drift from the card.
 */
export function skillSourceOf(card, awakening) {
  const awakened = new Set(awakenedSkillIds(awakening));
  const purchased = new Set(isRecord(card) ? idList(read(card, "purchasedSkills")) : []);
  const innate = [];
  const awakenedList = [];
  const purchasedList = [];
  for (const id of isRecord(card) ? idList(read(card, "skills")) : []) {
    if (awakened.has(id)) awakenedList.push(id);
    else if (purchased.has(id)) purchasedList.push(id);
    else innate.push(id);
  }
  return { innate, awakened: awakenedList, purchased: purchasedList };
}

/** Per-rule progress for the UI: qualifying count, key game, ability gate, status. */
const GATE_NAME = { speed: ["速度", "Speed"], stamina: ["体能", "Stamina"], block: ["盖帽", "Block"], strength: ["力量", "Strength"], athleticism: ["运动能力", "Athleticism"], age: ["年龄", "Age"] };
/** " · 速度 47 / 66" for each athletic gate that is the real blocker (the rule's own stat can already be over its line). */
function gateNote(card, skillId, en) {
  // block is the rule's own stat on every rule that gates on it (rim, block artist): already in the label, never twice
  let gates = [];
  try { gates = unmetAthleticGates(card, skillId); } catch { gates = []; }
  if (!Array.isArray(gates)) return "";
  return gates
    .filter((g) => isRecord(g) && Object.hasOwn(GATE_NAME, read(g, "key")) && read(g, "key") !== "block"
      && typeof read(g, "have") === "number" && Number.isFinite(read(g, "have"))
      && typeof read(g, "need") === "number" && Number.isFinite(read(g, "need")))
    .map((g) => ` · ${GATE_NAME[read(g, "key")][en ? 1 : 0]} ${read(g, "have")} / ${read(g, "max") ? "≤" : ""}${read(g, "need")}`).join("");
}

export function progressFor(state, card = null, study = null) {
  const s = normalizeAwakeningState(state);
  const view = safeCard(card);
  const studyId = isSkillId(study) ? study : null;
  const awakenedIds = new Set(s.awakened.map((a) => a.skillId));
  const readyIds = new Set(s.ready.map((r) => r.skillId));
  return AWAKENING_RULES.map((rule) => {
    const inForm = rule.window === "season" ? null : s.form;
    const qualifying =
      rule.window === "season" ? s.clutchMakes : inForm.filter((ev) => rule.qualifies(ev)).length;
    const keyGame =
      rule.window === "season"
        ? s.clutchGameWinner
        : (inForm.find((ev) => rule.keyGame(keyView(ev))) || {}).game ?? null;
    const status = awakenedIds.has(rule.skillId)
      ? "awakened"
      : readyIds.has(rule.skillId)
        ? "ready"
        : "progress";
    let abilityMet = false;
    try { abilityMet = rule.abilityMet(view) === true; } catch { abilityMet = false; }
    return {
      ruleId: rule.id,
      skillId: rule.skillId,
      name: rule.name,
      nameEn: rule.nameEn,
      unlocks: rule.unlocks,
      unlocksEn: rule.unlocksEn,
      evidenceLabel: rule.evidenceLabel,
      evidenceLabelEn: rule.evidenceLabelEn,
      qualifying,
      needed: rule.window === "season" ? QUALIFYING_NEEDED : neededFor(rule, studyId),
      studying: rule.window !== "season" && !!studyId && rule.skillId === studyId,
      keyGame,
      keyMet: keyGame != null,
      abilityMet,
      abilityLabel: rule.abilityLabel(view) + (view ? gateNote(view, rule.skillId, false) : ""),
      abilityLabelEn: rule.abilityLabelEn(view) + (view ? gateNote(view, rule.skillId, true) : ""),
      status,
    };
  });
}

/** Evidence summary captured when a rule completes (stored on the ready / awakened record). */
function completionEvidence(rule, state) {
  if (rule.window === "season") {
    return { qualifying: state.clutchMakes, keyGame: state.clutchGameWinner };
  }
  const qualifying = state.form.filter((ev) => rule.qualifies(ev)).length;
  const keyGame = (state.form.find((ev) => rule.keyGame(keyView(ev))) || {}).game ?? null;
  return { qualifying, keyGame };
}

function ruleComplete(rule, state, study = null) {
  if (rule.window === "season") {
    return state.clutchMakes >= QUALIFYING_NEEDED && state.clutchGameWinner != null;
  }
  const qualifying = state.form.filter((ev) => rule.qualifies(ev)).length;
  return qualifying >= neededFor(rule, study) && state.form.some((ev) => rule.keyGame(keyView(ev)));
}

/**
 * Skills M3a: the moves he could go for this week - every rolling-window rule he does not already have (owned / awakened / waiting)
 * whose rating gate is met and which could actually fire (learnable, retainable, a free skill slot). The SAME conditions the firing loop
 * below uses, so a study can never be bought for a move that could not awaken anyway.
 */
export function studyableRules(state, card = null, options = {}) {
  const s = normalizeAwakeningState(state);
  const view = safeCard(card);
  const off = new Set(idList(read(options, "shelved"))); // B219 C: a shelved skill is mastered but takes no slot
  const have = new Set([...(view?.skills || []), ...s.awakened.map((a) => a.skillId), ...s.ready.map((r) => r.skillId)]);
  const slotsFull = () => { try { return skillSlotsFull({ skills: [...have].filter((id) => !off.has(id)) }) === true; } catch { return true; } };
  return AWAKENING_RULES.filter(
    (rule) =>
      rule.window !== "season" &&
      !have.has(rule.skillId) &&
      isLearnableSkill(rule.skillId) &&
      (() => { try { return rule.abilityMet(view) === true; } catch { return false; } })() &&
      canRetain(view, rule.skillId) &&
      !slotsFull(),
  );
}

/**
 * Record one game. Pure: the input state is never mutated; the returned
 * state is the new one. `card` is the player's card after the game (for the
 * ability gate + grant checks); without it, rules can complete into `ready`
 * but never fire — fail closed.
 *
 * Returns `{ state, awakened: [newly fired awakening records], progress }`.
 * Each fired record is `{ skillId, source: "awakened", game, season, evidence }`
 * — the evidence is what the player actually did, so the UI can name it.
 * `studyKind: "mentor"` (a #7 mentor study) records a fired skill with
 * source "mentor" instead: same evidence bar, a named teacher.
 */
export function recordGame(state, options = {}) {
  const opts = isRecord(options) ? options : {};
  const evidence = sanitizeEvidence(read(opts, "evidence")) || sanitizeEvidence({});
  const card = safeCard(read(opts, "card"));
  const study = isSkillId(read(opts, "study")) ? read(opts, "study") : null;
  const studyKind = read(opts, "studyKind");
  // A corrupt canAwaken is not permission; a throwing one grants nothing.
  const rawCanAwaken = read(opts, "canAwaken");
  const canAwaken = rawCanAwaken == null ? null
    : typeof rawCanAwaken === "function" ? (id) => { try { return rawCanAwaken(id) === true; } catch { return false; } }
    : () => false;
  const next = normalizeAwakeningState(state);
  const off = new Set(idList(read(opts, "shelved"))); // B219 C: skills on the player's shelf are mastered but take no slot (the card is built without them)
  const season = evidence.season ?? next.season;
  // A new season resets the form (like epiphany) but keeps what was learned.
  if (next.season != null && season != null && season !== next.season) {
    next.form = [];
    next.clutchMakes = 0;
    next.clutchGameWinner = null;
  }
  next.season = season;
  const owned = new Set(card?.skills || []);
  const awakenedIds = new Set(next.awakened.map((a) => a.skillId));
  const readyIds = new Set(next.ready.map((r) => r.skillId));

  // A game the player barely played in adds no evidence and fires nothing.
  if (evidence.min >= MIN_EVIDENCE_MINUTES) {
    next.form = [...next.form, evidence].slice(-FORM_KEEP);
    if (evidence.clutchMade === true) next.clutchMakes += 1;
    if (evidence.clutchGameWinner === true) next.clutchGameWinner = evidence.game;

    // Completion: a rule that is not already awakened / ready / owned.
    // `canAwaken` (skill tree, owner ruling): evidence awakening is free AND the prerequisite must still be
    // satisfied — a rule whose chain head is not owned yet cannot complete, so its evidence keeps accumulating
    // in the form window until the prerequisite is met. Absent, everything completes as before.
    for (const rule of AWAKENING_RULES) {
      if (awakenedIds.has(rule.skillId) || readyIds.has(rule.skillId) || owned.has(rule.skillId)) continue;
      if (canAwaken && !canAwaken(rule.skillId)) continue;
      if (!ruleComplete(rule, next, study)) continue;
      next.ready.push({ skillId: rule.skillId, evidence: completionEvidence(rule, next) });
      readyIds.add(rule.skillId);
    }

    // Firing, in fixed rule order, while the per-season cap allows it.
    // (Counted once up front: next.awakened grows inside the loop.)
    const fired = [];
    const alreadyThisSeason = awakenedThisSeason(next, season);
    const have = new Set([...owned, ...next.awakened.map((a) => a.skillId)]);
    for (const rule of AWAKENING_RULES) {
      if (alreadyThisSeason + fired.length >= MAX_AWAKENED_PER_SEASON) break;
      const entry = next.ready.find((r) => r.skillId === rule.skillId);
      if (!entry) continue;
      if (canAwaken && !canAwaken(rule.skillId)) continue;
      if (!card) continue;
      if (!isLearnableSkill(rule.skillId)) continue;
      if (!rule.abilityMet(card)) continue;
      if (!canRetain(card, rule.skillId)) continue;
      if (skillSlotsFull({ skills: [...have, ...fired.map((f) => f.skillId)].filter((id) => !off.has(id)) })) continue;
      if (have.has(rule.skillId) || fired.some((f) => f.skillId === rule.skillId)) continue;
      next.ready = next.ready.filter((r) => r.skillId !== rule.skillId);
      const record = {
        skillId: rule.skillId,
        source: studyKind === "mentor" && study === rule.skillId ? "mentor" : "awakened",
        game: evidence.game ?? null,
        season,
        evidence: entry.evidence || completionEvidence(rule, next),
      };
      next.awakened.push(record);
      fired.push(record);
    }
    return { state: next, awakened: fired, progress: progressFor(next, card) };
  }
  return { state: next, awakened: [], progress: progressFor(next, card) };
}
