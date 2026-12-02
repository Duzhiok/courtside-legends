/**
 * AS5b: the cut to the rim. The engine's plan field `offBall: cut` alone did nothing for the man who cuts (scripts/measure/off-ball.mjs: his shots +0.000 +/-0.004), so a player who ASKS for it
 * gets a likelier kick-out to him (`cutKick`, opt-in through the plan's `quality` flag; a coach's board plan is untouched). Rules are pinned per rule; the play reads the REAL engine; game
 * results are never asserted (policy), only what the engine really did, what was charged and what the ledger got.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GameSim } from "../js/engine/sim.js";
import { PNR_TUNING, cleanPnrPlan, offBallQuality, pnrKickMult } from "../js/engine/pnrPlan.js";
import { seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import { OFFENSE_MOVES, createCooldowns, fatigueAfter, offenseMovesFor } from "../js/reborn/activeSkills.js";
import { CUT_DELTA, CUT_MIN_PAINT, cutExecution, cutOffer, playCutPossession, settleCut } from "../js/reborn/offenseMoves.js";
import { buildDecisionContext } from "../js/reborn/agency.js";
import { CHOICE_IDS, buildSeason, playGame } from "../js/reborn/season.js";
import { createRebornState } from "../js/reborn/identity.js";
import { normalizeAwakeningState } from "../js/career/player/signatureAwakening.js";
import { agencyBubbleHtml, agencyDialogHtml, describeTeamplayFeedback } from "../js/ui/reborn/agencyView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;

function liveSim(seed = 101) {
  const sim = new GameSim({ home: realTeam("SEA", 1996), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(seed), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true, clock: 600 });
  for (let i = 0; i < 60 && sim.running && !(sim.possession === "home" && sim.clock > 30); i++) sim.step();
  return sim;
}
const byHandle = (sim) => [...sim.home.onCourt].sort((a, b) => (b.handle || 0) - (a.handle || 0));

test("1. the cut is a question for a finisher who is not the ball handler; never on their possession, never with no time, never one man short", () => {
  const sim = liveSim();
  const [handler, ...rest] = byHandle(sim);
  const hero = rest.find((p) => p.paint >= CUT_MIN_PAINT) || rest[0];
  hero.paint = Math.max(hero.paint, CUT_MIN_PAINT);
  const offer = cutOffer(sim, hero.id);
  assert.equal(offer.kind, "cut");
  assert.equal(offer.teammateId, handler.id, "the best ball handler has the ball");
  assert.notEqual(offer.screenerId, hero.id);
  assert.notEqual(offer.screenerId, handler.id, "a named screener who is neither of them");
  assert.equal(offer.rating, hero.paint, "it carries what it was priced from");
  assert.equal(cutOffer(sim, handler.id), null, "the ball handler does not cut for himself");
  assert.equal(cutOffer(sim, "nobody"), null, "off the floor");
  assert.equal(cutOffer({ ...sim, possession: sim.possession === "home" ? "away" : "home" }, hero.id), null, "not on their possession");
  const late = Object.create(sim, { clock: { value: 5 } });
  assert.equal(cutOffer(late, hero.id), null, "no time to run it");
  // a man who cannot finish among men who can is not asked; a rookie of 40 among poor finishers IS the finisher of that floor
  const weak = rest[rest.length - 1];
  const before = rest.map((p) => p.paint);
  rest.forEach((p) => { p.paint = 80; });
  weak.paint = 30;
  assert.equal(cutOffer(sim, weak.id), null, "no finisher, others better: not asked");
  rest.forEach((p) => { p.paint = 30; });
  weak.paint = 35;
  assert.ok(cutOffer(sim, weak.id), "the best finisher of a floor of poor ones is asked");
  rest.forEach((p, i) => { p.paint = before[i]; });
});

test("2. the lever is opt-in: a coach's cut is what it always was; the player's cut makes him the likelier kick-out target", () => {
  const sim = liveSim(102);
  const p = sim.home.onCourt.find((x) => !["C", "PF"].includes(x.playPos || x.pos));
  const coach = { screenerId: null, afterScreen: null, offBall: { [p.id]: "cut" } };
  assert.equal(pnrKickMult(p, coach), pnrKickMult(p, { ...coach, offBall: {} }), "a coach's board plan: the cut changes nothing about who gets the ball, as it always was");
  assert.ok(Math.abs(pnrKickMult(p, { ...coach, quality: true }) / pnrKickMult(p, coach) - PNR_TUNING.cutKick * PNR_TUNING.qualitySpread ** offBallQuality(p, "cut")) < 1e-9, "his own call: the cut is a real target, as good as he is at it (AS5e: an average cutter is exactly the flat lever)");
  assert.ok(PNR_TUNING.cutKick > 1 && PNR_TUNING.cutKick <= PNR_TUNING.spotKick * 1.5, "a lever of the size the plan already has, not a free pass");
  const spotter = { ...p, orders: { action: "spot" } };
  assert.ok(pnrKickMult(spotter, { ...coach, quality: true }) > 0, "a man already asked to spot is still weighted sanely");
  assert.equal(cleanPnrPlan({ offBall: { [p.id]: "cut" } }, [p]).quality, undefined, "the plan cleaner adds nothing");
});

test("3. the play: the engine runs the pick and roll with him cutting; stamina and the cooldown are charged; what it did comes back and the sim is left as it was", () => {
  const sim = liveSim(103);
  const [, ...rest] = byHandle(sim);
  const hero = rest[0];
  hero.paint = Math.max(hero.paint, CUT_MIN_PAINT);
  const offer = cutOffer(sim, hero.id);
  const row = sim.home.roster.find((p) => p.id === hero.id);
  const fatigue = row.fatigue || 0;
  const plan = sim.home.gameplan;
  const cooldowns = createCooldowns();
  const run = playCutPossession(sim, { playerId: hero.id, offer, cooldowns });
  assert.equal(run.move, "cut");
  assert.equal(run.used, true);
  assert.ok(Number.isInteger(run.points) && typeof run.turnover === "boolean" && typeof run.reached === "boolean" && Number.isInteger(run.heroPoints));
  assert.ok(row.fatigue >= fatigueAfter(fatigue, "cut"), "he ran it: stamina (the possession itself tires him too)");
  assert.equal(cooldowns.left("cut"), OFFENSE_MOVES.cut.cooldown, "and it cools down");
  assert.equal(sim.home.gameplan, plan, "the plan is put back");
  assert.equal(sim.requestedBallHandlerId ?? null, null, "and nobody is left holding the ball");
  assert.ok(run.heroPoints <= run.points, "his points are part of the possession's");
});

test("4. judged on whether the ball found him, never on the shot; the chemistry moves only on a score off the handler's pass", () => {
  assert.equal(cutExecution({ reached: true, turnover: false }), 1);
  assert.equal(cutExecution({ reached: false, turnover: false }), 0, "a cut nobody saw is nothing");
  assert.equal(cutExecution({ reached: true, turnover: true }), -0.5, "a turnover on the play he called");
  const offer = { teammateId: "h", personId: "H", name: "皮蓬", nameEn: "Pippen", pos: "SG" };
  const scored = settleCut({ decisionId: "d", offer, run: { assisted: true, heroPoints: 2, turnover: false, reached: true } });
  assert.equal(scored.id, "d|cut|H");
  assert.equal(scored.kind, "cut");
  assert.ok(scored.delta > 0);
  assert.equal(settleCut({ decisionId: "d", offer, run: { assisted: false, heroPoints: 2, turnover: false, reached: true } }).delta, 0, "he scored on his own: nothing owed to the handler");
  assert.equal(settleCut({ decisionId: "d", offer, run: { assisted: true, heroPoints: 0, turnover: false, reached: true } }).delta, 0, "a missed look is a fine play and costs nothing");
  assert.ok(settleCut({ decisionId: "d", offer, run: { assisted: false, heroPoints: 0, turnover: true, reached: false } }).delta < 0);
  assert.equal(CUT_DELTA, 0, "measured level with the flow: priced as the flow");
});

test("5. the question: a finisher gets it as a basic move, never as a wall, and it moves nothing the old options were graded against", () => {
  const sim = liveSim(104);
  const [, ...rest] = byHandle(sim);
  const base = { decisionId: "t5", iq: 60, trust: 50, autonomy: 30 };
  // the ones who are asked for the ball (a teammate's ask) get that question instead: a question is not a wall of buttons
  const hero = rest.find((p) => buildDecisionContext(sim, p.id, { ...base, offenseMoves: offenseMovesFor([]) }).options.includes("cut"));
  assert.ok(hero, "somebody on the floor is asked");
  const without = buildDecisionContext(sim, hero.id, base);
  const withMoves = buildDecisionContext(sim, hero.id, { ...base, offenseMoves: offenseMovesFor([]) });
  assert.ok(!without.options.includes("cut"), "the experiment off: not a trace of it");
  assert.ok(withMoves.options.includes("cut") && withMoves.cutOffer, "a finisher is asked");
  assert.equal(withMoves.options.at(-1), "pass");
  assert.ok(withMoves.options.length <= 8);
  assert.equal(withMoves.values.cut, withMoves.values.pass + CUT_DELTA);
  assert.ok(CHOICE_IDS.includes("cut"), "a legal answer (the view throws on an unknown one)");
  assert.deepEqual(withMoves.observation, without.observation, "the read he is shown is the same");
  const cooling = buildDecisionContext(sim, hero.id, { ...base, offenseMoves: offenseMovesFor([]).filter((m) => m.move !== "cut") });
  assert.ok(!cooling.options.includes("cut"), "a move on cooldown is not on the table");
});

test("6. the words: the option says what it is and what it costs, the line after says what happened, in both languages, nothing raw and nothing Chinese in English", () => {
  const sim = { youSide: "home", clock: 300, quarter: 3, score: { home: 50, away: 50 } };
  const offer = { kind: "cut", teammateId: "m", personId: "m", name: "皮蓬", nameEn: "Pippen", pos: "SG", screenerId: "s", rating: 70 };
  const ctx = { decisionId: "d", options: ["drive", "pullup", "cut", "pass"], values: { drive: 1, pullup: 1, pass: 1, cut: 1 }, coach: null, coachInstruction: null, observation: { pick: "drive", clarity: "fair" }, moves: [{ move: "cut", skill: null, boost: 0 }], cutOffer: offer };
  const en = agencyDialogHtml({ sim, playerId: "h", lang: "en", context: ctx });
  assert.match(en, /Cut to the rim[\s\S]*Basic move · anyone\. Pippen runs the pick and roll and you cut to the rim for his pass; it may not find you\. −5 stamina · 8-possession cooldown/);
  assert.doesNotMatch(en, CJK);
  assert.match(agencyDialogHtml({ sim, playerId: "h", lang: "zh", context: ctx }), /空切篮下[\s\S]*基础操作 · 所有球员可用。皮蓬 持球打挡拆，你无球切向篮下，等他把球找给你；不保证传到你手里。体力 −5 · 冷却 8 个回合/);
  assert.match(agencyBubbleHtml({ lang: "en", context: ctx }), /data-option="cut"[^>]*><kbd>3<\/kbd> Cut/, "the bubble's chip has a real label");
  const line = (d, lang) => describeTeamplayFeedback({ items: [{ kind: "cut", name: "皮蓬", nameEn: "Pippen", ...d }], moved: [] }, lang).join(" ");
  assert.match(line({ points: 2, reached: true }, "en"), /he found you \(2 pts\)/);
  assert.match(line({ points: 0, reached: true }, "en"), /the ball found you on the cut; it did not fall, but the cut itself was fine/);
  assert.match(line({ points: 0, reached: false }, "en"), /the ball never came to you/);
  assert.match(line({ points: 0, reached: false, reason: "turnover" }, "en"), /turnover/);
  assert.match(line({ points: 2, reached: true }, "zh"), /他把球找到了你（2 分）/);
  for (const d of [{ points: 2, reached: true }, { reached: true }, { reached: false }, { reason: "turnover" }]) assert.doesNotMatch(line(d, "en"), CJK);
});

async function game(seed, { activeSkills, answer }) {
  const reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = 85;
  reborn.player.awakening = normalizeAwakeningState(null);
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

test("7. a real game: with the experiment off nothing is offered; on, a finisher cuts, the report says what it did and the ledger gets it once", async () => {
  const pick = (c) => (c.options.includes("cut") ? "cut" : "pass");
  let on = null;
  let seed = null;
  for (const s of ["cut-t7a", "cut-t7b", "cut-t7c", "cut-t7d", "cut-t7e", "cut-t7f"]) {
    on = await game(s, { activeSkills: { skills: [] }, answer: pick });
    seed = s;
    if (on.offered.some((o) => o.includes("cut"))) break;
  }
  assert.ok(on.offered.some((o) => o.includes("cut")), "a finisher is offered the cut");
  const rows = (on.out.report.offense || []).filter((r) => r.move === "cut");
  assert.ok(rows.length >= 1 && rows.every((r) => r.skill === null && r.used === true && Number.isInteger(r.points)), "reported, as a basic move that was run");
  const items = (on.out.report.teamplay?.items || []).filter((i) => i.kind === "cut");
  assert.ok(items.length >= 1);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length, "once per game and teammate");
  const off = await game(seed, { activeSkills: false, answer: pick });
  assert.ok(off.offered.every((o) => !o.includes("cut")), "with the experiment off not a trace of it");
  assert.deepEqual(off.out.report.offense ?? [], []);
});
