/**
 * The summer plan (reborn/development.js DIRECTIONS, bank, combineGrowthBoosts) and its panel. Design promises, not tuned numbers.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BOOST_SOURCE_CAP, MULTIPLIER_CAP, DIRECTIONS, chooseOffseason, combineGrowthBoosts, developOffseason, directionTargets, toggleOffseasonAttribute,
} from "../js/reborn/development.js";
import { rolloverSeason, seasonDevelopment } from "../js/reborn/contract.js";
import { stepCost, CUSTOM_ATTRIBUTES } from "../js/reborn/customPlayer.js";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { developmentHtml } from "../js/ui/reborn/developmentView.js";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);

const logOf = (year, { min = 30, trains = false } = {}) => Array.from({ length: 82 }, (_, i) => ({
  year, game: i + 1, min, gs: 10, pts: min * 0.5, reb: min * 0.17, ast: min * 0.11, stl: min * 0.033, blk: min * 0.02, ...(trains && (i + 1) % 4 === 0 ? { trained: true } : {}),
}));
const flat = (value = 55, extra = {}, age = 24) => ({ age, ceilings: Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, 99])), ...Object.fromEntries(CUSTOM_ATTRIBUTES.map((a) => [a, value])), ...extra });
const costOf = (card, deltas) => Object.entries(deltas).reduce((sum, [a, n]) => sum + Array.from({ length: n }, (_, i) => stepCost(card[a] + 1 + i)).reduce((x, y) => x + y, 0), 0);
const years = (card, plan, n) => {
  let state = { ...card }, bank = {}, total = {};
  for (let y = 0; y < n; y += 1) {
    const r = developOffseason({ card: { ...state, age: card.age + y }, log: logOf(2002 + y), year: 2002 + y, plan, bank });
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

test("a veteran can keep his legs or change his game: maintenance buys back what is ageing, transition builds craft", () => {
  const veteran = flat(62, { speed: 64, stamina: 66, three: 60, pass: 60, iq: 63 }, 31);   // below 70 every step costs one: the plan, not the rounding, decides
  const sum = (d, names) => names.reduce((x, a) => x + (d[a] || 0), 0);
  const body = ["speed", "stamina", "steal", "paint", "scoring"], craft = ["three", "mid", "pass", "iq", "clutch"];
  const at = (plan) => developOffseason({ card: veteran, log: logOf(2002), year: 2002, plan });
  const auto = at(null), maintain = at({ direction: "maintain" }), transition = at({ direction: "transition" });
  assert.equal(maintain.direction, "maintain");
  assert.equal(transition.direction, "transition");
  assert.ok(sum(maintain.deltas, body) > sum(auto.deltas, body), "maintenance buys more of the body");
  assert.ok(sum(transition.deltas, craft) > sum(auto.deltas, craft), "transition buys more craft");
  assert.ok(sum(transition.deltas, body) < sum(maintain.deltas, body), "and less of the body than maintenance does");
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
  assert.ok(!developmentHtml({ last: dev, lang: "en" }).includes("Your plan"), "the automatic split needs no mention");
  assert.ok(!developmentHtml({ summer: dev, lang: "en" }).includes("data-offseason"), "no controls unless asked");
  assert.ok(developmentHtml({ summer: dev, choose: true, lang: "zh" }).includes("你的休赛期计划"));
  assert.deepEqual(Object.keys(DIRECTIONS), ["auto", "skill", "body", "maintain", "transition"]);
});
