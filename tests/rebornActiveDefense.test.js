/**
 * AS2 + AS3, first slice: the ordinary defensive skill a player can ask for (press the ball / rim help). Paid for with stamina and a cooldown, nothing else; the engine
 * decides everything and says whether the move was really his to make; a request that never reached him costs nothing.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GameSim } from "../js/engine/sim.js";
import { createRebornState } from "../js/reborn/identity.js";
import { AWAKENING_RULES, evidenceFromReport, normalizeAwakeningState } from "../js/career/player/signatureAwakening.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { ACTIVE_DEFENSE, APPLIES, DEFENSE_MOVES, createCooldowns, defenseMovesOf, fatigueAfter, moveValue, requestFor } from "../js/reborn/activeSkills.js";
import { buildDefenseContext, defenseExecution, defenseStakes, playMovePossession } from "../js/reborn/defense.js";
import { describeDefenseFeedback } from "../js/ui/reborn/agencyView.js";
import { takeoverDialogHtml as dialogHtml } from "../js/ui/reborn/takeover.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/;

test("1. a skill gives a move; the strongest skill per move wins; strangers and repeats are ignored; press comes before rim", () => {
  assert.deepEqual(defenseMovesOf([]), []);
  assert.deepEqual(defenseMovesOf(["dream_shake", "nonsense"]), []);
  assert.deepEqual(defenseMovesOf(["block_artist", "thief"]).map((m) => m.move), ["press", "rim"]);
  const press = defenseMovesOf(["sticky_wrap", "thief", "lockdown", "thief"]);
  assert.equal(press.length, 1);
  assert.equal(press[0].skill, "thief", "thief (0.10) beats lockdown / sticky_wrap (0.08)");
  assert.equal(defenseMovesOf(["rim_protector", "block_artist"])[0].skill, "block_artist");
  for (const [id, a] of Object.entries(ACTIVE_DEFENSE)) assert.ok(DEFENSE_MOVES[a.move] && a.boost > 0, id);
});

test("2. cooldowns: a used move is unavailable for its cooldown in his opponent's possessions, per move, and then ready again", () => {
  const cd = createCooldowns();
  assert.equal(cd.ready("press"), true);
  cd.start("press");
  assert.equal(cd.ready("press"), false);
  assert.equal(cd.ready("rim"), true, "the other move is not affected");
  for (let i = 0; i < DEFENSE_MOVES.press.cooldown - 1; i++) cd.tick();
  assert.equal(cd.ready("press"), false, "one possession short");
  cd.tick();
  assert.equal(cd.ready("press"), true);
  cd.tick();
  assert.equal(cd.left("press"), 0, "never negative");
});

test("3. the request carries the move's field and number; the fatigue price clamps at 100", () => {
  const [press] = defenseMovesOf(["thief"]);
  assert.deepEqual(requestFor("h", press), { playerId: "h", id: "press", skill: "thief", stealBoost: 0.1 });
  const [rim] = defenseMovesOf(["block_artist"]);
  assert.deepEqual(requestFor("h", rim), { playerId: "h", id: "rim", skill: "block_artist", blockBoost: 0.16 });
  assert.equal(fatigueAfter(40, "press"), 40 + DEFENSE_MOVES.press.fatigue);
  assert.equal(fatigueAfter(98, "rim"), 100);
  assert.equal(fatigueAfter(undefined, "press"), DEFENSE_MOVES.press.fatigue);
});

test("4. value: a tired man and a man in foul trouble pay; chasing late pays more; protecting a lead pays less; a bigger boost is worth more", () => {
  const facts = { fatigue: 20, fouls: 1, state: "even" };
  const m = { boost: 0.1, applies: APPLIES.press };
  const base = moveValue("press", facts, m);
  assert.ok(base > 0.05, `a press by a thief is worth asking about (${base})`);
  assert.ok(moveValue("press", { ...facts, fatigue: 80 }, m) < base, "tired");
  assert.ok(moveValue("press", { ...facts, fouls: 5 }, m) < base, "foul trouble");
  assert.ok(moveValue("press", { ...facts, state: "chasing" }, m) > base, "chasing");
  assert.ok(moveValue("press", { ...facts, state: "protecting" }, m) < base, "protecting");
  assert.ok(moveValue("press", facts, { ...m, boost: 0.2 }) > base, "bigger boost");
  assert.ok(moveValue("press", { ...facts, stealRating: 85 }, m) > moveValue("press", { ...facts, stealRating: 35 }, m), "he is the man on the ball, so his own steal rating counts");
  assert.equal(moveValue("rim", { ...facts, stealRating: 85 }, { boost: 0.12, applies: APPLIES.rim }), moveValue("rim", { ...facts, stealRating: 20 }, { boost: 0.12, applies: APPLIES.rim }), "and not for the rim");
});

// ---- the real engine: the named man really guards the ball; the move is "used" only when it reached him ----
test("5. press: the engine names him the man on the ball, a huge boost always takes it, and defenseUsed says so", async () => {
  const orig = GameSim.prototype.step;
  const seen = [];
  GameSim.prototype.step = function tapped(...a) {
    const hero = this._hero && (this.youSide === "home" ? this.home : this.away).roster.find((p) => p.id === this._hero);
    const mine = this._hero && (this.youSide === "home" ? this.home : this.away);
    const theirs = this._hero && this.possession !== this.youSide;
    if (theirs && mine.onCourt.some((p) => p.id === this._hero) && seen.length < 40) {
      const stl = hero.stats.stl || 0;
      const tov = (this.youSide === "home" ? this.away : this.home).roster.reduce((t, p) => t + (p.stats?.tov || 0), 0);
      this.requestedDefense = { playerId: this._hero, id: "press", stealBoost: 5 };
      this.defenseUsed = null;
      const r = orig.apply(this, a);
      seen.push({ used: !!this.defenseUsed, by: this.defenseUsed?.playerId, stl: (hero.stats.stl || 0) - stl, tov: (this.youSide === "home" ? this.away : this.home).roster.reduce((t, p) => t + (p.stats?.tov || 0), 0) - tov });
      this.requestedDefense = null;
      this.defenseUsed = null;
      return r;
    }
    return orig.apply(this, a);
  };
  try {
    // the surge hook (a full meter asks at once) marks the sim's hero; the patched step above then asks for a press on every possession of theirs he is on the floor for
    const reborn = createRebornState("ad-t5", ROWS);
    reborn.player.coachTrust = 85;
    const season = buildSeason(reborn, ROWS, { league: false });
    await playGame(reborn, season, ROWS, { surge: { startLevel: 1e9, onSurge: async ({ sim, playerId }) => { sim._hero = playerId; return "hold"; } } });
  } finally {
    GameSim.prototype.step = orig;
  }
  const used = seen.filter((s) => s.used);
  assert.ok(used.length >= 5, `enough presses reached him to mean something (${used.length} of ${seen.length})`);
  assert.ok(used.every((s) => s.by), "the engine names the man it used");
  const stolen = used.filter((s) => s.stl === 1).length;
  assert.ok(stolen / used.length >= 0.9, `a boost of 5 makes the steal a certainty once it is used (${stolen}/${used.length}); the odd possession ends earlier (a charge)`);
  assert.ok(seen.filter((s) => !s.used).every((s) => s.stl === 0), "a request that was not used never hands him a steal");
});

// ---- the price: charged only for a move that really happened ----
function fakeSim({ uses }) {
  const hero = { id: "h", fatigue: 30, stats: { stl: 0, blk: 0, pf: 0 } };
  const sim = {
    youSide: "home",
    score: { home: 0, away: 0 },
    home: { roster: [hero], onCourt: [hero] },
    away: { roster: [], onCourt: [] },
    requestedDefense: null,
    defenseUsed: null,
    step() { if (uses) this.defenseUsed = { id: this.requestedDefense.id, playerId: "h" }; },
  };
  return { sim, hero };
}

test("6. the price: a used move costs the fatigue and starts the cooldown; a request that never reached him costs nothing; neither leaves a request behind", () => {
  const [press] = defenseMovesOf(["thief"]);
  const cd = createCooldowns();
  const a = fakeSim({ uses: true });
  const run = playMovePossession(a.sim, { playerId: "h", move: press, cooldowns: cd });
  assert.equal(run.used, true);
  assert.equal(a.hero.fatigue, 30 + DEFENSE_MOVES.press.fatigue);
  assert.equal(cd.ready("press"), false);
  assert.equal(a.sim.requestedDefense, null, "consumed by that one possession");
  assert.equal(a.sim.defenseUsed, null);

  const cd2 = createCooldowns();
  const b = fakeSim({ uses: false });
  const run2 = playMovePossession(b.sim, { playerId: "h", move: press, cooldowns: cd2 });
  assert.equal(run2.used, false);
  assert.equal(b.hero.fatigue, 30, "no stamina for a move that was never his to make");
  assert.equal(cd2.ready("press"), true, "and no cooldown");
});

// ---- the decision ----
function ctxFor(moves) {
  const hero = { id: "h", fatigue: 20, steal: 70, stats: { pf: 1 } };
  const sim = { youSide: "home", clock: 300, quarter: 3, score: { home: 50, away: 50 }, home: { onCourt: [hero] }, away: { onCourt: [] } };
  return buildDefenseContext(sim, "h", { decisionId: "d", moves });
}

test("7. the question: skills he owns come first, in front of the gamble; no skill, no change; the stakes count the best option", () => {
  const plain = ctxFor([]);
  assert.deepEqual(plain.options, ["gamble", "stay"]);
  assert.deepEqual(plain.moves, []);
  const withMoves = ctxFor(defenseMovesOf(["thief", "block_artist"]));
  assert.deepEqual(withMoves.options, ["press", "rim", "gamble", "stay"]);
  assert.equal(withMoves.values.stay, 0);
  assert.ok(withMoves.values.press > withMoves.values.gamble, "a thief's press is worth more than anyone's gamble");
  assert.equal(withMoves.moves[0].skill, "thief");
  assert.ok(defenseStakes(withMoves.values) >= Math.abs(withMoves.values.press));
  assert.equal(defenseStakes({ stay: 0 }), 0);
  assert.equal(defenseStakes(null), 0);
});

test("8. the evidence: a block is the point of a rim help, a foul is its price, nothing is neutral", () => {
  assert.equal(defenseExecution({ blocked: true }), 1);
  assert.equal(defenseExecution({ blocked: true, foul: true }), 0.4);
  assert.equal(defenseExecution({ steal: true }), 1);
  assert.equal(defenseExecution({}), 0);
});

// ---- the dialog and the post-game line, both languages ----
test("9. the dialog offers the move with its price in his own words, and the report line says what happened (a rim help with no paint shot says it cost nothing)", () => {
  const sim = { youSide: "home", clock: 300, quarter: 3, score: { home: 50, away: 50 } };
  const context = { ...ctxFor(defenseMovesOf(["thief", "rim_protector"])), tier: "L2" };
  const en = dialogHtml({ sim, playerId: "h", lang: "en", context });
  assert.match(en, /data-option="press"/);
  assert.match(en, /data-option="rim"/);
  assert.match(en, /Press the ball/);
  assert.match(en, /Costs 5 stamina, then 8 of their possessions before you can again/);
  assert.doesNotMatch(en, CJK);
  const zh = dialogHtml({ sim, playerId: "h", lang: "zh", context });
  assert.match(zh, /持球压迫[\s\S]*体力 −5，之后 8 个对手回合内不能再用/);
  assert.doesNotMatch(dialogHtml({ sim, playerId: "h", lang: "en", context: ctxFor([]) }), /data-option="press"/);

  const line = (d, lang) => describeDefenseFeedback([d], lang)[0];
  assert.match(line({ move: "press", skill: "thief", used: true, steal: true }, "en"), /took it\./);
  assert.match(line({ move: "press", skill: "thief", used: true, steal: false }, "en"), /did not come off \(stamina −5, cooling down\)/);
  assert.match(line({ move: "rim", skill: "block_artist", used: true, blocked: true }, "en"), /blocked the shot/);
  assert.match(line({ move: "rim", skill: "block_artist", used: false }, "en"), /no stamina spent, no cooldown/);
  assert.match(line({ move: "rim", skill: "block_artist", used: false }, "zh"), /没有消耗体力，也没有进入冷却/);
  for (const d of [{ move: "press", skill: "thief", used: true, steal: true }, { move: "rim", skill: "block_artist", used: false }]) assert.doesNotMatch(line(d, "en"), CJK);
  assert.equal(line({ steal: true }, "en"), "Your gamble paid off: you took the ball.", "the old gamble line is untouched");

  // several uses in one game are one line, not one each
  const six = Array.from({ length: 6 }, (_, i) => ({ move: "press", skill: "lockdown", used: true, steal: i === 2 }));
  const lines = describeDefenseFeedback(six, "en");
  assert.equal(lines.length, 1);
  assert.match(lines[0], /on the ball handler 6 times and took it 1 time \(stamina −5 each\)\./);
  assert.match(describeDefenseFeedback(six, "zh")[0], /压迫了持球人 6 次，断下 1 次（每次体力 −5）/);
  assert.match(describeDefenseFeedback([...six.slice(0, 2), { move: "press", skill: "lockdown", used: false }], "en")[0], /2 times and took it 0 times.*1 more never reached you and cost nothing/);
  const mixed = describeDefenseFeedback([{ steal: true }, ...six.slice(0, 3), { move: "rim", skill: "block_artist", used: true, blocked: true }], "en");
  assert.equal(mixed.length, 3, "the gamble, the presses, the rim help: one line each");
  assert.doesNotMatch(describeDefenseFeedback(six, "en").join(" "), CJK);
});

// ---- the driver: a real Reborn game ----
async function game(seed, { skills = [], activeSkills, answer }) {
  const reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = 85;
  reborn.player.awakening = normalizeAwakeningState(null);
  for (const skillId of skills) reborn.player.awakening.awakened.push({ skillId, source: "awakened", game: 1, season: 1997, evidence: {} });
  const season = buildSeason(reborn, ROWS, { league: false });
  const asked = [];
  const out = await playGame(reborn, season, ROWS, {
    activeSkills,
    participation: { getMode: () => "full" },
    onTakeover: async ({ context }) => {
      if (context?.side !== "defense") return { choiceId: "pass" };
      asked.push(context.options.slice());
      return { choiceId: answer(context) };
    },
  });
  return { out, asked };
}

test("10. a real game: off, no skill option is ever offered; on, a lockdown defender is offered the press and uses it; the cooldown keeps it off the very next question", async () => {
  const off = await game("ad-t10", { skills: ["lockdown"], activeSkills: false, answer: () => "stay" });
  // (with the experiment off he is asked about nothing: his gamble alone is below the stakes line, which is exactly why the skill option exists)
  assert.ok(off.asked.every((o) => !o.includes("press") && !o.includes("rim")), "with the experiment off nothing new appears");
  assert.deepEqual(off.out.report.defense ?? [], [], "and nothing is reported");

  const on = await game("ad-t10", { skills: ["lockdown"], activeSkills: true, answer: (c) => (c.options.includes("press") ? "press" : "stay") });
  assert.ok(on.asked.some((o) => o.includes("press")), "a lockdown defender is offered the press");
  assert.ok(on.asked.every((o) => !o.includes("rim")), "and no rim help: he does not own one");
  const runs = (on.out.report.defense || []).filter((d) => d.move === "press");
  assert.ok(runs.length >= 1 && runs.every((d) => d.skill === "lockdown"), "the report says which skill he used");
  assert.ok(runs.filter((d) => d.used).length >= 1, "at least one press really reached him");
  // after a used press the next question (4 of their possessions later at the soonest) is inside the 8-possession cooldown
  const firstPress = on.asked.findIndex((o) => o.includes("press"));
  if (firstPress >= 0 && on.asked.length > firstPress + 1) assert.ok(!on.asked[firstPress + 1].includes("press"), "cooling down");
});

test("11. nobody else is touched: a player with no defensive skill is never offered a skill option, even with the experiment on (the shape is also pinned in 7)", async () => {
  const none = await game("ad-t11", { skills: [], activeSkills: true, answer: () => "stay" });
  assert.ok(none.asked.every((o) => o.join() === "gamble,stay"));
});

/** Ask for a rim help (with this boost) on every possession of theirs he is on the floor for, over a few games; what came of it. */
async function rimRun(boost) {
  const orig = GameSim.prototype.step;
  const seen = [];
  GameSim.prototype.step = function tapped(...a) {
    const mine = this._hero && (this.youSide === "home" ? this.home : this.away);
    if (this._hero && this.possession !== this.youSide && mine.onCourt.some((p) => p.id === this._hero)) {
      const hero = mine.roster.find((p) => p.id === this._hero);
      const blk = hero.stats.blk || 0;
      this.requestedDefense = { playerId: this._hero, id: "rim", blockBoost: boost };
      this.defenseUsed = null;
      const r = orig.apply(this, a);
      seen.push({ used: !!this.defenseUsed, blocked: (hero.stats.blk || 0) - blk });
      this.requestedDefense = null;
      this.defenseUsed = null;
      return r;
    }
    return orig.apply(this, a);
  };
  try {
    for (const seed of ["ad-t12a", "ad-t12b", "ad-t12c", "ad-t12d"]) {
      const reborn = createRebornState(seed, ROWS);
      reborn.player.coachTrust = 85;
      const season = buildSeason(reborn, ROWS, { league: false });
      await playGame(reborn, season, ROWS, { surge: { startLevel: 1e9, onSurge: async ({ sim, playerId }) => { sim._hero = playerId; return "hold"; } } });
    }
  } finally {
    GameSim.prototype.step = orig;
  }
  const used = seen.filter((x) => x.used);
  return { requests: seen.length, used: used.length, blocks: used.reduce((t, x) => t + x.blocked, 0) };
}

test("12. rim help: it only counts when the shot is in the paint (about a third of the requests), the boost really moves the block, and the engine's cap (0.20) still rules", async () => {
  const big = await rimRun(5);
  const none = await rimRun(1e-9); // a request with no effect: same man named, same dice
  assert.ok(big.used >= 30, `a paint shot he is named for comes up often enough (${big.used} of ${big.requests} requests)`);
  const share = big.used / big.requests;
  assert.ok(share > 0.15 && share < 0.55, `only a paint shot counts, not every shot (${(100 * share).toFixed(0)}% of requests; measured 33%)`);
  assert.ok(big.blocks > none.blocks, `the boost buys blocks (${big.blocks} with it, ${none.blocks} without, over the same games)`);
  assert.ok(big.blocks / big.used <= 0.4, `and the engine's cap, not the boost, sets the ceiling (${big.blocks}/${big.used})`);
});

test("13. the steal skill can be earned: elite steals over a stretch awaken it, an ordinary stretch does not, and a low steal rating never does", () => {
  const rule = AWAKENING_RULES.find((r) => r.skillId === "thief");
  assert.ok(rule, "a rule exists, so a defender has a way to the press");
  const night = (stl, min = 30) => ({ stl, min });
  assert.equal(rule.qualifies(night(2, 30)), true, "2 in 30 min is 2.4 per 36");
  assert.equal(rule.qualifies(night(1, 30)), false);
  assert.equal(rule.keyGame(night(3)), true);
  assert.equal(rule.keyGame(night(2)), false);
  assert.equal(rule.abilityMet({ steal: 70, speed: 80, athleticism: 80, skills: [] }), true);
  assert.equal(rule.abilityMet({ steal: 50, speed: 80, athleticism: 80, skills: [] }), false, "the rating gate");
  assert.match(rule.evidenceLabelEn, /steals per 36/);
  assert.doesNotMatch(rule.evidenceLabelEn + rule.unlocksEn + rule.abilityLabelEn({ steal: 70 }), CJK);
});

test("14. Skill Opportunities: lockdown and block artist can be earned too (sticky wrap is a historical trait and stays innate)", () => {
  const lock = AWAKENING_RULES.find((r) => r.skillId === "lockdown");
  const art = AWAKENING_RULES.find((r) => r.skillId === "block_artist");
  assert.ok(lock && art);
  assert.equal(AWAKENING_RULES.some((r) => r.skillId === "sticky_wrap"), false);
  assert.equal(lock.qualifies({ stl: 1, min: 24, pf: 2 }), true, "1 in 24 min is 1.5 per 36");
  assert.equal(lock.qualifies({ stl: 1, min: 30, pf: 2 }), false);
  assert.equal(lock.qualifies({ stl: 3, min: 30, pf: 5 }), false, "pressure that fouls out is not lockdown");
  assert.equal(lock.keyGame({ stl: 3, pf: 2 }), true);
  assert.equal(lock.keyGame({ stl: 3, pf: 3 }), false);
  assert.equal(lock.abilityMet({ defense: 70, skills: [] }), true);
  assert.equal(lock.abilityMet({ defense: 60, skills: [] }), false);
  assert.equal(art.qualifies({ blk: 3, min: 30 }), true, "3 in 30 min is 3.6 per 36");
  assert.equal(art.qualifies({ blk: 2, min: 30 }), false, "a rim protector's night, not a block artist's");
  assert.equal(art.keyGame({ blk: 5 }), true);
  assert.equal(art.abilityMet({ block: 60, speed: 80, athleticism: 80, age: 25, skills: [] }), false, "the skill's own block 80 gate");
  const ev = evidenceFromReport({ game: 1, year: 1997, line: { min: 30, stl: 2, blk: 1, pf: 4 } });
  assert.equal(ev.pf, 4, "the evidence carries fouls");
  for (const r of [lock, art]) assert.doesNotMatch(r.evidenceLabelEn + r.unlocksEn + r.abilityLabelEn({ defense: 60, block: 60 }), CJK);
});
