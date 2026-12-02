/**
 * Skills M3a: skill study (Player Reborn, career fragments). The ledger, the targets, the two effects (awakening needs one game fewer;
 * practised proficiency XP x1.5), the one settlement of a real game, and what the screen says. Studying creates no evidence and grants
 * no move: every test that "helps" a player also proves what it does NOT relax.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornState, buildPlayerCard } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { fragmentLedger, seasonResetFragments } from "../js/reborn/fragments.js";
import {
  STUDY_COST, STUDY_QUALIFYING, STUDY_XP_MULTIPLIER, activeStudy, buyStudy, studyBlocker, studyTargets,
} from "../js/reborn/study.js";
import { levelUps, addGameXp } from "../js/reborn/proficiency.js";
import { settleSkills } from "../js/reborn/skillSettle.js";
import { loadoutOf } from "../js/reborn/loadout.js";
import {
  awakenedSkillIds, createAwakeningState, progressFor, recordGame, studyableRules,
} from "../js/career/player/signatureAwakening.js";
import { fragmentsPanelHtml, fragmentsReportLines, studyClick } from "../js/ui/reborn/fragmentsView.js";
import { levelUpBannerHtml } from "../js/ui/reborn/loadoutView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
// A card that passes dream_shake's rating gate (paint >= 66 and a big) but does not own it; fadeaway's gate (mid >= 64) is NOT met.
const CARD = { skills: [], paint: 80, strength: 70, mid: 40, playPos: "C" };
const owning = (...skills) => ({ ...CARD, skills });
const run = (fragments = 5, extra = {}) => ({ player: { fragments: { balance: fragments, history: [] }, awakening: createAwakeningState(1997), ...extra } });
// One qualifying dream_shake game (>= 2 self-made paint makes, 30 min) and a key game (>= 3).
const qualifying = (game, makes = 2) => ({ game, season: 1997, min: 30, paintSelfMade: makes, paintSelfAtt: makes + 1 });

test("1. an old save has no study; the ledger keeps it; a new season clears it like the other weekly buys", () => {
  assert.equal(fragmentLedger({ player: { fragments: { balance: 3 } } }).studyWeek, null);
  assert.equal(activeStudy({ player: {} }, 3), null);
  const bought = buyStudy(run(), 3, CARD, "dream_shake");
  assert.deepEqual(fragmentLedger(bought), { ...fragmentLedger(bought), balance: 3, studyWeek: 3, studySkill: "dream_shake", studyKind: "learn" });
  const reset = seasonResetFragments(bought);
  assert.deepEqual([reset.studyWeek, reset.studySkill, reset.studyKind], [null, null, null], "week numbers restart: last season's study must not count");
  assert.equal(reset.balance, 3, "the balance carries over");
  assert.equal(fragmentLedger({ player: { fragments: { studyKind: "bogus", studyWeek: "x" } } }).studyKind, null, "garbage is no study");
});

test("2. targets: a move he HAS to sharpen, a move he could awaken to go for; never one he cannot", () => {
  const t = studyTargets(run(), owning("fadeaway"));
  assert.deepEqual(t.practice, ["fadeaway"], "sharpen: his own offensive signature moves");
  assert.ok(t.learn.includes("dream_shake"), "dream_shake: gate met, not owned");
  assert.ok(!t.learn.includes("fadeaway"), "never a move he already owns");
  assert.ok(!t.learn.includes("stepback"), "stepback: three 40 does not clear its gate, so a study would be wasted fragments");
  assert.ok(!studyTargets(run(), { ...CARD, paint: 50 }).learn.includes("dream_shake"), "gate not met: no study");
  const waiting = { player: { awakening: { ...createAwakeningState(1997), ready: [{ skillId: "dream_shake", evidence: {} }] } } };
  assert.ok(!studyTargets(waiting, CARD).learn.includes("dream_shake"), "already waiting to awaken: nothing to study");
  assert.deepEqual(studyTargets(run(), null), { practice: [], learn: [] }, "no card: nothing, and no throw");
  assert.deepEqual(studyableRules(undefined, undefined), [], "a missing record is not a crash");
});

test("3. buying: STUDY_COST fragments, once a week, only a real target, input untouched, one study only", () => {
  const before = run(5);
  const after = buyStudy(before, 4, owning("fadeaway"), "fadeaway");
  assert.equal(STUDY_COST, 2);
  assert.equal(fragmentLedger(after).balance, 3);
  assert.equal(fragmentLedger(after).studyKind, "practice", "a move he has is practice");
  assert.equal(fragmentLedger(before).balance, 5, "the input is never mutated");
  assert.equal(studyBlocker(after, 4, owning("fadeaway"), "dream_shake"), "already", "one a week");
  assert.equal(studyBlocker(after, 5, owning("fadeaway"), "fadeaway"), null, "next week it is open again");
  assert.equal(studyBlocker(run(1), 4, CARD, "dream_shake"), "short");
  assert.equal(studyBlocker(run(), 4, CARD, "stepback"), "bad-target");
  assert.equal(studyBlocker(run(), 4, CARD, "not_a_skill"), "bad-target");
  assert.equal(studyBlocker(run(), 0, CARD, "dream_shake"), "no-week");
  assert.throws(() => buyStudy(run(), 4, CARD, "stepback"), /bad-target/);
  assert.deepEqual(activeStudy(after, 4), { skillId: "fadeaway", kind: "practice" });
  assert.equal(activeStudy(after, 5), null, "a study lasts exactly its week");
});

test("4. GO FOR A NEW MOVE: with a study the move awakens on one fewer qualifying game, and ONLY that move", () => {
  assert.equal(STUDY_QUALIFYING, 2);
  const play = (study, games, card = CARD) => {
    let state = createAwakeningState(1997);
    let out;
    for (const g of games) { out = recordGame(state, { evidence: g, card, study }); state = out.state; }
    return { state, out };
  };
  const two = [qualifying(1, 2), qualifying(2, 3)]; // game 2 is also the key game (3 makes)
  assert.equal(play(null, two).state.awakened.length, 0, "without a study two games are not enough (3 needed)");
  assert.equal(play("dream_shake", two).state.awakened.map((a) => a.skillId).join(), "dream_shake", "with the study, two are");
  assert.equal(play("fadeaway", two).state.awakened.length, 0, "studying a DIFFERENT move relaxes nothing for this one");
  assert.equal(play("dream_shake", [qualifying(1, 2), qualifying(2, 2)]).state.awakened.length, 0, "the KEY game is still required (no game with 3+)");
  assert.equal(play("dream_shake", [qualifying(1, 2)]).state.awakened.length, 0, "one game is never enough");
  assert.equal(play("dream_shake", [{ ...qualifying(1, 3), min: 6 }, { ...qualifying(2, 3), min: 6 }]).state.awakened.length, 0, "under 8 minutes is not evidence, studied or not");
  const lowGate = play("dream_shake", two, { ...CARD, paint: 60 });
  assert.equal(lowGate.state.awakened.length, 0, "the rating gate still holds: he cannot study his way past it");
  const p = progressFor(createAwakeningState(1997), CARD, "dream_shake").find((r) => r.skillId === "dream_shake");
  assert.deepEqual([p.needed, p.studying], [2, true]);
  const other = progressFor(createAwakeningState(1997), CARD, "dream_shake").find((r) => r.skillId === "fadeaway");
  assert.deepEqual([other.needed, other.studying], [3, false], "every other move still shows 3");
});

test("5. SHARPEN A MOVE: a week of practice is x1.5 XP on that one move only; a study for a new move multiplies nothing", () => {
  assert.equal(STUDY_XP_MULTIPLIER, 1.5);
  const sig = { dream_shake: { u: 2, m: 1 }, fadeaway: { u: 2, m: 1 } };
  assert.deepEqual(addGameXp({}, sig), { dream_shake: 5, fadeaway: 5 });
  assert.deepEqual(addGameXp({}, sig, { skillId: "dream_shake", multiplier: 1.5 }), { dream_shake: 8, fadeaway: 5 }, "5 x 1.5 = 7.5 rounds to 8, the other move is untouched");
  assert.equal(addGameXp({}, { dream_shake: { u: 2, m: 2 } }, { skillId: "dream_shake", multiplier: 1.5 }).dream_shake, 9, "the per-game cap scales with it: 6 x 1.5");
  assert.equal(addGameXp({}, { dream_shake: { u: 50, m: 50 } }, { skillId: "dream_shake", multiplier: 1.5 }).dream_shake, 9, "still capped: no farming a game");
  assert.equal(addGameXp({}, sig, { skillId: "dream_shake", multiplier: 1 }).dream_shake, 5, "a multiplier of 1 is no boost");
  assert.equal(addGameXp({ dream_shake: 1499 }, { dream_shake: { u: 2, m: 2 } }, { skillId: "dream_shake", multiplier: 1.5 }).dream_shake, 1500, "the top level still caps");
});

const reborn = (xp, awakening = createAwakeningState(1997)) => ({ player: { awakening, loadout: { version: 1, equipped: ["dream_shake"], known: ["dream_shake"], stats: {}, xp, settled: [] }, fragments: { balance: 5, history: [] } } });
const cardFor = (r) => ({ ...CARD, skills: ["dream_shake", ...awakenedSkillIds(r.player.awakening)].filter((v, i, a) => a.indexOf(v) === i) });
const game = (id, study, sig = { dream_shake: { u: 2, m: 1 } }) => ({ gameId: id, year: 1997, game: 1, line: { min: 30, zones: { sig } }, ...(study ? { study } : {}) });

test("6. settling a game: practice multiplies XP once per game; the study is the REPORT's (the week it was played), not today's", () => {
  const plain = reborn({});
  settleSkills(plain, game("g1"), cardFor);
  assert.equal(plain.player.loadout.xp.dream_shake, 5);
  const practised = reborn({});
  settleSkills(practised, game("g1", { skillId: "dream_shake", kind: "practice" }), cardFor);
  assert.equal(practised.player.loadout.xp.dream_shake, 8);
  settleSkills(practised, game("g1", { skillId: "dream_shake", kind: "practice" }), cardFor);
  assert.equal(practised.player.loadout.xp.dream_shake, 8, "the same game twice settles once");
  const learner = reborn({});
  settleSkills(learner, game("g1", { skillId: "dream_shake", kind: "learn" }), cardFor);
  assert.equal(learner.player.loadout.xp.dream_shake, 5, "studying a NEW move gives no XP bonus to a move he has");
  const wrong = reborn({});
  settleSkills(wrong, game("g1", { skillId: "fadeaway", kind: "practice" }), cardFor);
  assert.equal(wrong.player.loadout.xp.dream_shake, 5, "practising another move boosts nothing here");
  assert.deepEqual(settleSkills(null, game("g1"), cardFor), { awakened: [], levelUps: [] }, "no run, no crash");
});

test("7. the level-up moment: reported when XP crosses a threshold, with the study counted, and never when it does not", () => {
  assert.deepEqual(levelUps({ dream_shake: 98 }, { dream_shake: 101 }), [{ skillId: "dream_shake", from: 1, to: 2 }]);
  assert.deepEqual(levelUps({ dream_shake: 5 }, { dream_shake: 10 }), [], "same level: nothing to announce");
  assert.deepEqual(levelUps({}, { dream_shake: 400 }), [{ skillId: "dream_shake", from: 1, to: 3 }], "two levels at once is one line");
  const r = reborn({ dream_shake: 96 });
  assert.deepEqual(settleSkills(r, game("g1"), cardFor).levelUps, [{ skillId: "dream_shake", from: 1, to: 2 }], "96 + 5 = 101");
  const stuck = reborn({ dream_shake: 96 });
  assert.deepEqual(settleSkills(stuck, game("g1", null, { dream_shake: { u: 1, m: 0 } }), cardFor).levelUps, [], "96 + 2 = 98: no level");
  // the study counts toward the level: 97 + 2 = 99 is still level 1, 97 + round(2 x 1.5) = 100 is level 2
  const lone = { dream_shake: { u: 1, m: 0 } };
  assert.deepEqual(settleSkills(reborn({ dream_shake: 97 }), game("g1", null, lone), cardFor).levelUps, [], "unboosted: 99, no level");
  assert.deepEqual(settleSkills(reborn({ dream_shake: 97 }), game("g1", { skillId: "dream_shake", kind: "practice" }, lone), cardFor).levelUps, [{ skillId: "dream_shake", from: 1, to: 2 }], "a week of practice carries it over the line");
});

test("8. a REAL Reborn game carries the week's study on its report, and its real counts settle through the same function", async () => {
  const r0 = createRebornState("m3a-a", ROWS);
  const base = { ...r0, player: { ...r0.player, awakening: { version: 1, season: 1997, form: [], ready: [], awakened: [{ skillId: "dream_shake", source: "awakened", game: 1, season: 1997, evidence: {} }] }, fragments: { balance: 5, history: [] } } };
  const season = buildSeason(base, ROWS);
  const cardOf = (r, y) => buildPlayerCard(r.identity, ROWS, { growth: r.player.growth, season: y, extraSkills: awakenedSkillIds(r.player.awakening) });
  const bought = buyStudy(base, 1, cardOf(base, season.year), "dream_shake");
  const { report, reborn: after } = await playGame(bought, season, ROWS, { participation: { getMode: () => "auto" } });
  assert.deepEqual(report.study, { skillId: "dream_shake", kind: "practice" }, "game 1 is week 1: the study rides on the report");
  const none = await playGame(base, buildSeason(base, ROWS), ROWS, { participation: { getMode: () => "auto" } });
  assert.equal(none.report.study, null, "no study bought: null, not undefined");
  const used = report.line.zones?.sig?.dream_shake;
  const settled = structuredClone(after);
  settleSkills(settled, report, cardOf);
  const xp = loadoutOf(settled.player).xp.dream_shake ?? 0;
  assert.equal(xp, used ? Math.round(Math.min(6, 2 * used.u + Math.min(used.m, used.u)) * 1.5) : 0, "the XP is x1.5 of the engine's own count");
});

test("9. the screen: the study block, what it says it does, the blockers, English without Chinese, and a click that buys", () => {
  const view = (r, week, card, lang) => fragmentsPanelHtml({ reborn: r, week, card, year: 1997, lang });
  const zh = view(run(), 2, owning("fadeaway"), "zh");
  assert.match(zh, /技能专项训练/);
  assert.match(zh, /每周一次，−2 碎片。不会直接给你技能，进度仍然要靠比赛/, "the one-line rule stays in view");
  assert.match(zh, /<details data-testid="study-rules"><summary>两种专项训练分别做什么<\/summary><p class="tiny">练已有的动作：本周熟练度经验 ×1\.5。冲击新动作：本周觉醒只需 2 场达标（关键表现和能力门槛不变）/, "the detail is folded");
  assert.ok(!/<details[^>]*\sopen/.test(zh), "folded by default: the buttons come first on a phone");
  assert.match(zh, /data-study="fadeaway"/);
  assert.match(zh, /data-study="dream_shake"/);
  assert.ok(!/data-study="stepback"/.test(zh), "no button for a move whose gate is not met");
  const en = view(run(), 2, owning("fadeaway"), "en");
  assert.match(en, /Sharpen a move you have/);
  assert.match(en, /Go for a new move/);
  const enStudy = en.slice(en.indexOf("<h4>Skill study</h4>"), en.indexOf("<h4>Legacy jersey</h4>"));
  assert.ok(enStudy.length > 200 && !/[\u4e00-\u9fff]/.test(enStudy), "the English study block shows no Chinese (a skill name included)");
  const on = view(buyStudy(run(), 2, owning("fadeaway"), "fadeaway"), 2, owning("fadeaway"), "zh");
  assert.match(on, /本周专项：.*（熟练度经验 ×1\.5）/);
  assert.ok(!/data-study="/.test(on), "bought: no more buttons this week");
  assert.match(view(buyStudy(run(), 2, CARD, "dream_shake"), 2, CARD, "en"), /Studying this week: Dream Shake \(awakening needs only 2 qualifying games\)/);
  assert.match(view(run(1), 2, CARD, "zh"), /需要 2 个碎片/, "short of fragments says so");
  assert.ok(!/data-study/.test(view(run(), 2, { ...CARD, paint: 40, strength: 40, rebound: 40, skills: [] }, "zh")), "no target at all: no study block");
  const click = (r, id) => studyClick({ target: { closest: () => ({ dataset: { study: id } }) } }, r, 2, CARD);
  assert.equal(fragmentLedger(click(run(), "dream_shake")).studyKind, "learn");
  assert.equal(click(run(), "stepback"), null, "a bad target buys nothing");
  assert.equal(studyClick({ target: { closest: () => null } }, run(), 2, CARD), null, "not a study click");
  assert.deepEqual(fragmentsReportLines({ study: { skillId: "dream_shake", kind: "learn" } }, "en"), ["This week's skill study: Dream Shake (awakening needs only 2 qualifying games)"]);
  assert.match(fragmentsReportLines({ study: { skillId: "dream_shake", kind: "practice" } }, "zh")[0], /本周技能专项：梦幻脚步（熟练度经验 ×1\.5）/);
  assert.deepEqual(fragmentsReportLines({ study: null }, "zh"), []);
});

test("10. the level-up banner: names the move, the levels and the new bonus, in both languages; nothing when nothing changed", () => {
  const zh = levelUpBannerHtml({ levelUps: [{ skillId: "dream_shake", from: 1, to: 2 }], lang: "zh" });
  assert.match(zh, /熟练度提升：梦幻脚步 Lv\.1 → Lv\.2 熟练 · 命中 \+1%/);
  const en = levelUpBannerHtml({ levelUps: [{ skillId: "dream_shake", from: 3, to: 5 }], lang: "en" });
  assert.match(en, /Proficiency up: Dream Shake Lv\.3 → Lv\.5 Legend · \+4% to make/);
  assert.ok(!/[\u4e00-\u9fff]/.test(en));
  assert.ok(!/data-skill=/.test(zh), "the banner must not reuse the loadout row's data-skill hook (a [data-skill=x] lookup would hit it first)");
  assert.equal(levelUpBannerHtml({ levelUps: [] }), "");
  assert.equal(levelUpBannerHtml({}), "");
  assert.ok(!/<img/.test(levelUpBannerHtml({ levelUps: [{ skillId: "<img src=x>", from: 1, to: 2 }], lang: "zh" })), "an odd id is escaped");
});
