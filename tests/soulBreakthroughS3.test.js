import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage } from "./helpers/memoryStorage.js";

globalThis.localStorage = createMemoryStorage();

const { loadSampleRoster } = await import("./helpers/sampleRoster.js");
const SAMPLE = await loadSampleRoster();
const { overall } = await import("../js/data/players.js");
const { resolvePlayers, applyCardMods } = await import("../js/data/account.js");
const { skillSlotsFull, SKILL_PACKS, skillRarity, traitSkillsOf } = await import("../js/data/skills.js");
const {
  BREAKTHROUGH_FALLBACK_RARITIES,
  BREAKTHROUGH_TIERS,
  COMPATIBLE_POOL,
  breakthroughButtonHtml,
  breakthroughEligibility,
  breakthroughFootHtml,
  breakthroughPreview,
  chooseBreakthroughSkill,
  exclusiveCandidates,
  performBreakthrough,
  styleBranchesOf,
  styleCandidates,
  traitSignatureCandidates,
} = await import("../js/data/soulBreakthrough.js");

/** Stub card with explicit attributes (the S2 helper's cards carry none). */
function card(id, ovr, extra = {}) {
  const [bref, season] = id.split("-");
  return {
    id, bref, season: Number(season), team: "DEN", pos: "C",
    ovr2k: ovr, ratingSource: "anchor", skills: [], age: 26,
    paint: 50, mid: 50, three: 50, pass: 50, steal: 50, block: 50,
    rebound: 50, strength: 50, speed: 60, stamina: 60, ...extra,
  };
}

const JORDAN_1996 = card("jordami01-1996", 99);
const WILLIS_1987 = card("willike02-1987", 72, { pos: "C" });
const POOL = [JORDAN_1996, WILLIS_1987];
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

test("tier 2a: a trait skill that IS a signature is the style-shared grant", () => {
  // Isiah Thomas (thomais02): no exclusive signature, but TRAIT_SKILLS
  // lists teardrop — a signature — among his style traits.
  assert.deepEqual(exclusiveCandidates(card("thomais02-1989", 85, { pos: "PG" })), []);
  assert.ok(traitSkillsOf("thomais02").includes("teardrop"), "the accessor reads the private table");
  assert.deepEqual(traitSignatureCandidates(card("thomais02-1989", 85, { pos: "PG" })), ["teardrop"]);
  const isaiah = card("thomais02-1989", 85, { pos: "PG", paint: 40, mid: 60, three: 40, pass: 70 });
  const pick = chooseBreakthroughSkill(isaiah, { rng: RNG0 });
  assert.equal(pick.id, "teardrop");
  assert.equal(pick.source, "style");
  assert.equal(pick.tier, "style");
  assert.equal(pick.alreadyOwned, false);

  // Kukoc: positionless is his trait signature.
  assert.deepEqual(traitSignatureCandidates(card("kukocto01-1996", 84, { pos: "SF" })), ["positionless"]);
  assert.equal(chooseBreakthroughSkill(card("kukocto01-1996", 84, { pos: "SF" }), { rng: RNG0 }).id, "positionless");

  // A person with traits but no signature among them gets nothing from 2a.
  assert.deepEqual(traitSignatureCandidates(card("allento01-2008", 78, { pos: "SG" })), []);
});

test("tier 2b: branch match by attributes — paint big gets a paint signature, shooter gets a three signature", () => {
  // Paint big: paint 90 clears the paint T1 gate (50); strength 80 also
  // clears the playmaking screen gate (55) and rebound 70 clears rebound
  // (62) — margins rank paint (40) > playmaking (25) > rebound (8).
  const big = card("nobody01-2010", 80, { pos: "C", paint: 90, rebound: 70, strength: 80, speed: 60, mid: 40, three: 30, steal: 40, block: 40 });
  assert.deepEqual(styleBranchesOf(big).map((b) => b.branch), ["paint", "playmaking", "rebound"]);
  const bigPick = chooseBreakthroughSkill(big, { rng: RNG0 });
  assert.equal(bigPick.source, "style");
  assert.equal(bigPick.id, "bully_step", "first paint-tree skill in table order that he can retain");

  // Shooter: three 90 clears the three T1 gate (45); nothing else fits.
  const shooter = card("nobody02-2010", 80, { pos: "SG", three: 90, paint: 40, mid: 40, pass: 40, steal: 40, block: 30, rebound: 30, strength: 45 });
  assert.deepEqual(styleBranchesOf(shooter).map((b) => b.branch), ["three"]);
  assert.equal(chooseBreakthroughSkill(shooter, { rng: RNG0 }).id, "splash_spot");

  // Play style (archetype) ranks first: a shooter with elite paint still
  // takes the three branch before the paint branch.
  const shooterBig = card("nobody03-2010", 88, { pos: "SF", archetype: "shooter", three: 90, paint: 95, strength: 80, speed: 60, rebound: 70 });
  assert.equal(styleBranchesOf(shooterBig)[0].branch, "three");
  assert.equal(chooseBreakthroughSkill(shooterBig, { rng: RNG0 }).id, "splash_spot");

  // Position breaks exact ties: same attributes, a C and a PG rank
  // paint/rebound differently from playmaking/three.
  const tie = { paint: 90, mid: 50, three: 90, pass: 90, steal: 40, block: 40, rebound: 50, strength: 60, speed: 60 };
  const tieC = styleBranchesOf(card("nobody04-2010", 85, { pos: "C", ...tie }));
  const tiePG = styleBranchesOf(card("nobody05-2010", 85, { pos: "PG", ...tie }));
  assert.notDeepEqual(tieC.map((b) => b.branch), tiePG.map((b) => b.branch));
});

test("tier 2 prefers a style skill the card does not yet own", () => {
  const big = card("nobody01-2010", 80, { pos: "C", paint: 90, rebound: 70, strength: 80, speed: 60, skills: ["bully_step"] });
  const pick = chooseBreakthroughSkill(big, { rng: RNG0 });
  assert.equal(pick.source, "style");
  assert.notEqual(pick.id, "bully_step");
  assert.equal(pick.alreadyOwned, false);
  // …and when the card holds every style candidate, the first is still
  // recorded (already effective) instead of inventing one.
  const allStyle = { ...big, skills: styleCandidates(big) };
  const owned = chooseBreakthroughSkill(allStyle, { rng: RNG0 });
  assert.equal(owned.source, "style");
  assert.equal(owned.alreadyOwned, true);
});

test("tier 1 still wins when present; tier 2 never invents a skill", () => {
  const jordan = resolvePlayers([JORDAN_1996.id], account(), POOL)[0];
  const pick = chooseBreakthroughSkill(jordan, { rng: RNG0 });
  assert.equal(pick.id, "god_mode");
  assert.equal(pick.source, "exclusive");
  // Every tier-2/3 grant is an existing SKILL_PACKS signature — nothing invented.
  for (const id of [...styleCandidates(jordan), ...COMPATIBLE_POOL]) {
    assert.ok(SKILL_PACKS[id], id);
    assert.equal(SKILL_PACKS[id].signature, true, id);
  }
  assert.equal(COMPATIBLE_POOL.length, 41, "43 signatures minus the 2 M4 exclusives");
  assert.ok(!COMPATIBLE_POOL.includes("god_mode"), "god_mode stays M4-only");
  assert.ok(!COMPATIBLE_POOL.includes("high_tower"), "high_tower stays M4-only");
  assert.ok(!COMPATIBLE_POOL.some((id) => SKILL_PACKS[id].duo), "no duo skills in the pool");
});

test("tier 3: no exclusive, no style match -> compatible pool in definition order", () => {
  // Every attribute below every T1 gate: no branch fits, no trait signature.
  const flat = card("nobody09-2010", 72, {
    pos: "C", paint: 40, mid: 40, three: 30, pass: 40,
    steal: 30, block: 30, rebound: 40, strength: 40, speed: 50,
  });
  assert.deepEqual(styleBranchesOf(flat), []);
  assert.deepEqual(styleCandidates(flat), []);
  const pick = chooseBreakthroughSkill(flat, { rng: RNG0 });
  assert.equal(pick.source, "compatible");
  assert.equal(pick.id, "iron_lungs", "first retainable signature in SKILL_PACKS order");
  assert.equal(pick.alreadyOwned, false);
  // Prefers a compatible skill the card does not yet own…
  const hasLungs = { ...flat, skills: ["iron_lungs"] };
  assert.equal(chooseBreakthroughSkill(hasLungs, { rng: RNG0 }).id, "positionless");
  // …and records the first when the card holds them all.
  const hasAll = { ...flat, skills: [...COMPATIBLE_POOL] };
  const allPick = chooseBreakthroughSkill(hasAll, { rng: RNG0 });
  assert.equal(allPick.id, "iron_lungs");
  assert.equal(allPick.alreadyOwned, true);
  // Tier 3 is deterministic: no rng is consulted for the signature tiers.
  assert.equal(chooseBreakthroughSkill(flat, { rng: () => 0.99 }).id, "iron_lungs");
});

test("gift pool is the final resort only: nothing retainable -> fallback; gift exists -> never no-skill", () => {
  // `retain` is the test seam for "this card retains nothing" (no real
  // card retains zero signatures — iron_lungs alone has no gates).
  const willis = resolvePlayers([WILLIS_1987.id], account(), POOL)[0];
  const pick = chooseBreakthroughSkill(willis, { rng: RNG0, retain: () => false });
  assert.equal(pick.source, "fallback");
  assert.ok(BREAKTHROUGH_FALLBACK_RARITIES.has(skillRarity(pick.id)), pick.id);
  assert.equal(chooseBreakthroughSkill(willis, { rng: RNG0, retain: () => false }).id, pick.id);
  // With the real gates the same card takes tier 3, never the gift pool.
  // (Flat attributes — and note ★5 merges add +5, so the stub stays
  // below every T1 gate even after resolving.)
  const flat = card("nobody09-2010", 72, {
    pos: "C", paint: 40, mid: 40, three: 30, pass: 40,
    steal: 30, block: 30, rebound: 40, strength: 40, speed: 50,
  });
  const flatResolved = resolvePlayers([flat.id], account(), [flat])[0];
  assert.equal(chooseBreakthroughSkill(flatResolved, { rng: RNG0 }).source, "compatible");
});

test("Q7 migration: an already-owned grant leaves mod.skills and frees one regular slot", () => {
  // Rebound style card whose breakthrough grant is board_man — which the
  // card already learned (mod.skills) before breaking through.
  const reb = card("nobody11-2010", 72, {
    pos: "C", paint: 40, mid: 40, three: 30, pass: 40,
    steal: 30, block: 30, rebound: 75, strength: 45, speed: 50,
  });
  // Strength 45 (50 after the ★5 +5 merges) stays below the playmaking
  // screen gate (55), so rebound is the card's only fitting branch.
  const pool = [reb];
  // The card already holds both rebound-branch candidates, so the grant
  // is the first of them (board_man) — already owned, already effective.
  const acc = ready(reb, 3, { skills: ["board_man", "rebound_maniac"] });
  // The card fits the rebound branch (rebound 75 >= 62); board_man is the grant.
  const before = resolvePlayers([reb.id], acc, pool)[0];
  assert.ok(before.skills.includes("board_man"));
  assert.equal(before.skills.filter((s) => !SKILL_PACKS[s]?.duo && s !== before.breakthroughSkill).length, 2, "two regular slots occupied before");
  const elig = breakthroughEligibility(acc, reb, { pool, resolved: before });
  assert.equal(elig.skill.id, "board_man");
  assert.equal(elig.willMigrate, true, "the preview flags the migration");
  const r = performBreakthrough(acc, reb.id, { pool, rng: RNG0, save: () => {} });
  assert.equal(r.skillId, "board_man");
  assert.equal(r.migrated, true);
  assert.deepEqual(acc.cardMods[reb.id].skills, ["rebound_maniac"], "the regular slot list no longer holds it");
  assert.equal(acc.cardMods[reb.id].breakthroughSkill, "board_man");
  const after = resolvePlayers([reb.id], acc, pool)[0];
  assert.equal(after.skills.filter((s) => s === "board_man").length, 1, "effective exactly once");
  assert.equal(after.breakthroughSkill, "board_man");
  assert.equal(skillSlotsFull(after), false, "the freed regular slot is open again");
  assert.equal(after.skills.filter((s) => !SKILL_PACKS[s]?.duo && s !== after.breakthroughSkill).length, 1, "slot count drops by 1");
  // A grant owned only via the base kit has nothing to move.
  const jAcc = ready(JORDAN_1996);
  const jr = performBreakthrough(jAcc, JORDAN_1996.id, { pool: POOL, rng: RNG0, save: () => {} });
  assert.equal(jr.skillId, "god_mode");
  assert.equal(jr.migrated, false);
  assert.deepEqual(jAcc.cardMods[JORDAN_1996.id].skills, []);
});

test("Q7 lazy migration: S2 cards migrate on resolve without losing the skill", () => {
  // An S2-era card: breakthrough settled, but the skill still sits in
  // mod.skills (S2 stored the grant in both places).
  const reb = card("nobody12-2010", 72, {
    pos: "C", paint: 40, mid: 40, three: 30, pass: 40,
    steal: 30, block: 30, rebound: 75, strength: 50, speed: 50,
  });
  const pool = [reb];
  const acc = account({
    playerIds: [reb.id],
    cardMods: {
      [reb.id]: {
        merges: 5, form: FORM, skills: ["board_man"],
        breakthrough: { at: 1700000000000, skillId: "board_man", tier: "common", price: 3 },
        breakthroughSkill: "board_man",
      },
    },
    gacha: { souls: { nobody12: 0 } },
  });
  const resolved = resolvePlayers([reb.id], acc, pool)[0];
  assert.deepEqual(acc.cardMods[reb.id].skills, [], "lazy migration moved it out of mod.skills");
  assert.equal(resolved.skills.filter((s) => s === "board_man").length, 1, "still effective exactly once");
  assert.equal(resolved.breakthroughSkill, "board_man");
  assert.equal(skillSlotsFull(resolved), false);
  // Idempotent: a second resolve changes nothing.
  const again = resolvePlayers([reb.id], acc, pool)[0];
  assert.deepEqual(acc.cardMods[reb.id].skills, []);
  assert.equal(again.skills.filter((s) => s === "board_man").length, 1);
  // The competitive strip is now real: with the skill out of mod.skills,
  // a breakthrough-free resolve truly drops it (the S2 duel leak).
  const stripped = resolvePlayers([reb.id], acc, pool, { includeBreakthrough: false })[0];
  assert.ok(!stripped.skills.includes("board_man"));
  assert.equal(stripped.breakthroughSkill, undefined);
  const plain = applyCardMods(reb, acc.cardMods[reb.id], null, { includeBreakthrough: false });
  assert.ok(!plain.skills.includes("board_man"));
});

test("full preview: tier/source label, effect, price, souls-after, slot consequence, migration flag", () => {
  const reb = card("nobody13-2010", 72, {
    pos: "C", paint: 40, mid: 40, three: 30, pass: 40,
    steal: 30, block: 30, rebound: 75, strength: 45, speed: 50,
  });
  const pool = [reb];
  const acc = ready(reb, 3, { skills: ["board_man", "rebound_maniac"] });
  const zh = breakthroughPreview(acc, reb, { pool, lang: "zh" });
  assert.equal(zh.skill.id, "board_man");
  assert.equal(zh.source, "style");
  assert.equal(zh.sourceLabel, "风格共享招牌");
  assert.equal(zh.tierName, "普通");
  assert.equal(zh.price, 3);
  assert.equal(zh.soulsAfter, 0);
  assert.equal(zh.willMigrate, true);
  assert.ok(zh.skill.desc.length > 0, "the effect text is shown");
  assert.ok(zh.message.includes("风格共享招牌"), "source label shown");
  assert.ok(zh.message.includes("不占 7 个普通技能格"), "slot consequence shown");
  assert.ok(zh.message.includes("空出一个普通技能格"), "migration consequence shown");
  assert.ok(zh.message.includes("突破后剩 0"), "souls-after shown");
  const en = breakthroughPreview(acc, reb, { pool, lang: "en" });
  assert.equal(en.sourceLabel, "style-shared signature");
  assert.ok(en.message.includes("does not occupy any of the 7 regular skill slots"));

  // A clean (non-migration) preview carries no migration line.
  const flat = card("nobody14-2010", 72, {
    pos: "C", paint: 40, mid: 40, three: 30, pass: 40,
    steal: 30, block: 30, rebound: 40, strength: 40, speed: 50,
  });
  const fAcc = ready(flat, 3);
  const fPrev = breakthroughPreview(fAcc, flat, { pool: [flat], lang: "zh" });
  assert.equal(fPrev.source, "compatible");
  assert.equal(fPrev.sourceLabel, "兼容招牌");
  assert.equal(fPrev.willMigrate, false);
  assert.ok(!fPrev.message.includes("空出一个普通技能格"));
  assert.ok(fPrev.message.includes("不占 7 个普通技能格"));

  // Tier 1 preview keeps the exclusive label.
  const jAcc = ready(JORDAN_1996);
  const jPrev = breakthroughPreview(jAcc, JORDAN_1996, { pool: POOL, lang: "zh" });
  assert.equal(jPrev.source, "exclusive");
  assert.equal(jPrev.sourceLabel, "专属招牌");
  assert.equal(jPrev.willMigrate, false, "god_mode lives in the base kit, nothing to move");
});

test("S3 isolation: the new tiers leak nowhere — duels/hosted strip style and compatible grants too", () => {
  const real = SAMPLE.find((p) => overall(p) >= 60 && overall(p) < 78);
  assert.ok(real, "sample roster has a mid-tier card");
  const acc = account({
    playerIds: [real.id],
    cardMods: { [real.id]: { merges: 5, form: FORM, skills: [] } },
    gacha: { souls: { [real.bref]: 12 } },
  });
  const r = performBreakthrough(acc, real.id, { pool: SAMPLE, rng: RNG0, save: () => {} });
  assert.equal(r.duplicate, false);
  assert.ok(["exclusive", "style", "compatible", "fallback"].includes(r.skill.source));
  const mine = resolvePlayers([real.id], acc, SAMPLE)[0];
  assert.ok(mine.skills.includes(r.skillId), "My Team sees the breakthrough skill");
  const stripped = resolvePlayers([real.id], acc, SAMPLE, { includeBreakthrough: false })[0];
  assert.ok(!stripped.skills.includes(r.skillId), "competitive resolve strips it");
});

test("paired on/off: the flag off means the wall shows nothing new, even for style-matched cards", () => {
  const shooter = card("nobody15-2010", 80, { pos: "SG", three: 90, paint: 40, mid: 55, pass: 40, steal: 40, block: 30, rebound: 30, strength: 45 });
  const pool = [shooter];
  const acc = ready(shooter, 5);
  assert.equal(breakthroughButtonHtml(acc, shooter, { pool, on: false }), "");
  assert.equal(breakthroughFootHtml(acc, shooter, { pool, ovrOf: overall, on: false }), "");
  assert.ok(breakthroughButtonHtml(acc, shooter, { pool, on: true }).includes('data-breakthrough="nobody15-2010"'));
  const foot = breakthroughFootHtml(acc, shooter, { pool, ovrOf: overall, on: true });
  assert.ok(foot.includes("突破"));
});
