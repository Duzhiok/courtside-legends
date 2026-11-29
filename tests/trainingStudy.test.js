/**
 * Skills M3b: studying a move in the offline Training Camp (My Team cards, gold). The target list, the price (the session's XP goes into
 * the move, none into an attribute), stable progress that persists, the learn / cap rules, the rare insight on the target, old sessions
 * unchanged, and what the screen shows. The camp's existing economy (gold, durations, slots, tier caps, the random breakthrough) is
 * reused as it was; every test that makes learning possible also proves what it still cannot do.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const camp = await import("../js/data/trainingCamp.js");
const rules = await import("../js/data/trainingRules.js");
const { resolvePlayers } = await import("../js/data/account.js");
const { seasonToCard, overall } = await import("../js/data/players.js");
const view = await import("../js/ui/trainingView.js");

const { STUDY_NEED, DURATIONS } = rules;
const HOUR = 3600 * 1000;
const T0 = Date.UTC(2026, 10, 24, 22, 0);
const noSave = () => {};

function card(id, over = {}) {
  return {
    id, bref: id, season: 2000, name: id, team: "DEN", pos: "SF", age: 27, heightCm: 201,
    ovr2k: 72, ratingSource: "anchor", skills: [], speed: 70, strength: 65, stamina: 70, block: 60,
    three: 70, mid: 62, paint: 62, pass: 65, iq: 65, rebound: 55, defense: 60, steal: 55, scoring: 65, clutch: 60,
    intangibles: { winningImpact: 70, ceiling: 60, systemAdapt: 60, composure: 55, chemistryMagnet: 55 },
    ...over,
  };
}
const POOL = Array.from({ length: 6 }, (_, i) => card(`c${i}`));
POOL.push(card("weak", { three: 40, mid: 40, scoring: 40 }));
const opts = (now, extra = {}) => ({ now, pool: POOL, save: noSave, ...extra });
const account = (gold = 5000) => ({ id: "acc-1", playerIds: POOL.map((p) => p.id), cardMods: {}, gold });
const choice = (playerId, over = {}) => ({ playerId, campId: "shooting", attr: "three", durationId: "fullDay", ...over });
const targetsOf = (acc, id = "c0") => camp.studyTargets(acc, id, "shooting", POOL);
const trainingOfCard = (acc, id) => acc.cardMods?.[id]?.training || {};
/** Start a study session, advance past its end, claim it. */
function studyOnce(acc, playerId, skill, durationId = "warmup", now = T0) {
  const s = camp.startTraining(acc, choice(playerId, { skill, durationId }), opts(now));
  return camp.claimTraining(acc, s.id, opts(now + 8 * 24 * HOUR));
}

test("1. targets: the moves this card could learn in this camp; never an owned move, never below the gate, never past the tier cap", () => {
  const acc = account();
  const targets = targetsOf(acc);
  assert.ok(targets.length >= 2, `a 70-three card has several moves to study (got ${targets.length})`);
  assert.equal(new Set(targets).size, targets.length, "each move once");
  const owned = camp.studyTargets({ ...acc, cardMods: { c0: { merges: 0, skills: [targets[0]] } } }, "c0", "shooting", POOL);
  assert.ok(!owned.includes(targets[0]), "a move the card already has is not a target");
  assert.deepEqual(camp.studyTargets(acc, "weak", "shooting", POOL), [], "three 40 is under the camp's gate (65)");
  const full = { ...acc, cardMods: { c0: { merges: 0, skills: [], training: { attrs: {}, xp: {}, skills: ["x1", "x2", "x3"] } } } };
  assert.deepEqual(camp.studyTargets(full, "c0", "shooting", POOL), [], "a common card holds 3 trained skills: nothing left to study");
  assert.deepEqual(camp.studyTargets({ ...acc, playerIds: [] }, "c0", "shooting", POOL), [], "a card he does not own");
  assert.deepEqual(camp.studyTargets(acc, "c0", "no-such-camp", POOL), []);
  assert.deepEqual(camp.studyTargets(acc, "nobody", "shooting", POOL), []);
});

test("2. starting a study: the camp's own price, XP diverted from the attribute, a bad target refused without spending gold", () => {
  const acc = account(1000);
  const [skill] = targetsOf(acc);
  const s = camp.startTraining(acc, choice("c0", { skill }), opts(T0));
  assert.equal(acc.gold, 1000 - DURATIONS.fullDay.cost, "the same gold as any fullDay session");
  assert.equal(s.completesAt - s.startedAt, 24 * HOUR, "the same time");
  assert.deepEqual([s.skill, s.xp, s.skillXp], [skill, 0, DURATIONS.fullDay.xp], "the session's XP goes into the move, none into an attribute");
  const plain = camp.startTraining(acc, choice("c1"), opts(T0));
  assert.deepEqual([plain.skill, plain.xp, plain.skillXp], [null, DURATIONS.fullDay.xp, 0], "no target: exactly the old session");
  const before = account(1000);
  assert.throws(() => camp.startTraining(before, choice("c0", { skill: "not_a_move" }), opts(T0)), /学不了/);
  assert.throws(() => camp.startTraining(before, choice("weak", { skill }), opts(T0)), /学不了/, "under the gate");
  assert.equal(before.gold, 1000, "a refused study costs nothing");
  assert.equal(camp.startBlocker(before, choice("c0", { skill: "not_a_move" }), { pool: POOL }).en, "That move can't be studied right now");
  assert.equal(camp.startBlocker(before, choice("c0", { skill }), { pool: POOL }), null);
});

test("3. a study claim banks progress, adds NO attribute XP, persists, and is tracked per move", () => {
  const acc = account();
  const [a, b] = targetsOf(acc);
  const r = studyOnce(acc, "c0", a, "fullDay");
  assert.deepEqual([r.studied.skillId, r.studied.progress, r.studied.need, r.studied.learned, r.studied.insight], [a, 100, STUDY_NEED, false, false]);
  assert.equal(r.gained, 0);
  assert.deepEqual(trainingOfCard(acc, "c0").attrs, { three: 0 }, "no attribute grew during a study");
  assert.deepEqual(trainingOfCard(acc, "c0").xp, { three: 0 }, "and none banked either");
  assert.deepEqual(trainingOfCard(acc, "c0").progress, { [a]: 100 }, "the progress is on the card");
  studyOnce(acc, "c0", a, "warmup", T0 + 20 * 24 * HOUR);
  studyOnce(acc, "c0", b, "warmup", T0 + 40 * 24 * HOUR);
  assert.deepEqual(trainingOfCard(acc, "c0").progress, { [a]: 110, [b]: 10 }, "each move keeps its own progress; switching target loses nothing");
  assert.equal(r.skillId, null, "100 of 1200 is not a skill");
});

test("4. LEARNING: at STUDY_NEED the card learns it, stably; the progress record goes; it never overshoots; it shows on the card", () => {
  const acc = account();
  const [skill] = targetsOf(acc);
  acc.cardMods = { c0: { merges: 0, skills: [], training: { attrs: {}, xp: {}, skills: [], progress: { [skill]: STUDY_NEED - 15 } } } };
  const short = studyOnce(acc, "c0", skill, "warmup"); // +10: 1195, one short of the finish line
  assert.equal(short.studied.progress, STUDY_NEED - 5);
  assert.equal(short.skillId, null, "1195 of 1200: not yet (and no random luck involved: the chance of a warm-up is 0)");
  const done = studyOnce(acc, "c0", skill, "warmup", T0 + 20 * 24 * HOUR);
  assert.equal(done.skillId, skill);
  assert.deepEqual([done.studied.learned, done.studied.insight], [true, false], "learned by progress, not by luck");
  const t = trainingOfCard(acc, "c0");
  assert.deepEqual(t.skills, [skill]);
  assert.ok(!(skill in (t.progress || {})), "a learned move needs no progress record");
  assert.ok(acc.cardMods.c0.skills.includes(skill));
  const [resolved] = resolvePlayers(["c0"], acc, POOL);
  assert.ok(resolved.skills.includes(skill), "the card in a game really has it");
  assert.ok(!targetsOf(acc).includes(skill), "and it is no longer a target");
  assert.ok(Math.max(...Object.values(t.progress || { x: 0 })) <= STUDY_NEED, "progress never exceeds the need");
});

test("5. the tier's skill cap and the gate still rule: a full study cannot learn past them, and keeps its progress", () => {
  const acc = account();
  const [skill] = targetsOf(acc);
  acc.cardMods = { c0: { merges: 0, skills: [], training: { attrs: {}, xp: {}, skills: [], progress: { [skill]: STUDY_NEED - 5 } } } };
  const s = camp.startTraining(acc, choice("c0", { skill, durationId: "warmup" }), opts(T0));
  // while it runs, the card gains its 3 trained skills some other way (the common-tier cap)
  acc.cardMods.c0.training.skills = ["y1", "y2", "y3"];
  const r = camp.claimTraining(acc, s.id, opts(T0 + 8 * 24 * HOUR));
  assert.equal(r.skillId, null, "the cap is full: it cannot learn a fourth");
  assert.equal(r.studied.learned, false);
  assert.equal(r.studied.progress, STUDY_NEED, "the progress is kept, full and waiting");
  assert.deepEqual(trainingOfCard(acc, "c0").skills, ["y1", "y2", "y3"]);
  assert.equal(trainingOfCard(acc, "c0").progress[skill], STUDY_NEED);
});

test("6. the rare insight: on a card that was studying a move, a lucky roll lands on THAT move, never another", () => {
  const acc = account(100000);
  const targets = targetsOf(acc);
  const [skill] = targets;
  let landed = 0;
  for (let n = 0; n < 24; n++) {
    const a = account(100000);
    const s = camp.startTraining(a, choice("c0", { skill, durationId: "elite" }), opts(T0 + n * 1000));
    a.training.sessions[0] = { ...a.training.sessions[0], skillChance: 1, seed: 1000 + n * 7919 };
    const r = camp.claimTraining(a, s.id, opts(T0 + 20 * 24 * HOUR));
    assert.equal(r.skillId, skill, `seed ${n}: the insight is the studied move`);
    assert.deepEqual([r.studied.learned, r.studied.insight], [true, true]);
    landed += 1;
  }
  assert.equal(landed, 24);
  assert.ok(targets.length >= 2, "(there were other moves it could have drawn: it chose the target on purpose)");
  const none = account();
  const s0 = camp.startTraining(none, choice("c0", { durationId: "elite" }), opts(T0));
  none.training.sessions[0] = { ...none.training.sessions[0], skillChance: 1, seed: 12345 };
  const r0 = camp.claimTraining(none, s0.id, opts(T0 + 20 * 24 * HOUR));
  assert.ok(targets.includes(r0.skillId), "no target: the old random draw, from the camp's own list");
  assert.equal(r0.studied, null);
  // a studied move that cannot be drawn (not in the list any more) falls back to the old behaviour instead of failing
  const unlucky = account();
  const su = camp.startTraining(unlucky, choice("c0", { skill, durationId: "elite" }), opts(T0));
  unlucky.training.sessions[0] = { ...unlucky.training.sessions[0], skillChance: 0 };
  const ru = camp.claimTraining(unlucky, su.id, opts(T0 + 20 * 24 * HOUR));
  assert.equal(ru.skillId, null, "chance 0 and progress far from full: nothing");
});

test("7. old sessions (saved before M3b) claim exactly as before; a study session is fixed at start like any other", () => {
  const acc = account();
  const s = camp.startTraining(acc, choice("c0"), opts(T0));
  const { skill: _s, skillXp: _x, ...old } = acc.training.sessions[0];
  acc.training.sessions[0] = old; // the shape an old save has: no `skill`, no `skillXp`
  const r = camp.claimTraining(acc, s.id, opts(T0 + 2 * 24 * HOUR));
  assert.equal(r.studied, null);
  assert.equal(r.skillXp, 0);
  assert.ok(r.gained > 0 || trainingOfCard(acc, "c0").xp.three > 0, "the attribute XP landed as ever");
  const [skill] = targetsOf(account());
  const a = account();
  const b = account();
  const sa = camp.startTraining(a, choice("c0", { skill, durationId: "intensive" }), opts(T0));
  b.training = JSON.parse(JSON.stringify(a.training));
  b.gold = a.gold;
  const ra = camp.claimTraining(a, sa.id, opts(T0 + 5 * 24 * HOUR));
  const rb = camp.claimTraining(b, sa.id, opts(T0 + 5 * 24 * HOUR));
  assert.deepEqual({ ...ra, claimedAt: 0 }, { ...rb, claimedAt: 0 }, "two copies of the save, the same result");
});

test("8. cancelling a study refunds like any session and banks nothing", () => {
  const acc = account(1000);
  const [skill] = targetsOf(acc);
  const s = camp.startTraining(acc, choice("c0", { skill }), opts(T0));
  const { refund } = camp.cancelTraining(acc, s.id, opts(T0 + 1000));
  assert.equal(refund, DURATIONS.fullDay.cost, "inside the first 5%: full refund");
  assert.equal(acc.gold, 1000);
  assert.deepEqual(trainingOfCard(acc, "c0"), {}, "no progress was banked");
});

const ctx = (lang = "zh", now = T0) => ({ now, pool: POOL, lang });

test("9. the form: a study row with each move's progress, attributes hidden while studying, the price said plainly, English without Chinese", () => {
  const acc = account();
  const [a] = targetsOf(acc);
  acc.cardMods = { c0: { merges: 0, skills: [], training: { attrs: {}, xp: {}, skills: [], progress: { [a]: 300 } } } };
  const sel = (over = {}) => ({ playerId: "c0", campId: "shooting", attr: "three", durationId: "fullDay", skill: "", ...over });
  const idle = view.formHtml(acc, sel(), ctx());
  assert.match(idle, /data-tc-study/);
  assert.match(idle, new RegExp(`data-tc-skill="${a}"[^>]*>✦ [^<]* 300/${STUDY_NEED}<`), "the saved progress shows on the move");
  assert.match(idle, /data-tc-attr="three"/, "while training an attribute its chips are there");
  assert.match(idle, /学习一个动作：这次训练的经验全部变成学习进度（满 1200 学会），不再加属性/);
  const studying = view.formHtml(acc, sel({ skill: a }), ctx());
  assert.ok(!/data-tc-attr=/.test(studying), "studying: no attribute to pick");
  assert.match(studying, new RegExp(`data-tc-skill="${a}"`));
  assert.match(studying, new RegExp(`学习 \\+100/${STUDY_NEED}`), "each duration says what it adds to the move");
  assert.ok(!new RegExp(`✦ \\+100/${STUDY_NEED}`).test(studying), "the study progress does not reuse the ✦ that means 'insight chance' on the same card");
  assert.match(studying, /✦ 百分比是顿悟概率/, "and the insight chance is explained");
  assert.match(studying, /class="tc-chip on" data-tc-skill="[^"]+"/, "the studied move is the selected chip");
  assert.match(studying, /data-tc-skill-desc>✦ [^<：]+：[^<]{4,}</, "the selected move says what it does: a player never studies blind");
  assert.ok(!/data-tc-skill-desc/.test(idle), "nothing selected: no description");
  const enDesc = view.formHtml(acc, sel({ skill: a }), ctx("en")).match(/data-tc-skill-desc>([^<]*)</)[1];
  assert.ok(enDesc.length > 8 && !/[\u4e00-\u9fff\uff1a]/.test(enDesc), `the English description is English, half-width colon included: ${enDesc}`);
  assert.match(enDesc, /^✦ [^:]+: \S/, "English: 'name: text' with a half-width colon");
  const en = view.formHtml(acc, sel({ skill: a }), ctx("en"));
  assert.match(en, /study \+100\/1200/);
  const enStudy = en.slice(en.indexOf("data-tc-study"), en.indexOf("tc-durs"));
  assert.ok(enStudy.length > 150 && !/[\u4e00-\u9fff]/.test(enStudy), "the English study row has no Chinese");
  assert.ok(!/data-tc-study/.test(view.formHtml(acc, sel({ playerId: "weak" }), ctx())), "a card under the gate: no study row at all");
  assert.ok(!/data-tc-study/.test(view.formHtml(acc, sel({ playerId: "" }), ctx())), "no player picked: none");
  assert.match(view.formHtml(acc, sel({ skill: "not_a_move" }), ctx()), /data-tc-attr="three"/, "a stale target is treated as 'train an attribute'");
});

test("10. the slot card and the log: what is being studied, the progress, learned / insight", () => {
  const acc = account();
  const [a] = targetsOf(acc);
  camp.startTraining(acc, choice("c0", { skill: a }), opts(T0));
  const slots = view.slotsHtml(acc, ctx());
  assert.match(slots, /✦ 学习进度 \+100/);
  assert.ok(!/\+0 XP/.test(slots), "a study never advertises '+0 XP'");
  const claimed = studyOnce(account(), "c1", a, "fullDay");
  const log = (r, lang) => view.logHtml({ training: { sessions: [], log: [r] } }, { pool: POOL, lang });
  assert.match(log(claimed, "zh"), new RegExp(`✦ [^ ]+ 100/${STUDY_NEED} \\(\\+100 学习进度\\)`));
  assert.match(log({ ...claimed, studied: { ...claimed.studied, learned: true, insight: true } }, "zh"), /已学会.*顿悟！/);
  assert.match(log({ ...claimed, studied: { ...claimed.studied, learned: true } }, "en"), /learned \(\+100 study\)/);
  assert.ok(!/[\u4e00-\u9fff]/.test(log({ ...claimed, studied: { ...claimed.studied, learned: true, insight: true } }, "en").replace(/<b[^>]*>.*?<\/b>/g, "")), "English log: no Chinese");
});

test("11. not an empty feature: on the real card pool, almost every card a collector would train has something to study", () => {
  const rows = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
  const cards = [];
  for (let i = 0; i < rows.length; i += 23) {
    const c = seasonToCard(rows[i]);
    if (c && overall(c) >= 70) cards.push(c);
  }
  assert.ok(cards.length > 200, `a real sample (${cards.length})`);
  const pool = cards;
  const acc = { id: "a", playerIds: cards.map((c) => c.id), cardMods: {}, gold: 0 };
  const withTarget = cards.filter((c) => Object.keys(rules.CAMPS).some((campId) => camp.studyTargets(acc, c.id, campId, pool).length > 0));
  assert.ok(withTarget.length / cards.length >= 0.8, `${withTarget.length}/${cards.length} cards have a target in some camp (measured 96%)`);
});
