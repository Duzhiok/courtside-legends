/**
 * AS5e: "space the floor" (a floor shooter's relocation) + the QUALITY of an off-ball move counted in the engine (engine/pnrPlan.js), opt-in (`plan.quality`). These tests pin the rules: who is
 * asked, what is charged, what is graded, what the words say, and that nothing changes for a game that does not ask. The size of the effect is measured by scripts/measure/off-ball.mjs.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { GameSim, calcMakeProb } from "../js/engine/sim.js";
import { hashSeed, seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import { createCooldowns, offenseMovesFor } from "../js/reborn/activeSkills.js";
import { SPACE_DELTA, playSpacePossession, spaceExecution, spaceOffer } from "../js/reborn/offenseMoves.js";
import { buildDecisionContext } from "../js/reborn/agency.js";
import { agencyDialogHtml } from "../js/ui/reborn/agencyView.js";
import { describeOffenseFeedback } from "../js/ui/reborn/offenseMovesView.js";
import { PNR_TUNING, offBallQuality, pnrKickMult, pnrOffBallMake, recommendedOffBall } from "../js/engine/pnrPlan.js";

const man = (over = {}) => ({ id: "m", speed: 50, iq: 50, paint: 50, three: 50, catchShoot: 50, ...over });
const liveSim = (seed = "sp-1") => {
  const sim = new GameSim({ home: realTeam("SEA", 1996), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(seed)), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true, clock: 600 });
  return sim;
};
const toOurPossession = (sim) => {
  for (let i = 0; i < 60 && sim.running && !(sim.possession === "home" && sim.clock > 30); i++) sim.step();
  return sim;
};
/** The floor shooter on our floor who is not the best handler (the one the move is for), or null. */
const spacerOf = (sim) => sim.home.onCourt.find((p) => spaceOffer(sim, p.id)) || null;
/** Walk to a possession of ours where somebody on the floor is a spacer. */
function toSpacer(seed) {
  const sim = toOurPossession(liveSim(seed));
  for (let i = 0; i < 400 && sim.running; i++) {
    if (sim.possession === "home" && sim.clock > 30 && spacerOf(sim)) return sim;
    sim.step();
  }
  throw new Error("no possession with a spacer");
}

test("1. quality is what the move is: a shooter's catch, a cutter's step and timing; bounded, signed, and the man guarding him counts", () => {
  const good = man({ catchShoot: 85, iq: 75, speed: 70 });
  const poor = man({ catchShoot: 30, iq: 35, speed: 35 });
  assert.ok(offBallQuality(good, "spot") > 0.3 && offBallQuality(poor, "spot") < -0.15, "a good spacer and a poor one are far apart");
  assert.ok(offBallQuality(man({ speed: 80, iq: 75, paint: 75 }), "cut") > 0.3);
  assert.ok(offBallQuality(man({ speed: 30, iq: 35, paint: 30 }), "cut") < -0.15);
  for (const act of ["spot", "cut"]) for (const p of [good, poor, man()]) assert.ok(Math.abs(offBallQuality(p, act)) <= 1);
  assert.ok(offBallQuality(good, "spot", { perimDef: 90 }) < offBallQuality(good, "spot", { perimDef: 30 }), "a better closeout is a worse look");
  assert.equal(offBallQuality(null, "cut"), 0);
  assert.equal(offBallQuality(good, null), 0);
  assert.equal(offBallQuality(man(), "spot"), 0, "an average mover is exactly average");
});

test("2. nothing changes for a game that does not ask: no quality flag, no off-ball job, or not the kick-out - no bonus, no new weight", () => {
  const p = man({ catchShoot: 90, iq: 80, speed: 80 });
  const plan = { offBall: { m: "spot" }, screenerId: null };
  assert.equal(pnrOffBallMake(plan, p, null, { kickedOut: true }), 0, "a coach's plan never counts quality");
  assert.equal(pnrOffBallMake({ ...plan, quality: true }, p, null, { kickedOut: false }), 0, "only the man who catches the kick-out");
  assert.equal(pnrOffBallMake({ ...plan, quality: true, offBall: {} }, p, null, { kickedOut: true }), 0, "a man with no job");
  assert.equal(pnrOffBallMake(null, p, null, { kickedOut: true }), 0);
  assert.equal(pnrKickMult(p, { ...plan, offBall: { m: "cut" } }), 1, "an unqualified cut has never been a target");
  assert.equal(pnrKickMult(p, plan), PNR_TUNING.spotKick, "an unqualified spot is the old spot weight, to the digit");
});

test("3. counted, it pays the good and not the poor: the ball finds a good mover more (cut or spot) and he catches it more open", () => {
  const good = man({ id: "g", catchShoot: 85, iq: 75, speed: 70, paint: 75 });
  const poor = man({ id: "p", catchShoot: 30, iq: 35, speed: 35, paint: 30 });
  const kick = (p, act) => pnrKickMult(p, { quality: true, offBall: { [p.id]: act } });
  assert.ok(kick(good, "cut") > PNR_TUNING.cutKick, "a good cutter is thrown to more than the flat cut lever");
  assert.ok(kick(poor, "cut") < PNR_TUNING.cutKick, "a poor one less");
  assert.ok(kick(good, "cut") > kick(poor, "cut") * 1.3 && kick(good, "spot") > kick(poor, "spot") * 1.3, "whichever move");
  const open = (p, act) => pnrOffBallMake({ quality: true, offBall: { [p.id]: act } }, p, null, { kickedOut: true });
  assert.ok(open(good, "spot") > 0 && open(poor, "spot") < 0, "the look he catches is better for the good, worse for the poor");
  assert.ok(Math.abs(open(good, "spot")) <= PNR_TUNING.offBallOpenMax + 1e-9, "and never by more than the cap");
});

test("4. the question: a floor shooter who is not the best handler, his possession, with time; never anybody else, never off the floor", () => {
  const sim = toSpacer("sp-ask");
  const me = spacerOf(sim);
  const offer = spaceOffer(sim, me.id);
  assert.equal(offer.kind, "space");
  assert.equal(offer.act, "spot");
  assert.equal(recommendedOffBall(me), "spot", "the engine's own word for what he is");
  assert.equal(offer.quality, offBallQuality(me, "spot"));
  assert.equal(spaceOffer(sim, "nobody"), null, "off the floor");
  const nonShooter = sim.home.onCourt.find((p) => recommendedOffBall(p) !== "spot");
  if (nonShooter) assert.equal(spaceOffer(sim, nonShooter.id), null, "a man who cuts is not asked to space (the cut is its own move)");
  const handler = [...sim.home.onCourt].sort((a, b) => (Number(b.handle) || 0) - (Number(a.handle) || 0))[0];
  assert.equal(spaceOffer(sim, handler.id), null, "the ball handler does not space for himself");
  const clock = sim.clock;
  sim.clock = 5;
  assert.equal(spaceOffer(sim, me.id), null, "no time");
  sim.clock = clock;
  sim.possession = "away";
  assert.equal(spaceOffer(sim, me.id), null, "not our ball");
  sim.possession = "home";
  const keep = sim.home.onCourt;
  sim.home.onCourt = [me, keep.find((p) => p.id !== me.id)];
  assert.equal(spaceOffer(sim, me.id), null, "with two men there is no off the ball");
  sim.home.onCourt = keep;
});

test("5. it is his own action: the possession starts, so the stamina and the cooldown are paid; the plan and the focus come back as they were", () => {
  const sim = toSpacer("sp-pay");
  const me = spacerOf(sim);
  const row = sim.home.roster.find((p) => p.id === me.id);
  const cooldowns = createCooldowns();
  const planBefore = sim.home.gameplan;
  const focusBefore = sim.offenseFocusId;
  const fatigueBefore = row.fatigue;
  const run = playSpacePossession(sim, { playerId: me.id, offer: spaceOffer(sim, me.id), cooldowns });
  assert.equal(run.move, "space");
  assert.equal(run.used, true);
  assert.equal(typeof run.touched, "boolean");
  assert.equal(typeof run.points, "number");
  assert.ok(row.fatigue >= fatigueBefore, "the stamina is spent");
  assert.equal(cooldowns.ready("space"), false, "and the cooldown has started");
  assert.equal(sim.home.gameplan, planBefore, "the plan is the team's own again");
  assert.equal(sim.offenseFocusId, focusBefore);
});

test("6. graded on the ball finding him and the possession staying clean; a miss is nothing, a ball that never came is nothing (the common case), a turnover is not clean", () => {
  assert.equal(spaceExecution({ used: true, touched: true, turnover: false, points: 0 }), 1, "the ball found him and the shot missed: still a good decision");
  assert.equal(spaceExecution({ used: true, touched: false, turnover: false, points: 2 }), 0, "somebody else scored: not his doing");
  assert.equal(spaceExecution({ used: true, touched: true, turnover: true }), 0);
  assert.ok(SPACE_DELTA > 0 && SPACE_DELTA < 0.068, "priced a little under what was measured (+0.068)");
});

test("7. in the table and in the words: a basic move for everybody, on the question for a spacer, priced by how good he is at it, and said in both languages", () => {
  const moves = offenseMovesFor([]);
  assert.ok(moves.some((m) => m.move === "space" && !m.skill));
  const sim = toSpacer("sp-words");
  let ctx = null;
  for (let i = 0; i < 400 && sim.running && !ctx; i++) {
    const hero = sim.possession === "home" && sim.clock > 30 ? spacerOf(sim) : null;
    const c = hero ? buildDecisionContext(sim, hero.id, { decisionId: `sp-${i}`, iq: 60, trust: 50, autonomy: 0, offenseMoves: moves }) : null;
    if (c?.options.includes("space")) ctx = c;
    else sim.step();
  }
  assert.ok(ctx, "a possession where it joins the question exists");
  assert.equal(ctx.spaceOffer.kind, "space");
  assert.ok(ctx.values.space >= ctx.values.pass, "never priced under the normal flow: a poor mover loses nothing but the stamina");
  const zh = agencyDialogHtml({ sim, lang: "zh", context: ctx });
  const en = agencyDialogHtml({ sim, lang: "en", context: ctx });
  assert.match(zh, /拉开接应/);
  assert.match(en, /Space the floor/);
  assert.doesNotMatch(en, /[\u4e00-\u9fff]/, "no Chinese left in the English dialog");
  for (const d of [{ touched: true, points: 2 }, { touched: false }, { turnover: true }]) {
    const base = { move: "space", used: true, ...d };
    const [z] = describeOffenseFeedback([base], "zh");
    const [e] = describeOffenseFeedback([base], "en");
    assert.ok(z && e);
    assert.doesNotMatch(e, /[\u4e00-\u9fff]/);
  }
  assert.match(describeOffenseFeedback([{ move: "space", used: true, touched: false }], "zh")[0], /不算失误/, "the ball not coming is the common case and the words say it is no mistake");
});

test("8. the engine reads it: the same shot is likelier for a good mover and less likely for a poor one, and with none asked for it is the old number", () => {
  const sim = toOurPossession(liveSim("sp-make"));
  const shooter = { ...sim.home.onCourt[0], mid: 45, midFg: 0.36, offDribble: 45, catchShoot: 45 }; // under the zone's make cap, so a better look can show
  const defender = sim.away.onCourt[0];
  const make = (offBallBoost) => calcMakeProb(shooter, { zone: "mid", pts: 2 }, 0.3, sim.home, sim.away, defender, {}, null, { scheme: "pnr", kickedOut: true, offBallBoost });
  assert.ok(make(0.02) - make(0) > 0.015 && make(-0.02) < make(0), "it is added to the make probability, signed");
  assert.equal(make(undefined), make(0));
});
