/**
 * The summer plan (reborn/development.js DIRECTIONS, bank, combineGrowthBoosts) and its panel. Design promises, not tuned numbers.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BOOST_SOURCE_CAP, MAINTENANCE_RELIEF, MULTIPLIER_CAP, DIRECTIONS, chooseOffseason, combineGrowthBoosts, developOffseason, directionTargets, toggleOffseasonAttribute,
} from "../js/reborn/development.js";
import { rolloverSeason, seasonDevelopment } from "../js/reborn/contract.js";
import { stepCost, CUSTOM_ATTRIBUTES } from "../js/reborn/customPlayer.js";
import { AGING_CLASS, agingStep } from "../js/reborn/aging.js";
import { staminaMinuteCap } from "../js/data/playerMinutes.js";
import { buildPlayerCard } from "../js/reborn/identity.js";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { developmentHtml } from "../js/ui/reborn/developmentView.js";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);

const logOf = (year, { min = 30, trains = false, per = {} } = {}) => Array.from({ length: 82 }, (_, i) => ({
  year, game: i + 1, min, gs: 10, pts: min * (per.pts ?? 0.5), reb: min * (per.reb ?? 0.17), ast: min * (per.ast ?? 0.11), stl: min * (per.stl ?? 0.033), blk: min * (per.blk ?? 0.02),
  ...(trains && (i + 1) % 4 === 0 ? { trained: true } : {}),
}));
const flat = (value = 55, extra = {}, age = 24) => ({ age, ceilings: Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 99])), ...Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, value])), ...extra });
const costOf = (card, deltas) => Object.entries(deltas).reduce((sum, [a, n]) => sum + Array.from({ length: n }, (_, i) => stepCost(card[a] + 1 + i)).reduce((x, y) => x + y, 0), 0);
const years = (card, plan, n, logArgs = {}) => {
  let state = { ...card }, bank = {}, total = {};
  for (let y = 0; y < n; y += 1) {
    const r = developOffseason({ card: { ...state, age: card.age + y }, log: logOf(2002 + y, logArgs), year: 2002 + y, plan, bank });
    for (const [a, k] of Object.entries(r.deltas)) { state[a] += k; total[a] = (total[a] || 0) + k; }
    bank = r.bank;
  }
  return { card: state, total, bank };
};
const custom = () => createRebornFromChoice({ seed: "plan-1", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec: { ...newSpec({ origin: "rookie" }), name: "Plan Tester" } } });

test("skill work locks its share on what the player picked: an expensive ability is not outbid by cheap ones", () => {
  const passer = flat(55, { pass: 90, rebound: 45, block: 45 });
  const locked = years(passer, { direction: "skill", attributes: ["pass"] }, 3).total;
  const auto = years(passer, null, 3).total;
  assert.ok((locked.pass || 0) >= 4, `pass +${locked.pass || 0}: the choice buys elite steps at three a point`);
  assert.ok((locked.pass || 0) > (auto.pass || 0) + 1, "clearly more than leaving it to the auto split");
  const others = (card, total) => costOf(card, Object.fromEntries(Object.entries(total).filter(([a]) => a !== "pass")));
  assert.ok(others(passer, locked) < others(passer, auto), "and everything he did not pick gets fewer points between them");
});

test("an unaffordable step is banked, not lost: points are conserved and the bank is spent next summer", () => {
  const card = flat(55, { pass: 92 });
  const plan = { direction: "skill", attributes: ["pass"] };
  const one = developOffseason({ card, log: logOf(2002), year: 2002, plan });
  const spentPoints = costOf(card, one.deltas);
  const bankedPoints = Object.values(one.bank).reduce((x, y) => x + y, 0);
  assert.ok(Math.abs(spentPoints + bankedPoints + one.unspent - one.points) < 0.2, `${spentPoints} + ${bankedPoints} + ${one.unspent} = ${one.points}`);
  assert.ok(one.bank.pass > 0 || one.deltas.pass > 0, "pass either bought a step or banked toward it");
  const two = developOffseason({ card: { ...card, ...Object.fromEntries(Object.entries(one.deltas).map(([a, n]) => [a, card[a] + n])) }, log: logOf(2003), year: 2003, plan, bank: one.bank });
  assert.ok((one.deltas.pass || 0) + (two.deltas.pass || 0) >= 1, "within two summers the banked points became a step");
});

test("the preview of next season's legs is what the rollover really gives him, and the choice moves it (maintenance keeps his minutes)", () => {
  const next = (plan, stamina) => {
    let hero = custom();
    hero.identity.generated.age = 33;
    hero.identity.generated.stamina = stamina;
    const year = hero.player.seasonYear;
    hero.player.seasonLog = logOf(year);
    hero = chooseOffseason(hero, plan);
    const preview = seasonDevelopment(hero, { year, players: ROWS });
    const rolled = rolloverSeason(hero, { year, players: ROWS }).reborn;
    const card = buildPlayerCard(rolled.identity, ROWS, { growth: rolled.player.growth, season: rolled.player.seasonYear });
    return { preview, card };
  };
  let mid;
  // Three starting legs, so that somewhere the slide of the year carries him across a minutes bracket (a preview built on this year's stamina would be wrong there).
  let crossed = 0, kept = 0;
  for (const stamina of [61, 71, 81]) {
    const results = Object.fromEntries(["auto", "maintain", "transition"].map((plan) => [plan, next(plan, stamina)]));
    for (const [plan, { preview, card }] of Object.entries(results)) {
      assert.equal(preview.legs.stamina, card.stamina, `${stamina}/${plan}: the stamina he is told is the stamina he gets`);
      assert.equal(preview.legs.minutes, staminaMinuteCap(card), `${stamina}/${plan}: and the minutes it carries`);
      if (staminaMinuteCap(card) !== staminaMinuteCap({ stamina })) crossed += 1;
    }
    // Never fewer; strictly more wherever there is room under his ceiling (at 81 this hero is already at his, and a ceiling is not crossed).
    assert.ok(results.maintain.card.stamina >= results.transition.card.stamina, `${stamina}: maintenance never keeps fewer legs than the change of game`);
    if (results.maintain.card.stamina > results.transition.card.stamina) kept += 1;
    assert.ok(results.maintain.preview.legs.minutes >= results.transition.preview.legs.minutes, `${stamina}: so he carries at least as many minutes`);
    if (stamina === 71) mid = results;
  }
  assert.ok(kept >= 2, "where there is room, maintenance keeps the legs the change of game gives up");
  assert.ok(crossed > 0, "the cases do cross a minutes bracket, or this proves nothing about the projection");
  const html = developmentHtml({ summer: mid.maintain.preview, lang: "en", choose: true });
  assert.ok(html.includes(`stamina about ${mid.maintain.preview.legs.stamina}`) && html.includes(`${mid.maintain.preview.legs.minutes} minutes a night`), "the veteran is told");
  assert.ok(developmentHtml({ summer: mid.maintain.preview, lang: "zh" }).includes("分钟"), "in Chinese too");
  assert.ok(!developmentHtml({ summer: { ...mid.maintain.preview, age: 24 }, lang: "en" }).includes("minutes a night"), "a young man is not told about his legs");
  assert.ok(!developmentHtml({ last: mid.maintain.preview, lang: "en" }).includes("minutes a night"), "last summer's record does not repeat it");
});

test("the bank is bounded for good: after any summer an attribute banks less than its next step costs, whole points, never at a ceiling, never created from nothing", () => {
  const plans = [null, { direction: "skill", attributes: ["pass", "iq"] }, { direction: "body" }, { direction: "maintain" }, { direction: "transition" }];
  for (const [i, plan] of plans.entries()) {
    for (const [age, level] of [[21, 55], [27, 72], [33, 88]]) {
      let card = flat(level, { pass: level + 6 }, age), bank = {}, spentOverall = 0, pointsOverall = 0;
      card.ceilings = Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, Math.min(99, level + 14)]));
      for (let y = 0; y < 15; y += 1) {
        const r = developOffseason({ card: { ...card, age: age + y }, log: logOf(2002 + y, { min: 10 + ((y * 7 + i) % 25) }), year: 2002 + y, plan, bank });
        pointsOverall += r.points;
        for (const [a, n] of Object.entries(r.spent)) { spentOverall += costOf(card, { [a]: n }); card = { ...card, [a]: card[a] + n }; }
        for (const [a, n] of Object.entries(r.held)) card = { ...card, [a]: card[a] + n };
        for (const [a, n] of Object.entries(r.bank)) {
          assert.ok(Number.isInteger(n) && n > 0, `${a} banks whole points`);
          assert.ok(n < stepCost(card[a] + 1), `${a} banks ${n}, next step costs ${stepCost(card[a] + 1)}: it would have been spent`);
          assert.ok(card[a] < card.ceilings[a], `${a} banks nothing at its ceiling`);
        }
        bank = r.bank;
      }
      const banked = Object.values(bank).reduce((x, y) => x + y, 0);
      assert.ok(spentOverall + banked <= pointsOverall, `points are never created: ${spentOverall} spent + ${banked} banked of ${pointsOverall}`);
      assert.ok(banked <= 3 * CUSTOM_ATTRIBUTES.length, "the whole bank never exceeds three points an attribute");
    }
  }
});

test("a plan that does not apply is the automatic split: nothing chosen, too young for maintenance, or unknown", () => {
  const card = flat(60);
  const auto = developOffseason({ card, log: logOf(2002), year: 2002 });
  for (const plan of [{ direction: "skill", attributes: [] }, { direction: "skill", attributes: ["nonsense"] }, { direction: "maintain" }, { direction: "transition" }, { direction: "mystery" }]) {
    const got = developOffseason({ card, log: logOf(2002), year: 2002, plan });
    assert.equal(got.direction, "auto", JSON.stringify(plan));
    assert.deepEqual(got.deltas, auto.deltas);
  }
  assert.equal(directionTargets({ direction: "skill", attributes: ["pass", "iq", "three", "mid"] }, 24).mid, undefined, "at most three abilities");
});

test("a veteran can keep his body or change his game, and only if he chooses: a passer's season buys craft on its own, maintenance holds the body, transition goes all in on craft", () => {
  const veteran = flat(62, { speed: 64, stamina: 66, three: 60, pass: 66, iq: 66 }, 31);   // below 70 every step costs one: the plan, not the rounding, decides
  const sum = (d, names) => names.reduce((x, a) => x + (d[a] || 0), 0);
  const body = CUSTOM_ATTRIBUTES.filter((a) => ["wind", "engine", "legs", "body"].includes(AGING_CLASS[a]));   // what maintenance keeps: the curve's own classes
  const craft = ["three", "mid", "pass", "iq", "clutch"];
  assert.ok(body.includes("stamina") && body.includes("speed") && body.includes("strength") && !body.includes("scoring"), `the body: ${body}`);
  const targets = directionTargets({ direction: "maintain" }, 31);
  for (const a of ["scoring", "mid", "paint", "defense", "block", "clutch", "pass", "iq", "three"]) assert.ok(!(targets[a] > 0), `maintenance is the body's: nothing locked on ${a}`);
  for (const a of ["stamina", "speed", "rebound", "steal"]) assert.ok(targets[a] > 0, `and ${a} is what it holds`);
  assert.ok(targets.stamina > targets.speed, "the faster one is going, the bigger its share");
  const season = { per: { ast: 0.3, reb: 0.05, stl: 0.01, blk: 0.003, pts: 0.4 } };   // a passer's year: what the automatic split follows
  const at = (plan) => years(veteran, plan, 3, season).total;   // three summers, the bank carried
  const auto = at(null), maintain = at({ direction: "maintain" }), transition = at({ direction: "transition" });
  assert.ok(sum(maintain, body) >= sum(auto, body) + 2, `maintenance buys more of the body (${sum(maintain, body)} vs ${sum(auto, body)})`);
  assert.ok(sum(transition, craft) >= sum(auto, craft) + 5, `transition buys much more craft (${sum(transition, craft)} vs ${sum(auto, craft)})`);
  assert.ok(sum(transition, body) < sum(maintain, body) - 5, "and a changed game gives up the body that maintenance keeps");
  assert.equal(sum(auto, ["iq"]) <= 2, true, "a veteran's IQ does not grow by itself: the automatic split follows his play, not his age");
  assert.equal(developOffseason({ card: veteran, log: logOf(2002), year: 2002, plan: { direction: "maintain" } }).direction, "maintain");
  assert.equal(developOffseason({ card: veteran, log: logOf(2002), year: 2002, plan: { direction: "transition" } }).direction, "transition");
});

test("maintenance holds back part of the body's slide: only what the curve is about to take, never past a ceiling, scaled by playing time, nothing under 27", () => {
  const veteran = flat(70, { speed: 76, stamina: 78, strength: 70 }, 31);
  const at = (card, plan, logArgs = {}) => developOffseason({ card, log: logOf(2002, logArgs), year: 2002, plan });
  const kept = at(veteran, { direction: "maintain" });
  assert.ok(kept.held.stamina >= 1 && kept.held.rebound >= 1, `the wind and the boards are held: ${JSON.stringify(kept.held)}`);
  for (const [a, n] of Object.entries(kept.held)) {
    assert.ok(n < Math.abs(agingStep(a, 32)), `${a}: held ${n} of a ${agingStep(a, 32)} slide, never all of it, never more`);
    assert.ok(kept.deltas[a] >= n, `${a}: it is in what the rollover applies`);
  }
  assert.deepEqual(at(veteran, null).held, {}, "the automatic split holds nothing back");
  assert.deepEqual(at(veteran, { direction: "transition" }).held, {}, "and neither does a changed game");
  assert.deepEqual(at(flat(70, {}, 25), { direction: "maintain" }).held, {}, "under 27 there is no slide to hold");
  const benched = at(veteran, { direction: "maintain" }, { min: 2 });
  assert.ok(Object.values(benched.held).reduce((x, y) => x + y, 0) < Object.values(kept.held).reduce((x, y) => x + y, 0), "a man who does not play is held back less");
  const capped = at(flat(70, { stamina: 78, ceilings: { ...flat(70).ceilings, stamina: 78 } }, 31), { direction: "maintain" });
  assert.equal(capped.held.stamina, undefined, "a rating already at its ceiling takes no relief");
  assert.equal(MAINTENANCE_RELIEF < 0.5 && MAINTENANCE_RELIEF > 0, true, "a fraction of the slide, never a cure");
});

test("body work buys speed, strength and stamina; the plan never breaks a potential ceiling", () => {
  const capped = flat(60, { speed: 70, ceilings: { ...flat(60).ceilings, speed: 71 } });
  const got = developOffseason({ card: capped, log: logOf(2002), year: 2002, plan: { direction: "body" }, multiplier: MULTIPLIER_CAP });
  assert.equal(got.direction, "body");
  assert.ok((got.deltas.strength || 0) + (got.deltas.stamina || 0) > 0);
  assert.ok(70 + (got.deltas.speed || 0) <= 71, "a locked share never buys past the ceiling");
  for (const a of CUSTOM_ATTRIBUTES) assert.ok(capped[a] + (got.deltas[a] || 0) <= capped.ceilings[a], `${a} stays under its ceiling`);
});

test("boosts from outside combine in one place with an explicit bound, and ignore what they do not know", () => {
  assert.equal(combineGrowthBoosts({}), 1);
  assert.equal(combineGrowthBoosts(), 1);
  assert.equal(combineGrowthBoosts({ academy: 0.1 }), 1.1);
  assert.equal(combineGrowthBoosts({ academy: 5 }), 1 + BOOST_SOURCE_CAP.academy, "one source is capped alone");
  assert.equal(combineGrowthBoosts({ academy: 9, mentor: 9, coach: 9, rehab: 9 }), MULTIPLIER_CAP, "all together are capped too");
  assert.equal(combineGrowthBoosts({ gold: 1000, furniture: 1, academy: -3 }), 1, "unknown sources and negatives do nothing");
});

test("the reducers set, replace and clear the plan; the rollover applies the previewed plan, clears it and keeps the bank", () => {
  let hero = custom();
  const year = hero.player.seasonYear;
  hero.player.seasonLog = logOf(year, { trains: true });
  assert.equal(chooseOffseason(hero, "skill", ["three"]).player.offseasonPlan.direction, "skill");
  assert.equal(hero.player.offseasonPlan, undefined, "the reducer does not mutate");
  hero = toggleOffseasonAttribute(hero, "rebound");
  hero = toggleOffseasonAttribute(hero, "block");
  hero = toggleOffseasonAttribute(hero, "pass");
  hero = toggleOffseasonAttribute(hero, "iq");
  assert.deepEqual(hero.player.offseasonPlan.attributes, ["rebound", "block", "pass"], "a fourth is ignored");
  assert.deepEqual(toggleOffseasonAttribute(hero, "block").player.offseasonPlan.attributes, ["rebound", "pass"], "picking again removes");
  const auto = seasonDevelopment(chooseOffseason(hero, "auto"), { year, players: ROWS });
  const preview = seasonDevelopment(hero, { year, players: ROWS });
  assert.equal(preview.direction, "skill");
  assert.ok(["rebound", "block", "pass"].reduce((x, a) => x + (preview.deltas[a] || 0), 0) > ["rebound", "block", "pass"].reduce((x, a) => x + (auto.deltas[a] || 0), 0), "the plan changes what he buys");
  const rolled = rolloverSeason(hero, { year, players: ROWS }).reborn;
  assert.equal(rolled.player.offseasonPlan, undefined, "a new summer, a new choice");
  assert.deepEqual(rolled.player.development.spent, preview.spent, "what was previewed is what was bought");
  assert.deepEqual(rolled.player.development.bank, preview.bank, "and the bank carries into the next summer");
  assert.equal(rolled.player.development.direction, "skill");
});

test("the panel offers the plan before the rollover only, and only the directions that apply at his age", () => {
  const dev = { points: 20, age: 24, spent: { three: 3 }, bank: { pass: 1.4, iq: 0.2 }, direction: "auto", factors: { mpg: 30, games: 82, trained: 0.5, effort: 1 } };
  const young = developmentHtml({ summer: dev, plan: null, choose: true, lang: "en" });
  for (const id of ["auto", "skill", "body"]) assert.ok(young.includes(`data-offseason="${id}"`), id);
  for (const id of ["maintain", "transition"]) assert.ok(!young.includes(`data-offseason="${id}"`), `${id} is for 27 and over`);
  assert.ok(young.includes('data-offseason="auto" aria-pressed="true"'), "balanced is the default choice");
  assert.ok(young.includes("kept for next summer: Passing"), "what is banked is said, and only what is worth saying");
  assert.ok(!young.includes("Intelligence, ") && !young.includes("IQ,"), "a trace of a point is not shown");
  assert.ok(young.includes("growth points will buy") && young.includes("The higher a rating, the more points a step costs"), "20 points that bought 3 steps are explained");
  assert.ok(!developmentHtml({ summer: { ...dev, points: 3 }, lang: "en" }).includes("more points a step costs"), "points that equal the steps need no explanation");
  const old = developmentHtml({ summer: { ...dev, age: 31 }, choose: true, lang: "en" });
  for (const id of ["maintain", "transition"]) assert.ok(old.includes(`data-offseason="${id}"`), id);
  const skill = developmentHtml({ summer: dev, plan: { direction: "skill", attributes: ["pass", "iq", "three"] }, choose: true, lang: "en" });
  assert.equal((skill.match(/data-offseason-attr=/g) || []).length, CUSTOM_ATTRIBUTES.length);
  assert.ok(skill.includes('data-offseason-attr="pass" aria-pressed="true"'));
  assert.ok(/data-offseason-attr="block" aria-pressed="false" disabled/.test(skill), "with three picked the rest are closed");
  assert.ok(developmentHtml({ summer: dev, plan: { direction: "skill", attributes: [] }, choose: true, lang: "en" }).includes("Pick at least one"));
  assert.ok(!developmentHtml({ last: dev, choose: true, lang: "en" }).includes("data-offseason"), "last summer is a record, not a choice");
  assert.ok(developmentHtml({ last: { ...dev, direction: "skill" }, lang: "en" }).includes("Your plan: Skill work."), "the recall says which plan it was");
  // Found in the browser: points banked or held are not "at your potential", and a man who changed his game is not told his points slow his decline.
  const savedOnly = developmentHtml({ summer: { ...dev, spent: {}, held: {}, bank: { pass: 1 } }, lang: "en" });
  assert.ok(savedOnly.includes("cannot buy a whole step yet") && !savedOnly.includes("at your potential"), "banked points are said to be kept, not that he is at his ceiling");
  const heldOnly = developmentHtml({ summer: { ...dev, age: 33, spent: {}, bank: {}, held: { stamina: 1 }, direction: "maintain" }, lang: "en" });
  assert.ok(!heldOnly.includes("at your potential") && heldOnly.includes("slide: Stamina +1"), "a slide held back is not nothing");
  assert.ok(developmentHtml({ summer: { ...dev, spent: {}, bank: {}, held: {} }, lang: "en" }).includes("at your potential"), "no steps, nothing held, nothing banked: that is a ceiling");
  const changed = developmentHtml({ last: { ...dev, age: 33, direction: "transition" }, lang: "en" });
  assert.ok(changed.includes("Your plan: Change your game") && !changed.includes("slow the decline of the body"), "the veteran note does not contradict the plan he chose");
  assert.ok(developmentHtml({ last: { ...dev, age: 33, direction: "auto" }, lang: "en" }).includes("slow the decline of the body"), "but it stays for the automatic split and for maintenance");
  assert.ok(!developmentHtml({ last: dev, lang: "en" }).includes("Your plan"), "the automatic split needs no mention");
  assert.ok(!developmentHtml({ summer: dev, lang: "en" }).includes("data-offseason"), "no controls unless asked");
  assert.ok(developmentHtml({ summer: dev, choose: true, lang: "zh" }).includes("你的休赛期计划"));
  assert.ok(young.includes("Rising (24)"), "the life stage is named with the age");
  assert.ok(old.includes("Veteran (31)") && old.includes("change your game"), "a veteran is told what his stage is about");
  assert.ok(developmentHtml({ summer: { ...dev, age: 36 }, lang: "en" }).includes("Late career (36)") && developmentHtml({ summer: { ...dev, age: 36 }, lang: "zh" }).includes("生涯末期（36 岁）"), "late career, in both languages");
  assert.ok(!developmentHtml({ last: dev, lang: "en" }).includes("Rising (24)"), "last summer's record does not repeat the stage");
  assert.deepEqual(Object.keys(DIRECTIONS), ["auto", "skill", "body", "maintain", "transition"]);
});
