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

const per36 = (stat, min) => (min > 0 ? (stat / min) * 36 : 0);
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
const isBig = (card) => ["C", "PF"].includes(card?.playPos || card?.pos);
const bestOf = (card, ...keys) => Math.max(...keys.map((k) => Number(card?.[k]) || 0));
/** Per zone: the per-game evidence, the key game, and the rating that makes him a specialist of this kind. */
export const ZONE_MOVES = Object.freeze({
  dream_shake: {
    zone: "paint", name: "梦幻脚步", nameEn: "Dream Shake",
    on: "SelfMade", minCount: 2, minPer36: 0, keyMakes: 3,
    gate: (card) => (Number(card?.paint) || 0) >= 66 && (isBig(card) || (Number(card?.strength) || 0) >= 55),
    gateLabel: (card) => `禁区 ${card?.paint ?? "?"} / 66，且是内线或力量 ≥ 55`, gateLabelEn: (card) => `Paint ${card?.paint ?? "?"} / 66, and a big or strength ≥ 55`,
    evidence: "单场自己创造的禁区命中（没人传球给他）≥ 2，最近 5 场中 3 场达标 + 一场 3+",
    evidenceEn: "≥ 2 SELF-CREATED paint makes (nobody passed him the ball), 3 of the last 5 games + one game with 3+",
    unlocks: "解锁梦幻脚步：禁区连续虚晃，把防守人晃开再出手", unlocksEn: "Unlocks Dream Shake: a string of fakes in the paint that shakes the defender off",
  },
  fadeaway: {
    zone: "mid", name: "后仰杀手", nameEn: "Fadeaway Killer",
    on: "SelfMade", minCount: 2, minPer36: 0, keyMakes: 4,
    gate: (card) => (Number(card?.mid) || 0) >= 64,
    gateLabel: (card) => `中投 ${card?.mid ?? "?"} / 64`, gateLabelEn: (card) => `Mid-range ${card?.mid ?? "?"} / 64`,
    evidence: "单场自己创造的中距离命中（没人传球给他）≥ 2，最近 5 场中 3 场达标 + 一场 4+",
    evidenceEn: "≥ 2 SELF-CREATED mid-range makes, 3 of the last 5 games + one game with 4+",
    unlocks: "解锁后仰杀手：中距离单打创造出手空间", unlocksEn: "Unlocks Fadeaway Killer: mid-range isolation that creates its own shooting room",
  },
  stepback: {
    zone: "three", name: "后撤步", nameEn: "Step-Back",
    on: "SelfAtt", minCount: 1, minPer36: 0, keyMakes: 1, keyAtt: 2,
    gate: (card) => (Number(card?.three) || 0) >= 56 && bestOf(card, "handle", "offDribble") >= 56,
    gateLabel: (card) => `三分 ${card?.three ?? "?"} / 56，控球或持球投篮 ${bestOf(card, "handle", "offDribble")} / 56`, gateLabelEn: (card) => `Three ${card?.three ?? "?"} / 56, ball handling or off-dribble shooting ${bestOf(card, "handle", "offDribble")} / 56`,
    evidence: "单场自己创造的三分出手（运球后自己投，不是接球就投）≥ 1，最近 5 场中 3 场 + 一场自创三分出手 2+ 且命中 1+",
    evidenceEn: "≥ 1 SELF-CREATED three attempt (off the dribble, not a catch-and-shoot), 3 of the last 5 games + one game with 2+ attempts and one that falls",
    unlocks: "解锁后撤步：持球拉开空间的三分", unlocksEn: "Unlocks Step-Back: the off-the-dribble three that makes its own space",
  },
  // AS8: the catch-and-shoot man. The mirror of the step-back: the evidence is the three he made when somebody ELSE created it (fed makes = made - self-created), and that is exactly the
  // off-ball work he did to get there (the engine has no run-off-a-screen stat, so the fed make is the real fact). A man who can only make threes he creates never qualifies.
  splash_spot: {
    zone: "three", name: "水花接投", nameEn: "Splash Spot-Up",
    on: "CatchMade", keyOn: "CatchMade", minCount: 1, minPer36: 0, keyMakes: 1, // measured (PLAYER-SKILLS / plan section 22): a real hero has a fed three in only 17% of his games, 2+ in 2%, so 1 is the habit; the key game is the same game
    gate: (card) => (Number(card?.three) || 0) >= 64,
    gateLabel: (card) => `三分 ${card?.three ?? "?"} / 64`, gateLabelEn: (card) => `Three ${card?.three ?? "?"} / 64`,
    evidence: "单场至少 1 个接球三分命中（队友创造的机会，不是自己运球出来的），最近 5 场中 3 场达标",
    evidenceEn: "≥ 1 CATCH-AND-SHOOT three make (a teammate made the shot, not you off the dribble) in 3 of the last 5 games",
    unlocks: "解锁水花接投：无球跑出空位后瞬间出手的三分", unlocksEn: "Unlocks Splash Spot-Up: the instant catch-and-shoot three after running into space off the ball",
  },
});

function zoneRules() {
  return Object.entries(ZONE_MOVES).map(([skillId, m]) => {
    const count = (ev, kind) => (Number.isFinite(ev[`${m.zone}${kind}`]) ? ev[`${m.zone}${kind}`] : null); // null = unknown (an old report): never a zero
    return {
      id: skillId, skillId, name: m.name, nameEn: m.nameEn, window: "last5",
      unlocks: m.unlocks, unlocksEn: m.unlocksEn, evidenceLabel: m.evidence, evidenceLabelEn: m.evidenceEn,
      abilityMet: m.gate, abilityLabel: m.gateLabel, abilityLabelEn: m.gateLabelEn,
      // `on`: what makes a game count - his self-created MAKES, or (for the stepback, whose makes are rare) his self-created ATTEMPTS: the
      // habit of creating that shot. The key game is always a real make.
      qualifies: (ev) => count(ev, m.on) !== null && count(ev, m.on) >= m.minCount && per36(count(ev, m.on), ev.min) >= m.minPer36,
      keyGame: (ev) => count(ev, m.keyOn || "SelfMade") !== null && count(ev, m.keyOn || "SelfMade") >= m.keyMakes && (!m.keyAtt || (count(ev, "SelfAtt") ?? 0) >= m.keyAtt),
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
    abilityMet: (card) => canRetainSkill(card, "rim_protector"),
    abilityLabel: (card) => `盖帽 ${card?.block ?? "?"} / 68`,
    abilityLabelEn: (card) => `Block ${card?.block ?? "?"} / 68`,
    qualifies: (ev) => per36(ev.blk, ev.min) >= 2.0,
    keyGame: (ev) => ev.blk >= 4,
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
    abilityMet: (card) => (card?.rebound ?? 0) >= 60,
    abilityLabel: (card) => `篮板 ${card?.rebound ?? "?"} / 60`,
    abilityLabelEn: (card) => `Rebound ${card?.rebound ?? "?"} / 60`,
    qualifies: (ev) => per36(ev.reb, ev.min) >= 10,
    keyGame: (ev) => ev.reb >= 14,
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
    abilityMet: (card) => (card?.pass ?? 0) >= 60,
    abilityLabel: (card) => `传球 ${card?.pass ?? "?"} / 60`,
    abilityLabelEn: (card) => `Pass ${card?.pass ?? "?"} / 60`,
    // AS9: the evidence is the CHANCES he created (a teammate took a shot off a pass he ran), not assists: this engine rolls an assist on its own, independent of the kick-out
    // (assists vs chances created: correlation 0.09), and it makes the passer's credit depend on whether the teammate then made it. A report from before the counter has no
    // `createdAtt` at all: unknown, so no game counts - never a zero that qualifies and never the old assist rule filling in.
    qualifies: (ev) => Number.isFinite(ev.createdAtt) && per36(ev.createdAtt, ev.min) >= DIME.per36 && ev.tov <= ev.createdAtt * DIME.tovShare,
    keyGame: (ev) => Number.isFinite(ev.createdAtt) && ev.createdAtt >= DIME.key && ev.tov <= 2,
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
    abilityMet: (card) => (card?.clutch ?? 0) >= 55,
    abilityLabel: (card) => `关键球 ${card?.clutch ?? "?"} / 55`,
    abilityLabelEn: (card) => `Clutch ${card?.clutch ?? "?"} / 55`,
    qualifies: (ev) => ev.clutchMade === true,
    keyGame: (ev) => ev.clutchGameWinner === true,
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
    abilityMet: (card) => (card?.steal ?? 0) >= 62 && canRetainSkill(card, "thief"),
    abilityLabel: (card) => `抢断 ${card?.steal ?? "?"} / 62`,
    abilityLabelEn: (card) => `Steal ${card?.steal ?? "?"} / 62`,
    qualifies: (ev) => per36(ev.stl, ev.min) >= 2.0,
    keyGame: (ev) => ev.stl >= 3,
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
    abilityMet: (card) => (card?.defense ?? 0) >= 66 && canRetainSkill(card, "lockdown"),
    abilityLabel: (card) => `防守 ${card?.defense ?? "?"} / 66`,
    abilityLabelEn: (card) => `Defense ${card?.defense ?? "?"} / 66`,
    qualifies: (ev) => per36(ev.stl, ev.min) >= 1.5 && ev.pf <= 3,
    keyGame: (ev) => ev.stl >= 3 && ev.pf <= 2,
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
    abilityMet: (card) => canRetainSkill(card, "block_artist"),
    abilityLabel: (card) => `盖帽 ${card?.block ?? "?"} / 80`,
    abilityLabelEn: (card) => `Block ${card?.block ?? "?"} / 80`,
    qualifies: (ev) => per36(ev.blk, ev.min) >= 3.0,
    keyGame: (ev) => ev.blk >= 5,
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
    abilityMet: (card) => (card?.rebound ?? 0) >= 62,
    abilityLabel: (card) => `篮板 ${card?.rebound ?? "?"} / 62`,
    abilityLabelEn: (card) => `Rebound ${card?.rebound ?? "?"} / 62`,
    qualifies: (ev) => per36(ev.oreb, ev.min) >= OREB_PER36,
    keyGame: (ev) => ev.oreb >= 5,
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
    abilityMet: (card) => (card?.strength ?? 0) >= 60,
    abilityLabel: (card) => `力量 ${card?.strength ?? "?"} / 60`,
    abilityLabelEn: (card) => `Strength ${card?.strength ?? "?"} / 60`,
    qualifies: (ev) => ev.screenScored >= SCREEN_SCORED,
    keyGame: (ev) => ev.screenScored >= SCREEN_KEY,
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
const keyView = (ev) => (ev.key ? { ...ev, ...ev.key } : ev);
const minus = (whole, part) => Math.max(0, (Number(whole) || 0) - (Number(part) || 0));
/** AS8: the FED shots of a zone (a teammate created them: a catch-and-shoot, a fed finish) = everything that was not self-created. */
const fed = (z) => ({ made: minus(z?.m, z?.sm), att: minus(z?.a, z?.sa) });

/** The line minus the decided part, in the fields the key rules read. null when there was no decided time. */
function decidedKey(report) {
  const dec = report?.decided?.counts;
  if (!dec) return null;
  const line = report.line || {};
  const key = { blk: minus(line.blk, dec.blk), reb: minus(line.reb, dec.reb), ast: minus(line.ast, dec.ast), tov: minus(line.tov, dec.tov) };
  if (line.created !== undefined) key.createdAtt = minus(line.created?.a, dec.createdAtt); // AS9: chances created in garbage time do not make the key game
  if (line.zones) {
    for (const z of ["paint", "mid", "three"]) {
      key[`${z}SelfMade`] = minus(line.zones[z]?.sm, dec[`${z}SelfMade`]);
      key[`${z}SelfAtt`] = minus(line.zones[z]?.sa, dec[`${z}SelfAtt`]);
      key[`${z}CatchMade`] = minus(fed(line.zones[z]).made, dec[`${z}CatchMade`]);
      key[`${z}CatchAtt`] = minus(fed(line.zones[z]).att, dec[`${z}CatchAtt`]);
    }
  }
  return key;
}

const setScreens = (report) => (report?.offense || []).filter((d) => d.move === "setscreen" && d.used);

export function evidenceFromReport(report) {
  const line = report?.line || {};
  const takeover = report?.takeover || null;
  const score = report?.score || {};
  const margin = Math.abs((score.home || 0) - (score.away || 0));
  const clutchMade = takeover?.attempted === true && takeover?.made === true;
  // Game-winner: the make landed, the team won, and the final margin is no
  // bigger than the shot itself — without this shot, the result flips.
  const clutchGameWinner =
    clutchMade &&
    report?.won === true &&
    Number.isFinite(takeover?.points) &&
    margin <= takeover.points;
  return {
    game: report?.game ?? null,
    season: report?.year ?? null,
    min: line.min || 0,
    blk: line.blk || 0,
    stl: line.stl || 0,
    pf: line.pf || 0,
    reb: line.reb || 0,
    oreb: line.oreb || 0,
    ast: line.ast || 0,
    tov: line.tov || 0,
    clutchMade,
    clutchGameWinner,
    // AS6: the screens he set on purpose (the Reborn move) and how many of those possessions the team scored on. The engine keeps no per-man screen stat: this is the possession's real result.
    screens: setScreens(report).length,
    screenScored: setScreens(report).filter((d) => d.points > 0 && !d.turnover).length,
    // AS9: the shots his teammates took off a pass HE ran (kick-out / hand-off / pick and roll), made or missed. A report from before this counter has no `created` key at all:
    // unknown, never a zero; a new report with null means "none".
    ...(line.created !== undefined ? { createdAtt: line.created?.a ?? 0, createdMade: line.created?.m ?? 0 } : {}),
    // Skills M1a: self-created makes per zone. Absent (not zero) when the report has no shot log: an old report, or a game he never shot in.
    ...(decidedKey(report) ? { key: decidedKey(report) } : {}),
    ...(line.zones
      ? {
          paintSelfMade: line.zones.paint?.sm ?? 0, midSelfMade: line.zones.mid?.sm ?? 0, threeSelfMade: line.zones.three?.sm ?? 0,
          paintSelfAtt: line.zones.paint?.sa ?? 0, midSelfAtt: line.zones.mid?.sa ?? 0, threeSelfAtt: line.zones.three?.sa ?? 0,
          paintCatchMade: fed(line.zones.paint).made, midCatchMade: fed(line.zones.mid).made, threeCatchMade: fed(line.zones.three).made,
          paintCatchAtt: fed(line.zones.paint).att, midCatchAtt: fed(line.zones.mid).att, threeCatchAtt: fed(line.zones.three).att,
        }
      : {}),
  };
}

/** Fresh awakening state (additive, stored on `reborn.player.awakening`). */
export function createAwakeningState(season = null) {
  return {
    version: AWAKENING_VERSION,
    season,
    form: [],
    clutchMakes: 0,
    clutchGameWinner: null,
    awakened: [],
    ready: [],
  };
}

/** Defensive copy with defaults; unknown / legacy shapes never throw. */
export function normalizeAwakeningState(state) {
  const s = state && typeof state === "object" ? state : {};
  return {
    version: AWAKENING_VERSION,
    season: s.season ?? null,
    form: Array.isArray(s.form) ? [...s.form] : [],
    clutchMakes: Number.isFinite(s.clutchMakes) ? s.clutchMakes : 0,
    clutchGameWinner: s.clutchGameWinner ?? null,
    awakened: Array.isArray(s.awakened) ? [...s.awakened] : [],
    ready: Array.isArray(s.ready)
      ? s.ready.map((r) => (typeof r === "string" ? { skillId: r, evidence: null } : { ...r }))
      : [],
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
  const purchased = new Set(card?.purchasedSkills || []);
  const innate = [];
  const awakenedList = [];
  const purchasedList = [];
  for (const id of card?.skills || []) {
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
  return unmetAthleticGates(card, skillId).filter((g) => g.key !== "block").map((g) => ` · ${GATE_NAME[g.key][en ? 1 : 0]} ${g.have} / ${g.max ? "≤" : ""}${g.need}`).join("");
}

export function progressFor(state, card = null, study = null) {
  const s = normalizeAwakeningState(state);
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
      needed: rule.window === "season" ? QUALIFYING_NEEDED : neededFor(rule, study),
      studying: rule.window !== "season" && !!study && rule.skillId === study,
      keyGame,
      keyMet: keyGame != null,
      abilityMet: rule.abilityMet(card),
      abilityLabel: rule.abilityLabel(card) + (card ? gateNote(card, rule.skillId, false) : ""),
      abilityLabelEn: rule.abilityLabelEn(card) + (card ? gateNote(card, rule.skillId, true) : ""),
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
export function studyableRules(state, card = null, { shelved = [] } = {}) {
  const s = normalizeAwakeningState(state);
  const off = new Set(shelved); // B219 C: a shelved skill is mastered but takes no slot
  const have = new Set([...(card?.skills || []), ...s.awakened.map((a) => a.skillId), ...s.ready.map((r) => r.skillId)]);
  return AWAKENING_RULES.filter(
    (rule) =>
      rule.window !== "season" &&
      !have.has(rule.skillId) &&
      isLearnableSkill(rule.skillId) &&
      rule.abilityMet(card) &&
      canRetainSkill(card, rule.skillId) &&
      !skillSlotsFull({ skills: [...have].filter((id) => !off.has(id)) }),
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
export function recordGame(state, { evidence = {}, card = null, study = null, canAwaken = null, studyKind = null, shelved = [] } = {}) {
  const next = normalizeAwakeningState(state);
  const off = new Set(shelved); // B219 C: skills on the player's shelf are mastered but take no slot (the card is built without them)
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
  if ((evidence.min || 0) >= MIN_EVIDENCE_MINUTES) {
    next.form = [...next.form, { ...evidence }].slice(-FORM_KEEP);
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
      if (!canRetainSkill(card, rule.skillId)) continue;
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
