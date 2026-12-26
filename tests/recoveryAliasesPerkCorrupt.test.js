// B441: corrupt-input review of js/ui/reborn/recoveryView.js +
// js/data/nameAliases.js + js/ui/timeTravel/perkCard.js. Valid input stays
// byte-identical; corrupt input falls back to each module's existing
// empty/default/refusal shape and never fabricates a streak, a tryout
// result, trust, aliases, coach level/XP/points, or a spendable perk.
import test from "node:test";
import assert from "node:assert/strict";
import { goalsOf, recoveryHtml } from "../js/ui/reborn/recoveryView.js";
import { TRYOUT_GOALS } from "../js/reborn/tryoutRules.js";
import { CN_ALIASES } from "../js/data/nameAliases.js";
import { createPerkCard, perkCardHtml, perkModel } from "../js/ui/timeTravel/perkCard.js";

const throwing = (key, rest = {}) => Object.defineProperty({ ...rest }, key, { enumerable: true, get() { throw new Error("boom"); } });
const CARD = { pos: "SG", scoring: 45, three: 45, mid: 45, paint: 45, pass: 40, handle: 40, defense: 70, perimDef: 75, steal: 75, block: 40 };
const hero = (seasonLog, extra = {}) => ({ player: { coachTrust: 12, seasonLog, ...extra } });
const DNP3 = [{ min: 0 }, { min: 1 }, { min: 2 }];
const html = (reborn, extra = {}) => recoveryHtml({ reborn, year: 1997, week: 4, card: CARD, lang: "en", ...extra });
const validReport = (extra = {}) => ({
  type: "defender", passed: true,
  line: { min: 28, pts: 6, reb: 5, ast: 2, stl: 1, blk: 1, tov: 1, pf: 2 },
  goals: [
    { id: "stocks", zh: "抢断加盖帽 2 次以上", en: "2+ steals and blocks", met: true },
    { id: "clean", zh: "犯规不超过 3 次、失误不超过 2 次", en: "no more than 3 fouls and 2 turnovers", met: true },
    { id: "reb", zh: "篮板 4 个以上", en: "4+ rebounds", met: false },
  ],
  trustBefore: 12, trustAfter: 17, ...extra,
});

test("anchor: valid recovery card, goals, aliases, and perk card behave exactly as before", () => {
  const h = html(hero(DNP3));
  assert.match(h, /data-testid="recovery-summary">3 games in a row under 3 minutes · trust 12 \(/);
  assert.match(h, /data-testid="tryout-btn"/);
  assert.match(h, /defensive player/);
  assert.equal(html(hero([{ min: 24 }])), "");
  assert.equal(html(hero([{}, {}, {}])).includes("recovery-summary"), true, "legacy lines with no minutes still read as unplayed");
  const done = html(hero(DNP3), { report: validReport() });
  assert.match(done, /Tryout passed/);
  assert.match(done, /Trust 12 → 17/);
  assert.equal(goalsOf("big"), TRYOUT_GOALS.big);
  assert.equal(goalsOf("nope"), TRYOUT_GOALS.scorer);
  assert.ok(CN_ALIASES.jordami01.includes("乔丹"));
  const model = perkModel({ coach: { level: 2, xp: 50, perkPoints: 1, perks: { tactics: 1, development: 0, negotiation: 0, media: 0 } } }, "en");
  assert.deepEqual([model.level, model.xp, model.perkPoints], [2, 50, 1]);
  assert.equal(model.lines[0].level, 1);
  assert.equal(model.lines[0].canSpend, true);
  const card = perkCardHtml(model, "en");
  assert.match(card, /Lv\.2/);
  assert.match(card, /data-perk="tactics" data-state="ready">/);
});

test("recoveryView: non-record inputs and corrupt season logs never fabricate a streak or throw", () => {
  for (const bad of [null, undefined, "x", 42, true, []]) assert.equal(recoveryHtml(bad), "", String(bad));
  assert.equal(html(null), "");
  assert.equal(html({}), "");
  assert.equal(html({ player: null }), "");
  assert.equal(html(hero(DNP3), { card: "SG" }), "");
  assert.equal(html(hero("abc")), "", "a string log is not three unplayed games");
  assert.equal(html(hero([null, null, null])), "");
  assert.equal(html(hero([{ min: "0" }, { min: "0" }, { min: "0" }])), "", "string minutes do not fabricate a streak");
  assert.equal(html(hero([{ min: true }, { min: -1 }, { min: NaN }])), "");
  assert.equal(html(throwing("player")), "");
  assert.equal(html(hero(DNP3), { card: throwing("pos", { ...CARD }) }).includes("undefined"), false);
});

test("recoveryView: corrupt report/trust/boost never fabricate a result, trust, or boost", () => {
  assert.equal(html(hero(DNP3), { report: validReport({ passed: "false" }) }), "", "\"false\" is not a passed tryout");
  assert.equal(html(hero(DNP3), { report: validReport({ passed: 1 }) }), "");
  assert.equal(html(hero(DNP3), { report: "passed" }), "");
  assert.equal(html(hero(DNP3), { report: validReport({ goals: "all" }) }), "");
  assert.equal(html(hero(DNP3), { report: validReport({ line: null }) }), "");
  assert.equal(html(hero(DNP3), { report: validReport({ line: { min: "28", pts: 6, reb: 5, ast: 2, stl: 1, blk: 1, tov: 1, pf: 2 } }) }), "");
  const proto = html(hero(DNP3), { report: validReport({ type: "constructor" }) });
  assert.equal(proto.includes("undefined"), false, "prototype type does not print undefined");
  const badGoal = html(hero(DNP3), { report: validReport({ goals: [null, { zh: 1, en: 2, met: "false" }, ...validReport().goals] }) });
  assert.equal((badGoal.match(/<li/g) || []).length, 3, "corrupt goal rows are dropped, valid ones kept");
  const trust = html({ player: { coachTrust: "<b>99</b>", seasonLog: DNP3 } });
  assert.match(trust, /trust 0 \(/);
  assert.equal(trust.includes("99"), false);
  assert.equal(html(hero([], { tryout: { year: 1997, week: 3, passed: true, boostLeft: "2" } })), "", "string boostLeft fabricates no boost");
  assert.equal(html(hero([], { tryout: { year: 1997, week: 3, passed: true, boostLeft: true } })), "");
  assert.equal(goalsOf("constructor"), TRYOUT_GOALS.scorer);
  assert.equal(goalsOf("__proto__"), TRYOUT_GOALS.scorer);
  assert.equal(goalsOf(["big"]), TRYOUT_GOALS.scorer);
  assert.equal(goalsOf({ toString: () => "big" }), TRYOUT_GOALS.scorer);
});

test("nameAliases: the alias catalog is deep-frozen against corruption", () => {
  assert.ok(Object.isFrozen(CN_ALIASES));
  for (const aliases of Object.values(CN_ALIASES)) assert.ok(Object.isFrozen(aliases));
  assert.throws(() => { CN_ALIASES.jordami01.push("假"); }, TypeError);
  assert.throws(() => { CN_ALIASES.fake01 = ["假"]; }, TypeError);
});

test("perkCard: corrupt coach fields never fabricate level, XP, points, or perk levels", () => {
  const model = perkModel({ coach: { level: "<img src=x onerror=1>", xp: "50", perkPoints: "3", perks: { tactics: "3", development: true } } }, "en");
  assert.deepEqual([model.level, model.xp, model.perkPoints, model.progress], [1, 0, 0, 0]);
  assert.ok(model.lines.every((line) => line.level === 0 && !line.canSpend));
  const inf = perkModel({ coach: { level: Infinity, xp: Infinity, perkPoints: Infinity, perks: {} } });
  assert.deepEqual([inf.level, inf.xp, inf.perkPoints], [1, 0, 0]);
  assert.equal(perkModel({ coach: { level: 2, xp: Symbol("x"), perkPoints: 1.5, perks: null } }).xp, 0);
  assert.equal(perkModel(throwing("coach")).level, 1);
  assert.equal(perkModel(null).level, 1);
  assert.equal(perkModel({ coach: throwing("level", { xp: 10, perkPoints: 0, perks: {} }) }).level, 1);
});

test("perkCard: corrupt model html never injects, fabricates points, or enables a spend", () => {
  const fresh = perkCardHtml(null, "en");
  assert.match(fresh, /Lv\.1/);
  assert.equal(/NaN|Infinity/.test(fresh), false);
  const bad = perkCardHtml({ level: "<img src=x onerror=1>", xp: "9", next: Infinity, progress: "0.5", perkPoints: "false", lines: "x" }, "en");
  assert.equal(bad.includes("<img"), false);
  assert.equal(/NaN|Infinity|perk points? to spend/.test(bad), false);
  const line = perkCardHtml({
    level: 2, xp: 10, next: 100, progress: 0.1, perkPoints: 0,
    lines: [
      { id: "tactics", label: "T", level: 1, max: 3, now: "n", next: "m", canSpend: "false" },
      { id: "constructor", label: "C", level: 0, max: 3, now: "", next: "", canSpend: true },
      { id: "huge", label: "H", level: 0, max: 1e9, now: "", next: "", canSpend: true },
      null, "x",
    ],
  }, "en");
  assert.match(line, /data-perk="tactics" data-state="locked" disabled/);
  assert.equal(line.includes("+1"), true, "only the genuinely spendable line shows +1");
  assert.equal((line.match(/tt-asset-act/g) || []).length, 1);
  assert.equal(line.includes("huge"), false, "an unbounded pip count drops the line");
  assert.ok(line.length < 4000);
});

test("perkCard: corrupt deps are inert and forged clicks never spend", () => {
  for (const bad of [null, undefined, {}, { lang: "en" }, { lang: () => "en", commit: null, currentRootState: () => ({}) }]) {
    const card = createPerkCard(bad);
    card.render({});
    card.wire();
  }
  let listener = null;
  const body = { innerHTML: "", addEventListener: (type, fn) => { listener = fn; } };
  const title = { innerHTML: "" };
  globalThis.document = { querySelector: (sel) => (sel === "#tt-perks-body" ? body : title) };
  try {
    let commits = 0;
    const root = { coach: { level: 1, xp: 0, perkPoints: 1, perks: { tactics: 0, development: 0, negotiation: 0, media: 0 } } };
    const card = createPerkCard({ lang: () => "en", commit: () => { commits += 1; }, currentRootState: () => root });
    card.render(root);
    assert.match(body.innerHTML, /Lv\.1/);
    card.wire();
    for (const event of [null, {}, { target: {} }, { target: { closest: () => null } },
      { target: { closest: () => ({ dataset: { perk: "constructor" } }) } },
      { target: { closest: () => { throw new Error("boom"); } } }]) {
      listener(event);
    }
    assert.equal(commits, 0, "forged/corrupt clicks never commit");
    listener({ target: { closest: () => ({ dataset: { perk: "tactics" } }) } });
    assert.equal(commits, 1, "a real perk click still spends");
  } finally {
    delete globalThis.document;
  }
});
