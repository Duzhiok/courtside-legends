import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { loadSampleRoster } = await import("./helpers/sampleRoster.js");
const SAMPLE = await loadSampleRoster();
const { overall } = await import("../js/data/players.js");
const { resolvePlayers, applyCardMods } = await import("../js/data/account.js");
const { skillSlotsFull, SKILL_PACKS } = await import("../js/data/skills.js");
const { STAR_SKILL_RARITIES } = await import("../js/data/accountGacha.js");
const {
  BREAKTHROUGH_FALLBACK_RARITIES,
  BREAKTHROUGH_TIERS,
  breakthroughButtonHtml,
  breakthroughEligibility,
  breakthroughFootHtml,
  breakthroughOf,
  breakthroughPreview,
  breakthroughSkillOf,
  chooseBreakthroughSkill,
  exclusiveCandidates,
  performBreakthrough,
} = await import("../js/data/soulBreakthrough.js");
const { ownedDuelists, cardToDuelist } = await import("../js/duel/duelStore.js");
const { hostedSquad } = await import("../js/data/hostedPlay.js");

function card(id, ovr) {
  const [bref, season] = id.split("-");
  return {
    id, bref, season: Number(season), team: "DEN", pos: "C",
    ovr2k: ovr, ratingSource: "anchor", skills: [],
  };
}

const JORDAN_1996 = card("jordami01-1996", 99);
const LEBRON_2013 = card("jamesle01-2013", 99);
const MALONE_1989 = card("malonka01-1989", 88);
const RODMAN_1996 = card("rodmade01-1996", 82);
const WILLIS_1987 = card("willike02-1987", 72);
const WILLIS_1990 = card("willike02-1990", 70);
const POOL = [JORDAN_1996, LEBRON_2013, MALONE_1989, RODMAN_1996, WILLIS_1987, WILLIS_1990];
const FORM = [{ min: 30, pts: 12, reb: 8, ast: 2, stl: 1, blk: 1, tpm: 1, twoPm: 4 }];
const RNG0 = () => 0;

function account(extra = {}) {
  return { id: "acc-test", playerIds: [], cardMods: {}, gacha: { souls: {} }, ...extra };
}

/** Owns `c` at ★5 with a form record and exactly `price` souls of its person. */
function ready(c, souls = null, modExtra = {}) {
  const price = BREAKTHROUGH_TIERS[{ 99: "legend", 88: "allstar", 82: "elite", 72: "common", 70: "common" }[overall(c)] || "common"].price;
  return account({
    playerIds: [c.id],
    cardMods: { [c.id]: { merges: 5, form: FORM, skills: [], ...modExtra } },
    gacha: { souls: { [c.bref]: souls ?? price } },
  });
}

test("tier prices are spent exactly: legend 12 / all-star 8 / elite 5 / common 3", () => {
  const cases = [
    [JORDAN_1996, 12, "legend"],
    [MALONE_1989, 8, "allstar"],
    [RODMAN_1996, 5, "elite"],
    [WILLIS_1987, 3, "common"],
  ];
  for (const [c, price, tier] of cases) {
    const acc = ready(c);
    const r = performBreakthrough(acc, c.id, { pool: POOL, rng: RNG0, save: () => {}, now: () => 1700000000000 });
    assert.equal(r.duplicate, false);
    assert.equal(r.price, price, c.id);
    assert.equal(r.tier, tier, c.id);
    assert.equal(r.soulsLeft, 0, c.id);
    assert.equal(acc.gacha.souls[c.bref], 0);
    assert.equal(acc.cardMods[c.id].breakthrough.price, price);
    assert.equal(acc.cardMods[c.id].breakthrough.tier, tier);
    assert.equal(acc.cardMods[c.id].breakthrough.at, 1700000000000);
    assert.equal(acc.cardMods[c.id].breakthroughSkill, r.skillId);
    assert.equal(breakthroughSkillOf(acc, c.id), r.skillId);
  }
});

test("eligibility legs: stars, souls, cultivation each block with their own reason", () => {
  const notMax = ready(WILLIS_1987);
  notMax.cardMods["willike02-1987"].merges = 4;
  const e1 = breakthroughEligibility(notMax, WILLIS_1987, { pool: POOL });
  assert.equal(e1.eligible, false);
  assert.ok(e1.reasons.includes("stars"));

  const poor = ready(WILLIS_1987, 2);
  const e2 = breakthroughEligibility(poor, WILLIS_1987, { pool: POOL });
  assert.equal(e2.eligible, false);
  assert.ok(e2.reasons.includes("souls"));
  assert.equal(e2.soulsShort, 1);

  const untrained = ready(WILLIS_1987);
  untrained.cardMods["willike02-1987"] = { merges: 5, skills: [] };
  const e3 = breakthroughEligibility(untrained, WILLIS_1987, { pool: POOL });
  assert.equal(e3.eligible, false);
  assert.ok(e3.reasons.includes("cultivation"));

  assert.throws(() => performBreakthrough(notMax, WILLIS_1987.id, { pool: POOL, save: () => {} }), /★5/);
  assert.throws(() => performBreakthrough(poor, WILLIS_1987.id, { pool: POOL, save: () => {} }), /球魂不足/);
  assert.throws(() => performBreakthrough(untrained, WILLIS_1987.id, { pool: POOL, save: () => {} }), /培养记录/);
  // Nothing was spent by the failed attempts.
  assert.equal(notMax.gacha.souls.willike02, 3);
  assert.equal(poor.gacha.souls.willike02, 2);
  assert.equal(breakthroughOf(untrained, WILLIS_1987.id), null);
});

test("cultivation condition is ANY ONE record: form, growth, training, or epiphany alone suffices", () => {
  const kinds = [
    ["form", { form: FORM }],
    ["growth", { growth: { levels: 1, xp: 0, path: "shooter" } }],
    ["training", { training: { attrs: { three: 1 }, skills: [], progress: {} } }],
    ["epiphany", { epiphany: ["board_man"] }],
  ];
  for (const [kind, modExtra] of kinds) {
    const acc = account({
      playerIds: [WILLIS_1987.id],
      cardMods: { [WILLIS_1987.id]: { merges: 5, skills: [], ...modExtra } },
      gacha: { souls: { willike02: 3 } },
    });
    assert.equal(breakthroughEligibility(acc, WILLIS_1987, { pool: POOL }).eligible, true, kind);
    const r = performBreakthrough(acc, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => {} });
    assert.equal(r.duplicate, false, kind);
  }
  // No record at all: old saves stay "no record", never zero history.
  const bare = account({
    playerIds: [WILLIS_1987.id],
    cardMods: { [WILLIS_1987.id]: { merges: 5, skills: [] } },
    gacha: { souls: { willike02: 3 } },
  });
  assert.ok(breakthroughEligibility(bare, WILLIS_1987, { pool: POOL }).reasons.includes("cultivation"));
});

test("souls are person-locked: another person's banked souls never count", () => {
  const acc = ready(WILLIS_1987, 0);
  acc.gacha.souls.jordami01 = 100;
  const e = breakthroughEligibility(acc, WILLIS_1987, { pool: POOL });
  assert.equal(e.eligible, false);
  assert.ok(e.reasons.includes("souls"));
  assert.throws(() => performBreakthrough(acc, WILLIS_1987.id, { pool: POOL, save: () => {} }), /球魂不足/);
  assert.equal(acc.gacha.souls.jordami01, 100, "the other person's souls are untouched");
});

test("skill grant: real exclusive signature first, fresh over already-owned", () => {
  const jordan = resolvePlayers([JORDAN_1996.id], account(), POOL)[0];
  assert.deepEqual(exclusiveCandidates(jordan).slice(0, 2), ["god_mode", "fadeaway"]);
  const pick = chooseBreakthroughSkill(jordan, { rng: RNG0 });
  assert.equal(pick.id, "god_mode");
  assert.equal(pick.source, "exclusive");
  assert.equal(pick.alreadyOwned, false);
  assert.ok(pick.desc.length > 0, "the preview carries the effect text");

  // Season signature outranks the person's list.
  const howard = { id: "howardw01-2008", bref: "howardw01", season: 2008, team: "ORL", pos: "C", skills: [] };
  assert.equal(chooseBreakthroughSkill(howard, { rng: RNG0 }).id, "poster_slam");

  // Aura-only person: the aura is the exclusive grant.
  const kidd = { id: "kiddja01-2003", bref: "kiddja01", season: 2003, team: "NJN", pos: "PG", skills: [] };
  const auraPick = chooseBreakthroughSkill(kidd, { rng: RNG0 });
  assert.equal(auraPick.id, "mind_unlock");
  assert.equal(auraPick.source, "exclusive");

  // Prefers a signature the card does not already have…
  const hasGod = { ...jordan, skills: ["god_mode"] };
  assert.equal(chooseBreakthroughSkill(hasGod, { rng: RNG0 }).id, "fadeaway");
  // …and when the card holds them all, records the first (already effective) instead of inventing one.
  const hasAll = { ...jordan, skills: ["god_mode", "fadeaway", "clutch_killer", "ankle_breaker", "mid_maestro"] };
  const allPick = chooseBreakthroughSkill(hasAll, { rng: RNG0 });
  assert.equal(allPick.id, "god_mode");
  assert.equal(allPick.alreadyOwned, true);
});

test("skill grant fallback: no signature -> ★5 gift pool only, deterministic", () => {
  // S3 supersedes this: a card with no exclusive and no style match now
  // takes tier 3 (compatible pool) before the gift pool — Willis keeps
  // iron_lungs, the first retainable signature in SKILL_PACKS order.
  // The gift pool itself only fires when nothing is retainable; that
  // path is pinned in tests/soulBreakthroughS3.test.js.
  assert.deepEqual(exclusiveCandidates(WILLIS_1987), []);
  const willis = resolvePlayers([WILLIS_1987.id], account(), POOL)[0];
  const pick = chooseBreakthroughSkill(willis, { rng: RNG0 });
  assert.equal(pick.source, "compatible");
  assert.equal(pick.id, "iron_lungs");
  assert.equal(chooseBreakthroughSkill(willis, { rng: RNG0 }).id, pick.id, "same rng, same grant");
  // The fallback pool is exactly the ★5 gift pool — pinned, not a second copy.
  assert.deepEqual([...BREAKTHROUGH_FALLBACK_RARITIES].sort(), [...STAR_SKILL_RARITIES].sort());
});

test("atomic + idempotent settlement: double-call and refresh re-settle spend once", () => {
  const acc = ready(WILLIS_1987);
  let saves = 0;
  const first = performBreakthrough(acc, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => { saves += 1; } });
  assert.equal(first.duplicate, false);
  assert.equal(saves, 1);
  assert.equal(acc.breakthroughLog.length, 1);
  assert.deepEqual(acc.breakthroughLog[0], {
    cardId: WILLIS_1987.id, bref: "willike02", skillId: first.skillId, tier: "common", price: 3, at: first.at,
  });

  // Double-click: same result, no second spend, no second save, no second log row.
  const second = performBreakthrough(acc, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => { saves += 1; } });
  assert.equal(second.duplicate, true);
  assert.equal(second.skillId, first.skillId);
  assert.equal(acc.gacha.souls.willike02, 0);
  assert.equal(acc.breakthroughLog.length, 1);
  assert.equal(saves, 1);

  // Refresh: reload the account from storage bytes and settle again.
  const reloaded = JSON.parse(JSON.stringify(acc));
  const third = performBreakthrough(reloaded, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => { saves += 1; } });
  assert.equal(third.duplicate, true);
  assert.equal(reloaded.gacha.souls.willike02, 0);
  assert.equal(reloaded.breakthroughLog.length, 1);
  assert.equal(saves, 1);
});

test("same person, different season cards break through independently", () => {
  const acc = account({
    playerIds: [WILLIS_1987.id, WILLIS_1990.id],
    cardMods: {
      [WILLIS_1987.id]: { merges: 5, form: FORM, skills: [] },
      [WILLIS_1990.id]: { merges: 5, form: FORM, skills: [] },
    },
    gacha: { souls: { willike02: 6 } },
  });
  const a = performBreakthrough(acc, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => {} });
  const b = performBreakthrough(acc, WILLIS_1990.id, { pool: POOL, rng: RNG0, save: () => {} });
  assert.equal(a.duplicate, false);
  assert.equal(b.duplicate, false);
  assert.equal(acc.gacha.souls.willike02, 0);
  assert.equal(acc.breakthroughLog.length, 2);
  assert.ok(breakthroughOf(acc, WILLIS_1987.id));
  assert.ok(breakthroughOf(acc, WILLIS_1990.id));
  // One card's breakthrough never marks the other.
  const solo = account({
    playerIds: [WILLIS_1987.id, WILLIS_1990.id],
    cardMods: {
      [WILLIS_1987.id]: { merges: 5, form: FORM, skills: [] },
      [WILLIS_1990.id]: { merges: 5, form: FORM, skills: [] },
    },
    gacha: { souls: { willike02: 3 } },
  });
  performBreakthrough(solo, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => {} });
  assert.equal(breakthroughOf(solo, WILLIS_1990.id), null);
});

test("Q7 additive: the ★5 gift is kept, nothing owned is overwritten, no skill takes effect twice", () => {
  const acc = ready(WILLIS_1987, 3, { skills: ["iron_lungs"], starSkill: "iron_lungs" });
  const ovrBefore = overall(resolvePlayers([WILLIS_1987.id], acc, POOL)[0]);
  const r = performBreakthrough(acc, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => {} });
  assert.equal(acc.cardMods[WILLIS_1987.id].starSkill, "iron_lungs", "★5 gift untouched");
  assert.ok(acc.cardMods[WILLIS_1987.id].skills.includes("iron_lungs"));
  assert.notEqual(r.skillId, "iron_lungs", "the grant never duplicates an owned skill");
  const resolved = resolvePlayers([WILLIS_1987.id], acc, POOL)[0];
  assert.ok(resolved.skills.includes("iron_lungs"));
  assert.ok(resolved.skills.includes(r.skillId));
  assert.equal(resolved.skills.filter((s) => s === r.skillId).length, 1, "the granted skill appears exactly once");
  assert.equal(resolved.breakthroughSkill, r.skillId);
  assert.equal(overall(resolved), ovrBefore, "no OVR increase");
  // A card that already holds the granted signature still shows it exactly once.
  const jAcc = ready(JORDAN_1996);
  jAcc.cardMods[JORDAN_1996.id].skills = [];
  const jr = performBreakthrough(jAcc, JORDAN_1996.id, { pool: POOL, rng: RNG0, save: () => {} });
  assert.equal(jr.skillId, "god_mode");
  const jResolved = resolvePlayers([JORDAN_1996.id], jAcc, POOL)[0];
  assert.equal(jResolved.skills.filter((s) => s === "god_mode").length, 1);
});

test("old saves without the field break through fine; saves without cardMods fail cleanly", () => {
  const old = account({
    playerIds: [WILLIS_1987.id],
    cardMods: { [WILLIS_1987.id]: { merges: 5, form: FORM } },
    gacha: { souls: { willike02: 3 } },
  });
  assert.equal(breakthroughOf(old, WILLIS_1987.id), null);
  const r = performBreakthrough(old, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => {} });
  assert.equal(r.duplicate, false);

  const noMods = account({ playerIds: [WILLIS_1987.id], gacha: { souls: { willike02: 3 } } });
  delete noMods.cardMods;
  assert.equal(breakthroughEligibility(noMods, WILLIS_1987, { pool: POOL }).eligible, false);
  assert.throws(() => performBreakthrough(noMods, WILLIS_1987.id, { pool: POOL, save: () => {} }), /★5/);

  assert.throws(() => performBreakthrough(account(), "nope-2000", { pool: POOL, save: () => {} }), /卡牌不存在/);
  const unowned = ready(WILLIS_1987);
  unowned.playerIds = [];
  assert.throws(() => performBreakthrough(unowned, WILLIS_1987.id, { pool: POOL, save: () => {} }), /未拥有/);
});

test("slot accounting: the breakthrough skill never counts toward the 7 regular slots", () => {
  const seven = ["iron_lungs", "thief", "board_man", "screen_master", "dream_shake", "fadeaway", "stepback"];
  for (const id of seven) assert.ok(SKILL_PACKS[id], id);
  const acc7 = ready(WILLIS_1987, 3, { skills: seven.slice() });
  const r = performBreakthrough(acc7, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => {} });
  const resolved7 = resolvePlayers([WILLIS_1987.id], acc7, POOL)[0];
  assert.equal(resolved7.skills.length, 8, "7 regular + 1 breakthrough on the card");
  assert.equal(skillSlotsFull(resolved7), true, "7 regular slots are full — the breakthrough one is not counted");

  const acc6 = ready(WILLIS_1987, 3, { skills: seven.slice(0, 6) });
  performBreakthrough(acc6, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => {} });
  const resolved6 = resolvePlayers([WILLIS_1987.id], acc6, POOL)[0];
  assert.equal(resolved6.skills.length, 7, "6 regular + 1 breakthrough");
  assert.equal(skillSlotsFull(resolved6), false, "one regular slot is still open");

  // Flag-off equivalent: competitive resolve drops the skill entirely.
  const stripped = resolvePlayers([WILLIS_1987.id], acc7, POOL, { includeBreakthrough: false })[0];
  assert.ok(!stripped.skills.includes(r.skillId));
  assert.equal(stripped.breakthroughSkill, undefined);
  const plain = applyCardMods(WILLIS_1987, acc7.cardMods[WILLIS_1987.id], null, { includeBreakthrough: false });
  assert.ok(!plain.skills.includes(r.skillId));
});

test("competitive ban: duels and hosted league never see the breakthrough skill", () => {
  // Real sampled card for the duel path (ownedDuelists resolves the live roster).
  const real = SAMPLE.find((p) => overall(p) >= 60 && overall(p) < 78);
  assert.ok(real, "sample roster has a mid-tier card");
  const acc = account({
    playerIds: [real.id],
    cardMods: { [real.id]: { merges: 5, form: FORM, skills: [] } },
    gacha: { souls: { [real.bref]: 12 } },
  });
  const r = performBreakthrough(acc, real.id, { pool: SAMPLE, rng: RNG0, save: () => {} });
  assert.equal(r.duplicate, false);
  const mine = resolvePlayers([real.id], acc, SAMPLE)[0];
  assert.ok(mine.skills.includes(r.skillId), "My Team sees the breakthrough skill");
  const duelists = ownedDuelists(acc);
  const mineDuel = duelists.find((d) => d.id === real.id);
  assert.ok(mineDuel, "the card is still a duelist");
  assert.ok(!mineDuel.skills.includes(r.skillId), "duels strip the breakthrough skill");
  // Defensive strip: even a pre-resolved card loses it in cardToDuelist.
  assert.ok(!cardToDuelist(mine).skills.includes(r.skillId));

  // Hosted league: six stub people, one broken through.
  const mk = (n, ovr) => card(`host${n}a01-200${n}`, ovr);
  const pool = [mk(1, 72), mk(2, 74), mk(3, 76), mk(4, 78), mk(5, 80), mk(6, 82)];
  const hAcc = account({
    playerIds: pool.map((p) => p.id),
    cardMods: { [pool[0].id]: { merges: 5, form: FORM, skills: [] } },
    gacha: { souls: { [pool[0].bref]: 3 } },
  });
  const hr = performBreakthrough(hAcc, pool[0].id, { pool, rng: RNG0, save: () => {} });
  const squad = hostedSquad(hAcc, pool);
  assert.ok(squad, "squad fields");
  for (const p of squad.players) {
    assert.ok(!p.skills.includes(hr.skillId), "hosted league strips the breakthrough skill");
    assert.equal(p.breakthroughSkill, undefined);
  }
});

test("pre-spend display: preview shows the skill, its effect and the cost, in both languages", () => {
  const acc = ready(JORDAN_1996);
  const zh = breakthroughPreview(acc, JORDAN_1996, { pool: POOL, lang: "zh" });
  assert.ok(zh.message.includes("上帝附体"), "skill name shown");
  assert.ok(zh.message.includes("12"), "cost shown");
  assert.ok(zh.message.includes("球魂"), "currency shown");
  assert.equal(zh.skill.id, "god_mode");
  assert.equal(zh.acceptLabel, "突破");
  const en = breakthroughPreview(acc, JORDAN_1996, { pool: POOL, lang: "en" });
  assert.ok(en.message.includes("souls"));
  assert.ok(en.message.includes("12"));
  assert.equal(en.skill.id, "god_mode");
  // Not eligible yet: the preview throws the reason instead of offering a spend.
  const poor = ready(JORDAN_1996, 5);
  assert.throws(() => breakthroughPreview(poor, JORDAN_1996, { pool: POOL }), /球魂不足/);
  // Already broken through: no preview at all.
  performBreakthrough(acc, JORDAN_1996.id, { pool: POOL, rng: RNG0, save: () => {} });
  assert.equal(breakthroughPreview(acc, JORDAN_1996, { pool: POOL }), null);
});

test("wall button: off = empty, not ★5 = empty, eligible = button, broken = empty", () => {
  const acc = ready(WILLIS_1987);
  assert.equal(breakthroughButtonHtml(acc, WILLIS_1987, { pool: POOL, on: false }), "");
  assert.equal(breakthroughFootHtml(acc, WILLIS_1987, { pool: POOL, ovrOf: overall, on: false }), "");
  const notMax = ready(WILLIS_1987);
  notMax.cardMods["willike02-1987"].merges = 4;
  assert.equal(breakthroughButtonHtml(notMax, WILLIS_1987, { pool: POOL, on: true }), "");
  const btn = breakthroughButtonHtml(acc, WILLIS_1987, { pool: POOL, on: true });
  assert.ok(btn.includes('data-breakthrough="willike02-1987"'));
  assert.ok(btn.includes("3"));
  assert.ok(!btn.includes("disabled"), "eligible card gets a live button");
  const poor = ready(WILLIS_1987, 1);
  assert.ok(breakthroughButtonHtml(poor, WILLIS_1987, { pool: POOL, on: true }).includes("disabled"));
  const enBtn = breakthroughButtonHtml(acc, WILLIS_1987, { pool: POOL, on: true, lang: "en" });
  assert.ok(enBtn.includes("Breakthrough"));
  performBreakthrough(acc, WILLIS_1987.id, { pool: POOL, rng: RNG0, save: () => {} });
  assert.equal(breakthroughButtonHtml(acc, WILLIS_1987, { pool: POOL, on: true }), "");
  const foot = breakthroughFootHtml(acc, WILLIS_1987, { pool: POOL, ovrOf: overall, on: true });
  assert.ok(foot.includes("已突破"), "the wall shows the breakthrough mark");
});
