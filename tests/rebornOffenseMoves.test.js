/**
 * AS4 (the offence's half) + AS5, first batch: the offensive glass and the screen he sets, for EVERYONE (a skill is the better version, not the licence).
 * Rules are pinned per rule; plays and the question read the REAL engine. Game results are never asserted (policy), only what the engine really did, what was charged and
 * what comes back unchanged.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GameSim, calcMakeProb } from "../js/engine/sim.js";
import { PNR_TUNING, cleanPnrPlan, pnrScreenMake, resolvePnrPlay, screenQuality } from "../js/engine/pnrPlan.js";
import { seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import { ACTIVE_OFFENSE, APPLIES, BASE_BOOST, OFFENSE_MOVES, createCooldowns, fatigueAfter, moveValue, offenseMovesFor, requestFor } from "../js/reborn/activeSkills.js";
import { CRASH_MIN_REBOUND, MAX_OPTIONS, crashExecution, crashOffer, playCrashPossession, playSetScreenPossession, setScreenOffer, settleSetScreen } from "../js/reborn/offenseMoves.js";
import { buildDecisionContext, decisionQuality } from "../js/reborn/agency.js";
import { CHOICE_IDS, buildSeason, playGame } from "../js/reborn/season.js";
import { createRebornState } from "../js/reborn/identity.js";
import { normalizeAwakeningState } from "../js/career/player/signatureAwakening.js";
import { agencyBubbleHtml, agencyDialogHtml, describeTeamplayFeedback } from "../js/ui/reborn/agencyView.js";
import { describeOffenseFeedback } from "../js/ui/reborn/offenseMovesView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;

function liveSim(seed = 101, { clock = 600 } = {}) {
  const sim = new GameSim({ home: realTeam("SEA", 1996), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(seed), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true, clock });
  return sim;
}
const isBig = (p) => ["C", "PF"].includes(p.playPos || p.pos);
const bigOf = (sim) => sim.home.onCourt.find(isBig);
const guardOf = (sim) => sim.home.onCourt.find((p) => !isBig(p));
/** Step to a possession of ours with time on the clock. */
function toOurPossession(sim) {
  for (let i = 0; i < 60 && sim.running && !(sim.possession === "home" && sim.clock > 30); i++) sim.step();
  return sim;
}

test("1. the glass is a question for a rebounder, the screen for a big with a ball handler to screen for; neither on their possession, nor with no time", () => {
  const sim = toOurPossession(liveSim());
  const big = bigOf(sim);
  const guard = guardOf(sim);
  assert.ok(big && guard, "the SuperSonics' floor has a big and a guard");
  assert.ok(Number(big.rebound) >= CRASH_MIN_REBOUND, "the fixture big is a rebounder");

  assert.deepEqual(crashOffer(sim, big.id), { kind: "crash", rating: Number(big.offReb ?? big.rebound) });
  const saved = { rebound: big.rebound, offReb: big.offReb };
  const others = sim.home.onCourt.filter((p) => p.id !== big.id);
  const savedOthers = others.map((p) => [p, p.rebound, p.offReb]);
  big.rebound = 40;
  big.offReb = undefined;
  for (const p of others) { p.rebound = 70; p.offReb = 70; }
  assert.equal(crashOffer(sim, big.id), null, "a big below the line with better rebounders around him is not asked about the glass");
  for (const p of others.slice(1)) { p.rebound = 20; p.offReb = 20; } // one man is better: he is second best
  assert.ok(crashOffer(sim, big.id), "but a big of 40 who is one of the two best on the floor's glass IS the glass (the road of a rebounding specialist starts there, not at 60)");
  const guard0 = guardOf(sim);
  guard0.rebound = 20; guard0.offReb = 20;
  assert.equal(crashOffer(sim, guard0.id), null, "and a guard needs the number: the rank alone does not ask him");
  big.rebound = saved.rebound; big.offReb = saved.offReb;
  for (const [p, r, o] of savedOthers) { p.rebound = r; p.offReb = o; }

  const offer = setScreenOffer(sim, big.id);
  assert.ok(offer, "a big can screen for somebody");
  const handler = sim.home.onCourt.find((p) => p.id === offer.teammateId);
  assert.ok(handler && handler.id !== big.id, "an on-court teammate, never himself");
  const score = (p) => Math.max(Number(p.three) || 0, Number(p.paint) || 0);
  assert.equal(score(handler), Math.max(...sim.home.onCourt.filter((p) => p.id !== big.id).map(score)), "the best SCORER on the floor (the scorer's possession measured +0.06 over the flow)");
  assert.ok(["roll", "pop"].includes(offer.afterScreen) && offer.alt !== offer.afterScreen);
  assert.ok(offer.quality >= -1 && offer.quality <= 1 && offer.quality === screenQuality(big, handler, null), "the offer says how good his screen is (the engine counts the same number)");
  const shooterBig = { ...big, three: 70, paint: 50 };
  const rollBig = { ...big, three: 30, paint: 80 };
  const swap = (b) => ({ ...sim, home: { ...sim.home, onCourt: sim.home.onCourt.map((p) => (p.id === big.id ? b : p)) } });
  assert.equal(setScreenOffer(swap(shooterBig), big.id).afterScreen, "pop", "a shooter pops");
  assert.equal(setScreenOffer(swap(rollBig), big.id).afterScreen, "roll", "the rest roll");

  assert.equal(setScreenOffer(sim, guard.id), null, "a guard is not asked to set the screen");
  sim.possession = "away";
  assert.equal(crashOffer(sim, big.id), null, "not on their possession");
  assert.equal(setScreenOffer(sim, big.id), null);
  sim.possession = "home";
  sim.clock = 5;
  assert.equal(crashOffer(sim, big.id), null, "no time");
  assert.equal(setScreenOffer(sim, big.id), null);
});

test("2. the rules: both moves for everyone, his glass skill's version where he has one; the lever points the right way and scales with HIS rebounding; the price is paid in stamina and a cooldown", () => {
  const plain = offenseMovesFor([]);
  assert.deepEqual(plain.map((m) => [m.move, m.skill, !!m.base]), [["setscreen", null, true], ["organize", null, true], ["crash", null, true], ["cut", null, true], ["space", null, true]]);
  assert.equal(plain.find((m) => m.move === "crash").boost, BASE_BOOST.crash);
  const skilled = offenseMovesFor(["board_man", "rebound_maniac", "lockdown", "nonsense"]);
  assert.deepEqual(skilled.map((m) => [m.move, m.skill]), [["setscreen", null], ["organize", null], ["crash", "rebound_maniac"], ["cut", null], ["space", null]], "the strongest glass skill; foreign skills and unknown ids are ignored");
  assert.ok(BASE_BOOST.crash < ACTIVE_OFFENSE.board_man.boost && ACTIVE_OFFENSE.board_man.boost < ACTIVE_OFFENSE.rebound_maniac.boost, "a skill is the stronger version");

  const crash = plain.find((m) => m.move === "crash");
  const weak = requestFor("h", crash, { rebound: 30 });
  const strong = requestFor("h", crash, { rebound: 90 });
  assert.equal(weak.kind, "crash");
  assert.ok(weak.teamDelta > 0 && strong.teamDelta > weak.teamDelta, "OUR side's chance goes UP, and a better rebounder delivers more of it");
  assert.equal(weak.weight, 1.5, "and he is the likelier one to get it (the weight the measurement used)");

  const cool = createCooldowns();
  assert.ok(cool.ready("crash") && cool.ready("setscreen"));
  cool.start("setscreen");
  assert.equal(cool.left("setscreen"), OFFENSE_MOVES.setscreen.cooldown);
  assert.ok(cool.ready("crash"), "each move has its own cooldown");
  assert.equal(fatigueAfter(10, "crash"), 10 + OFFENSE_MOVES.crash.fatigue);
  assert.equal(fatigueAfter(98, "setscreen"), 100, "capped like the engine");

  const facts = { fatigue: 20, fouls: 1, state: "even" };
  const v = (r, b = BASE_BOOST.crash) => moveValue("crash", { ...facts, reboundRating: r }, { boost: b, applies: APPLIES.crash });
  assert.ok(v(90) > v(30) && v(50, ACTIVE_OFFENSE.rebound_maniac.boost) > v(50));
  assert.ok(v(90, ACTIVE_OFFENSE.rebound_maniac.boost) < 0.1, "small: it never outbids the possession itself");
  assert.ok(moveValue("crash", { ...facts, fatigue: 90, reboundRating: 70 }, { boost: BASE_BOOST.crash, applies: APPLIES.crash }) < v(70), "a tired man pays for it");
  assert.equal(crashExecution({ used: true, boardMine: true }), 1, "a teammate's offensive board is his doing too");
  assert.equal(crashExecution({ used: true, boardMine: false }), 0, "a board they got is nothing, not blame");
  assert.equal(crashExecution({ used: false, boardMine: false }), 0);
});

test("3. the glass on a real floor: charged only when a miss really met it, graded on the TEAM's board, the request never outlives its possession", () => {
  const sim = liveSim(7, { clock: 2400 });
  const me = bigOf(sim);
  const move = offenseMovesFor([]).find((m) => m.move === "crash");
  let used = 0;
  let idle = 0;
  let mine = 0;
  const sets = [];
  let fat = me.fatigue || 0;
  Object.defineProperty(me, "fatigue", { configurable: true, get: () => fat, set: (x) => { sets.push(x); fat = x; } });
  // Sample 20 used, not 4: at a ~25% offensive-board rate "his side secured at least one" over a
  // handful of misses is a coin flip against any trajectory shift (0 of 7 after B240 AC5 pacing,
  // CI 50462403339; discipline-off reproduced the pre-AC5 2 of 9 exactly). The line is unchanged.
  for (let i = 0; i < 400 && sim.running && (used < 20 || idle < 4); i++) {
    toOurPossession(sim);
    if (!sim.running) break;
    const cooldowns = createCooldowns();
    sets.length = 0;
    const run = playCrashPossession(sim, { playerId: me.id, move, cooldowns });
    assert.equal(sim.requestedBoard, null, "the request is gone");
    assert.equal(sim.boardUsed, null, "and so is its report");
    assert.equal(run.move, "crash");
    if (run.used) {
      used++;
      mine += run.boardMine ? 1 : 0;
      assert.equal(cooldowns.left("crash"), OFFENSE_MOVES.crash.cooldown, "a used glass cools down");
      assert.ok(sets.length >= 2 && sets.at(-1) === Math.min(100, sets.at(-2) + OFFENSE_MOVES.crash.fatigue), "and costs the stamina");
    } else {
      idle++;
      assert.equal(cooldowns.left("crash"), 0, "no miss to fight for: no cooldown");
      assert.ok(!(sets.length >= 2 && sets.at(-1) === Math.min(100, sets.at(-2) + OFFENSE_MOVES.crash.fatigue)), "and no stamina");
      assert.equal(run.boardMine, false);
    }
    sim.step(); // their possession: play on
  }
  assert.ok(used >= 20 && idle >= 4, `both cases happened (${used} used, ${idle} idle)`);
  assert.ok(mine >= 1, "his side secured at least one of them");
});

test("4. the screen he sets on a real floor: he IS the screener and the teammate is the handler, the plan and the ball come back untouched, and the price is paid", () => {
  const sim = toOurPossession(liveSim(11));
  const me = bigOf(sim);
  const offer = setScreenOffer(sim, me.id);
  const team = sim.home;
  const plan = team.gameplan;
  const orders = sim.home.onCourt.map((p) => p.orders);
  let seen = null;
  const realStep = sim.step.bind(sim);
  sim.step = () => { seen = { plan: team.gameplan?.pnr ? { ...team.gameplan.pnr } : null, handler: sim.requestedBallHandlerId }; return realStep(); };
  const cooldowns = createCooldowns();
  const run = playSetScreenPossession(sim, { playerId: me.id, offer, cooldowns });
  sim.step = realStep;
  assert.equal(seen.plan?.screenerId, me.id, "the engine was told HE sets the screen");
  assert.equal(seen.plan?.afterScreen, offer.afterScreen);
  assert.equal(seen.handler, offer.teammateId, "and the scorer has the ball");
  assert.equal(team.gameplan, plan, "the team's own plan is back");
  assert.deepEqual(sim.home.onCourt.map((p) => p.orders), orders, "every order is back");
  assert.equal(sim.requestedBallHandlerId, null);
  assert.equal(run.move, "setscreen");
  assert.equal(run.used, true);
  assert.ok(Number.isInteger(run.points) && run.points >= 0 && typeof run.turnover === "boolean");
  assert.equal(cooldowns.left("setscreen"), OFFENSE_MOVES.setscreen.cooldown, "the cooldown started: it was his action");

  const item = settleSetScreen({ decisionId: "d1", offer, points: 2, critical: false });
  assert.equal(item.kind, "setscreen");
  assert.ok(item.id.includes("|setscreen|") && !item.id.includes("|screen|"), "its own evidence id: it cannot collide with a screen he took");
  assert.equal(item.delta, 0.5);
  assert.equal(settleSetScreen({ decisionId: "d1", offer, turnover: true }).delta, -0.5);
  assert.equal(settleSetScreen({ decisionId: "d1", offer, points: 0 }).delta, 0, "a miss after a good screen is nothing");
});

test("5. the question: the two moves join it only for a man they fit, never as a wall, and they do not move what the old options were graded against", () => {
  const sim = toOurPossession(liveSim(5));
  const big = bigOf(sim);
  const guard = guardOf(sim);
  const base = { decisionId: "t5", iq: 60, trust: 50, autonomy: 30 };
  const without = buildDecisionContext(sim, big.id, base);
  const withMoves = buildDecisionContext(sim, big.id, { ...base, offenseMoves: offenseMovesFor([]) });
  assert.ok(!without.options.includes("crash") && !without.options.includes("setscreen"), "no moves handed in (the experiment off): not a trace of them");
  assert.ok(withMoves.options.includes("setscreen") && withMoves.options.includes("crash"), "a rebounding big is offered both");
  assert.equal(withMoves.options.at(-1), "pass", "'keep reading' stays last");
  assert.ok(withMoves.options.length <= MAX_OPTIONS, "never a wall of buttons");
  assert.ok(!withMoves.moves.some((m) => m.move === "organize") && ["setscreen", "crash"].every((id) => withMoves.moves.some((m) => m.move === id)), "the big is no passer: organizing is not on his table");
  assert.equal(withMoves.screenSetOffer.teammateId, setScreenOffer(sim, big.id).teammateId);
  assert.ok(withMoves.crashOffer, "the glass carries what it was priced from");

  // the new options never move the baseline the old ones are graded against
  assert.equal(decisionQuality(withMoves.values, "drive"), decisionQuality(without.values, "drive"));
  assert.equal(decisionQuality(withMoves.values, "pullup"), decisionQuality(without.values, "pullup"));
  assert.deepEqual(withMoves.observation, without.observation, "and the read he is shown (and the auto pilot's pick) is the same");
  // honest values: the glass is the flow of the possession plus a little; the screen is priced like a screen taken
  assert.ok(withMoves.values.crash > withMoves.values.pass && withMoves.values.crash < withMoves.values.pass + 0.1);
  assert.ok(withMoves.values.setscreen > withMoves.values.pass && withMoves.values.setscreen < withMoves.values.pass + 0.1, "priced as measured (+0.06 +/-0.014 over the flow): a little over it, never a windfall");

  const guardCtx = buildDecisionContext(sim, guard.id, { ...base, offenseMoves: offenseMovesFor([]) });
  assert.ok(!guardCtx.options.includes("setscreen"), "a guard is not asked to set a screen");
  assert.equal(guardCtx.options.includes("crash"), Number(guard.offReb ?? guard.rebound) >= CRASH_MIN_REBOUND);
  const cooling = buildDecisionContext(sim, big.id, { ...base, offenseMoves: offenseMovesFor([]).filter((m) => m.move !== "crash") });
  assert.ok(!cooling.options.includes("crash") && cooling.options.includes("setscreen"), "a move on cooldown is simply not on the table");
  assert.ok(!withMoves.options.includes("screenAlt") && withMoves.options.includes("screen"), "a long question keeps a teammate's screen once: asking for the other way gives way (seven options is what a phone shows)");
  assert.ok(withMoves.options.length <= 7);
  assert.ok(without.options.includes("screenAlt"), "and with no moves handed in the question is exactly what it was");
  for (const id of withMoves.options.filter((o) => o !== "drive" && o !== "pullup")) assert.ok(CHOICE_IDS.includes(id), `${id} is a legal answer (the view throws on an unknown one)`);
});

// ---- the driver: a real Reborn game ----
async function game(seed, { skills = [], activeSkills, answer }) {
  const reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = 85;
  reborn.player.awakening = normalizeAwakeningState(null);
  for (const skillId of skills) reborn.player.awakening.awakened.push({ skillId, source: "awakened", game: 1, season: 1997, evidence: {} });
  const season = buildSeason(reborn, ROWS, { league: false });
  const offered = [];
  const out = await playGame(reborn, season, ROWS, {
    activeSkills,
    participation: { getMode: () => "full" },
    onTakeover: async ({ context }) => {
      if (!context || context.side === "defense") return { choiceId: "pass" };
      offered.push(context.options.slice());
      return { choiceId: answer(context) };
    },
  });
  return { out, offered };
}

test("6. a real game: with the experiment off nothing is offered; on, a big is offered both, takes them, and the report says what each did", async () => {
  const pick = (c) => (c.options.includes("crash") ? "crash" : c.options.includes("setscreen") ? "setscreen" : "pass");
  let on = null;
  let seed = null;
  for (const s of ["of-t6a", "of-t6b", "of-t6c", "of-t6d", "of-t6e", "of-t6f", "of-t6g", "of-t6h"]) {
    on = await game(s, { activeSkills: { skills: [] }, answer: pick });
    seed = s;
    if (on.offered.some((o) => o.includes("crash")) && on.offered.some((o) => o.includes("setscreen"))) break;
  }
  assert.ok(on.offered.some((o) => o.includes("crash")), "a rebounder is offered the glass");
  assert.ok(on.offered.some((o) => o.includes("setscreen")), "a big is offered the screen");
  assert.ok(on.offered.every((o) => o.length <= MAX_OPTIONS && o.at(-1) === "pass"));
  const rows = on.out.report.offense || [];
  assert.ok(rows.length >= 1 && rows.every((r) => r.skill === null), "reported, and as basic moves");
  assert.ok(rows.filter((r) => r.move === "crash").every((r) => typeof r.used === "boolean"));
  assert.ok(rows.filter((r) => r.move === "setscreen").every((r) => r.used === true && Number.isInteger(r.points)));
  // the screens he set reach the teammate ledger once, under their own kind
  const items = (on.out.report.teamplay?.items || []).filter((i) => i.kind === "setscreen");
  assert.equal(new Set(items.map((i) => i.id)).size, items.length, "once per game and teammate");

  const off = await game(seed, { activeSkills: false, answer: pick });
  assert.ok(off.offered.every((o) => !o.includes("crash") && !o.includes("setscreen")), "with the experiment off not a trace of it");
  assert.deepEqual(off.out.report.offense ?? [], [], "and nothing is reported");
});

test("7. the words: every option says what it is and what it costs, in both languages, nothing raw and nothing Chinese in English; the screen he set is told as HIS screen", () => {
  const sim = { youSide: "home", clock: 300, quarter: 3, score: { home: 50, away: 50 } };
  const mate = { teammateId: "m", personId: "m", name: "皮蓬", nameEn: "Pippen", pos: "SF", afterScreen: "roll", alt: "pop", quality: 0.1 };
  const base = { decisionId: "d", options: ["drive", "pullup", "setscreen", "crash", "pass"], values: { drive: 1, pullup: 1, pass: 1, setscreen: 1, crash: 1 }, coach: null, coachInstruction: null, observation: { pick: "drive", clarity: "fair" }, playerState: { trust: 50, autonomy: 30, iq: 60 }, screenSetOffer: mate, tier: "L2" };
  const plainCtx = { ...base, moves: [{ move: "setscreen", skill: null, boost: 0 }, { move: "crash", skill: null, boost: 0.03 }] };
  const skillCtx = { ...base, moves: [{ move: "setscreen", skill: null, boost: 0 }, { move: "crash", skill: "rebound_maniac", boost: 0.08 }] };
  const en = agencyDialogHtml({ sim, playerId: "h", lang: "en", context: plainCtx });
  assert.match(en, /Set a screen[\s\S]*Basic move · anyone\. Screen for Pippen: he runs the pick and roll and takes the finish, you roll\. Your screen is ordinary: the better it is, the better his shot; no promise\. −5 stamina · 8-possession cooldown/);
  assert.match(en, /Crash the glass[\s\S]*Basic move · anyone\. If this one is missed, your side is likelier to get the offensive board \(a teammate's counts for you\)\. −5 stamina · 8-possession cooldown/);
  assert.match(agencyDialogHtml({ sim, playerId: "h", lang: "en", context: skillCtx }), /Skill · (&quot;|")[^<]*Maniac/i, "his glass skill is named");
  assert.doesNotMatch(en, CJK);
  assert.match(agencyDialogHtml({ sim, playerId: "h", lang: "en", context: { ...plainCtx, screenSetOffer: { ...mate, quality: 0.5 } } }), /Your screen is solid/);
  assert.match(agencyDialogHtml({ sim, playerId: "h", lang: "zh", context: { ...plainCtx, screenSetOffer: { ...mate, quality: -0.4 } } }), /你的掩护偏弱/);
  const zh = agencyDialogHtml({ sim, playerId: "h", lang: "zh", context: plainCtx });
  assert.match(zh, /主动掩护[\s\S]*基础操作 · 所有球员可用。给 皮蓬 掩护，让他持球打挡拆并终结（你顺下）。你的掩护一般：越扎实，他的出手越好；不保证进球。体力 −5 · 冷却 8 个回合/);
  assert.match(zh, /冲抢进攻篮板[\s\S]*队友抢到也算你的/);
  const bubble = agencyBubbleHtml({ lang: "en", context: skillCtx });
  assert.match(bubble, /data-option="crash"[^>]*><kbd>4<\/kbd> Crash · /, "the bubble's chip has a real label");
  assert.doesNotMatch(bubble, /> (crash|setscreen)</);
  assert.match(bubble, /data-option="setscreen" data-key="3" title="Basic move · anyone/);

  const line = (d, lang) => describeOffenseFeedback([{ move: "crash", skill: null, ...d }], lang)[0];
  assert.match(line({ used: false }, "en"), /no miss to fight for: no stamina spent, no cooldown/);
  assert.match(line({ used: false }, "zh"), /没有出现篮板：没有消耗体力/);
  assert.match(line({ used: true, rebounded: true, boardMine: true }, "en"), /got the board yourself/);
  assert.match(line({ used: true, rebounded: false, boardMine: true }, "en"), /a teammate took it, and the second chance is partly yours/);
  assert.match(line({ used: true, rebounded: false, boardMine: true }, "zh"), /队友抢到了，这次二次进攻有你的一份/);
  assert.match(line({ used: true, rebounded: false, boardMine: false }, "en"), /they still got the rebound/);
  const many = [{ used: true, rebounded: true, boardMine: true }, { used: true, boardMine: true }, { used: true, boardMine: false }, { used: false }].map((d) => ({ move: "crash", skill: null, ...d }));
  const lines = describeOffenseFeedback(many, "en");
  assert.equal(lines.length, 1);
  assert.match(lines[0], /crashed the glass with the basics 3 times and your side got 2 of the boards \(you took 1 yourself\)/);
  assert.match(lines[0], /\(1 more never met a miss and cost nothing\)/);
  assert.doesNotMatch(lines.join(" "), CJK);
  assert.deepEqual(describeOffenseFeedback([{ move: "setscreen", used: true }], "en"), [], "the screen he set is told by the teammate feedback (with the chemistry), not twice");

  const item = (d) => ({ id: "x", kind: "setscreen", name: "皮蓬", nameEn: "Pippen", ...d });
  const say = (d, lang) => describeTeamplayFeedback({ items: [item(d)], moved: [] }, lang)[0];
  assert.match(say({ points: 2, reason: "screenScored" }, "en"), /Your screen for Pippen paid off \(2 pts\)/);
  assert.match(say({ points: 0, reason: "missed" }, "en"), /You screened for Pippen; it did not fall, but the play itself was fine/);
  assert.match(say({ points: 0, reason: "turnover" }, "en"), /You screened for Pippen; the possession ended in a turnover/);
  assert.match(say({ points: 2, reason: "screenScored" }, "zh"), /你给 皮蓬 做的掩护换来了得分（2 分）/);
});

test("8. English is English: the teammate's line, the coach's call and the feed card carry plain quotes, not Chinese corner brackets", () => {
  const sim = { youSide: "home", clock: 300, quarter: 3, score: { home: 50, away: 50 } };
  const offer = { teammateId: "m", personId: "m", name: "皮蓬", nameEn: "Pippen", pos: "SF", afterScreen: "roll", alt: "pop", fact: null };
  const ctx = { decisionId: "d", options: ["drive", "pullup", "screen", "screenAlt", "pass"], values: { drive: 1, pullup: 1, pass: 1, screen: 1, screenAlt: 1 }, offer, coach: null, coachInstruction: null, observation: { pick: "drive", clarity: "fair" }, playerState: { trust: 50, autonomy: 30, iq: 60 }, tier: "L2" };
  const en = agencyDialogHtml({ sim, playerId: "h", lang: "en", context: ctx });
  assert.match(en, /data-testid="teammate-offer"[\s\S]*<p>"/);
  assert.doesNotMatch(en, CJK);
  assert.match(agencyDialogHtml({ sim, playerId: "h", lang: "zh", context: ctx }), /<p>「/, "and Chinese keeps its own brackets");
  assert.doesNotMatch(agencyBubbleHtml({ lang: "en", context: ctx }), CJK);
});

test("9. the quality of a screen: strength and IQ of the screener, the handler's speed and handle, the man who fights over it; it is counted only when asked, and it lands on the make probability", () => {
  const avg = { strength: 50, iq: 50, speed: 50, handle: 50, perimDef: 50 };
  assert.equal(screenQuality(avg, avg, avg), 0, "an average screener, an average handler, an average defender: nothing");
  assert.equal(screenQuality(null, avg, avg), 0);
  const strong = { ...avg, strength: 85, iq: 80 };
  const weak = { ...avg, strength: 25, iq: 30 };
  assert.ok(screenQuality(strong, avg, avg) > 0.5 && screenQuality(weak, avg, avg) < -0.5, "a strong, smart screener is clearly good and a weak, careless one clearly poor");
  assert.ok(screenQuality(strong, { ...avg, speed: 90, handle: 90 }, avg) > screenQuality(strong, avg, avg), "a quicker handler uses it better");
  assert.ok(screenQuality(strong, avg, { ...avg, perimDef: 90 }) < screenQuality(strong, avg, avg), "a better defender fights over it");
  assert.ok(screenQuality(strong, avg, avg) > screenQuality({ ...avg, strength: 85 }, avg, avg), "IQ counts as well as strength (the angle, the timing)");
  for (const q of [screenQuality({ strength: 100, iq: 100 }, { speed: 100, handle: 100 }, { perimDef: 0 }), screenQuality({ strength: 0, iq: 0 }, { speed: 0, handle: 0 }, { perimDef: 100 })]) assert.ok(q >= -1 && q <= 1);

  const on = (extra = {}) => resolvePnrPlay({ screenerId: "s", afterScreen: "roll", quality: true, ...extra }, [{ id: "s", ...strong }, { id: "h", ...avg }], { id: "h", ...avg });
  const play = on();
  assert.equal(play.quality, true);
  assert.ok(pnrScreenMake(play, avg, avg) > 0 && pnrScreenMake(play, avg, avg) <= PNR_TUNING.screenMakeMax, "a good screen adds to the make probability, never more than the cap");
  assert.ok(Math.abs(pnrScreenMake(play, avg, avg, { kickedOut: true }) / pnrScreenMake(play, avg, avg) - 0.7) < 1e-9, "a kick-out to the roller gets 70% of it");
  const poor = resolvePnrPlay({ screenerId: "s", afterScreen: "roll", quality: true }, [{ id: "s", ...weak }, { id: "h", ...avg }], { id: "h", ...avg });
  assert.ok(pnrScreenMake(poor, avg, avg) < 0, "a poor screen costs");
  assert.equal(pnrScreenMake(on({ afterScreen: "slip" }), avg, avg), 0, "a slip is no screen");
  assert.equal(pnrScreenMake(on({ afterScreen: "ghost" }), avg, avg), 0, "and neither is a ghost");
  const plain = resolvePnrPlay({ screenerId: "s", afterScreen: "roll" }, [{ id: "s", ...strong }, { id: "h", ...avg }], { id: "h", ...avg });
  assert.equal(pnrScreenMake(plain, avg, avg), 0, "a plan that does not ask for it (every coach's board) is exactly what it was");
  assert.equal(pnrScreenMake(null, avg, avg), 0);
  assert.deepEqual(cleanPnrPlan({ screenerId: "s", afterScreen: "roll" }), { screenerId: "s", afterScreen: "roll", finish: null, offBall: {} }, "no quality key appears unless it was asked for");
  assert.equal(cleanPnrPlan({ screenerId: "s", quality: "yes" }).quality, undefined, "only a real `true` counts");
  assert.equal(cleanPnrPlan({ screenerId: "s", quality: true }).quality, true);

  // the engine reads it: the same shot, the same everything, is likelier with a good screen behind it and less likely with a poor one
  const sim = toOurPossession(liveSim(21));
  // a shooter well under the zone's make cap (the engine caps every zone, so a man already at it gains nothing from a better screen - the plan's own pick-and-roll bonuses are the same)
  const shooter = { ...sim.home.onCourt[0], mid: 45, midFg: 0.36, offDribble: 45, catchShoot: 45 };
  const defender = sim.away.onCourt[0];
  const shot = { zone: "mid", pts: 2 };
  const make = (screenBoost) => calcMakeProb(shooter, shot, 0.3, sim.home, sim.away, defender, {}, null, { scheme: "pnr", kickedOut: false, screenBoost });
  assert.ok(make(0.02) > make(0) && make(-0.02) < make(0), "the make probability moves with the screen's quality");
  assert.equal(make(undefined), make(0), "and with none asked for it is the old number");
  assert.ok(make(0.02) - make(0) > 0.015, "by about what was handed in (it is added to the base, not shaved by the openness route)");
});
