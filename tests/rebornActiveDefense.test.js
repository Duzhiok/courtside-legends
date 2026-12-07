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
import { CHOICE_IDS, buildSeason, playGame, stepDefenseAsk } from "../js/reborn/season.js";
import { ACTIVE_DEFENSE, APPLIES, BASE_BOOST, DEFENSE_MOVES, boxFactor, createCooldowns, defenseMovesFor, defenseMovesOf, fatigueAfter, moveValue, requestFor } from "../js/reborn/activeSkills.js";
import { DEFENSE_COOLDOWN, buildDefenseContext, defenseExecution, defenseStakes, playMovePossession } from "../js/reborn/defense.js";
import { agencyBubbleHtml, describeDefenseFeedback } from "../js/ui/reborn/agencyView.js";
import { takeoverDialogHtml as dialogHtml } from "../js/ui/reborn/takeover.js";
import { findRun } from "./helpers/findRun.js";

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
  assert.match(en, /−5 stamina · 8-possession cooldown/);
  assert.doesNotMatch(en, CJK);
  const zh = dialogHtml({ sim, playerId: "h", lang: "zh", context });
  assert.match(zh, /持球压迫[\s\S]*体力 −5 · 冷却 8 个对手回合/);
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
  const at = []; // at[i] = how many of THEIR possessions had been played when question i was asked
  let theirs = 0;
  const orig = GameSim.prototype.step;
  GameSim.prototype.step = function counted(...a) {
    if (this.possession !== this.youSide) theirs += 1;
    return orig.apply(this, a);
  };
  try {
    const out = await playGame(reborn, season, ROWS, {
      activeSkills,
      participation: { getMode: () => "full" },
      onTakeover: async ({ context }) => {
        if (context?.side !== "defense") return { choiceId: "pass" };
        asked.push(context.options.slice());
        at.push(theirs);
        return { choiceId: answer(context) };
      },
    });
    return { out, asked, at };
  } finally {
    GameSim.prototype.step = orig;
  }
}

/**
 * Pairs of consecutive questions where the press was really used on the first and the next one came SOON (<= 7 of their possessions by this count, which counts
 * possessions he sat out too, so it can only overstate the gap). After a use the cooldown is 8 and loses one per possession, so at the g-th it has 8-g left: any g <= 7 is still cooling. The cooldown says the press must not be offered on the second.
 */
function coolingPairs(g) {
  const pressQs = g.asked.map((o, i) => (o.includes("press") ? i : -1)).filter((i) => i >= 0);
  const runs = (g.out.report.defense || []).filter((d) => d.move === "press");
  assert.equal(runs.length, pressQs.length, "one press report per question where he answered press");
  const pairs = [];
  pressQs.forEach((qi, k) => { if (runs[k].used && qi + 1 < g.asked.length && g.at[qi + 1] - g.at[qi] <= 7) pairs.push([qi, qi + 1]); });
  return pairs;
}

test("10. a real game: off, no skill option is ever offered; on, a lockdown defender is offered the press and uses it; the cooldown keeps it off the very next question", { timeout: 900000 }, async () => {
  // The premise is a property of the run, so the seed is found by it (B214; it was re-picked by hand on 2026-12-04 and "ad-t10-5" is only the hint now): a lockdown defender
  // is offered the press and one really reaches him. The cooldown check below is CONDITIONAL, and in a real game it usually has nothing to check: questions come 25-70 of
  // their possessions apart (they must clear the stakes line), the press cools down in 8, so a second question inside one cooldown is rare (none in 16 seeds). When it does
  // happen (coolingPairs) it is exact; the cooldown itself is pinned deterministically above (createCooldowns, and playMovePossession starting it only for a press that
  // really reached him), and the season-loop wiring (a tick per possession of theirs, the ready filter, the ask interval) is pinned deterministically in test 20 below.
  const pressRuns = (g) => (g.out.report.defense || []).filter((d) => d.move === "press");
  const { on, off } = await findRun("active-defense-press", {
    hint: "ad-t10-5",
    seedOf: (n) => `ad-t10-${n}`,
    play: async (seed) => ({
      seed,
      on: await game(seed, { skills: ["lockdown"], activeSkills: true, answer: (c) => (c.options.includes("press") ? "press" : "stay") }),
      off: await game(seed, { skills: ["lockdown"], activeSkills: false, answer: () => "stay" }),
    }),
    accept: (r) => r.on.asked.some((o) => o.includes("press")) && pressRuns(r.on).some((d) => d.used),
  });
  // (with the experiment off he is asked about nothing: his gamble alone is below the stakes line, which is exactly why the skill option exists)
  assert.ok(off.asked.every((o) => !o.includes("press") && !o.includes("rim")), "with the experiment off nothing new appears");
  assert.deepEqual(off.out.report.defense ?? [], [], "and nothing is reported");

  assert.ok(on.asked.some((o) => o.includes("press")), "a lockdown defender is offered the press");
  const runs = (on.out.report.defense || []).filter((d) => d.move === "press");
  assert.ok(runs.length >= 1 && runs.every((d) => d.skill === "lockdown"), "the report says which skill he used");
  assert.ok(runs.filter((d) => d.used).length >= 1, "at least one press really reached him");
  for (const [first, next] of coolingPairs(on)) assert.ok(!on.asked[next].includes("press"), `cooling down: question ${next} came ${on.at[next] - on.at[first]} of their possessions after a used press`);
});

test("11. nobody needs a skill: a player with none is offered the BASIC moves, with the basic boost, and the skill is the better version of the same option", { timeout: 900000 }, async () => {
  // An ordinary hero is only asked when it matters (a late chase, a strong stealer): not every game, so the game is found by that (B214), not by a list of seeds tried in order.
  const { seed, none } = await findRun("active-defense-basic", {
    hint: "ad-t11-1",
    seedOf: (n) => `ad-t11-${n}`,
    play: async (s) => ({ seed: s, none: await game(s, { skills: [], activeSkills: true, answer: (c) => (c.options.includes("press") ? "press" : "stay") }) }),
    accept: (r) => r.none.asked.some((o) => o.includes("press") || o.includes("rim")),
  });
  assert.ok(none.asked.length > 0, "a hero with no skill is asked about the defense now");
  assert.ok(none.asked.some((o) => o.includes("press") || o.includes("rim")), "and the basic moves are on offer");
  const runs = (none.out.report.defense || []).filter((d) => d.move);
  assert.ok(runs.every((d) => d.skill === null), "reported as basic, not as a skill he does not have");
  // off: not a trace of any of it
  const off = await game(seed, { skills: [], activeSkills: false, answer: () => "stay" });
  assert.ok(off.asked.every((o) => o.join() === "gamble,stay"));
});

test("11b. defenseMovesFor: both moves for everyone, his skill's version where he has one, the basic one otherwise; a man's own rating moves what the move is worth", () => {
  const plain = defenseMovesFor([]);
  assert.deepEqual(plain.map((m) => [m.move, m.skill, m.boost, m.base]), [["press", null, BASE_BOOST.press, true], ["rim", null, BASE_BOOST.rim, true], ["box", null, BASE_BOOST.box, true]]);
  assert.ok(BASE_BOOST.press < ACTIVE_DEFENSE.lockdown.boost && BASE_BOOST.rim < ACTIVE_DEFENSE.rim_protector.boost, "a skill is the stronger version");
  const mixed = defenseMovesFor(["thief"]);
  assert.deepEqual(mixed.map((m) => [m.move, m.skill, !!m.base]), [["press", "thief", false], ["rim", null, true], ["box", null, true]]);
  assert.equal(defenseMovesFor(["glass_cleaner"])[2].skill, "glass_cleaner", "the rebounding skill is the better box-out");
  assert.ok(ACTIVE_DEFENSE.glass_cleaner.boost > BASE_BOOST.box);
  assert.equal(defenseMovesFor(["thief"])[0].boost, ACTIVE_DEFENSE.thief.boost);
  const facts = { fatigue: 20, fouls: 1, state: "even" };
  const press = (steal, boost) => moveValue("press", { ...facts, stealRating: steal }, { boost, applies: APPLIES.press });
  assert.ok(press(80, BASE_BOOST.press) > press(30, BASE_BOOST.press), "a strong stealer gets more out of the basic move than a weak one");
  assert.ok(press(50, ACTIVE_DEFENSE.thief.boost) > press(50, BASE_BOOST.press), "and the skill adds to the same man");
  assert.ok(press(80, BASE_BOOST.press) > press(30, ACTIVE_DEFENSE.thief.boost), "a strong stealer's basic move beats a weak stealer's skill: the rating is what the possession is played with");
  const rim = (block) => moveValue("rim", { ...facts, blockRating: block }, { boost: BASE_BOOST.rim, applies: APPLIES.rim });
  assert.ok(rim(85) > rim(30), "the same for a block");
});

test("11c. the dialog says which is basic and which is a skill, in both languages, and the feedback names his basics when no skill was used", () => {
  const sim = { youSide: "home", clock: 300, quarter: 3, score: { home: 50, away: 50 } };
  const context = { ...ctxFor(defenseMovesFor(["lockdown"])), tier: "L2" };
  const en = dialogHtml({ sim, playerId: "h", lang: "en", context });
  assert.match(en, /Skill · &quot;Lockdown&quot;|Skill · "Lockdown"/);
  assert.match(en, /Basic move · anyone/, "the rim help is his basic move");
  assert.doesNotMatch(en, CJK);
  const zh = dialogHtml({ sim, playerId: "h", lang: "zh", context });
  assert.match(zh, /专业主动技能 · 「铁壁盯防」/);
  assert.match(zh, /基础操作 · 所有球员可用/);
  // the three basic moves ask for a steal, a block and a box-out: the facts line shows all three ratings, and each price is one short tag (not a sentence three times over)
  assert.match(en, /steal skill \w+ · block \w+ · rebounding \w+/);
  assert.match(zh, /抢断能力.{2} · 盖帽.{2} · 卡位.{2}/);
  assert.equal((en.match(/−5 stamina · 8-possession cooldown/g) || []).length, 3);
  const line = (d, lang) => describeDefenseFeedback([d], lang)[0];
  assert.match(line({ move: "press", skill: null, used: true, steal: true }, "en"), /You put basic defense on the ball handler and took it\./);
  assert.match(line({ move: "rim", skill: null, used: true, blocked: true }, "zh"), /你用基本功补防篮下，盖掉了这次出手/);
  assert.doesNotMatch(line({ move: "press", skill: null, used: false }, "en"), CJK);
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

// ---- AS4: the box-out acts on the TEAM's board, before anyone is picked ----
/** Ask for `kind` on every possession of the right side he is on the floor for; what came of it. */
async function boardRun(kind, delta) {
  const orig = GameSim.prototype.step;
  const seen = [];
  GameSim.prototype.step = function tapped(...a) {
    const mine = this._hero && (this.youSide === "home" ? this.home : this.away);
    const ours = this.possession === this.youSide;
    if (this._hero && (kind === "crash" ? ours : !ours) && mine.onCourt.some((p) => p.id === this._hero)) {
      this.requestedBoard = { playerId: this._hero, kind, teamDelta: delta };
      this.boardUsed = null;
      const r = orig.apply(this, a);
      seen.push(this.boardUsed ? { used: true, mine: this.boardUsed.mine, kind: this.boardUsed.id } : { used: false });
      this.requestedBoard = null;
      this.boardUsed = null;
      return r;
    }
    return orig.apply(this, a);
  };
  try {
    for (const seed of Array.from({ length: 10 }, (_, i) => `ad-t15-${i}`)) {
      const reborn = createRebornState(seed, ROWS);
      reborn.player.coachTrust = 85;
      const season = buildSeason(reborn, ROWS, { league: false });
      await playGame(reborn, season, ROWS, { surge: { startLevel: 1e9, onSurge: async ({ sim, playerId }) => { sim._hero = playerId; return "hold"; } } });
    }
  } finally {
    GameSim.prototype.step = orig;
  }
  const used = seen.filter((x) => x.used);
  return { requests: seen.length, used: used.length, mine: used.filter((x) => x.mine).length, kinds: new Set(used.map((x) => x.kind)) };
}

test("15. the box-out moves the TEAM toss: his side secures the board more often, `boardUsed` only when a board was really taken, and the same for a crash on the other side", async () => {
  const big = await boardRun("box", -5); // clamps their offensive-rebound chance to the engine's floor (0.10)
  const none = await boardRun("box", -1e-9); // a request with no effect: same game, same dice
  assert.ok(big.used >= 40, `a board is taken on a good share of their possessions (${big.used} of ${big.requests})`);
  assert.ok(big.used < big.requests, "and not on every one: a made shot has no rebound, and then the request costs nothing");
  assert.deepEqual([...big.kinds], ["box"]);
  const bigShare = big.mine / big.used;
  const noneShare = none.mine / none.used;
  assert.ok(bigShare > noneShare + 0.04, `his side secures more (${(100 * bigShare).toFixed(0)}% against ${(100 * noneShare).toFixed(0)}% with a request that does nothing)`);
  assert.ok(bigShare <= 0.95, `the engine's own floor still rules (${(100 * bigShare).toFixed(0)}%)`);
  const crash = await boardRun("crash", 5); // clamps our offensive-rebound chance to the engine's ceiling (0.42)
  const crashNone = await boardRun("crash", 1e-9);
  assert.ok(crash.mine / crash.used > crashNone.mine / crashNone.used + 0.05, "a crash makes OUR side's second chance likelier, on our possession");
  assert.deepEqual([...crash.kinds], ["crash"]);
});

test("16. the box-out is graded on the team's board, not on whose hands it landed in; its delta scales with his rebounding; its value is small and honest", () => {
  assert.equal(defenseExecution({ move: "box", used: true, boardMine: true, rebounded: false }), 1, "a teammate got it: the credit is his");
  assert.equal(defenseExecution({ move: "box", used: true, boardMine: true, rebounded: true }), 1);
  assert.equal(defenseExecution({ move: "box", used: true, boardMine: false }), 0, "they got it anyway: no credit, no blame");
  assert.equal(defenseExecution({ move: "box", used: true, boardMine: true, foul: true, fouls: 2 }), -0.6, "a foul is still its price");
  const [box] = defenseMovesFor([]).filter((m) => m.move === "box");
  const weak = requestFor("h", box, { rebound: 30 });
  const strong = requestFor("h", box, { rebound: 90 });
  assert.equal(weak.kind, "box");
  assert.ok(weak.teamDelta < 0 && strong.teamDelta < weak.teamDelta, "the delta is on THEIR chance (negative), and a better rebounder delivers more of it");
  assert.ok(Math.abs(boxFactor(30) - 0.6) < 1e-9 && Math.abs(boxFactor(90) - 1.4) < 1e-9 && Math.abs(boxFactor(undefined) - boxFactor(50)) < 1e-9 && boxFactor(50) > 0.8 && boxFactor(50) < 0.9, "an unknown rating is an average one");
  const facts = { fatigue: 20, fouls: 1, state: "even" };
  const v = (r, b = BASE_BOOST.box) => moveValue("box", { ...facts, reboundRating: r }, { boost: b, applies: APPLIES.box });
  assert.ok(v(90) > v(30), "a big man's box-out is worth more than a guard's");
  assert.ok(v(50, ACTIVE_DEFENSE.glass_cleaner.boost) > v(50), "and the skill adds");
  assert.ok(v(90, ACTIVE_DEFENSE.glass_cleaner.boost) < 0.05, "small: a box-out is never the reason the question is asked");
});

test("17. the box-out in the dialog and the report, both languages", () => {
  const sim = { youSide: "home", clock: 300, quarter: 3, score: { home: 50, away: 50 } };
  const context = { ...ctxFor(defenseMovesFor(["glass_cleaner"])), tier: "L2" };
  const en = dialogHtml({ sim, playerId: "h", lang: "en", context });
  assert.match(en, /data-option="box"/);
  assert.match(en, /Box out[\s\S]*Skill · (&quot;|")Glass Cleaner/);
  assert.match(en, /a teammate's board counts for you\)/);
  assert.doesNotMatch(en, CJK);
  assert.match(dialogHtml({ sim, playerId: "h", lang: "zh", context }), /卡位抢板[\s\S]*队友抢到也算你的）/);
  const line = (d, lang) => describeDefenseFeedback([{ move: "box", skill: null, ...d }], lang)[0];
  assert.match(line({ used: false }, "en"), /no rebound to fight for: no stamina spent, no cooldown/);
  assert.match(line({ used: false }, "zh"), /没有篮板可争——没有消耗体力/);
  assert.match(line({ used: true, rebounded: true, boardMine: true }, "en"), /got the rebound yourself/);
  assert.match(line({ used: true, rebounded: false, boardMine: true }, "en"), /a teammate took it; part of it is yours/);
  assert.match(line({ used: true, rebounded: false, boardMine: true }, "zh"), /队友抢到，功劳有你的一份/);
  assert.match(line({ used: true, rebounded: false, boardMine: false }, "en"), /still got the rebound \(stamina −5, cooling down\)/);
  const many = [{ used: true, rebounded: true, boardMine: true }, { used: true, boardMine: true }, { used: true, boardMine: false }, { used: false }].map((d) => ({ move: "box", skill: null, ...d }));
  const lines = describeDefenseFeedback(many, "en");
  assert.equal(lines.length, 1);
  assert.match(lines[0], /boxed out with basic defense 3 times and your side got 2 of the boards \(you took 1 yourself\) \(stamina −5 each\)\. \(1 more never reached you and cost nothing\)/);
  assert.doesNotMatch(lines.join(" "), CJK);
});

test("18. the L1 bubble (what an ordinary hero actually sees): every option has a real label, a tooltip, and a skill's name on its chip; nothing raw, nothing Chinese in English", () => {
  const context = ctxFor(defenseMovesFor(["lockdown"]));
  const en = agencyBubbleHtml({ lang: "en", context });
  assert.deepEqual([...en.matchAll(/data-option="(\w+)"/g)].map((m) => m[1]), ["press", "rim", "box", "gamble", "stay"]);
  assert.match(en, /data-option="box"[^>]*><kbd>3<\/kbd> Box out</);
  assert.match(en, /data-option="press"[^>]*><kbd>1<\/kbd> Press · Lockdown</, "his skill is on the chip: a phone has no hover");
  assert.doesNotMatch(en, /> (press|rim|box)</, "no raw ids");
  assert.match(en, /data-option="box" data-key="3" title="Basic move · anyone/, "the tooltip says what it is");
  assert.doesNotMatch(en, CJK);
  const zh = agencyBubbleHtml({ lang: "zh", context });
  assert.match(zh, /卡位</);
  assert.match(zh, /持球压迫 · 铁壁盯防</);
});

test("19. every option the defence question can show is a legal answer (the view throws on an unknown one: `box` once was not)", () => {
  const ids = ctxFor(defenseMovesFor([])).options;
  assert.deepEqual(ids, ["press", "rim", "box", "gamble", "stay"]);
  for (const id of ids) assert.ok(CHOICE_IDS.includes(id), `${id} is a legal answer`);
  for (const id of Object.keys(DEFENSE_MOVES)) assert.ok(CHOICE_IDS.includes(id), `${id}: a new basic move is a legal answer the moment it exists`);
});

// ---- the season loop's wiring, pinned deterministically (B193's open item: test 10's real-game check cannot see it) ----
test("20. the season loop's wiring: a tick per opponent possession only while he is on the floor, the ready filter, and the ask interval", () => {
  const moves = defenseMovesFor(["thief", "block_artist"]); // press (skill) + rim (skill) + box (basic), in offer order
  const ids = (ms) => ms.map((m) => m.move);
  // a press he just used: 8 of their possessions before it is offered again
  const cd = createCooldowns();
  cd.start("press");
  let s = stepDefenseAsk({ defenseCooldown: 0, cooldowns: cd, ownedMoves: moves, onCourt: true });
  assert.deepEqual(ids(s.moves), ["rim", "box"], "cooling down: not offered");
  assert.equal(s.mayAsk, true, "the ask interval itself has run out");
  for (let i = 0; i < DEFENSE_MOVES.press.cooldown - 2; i++) s = stepDefenseAsk({ defenseCooldown: 0, cooldowns: cd, ownedMoves: moves, onCourt: true });
  assert.deepEqual(ids(s.moves), ["rim", "box"], "one possession short");
  s = stepDefenseAsk({ defenseCooldown: 0, cooldowns: cd, ownedMoves: moves, onCourt: true });
  assert.deepEqual(ids(s.moves), ["press", "rim", "box"], "the eighth possession frees it");
  // possessions he sat out cool nothing down
  const cd2 = createCooldowns();
  cd2.start("press");
  for (let i = 0; i < DEFENSE_MOVES.press.cooldown; i++) s = stepDefenseAsk({ defenseCooldown: 2, cooldowns: cd2, ownedMoves: moves, onCourt: false });
  assert.equal(cd2.left("press"), DEFENSE_MOVES.press.cooldown, "eight benched possessions, still a full cooldown");
  assert.equal(s.defenseCooldown, 2, "and the ask interval did not move either");
  assert.equal(s.mayAsk, false, "benched: no question is built at all");
  // the ask interval: one question every DEFENSE_COOLDOWN of their possessions, on the floor only
  const cd3 = createCooldowns();
  s = stepDefenseAsk({ defenseCooldown: DEFENSE_COOLDOWN, cooldowns: cd3, ownedMoves: moves, onCourt: true });
  assert.equal(s.defenseCooldown, DEFENSE_COOLDOWN - 1);
  assert.equal(s.mayAsk, false);
  for (let i = 0; i < DEFENSE_COOLDOWN - 2; i++) s = stepDefenseAsk({ defenseCooldown: s.defenseCooldown, cooldowns: cd3, ownedMoves: moves, onCourt: true });
  assert.equal(s.defenseCooldown, 1);
  assert.equal(s.mayAsk, false, "one possession short");
  s = stepDefenseAsk({ defenseCooldown: s.defenseCooldown, cooldowns: cd3, ownedMoves: moves, onCourt: true });
  assert.equal(s.defenseCooldown, 0);
  assert.equal(s.mayAsk, true, "the fourth possession frees the question");
});
