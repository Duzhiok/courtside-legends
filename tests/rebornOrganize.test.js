/**
 * AS5, the third move: "run the offence" (organize). The ball is his and the engine's own kick-out happens (`sim.requestedOrganize`, one small seam). It is a STYLE choice, priced at
 * nothing (measured, scripts/measure/organize.mjs): so these tests pin what the engine really did, what was charged, what the question says - never a game result.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { GameSim } from "../js/engine/sim.js";
import { hashSeed, seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import { createCooldowns, offenseMovesFor } from "../js/reborn/activeSkills.js";
import { ORGANIZE_MIN_PASS, organizeValue, organizeExecution, organizeOffer, playOrganizePossession } from "../js/reborn/offenseMoves.js";
import { buildDecisionContext } from "../js/reborn/agency.js";
import { agencyDialogHtml } from "../js/ui/reborn/agencyView.js";
import { describeOffenseFeedback } from "../js/ui/reborn/offenseMovesView.js";

function liveSim(seed = "oz-1") {
  const sim = new GameSim({ home: realTeam("SEA", 1996), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(seed)), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true, clock: 600 });
  return sim;
}
function toOurPossession(sim) {
  for (let i = 0; i < 60 && sim.running && !(sim.possession === "home" && sim.clock > 30); i++) sim.step();
  return sim;
}
const bestPasser = (sim) => [...sim.home.onCourt].sort((a, b) => (Number(b.pass) || 0) - (Number(a.pass) || 0))[0];

test("1. a string seed is a real seed: two labels give two streams (it used to be 0 for every string, so every 'seeded' game was the same game)", () => {
  const a = seededStream("game-a");
  const b = seededStream("game-b");
  assert.notEqual(a(), b());
  const again = seededStream("game-a");
  const first = seededStream("game-a")();
  assert.equal(again(), first, "and the same label is the same stream");
  assert.equal(seededStream(hashSeed("x"))(), seededStream("x")(), "a string is hashed exactly as hashSeed does");
});

test("2. the question: a real passer, or the best passer on a floor of poor ones; never off the floor, never on their possession, never with no time", () => {
  const sim = toOurPossession(liveSim());
  const hero = bestPasser(sim);
  assert.equal(organizeOffer(sim, hero.id)?.kind, "organize");
  assert.equal(organizeOffer(sim, "nobody"), null, "a man who is not on the floor");
  const mates = sim.home.onCourt.filter((p) => p.id !== hero.id);
  const saved = [hero.pass, ...mates.map((p) => p.pass)];
  hero.pass = 40;
  for (const p of mates) p.pass = 70;
  assert.equal(organizeOffer(sim, hero.id), null, "a 40 passer with better passers around him is not the organizer");
  for (const p of mates.slice(1)) p.pass = 20;
  assert.ok(organizeOffer(sim, hero.id), "but one of the two best passers on a poor floor IS (the road of a playmaker starts there, not at 60)");
  const passer = mates[0];
  passer.pass = 20;
  mates[1].pass = 70; // two men are better than he is now (the hero at 40 and this one)
  assert.equal(organizeOffer(sim, passer.id), null, "a man below the line who is not one of the two best is not asked");
  [hero.pass] = saved;
  mates.forEach((p, i) => { p.pass = saved[i + 1]; });
  assert.ok(Number(hero.pass) >= ORGANIZE_MIN_PASS);
  sim.clock = 5;
  assert.equal(organizeOffer(sim, hero.id), null, "no time");
  sim.clock = 600;
  sim.possession = "away";
  assert.equal(organizeOffer(sim, hero.id), null, "not our ball");
});

test("3. the seam: with no request nothing changes and nothing is reported; with one, the kick-out happens and says who got it", () => {
  const plain = liveSim("oz-seam");
  for (let i = 0; i < 80 && plain.running; i++) {
    plain.step();
    assert.equal(plain.organizeUsed, null, "the default path never reports an organize");
  }
  const sim = toOurPossession(liveSim("oz-seam-2"));
  let used = 0;
  let tries = 0;
  for (let i = 0; i < 400 && sim.running && tries < 40; i++) {
    if (sim.possession !== "home" || sim.clock < 30) { sim.step(); continue; }
    const hero = [...sim.home.onCourt].sort((x, y) => (Number(x.pass) || 0) - (Number(y.pass) || 0))[0]; // the WORST passer: left alone he rarely kicks it out, so only the request can make it happen
    tries++;
    sim.requestedBallHandlerId = hero.id;
    sim.requestedOrganize = hero.id;
    sim.organizeUsed = null;
    sim.step();
    if (sim.organizeUsed) {
      used++;
      assert.equal(sim.organizeUsed.playerId, hero.id);
      assert.notEqual(sim.organizeUsed.receiverId, hero.id, "he passed it to somebody else");
    }
    sim.requestedBallHandlerId = null;
    sim.requestedOrganize = null;
    sim.organizeUsed = null;
  }
  assert.ok(used >= tries * 0.75, `the kick-out reaches a teammate on most requests, even from a poor passer (${used}/${tries})`);
});

test("4. charged only when it happened: a used request costs stamina and starts the cooldown, an unused one costs nothing; the run says what came of it", () => {
  const sim = toOurPossession(liveSim("oz-charge"));
  const cooldowns = createCooldowns();
  let usedRun = null;
  let idleRun = null;
  for (let i = 0; i < 600 && sim.running && !(usedRun && idleRun); i++) {
    if (sim.possession !== "home" || sim.clock < 30) { sim.step(); continue; }
    const hero = bestPasser(sim);
    const row = sim.home.roster.find((p) => p.id === hero.id);
    const fatigueBefore = row.fatigue;
    const cooldownsBefore = cooldowns.ready("organize");
    const run = playOrganizePossession(sim, { playerId: hero.id, cooldowns });
    assert.equal(run.move, "organize");
    assert.equal(typeof run.points, "number");
    if (run.used) {
      usedRun = run;
      assert.ok(row.fatigue >= fatigueBefore, "stamina is spent");
      assert.equal(cooldowns.ready("organize"), false, "and the cooldown has started");
    } else {
      idleRun = run;
      assert.equal(cooldowns.ready("organize"), cooldownsBefore, "an unused request leaves the cooldown alone");
    }
    if (usedRun) cooldowns.tick?.();
    for (let k = 0; k < 10; k++) cooldowns.tick?.();
  }
  assert.ok(usedRun, "a request reached him at least once");
});

test("5. graded on the pass going out clean, never on the teammate's shot; a request that never reached him is nothing", () => {
  assert.equal(organizeExecution({ used: true, turnover: false, points: 0 }), 1, "a missed shot after a good pass is still a good decision");
  assert.equal(organizeExecution({ used: true, turnover: true, points: 0 }), 0);
  assert.equal(organizeExecution({ used: false, turnover: false, points: 2 }), 0);
});

test("6. the table: it is priced as the flow itself (a style choice), joins the question for a passer, and the words say what it is and what it costs", () => {
  const moves = offenseMovesFor([]);
  assert.ok(moves.some((m) => m.move === "organize" && !m.skill), "a basic move for everybody; the skill version is dime_dropper (below)");
  // The question stays one question: while a teammate is asking for the ball (or he has his own play) nothing is added. Walk the game to a possession where nobody is asking.
  const sim = toOurPossession(liveSim("oz-ask"));
  let ctx = null;
  for (let i = 0; i < 300 && sim.running && !ctx; i++) {
    if (sim.possession !== "home" || sim.clock < 30) { sim.step(); continue; }
    const hero = bestPasser(sim);
    const c = buildDecisionContext(sim, hero.id, { decisionId: `oz-${i}`, iq: 60, trust: 50, autonomy: 0, offenseMoves: moves });
    if (!c.feedOffer && !c.audible) ctx = c;
    else sim.step();
  }
  assert.ok(ctx, "a possession where nobody is asking for the ball exists");
  assert.ok(ctx.organizeOffer && ctx.options.includes("organize"), "the question carries the offer");
  assert.ok(ctx.options.length <= 8 && ctx.options.at(-1) === "pass", "never a wall of buttons; 'keep reading' stays last");
  assert.ok(Math.abs(ctx.values.organize - ctx.values.pass - organizeValue(ctx.organizeOffer.quality)) < 1e-9, "priced from the quality of his setup (AS5d), nothing else");
  for (const lang of ["zh", "en"]) {
    const html = agencyDialogHtml({ sim, playerId: bestPasser(sim).id, lang, context: ctx });
    assert.ok(html.includes(lang === "en" ? "Run the offence" : "组织进攻"), `${lang}: the option is on the table`);
    assert.ok(html.includes(lang === "en" ? "−5 stamina · 8-possession cooldown" : "体力 −5 · 冷却 8 个回合"), `${lang}: it says what it costs`);
  }
  const line = describeOffenseFeedback([{ move: "organize", used: false }], "en")[0];
  assert.match(line, /no stamina spent/);
  assert.match(describeOffenseFeedback([{ move: "organize", used: true, turnover: false, assisted: true, points: 2 }], "zh")[0], /助攻/);
  assert.doesNotMatch(describeOffenseFeedback([{ move: "organize", used: true, turnover: true }], "en").join(" "), /[\u3000-\u303f\u3400-\u9fff]/);
});
