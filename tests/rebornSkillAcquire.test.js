/**
 * AS6: the roads to the offence's skills. board_man (the offensive glass) and screen_master (the screener's skill) are earned from what the engine really recorded: offensive boards per
 * 36 minutes, and the screens he SET on purpose that the team scored on. Bars come from scripts/measure/skill-bars.mjs. Pure rules + one live offer; game results are never asserted.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { GameSim } from "../js/engine/sim.js";
import { PNR_TUNING, screenQuality } from "../js/engine/pnrPlan.js";
import { seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import { AWAKENING_RULES, awakenedSkillIds, createAwakeningState, evidenceFromReport, recordGame } from "../js/career/player/signatureAwakening.js";
import { offenseMovesFor } from "../js/reborn/activeSkills.js";
import { setScreenOffer } from "../js/reborn/offenseMoves.js";
import { SKILL_PACKS } from "../js/data/skills.js";
import { skillNameL } from "../js/i18n.js";

const rule = (id) => AWAKENING_RULES.find((r) => r.id === id);
const BIG = { id: "b", bref: "b", skills: [], strength: 70, rebound: 70, block: 40, pass: 40, clutch: 50, speed: 60, stamina: 70, steal: 40, age: 22, heightCm: 208 };
const game = (n, over) => ({ game: n, season: 1997, min: 30, blk: 0, reb: 0, ast: 0, tov: 0, stl: 0, pf: 2, oreb: 0, screens: 0, screenScored: 0, clutchMade: false, clutchGameWinner: false, ...over });
const play = (card, games) => {
  let s = createAwakeningState(1997);
  const fired = [];
  for (const e of games) { const out = recordGame(s, { evidence: e, card }); s = out.state; fired.push(...out.awakened.map((a) => a.skillId)); }
  return { state: s, fired };
};

test("1. the screener's skill is a better screen, nothing else's is, and it never leaves the scale", () => {
  const screener = { strength: 60, iq: 60 };
  const handler = { speed: 60, handle: 60 };
  const defender = { perimDef: 60 };
  const plain = screenQuality(screener, handler, defender);
  const master = screenQuality({ ...screener, skills: ["screen_master"] }, handler, defender);
  assert.ok(master > plain + 0.3, "an average man with the skill screens like a good one");
  assert.equal(screenQuality({ ...screener, skills: ["pnr_master", "glove"] }, handler, defender), plain, "the handler's skill is not a screener's");
  assert.ok(PNR_TUNING.screenMasterShift > 0 && master <= 1);
  assert.ok(screenQuality({ strength: 99, iq: 99, skills: ["screen_master"] }, { speed: 99, handle: 99 }, { perimDef: 1 }) <= 1);
  assert.ok(SKILL_PACKS.screen_master.signature && !SKILL_PACKS.screen_master.kind, "like pnr_master: a skill the engine reads, not a button on the loadout");
  assert.equal(skillNameL("掩护大师", "en"), "Screen Master", "and it has an English name");
});

test("2. each skill upgrades its own move; the strongest glass skill wins; nothing changes without them", () => {
  const none = offenseMovesFor([]);
  const some = offenseMovesFor(["screen_master", "board_man", "rebound_maniac", "unknown"]);
  assert.deepEqual(some.map((m) => m.move), none.map((m) => m.move), "the same moves in the same order");
  assert.equal(some.find((m) => m.move === "setscreen").skill, "screen_master");
  assert.equal(some.find((m) => m.move === "crash").skill, "rebound_maniac");
  assert.equal(offenseMovesFor(["board_man"]).find((m) => m.move === "crash").skill, "board_man");
  assert.equal(offenseMovesFor(["rebound_maniac"]).find((m) => m.move === "setscreen").skill, null, "a glass skill does not touch the screen");
  assert.ok(none.every((m) => m.skill === null));
});

test("3. the evidence is what the report really holds: the screens he set that the team scored on, his offensive boards; an old report says none, not unknown junk", () => {
  const report = {
    line: { min: 30, oreb: 5, reb: 9 },
    offense: [
      { move: "setscreen", used: true, points: 2, turnover: false },
      { move: "setscreen", used: true, points: 3, turnover: false },
      { move: "setscreen", used: true, points: 0, turnover: false },
      { move: "setscreen", used: true, points: 2, turnover: true },
      { move: "crash", used: true, points: 0 },
      { move: "cut", used: true, points: 2, turnover: false },
    ],
  };
  const ev = evidenceFromReport(report);
  assert.equal(ev.screens, 4);
  assert.equal(ev.screenScored, 2, "a miss and a turnover are screens set, not screens that paid");
  assert.equal(ev.oreb, 5);
  const old = evidenceFromReport({ line: { min: 20, reb: 4 } });
  assert.equal(old.screens, 0);
  assert.equal(old.screenScored, 0);
  assert.equal(old.oreb, 0);
});

test("4. the bars: a specialist's number, not a starter's; the ability gates are the ones the label says", () => {
  const oreb = rule("oreb");
  const screen = rule("screen");
  assert.equal(oreb.skillId, "board_man");
  assert.equal(screen.skillId, "screen_master");
  assert.ok(oreb.qualifies({ min: 20, oreb: 3 }), "5.4 per 36");
  assert.ok(!oreb.qualifies({ min: 20, oreb: 2 }), "3.6 per 36 is a rotation big's ordinary night");
  assert.ok(!oreb.qualifies({ min: 0, oreb: 5 }), "no minutes, no evidence");
  assert.ok(oreb.keyGame({ oreb: 5 }) && !oreb.keyGame({ oreb: 4 }));
  assert.ok(screen.qualifies({ screenScored: 3 }) && !screen.qualifies({ screenScored: 2 }));
  assert.ok(screen.keyGame({ screenScored: 6 }) && !screen.keyGame({ screenScored: 5 }));
  assert.ok(oreb.abilityMet({ rebound: 62 }) && !oreb.abilityMet({ rebound: 61 }));
  assert.ok(screen.abilityMet({ strength: 60 }) && !screen.abilityMet({ strength: 59 }));
  for (const r of [oreb, screen]) {
    assert.doesNotMatch(`${r.evidenceLabel} ${r.evidenceLabelEn}`, /\$\{|undefined|[A-Z_]{6,}/, "the label says the real number");
    assert.match(r.evidenceLabelEn, /\d/);
  }
});

test("5. earned the real way: three of five games over the bar plus a key game awakens it, once; the same games with too little strength awaken nothing", () => {
  const screens = [game(1, { screenScored: 3 }), game(2, { screenScored: 3 }), game(3, { screenScored: 6 }), game(4, { screenScored: 1 }), game(5, { screenScored: 0 })];
  const earned = play(BIG, screens);
  assert.deepEqual(earned.fired, ["screen_master"]);
  assert.ok(awakenedSkillIds(earned.state).includes("screen_master"));
  assert.deepEqual(offenseMovesFor(awakenedSkillIds(earned.state)).find((m) => m.move === "setscreen").skill, "screen_master", "and it is the better version of the move he already had");
  assert.deepEqual(play({ ...BIG, strength: 50 }, screens).fired, [], "no strength, no screener's skill");
  assert.deepEqual(play(BIG, screens.map((g) => ({ ...g, screenScored: Math.min(g.screenScored, 2) }))).fired, [], "two a night is a screener who sets a few, not a master");
  const boards = [game(1, { oreb: 5 }), game(2, { oreb: 4 }), game(3, { oreb: 6 }), game(4, { oreb: 0 }), game(5, { oreb: 1 })];
  assert.deepEqual(play(BIG, boards).fired, ["board_man"]);
  assert.deepEqual(play({ ...BIG, rebound: 60 }, boards).fired, [], "the glass skill needs a rebounder");
});

test("6. the live offer says how good HIS screen is, and the skill moves it", () => {
  const sim = new GameSim({ home: realTeam("SEA", 1996), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(101), onEvent: () => {}, onTick: () => {}, onEnd: () => {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true, clock: 600 });
  for (let i = 0; i < 60 && sim.running && !(sim.possession === "home" && sim.clock > 30); i++) sim.step();
  const big = sim.home.onCourt.find((p) => ["C", "PF"].includes(p.playPos || p.pos));
  big.skills = (big.skills || []).filter((s) => s !== "screen_master");
  const before = setScreenOffer(sim, big.id).quality;
  big.skills = [...big.skills, "screen_master"];
  assert.ok(setScreenOffer(sim, big.id).quality > before + 0.1);
});
