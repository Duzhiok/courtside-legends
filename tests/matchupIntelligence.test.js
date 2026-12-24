import test from "node:test";
import assert from "node:assert/strict";
import { realCards, realTeam } from "./helpers/realGame.js";
import { GameSim } from "../js/engine/sim.js";
import { COACHES, TACTICS } from "../js/data/coaches.js";
import { overall } from "../js/data/players.js";
import { assumedStarters, scoutOpponent } from "../js/myteam/opponentScouting.js";
import { counterStrategies, PLAN_IDS } from "../js/myteam/counterStrategy.js";
import { applyCounterPlan } from "../js/myteam/applyPlan.js";
import { createMatchupController } from "../js/ui/matchupController.js";
import { matchupPlanHtml } from "../js/ui/matchupPlanView.js";

const card = (b, y) => { const c = realCards(b); if (!c.length) return null; return c.find((x) => x.season === y) || [...c].sort((p, q) => overall(q) - overall(p))[0]; };
const squad = (list) => list.map(([b, y]) => card(b, y)).filter(Boolean);
const MINE = squad([["doncilu01"], ["hardati02"], ["dragigo01"], ["millspa01"], ["mutomdi01"], ["curryst01"], ["goberru01"], ["thompkl01"], ["duncati01"], ["jordami01"]]);
const CUR = ["duncati01", "millspa01", "curryst01", "doncilu01", "jordami01"].map((b) => MINE.find((p) => p.bref === b).id);
const LAL = { name: "LAL", players: squad([["onealsh01", 2000], ["bryanko01", 2000], ["harpero01", 2000], ["foxra01", 2000], ["shawbr01", 2000], ["fishede01", 2000], ["horryro01", 2000], ["greenhor01", 2000]]) };
const GSW = { name: "GSW", players: squad([["curryst01", 2016], ["thompkl01", 2016], ["greendr01", 2016], ["barnema02", 2016], ["iguodan01", 2016], ["bogutan01", 2016], ["livinsh01", 2016], ["varejan01", 2016]]) };
const coach = (id) => COACHES.find((c) => c.id === id);
const plans = (c, opp, extra = {}) => counterStrategies({ coach: coach(c), roster: MINE, opponent: scoutOpponent(opp), currentIds: CUR, currentTacticId: "balanced", ...extra });

test("scouting: an elite interior scorer is named, tiered, and sourced from card attributes", () => {
  const s = scoutOpponent(LAL);
  assert.equal(s.threats[0].name, "Shaquille O'Neal");
  assert.equal(s.threats[0].kind, "interior");
  assert.ok(["extreme", "high"].includes(s.threats[0].level));
  assert.match(s.threats[0].from, /paint \d+/);
  assert.ok(s.profile.interiorThreat > s.profile.perimeterThreat - 15);
});

test("scouting: an elite perimeter scorer reads as a perimeter threat; a hurt star drops out of the report", () => {
  assert.equal(scoutOpponent(GSW).threats[0].kind, "perimeter");
  const hurt = { ...LAL, players: LAL.players.map((p) => (p.bref === "onealsh01" ? { ...p, injuredGames: 3 } : p)) };
  assert.notEqual(scoutOpponent(hurt).threats[0].name, "Shaquille O'Neal");
  assert.equal(scoutOpponent({ name: "x", players: LAL.players.slice(0, 4) }), null);
});

test("scouting: five-out and weak-perimeter-defence opponents are recognised from data", () => {
  const shooters = MINE.filter((p) => p.three >= 80).slice(0, 5);
  const five = scoutOpponent({ name: "shooters", players: [...shooters, ...MINE.slice(0, 3)] });
  assert.equal(five.identity.fiveOut, five.profile.shooters >= 4);
  const weak = scoutOpponent({ name: "weak", players: MINE.map((p) => ({ ...p, perimDef: 30, defense: 30 })) });
  assert.ok(weak.weakDefenders.length > 0);
  assert.ok(weak.profile.perimeterDefense < 40);
});

test("four plans, each with its own system, three separate readings and a rotation", () => {
  const r = plans("rookie-hc-2024", LAL);
  assert.deepEqual(r.plans.map((p) => p.id), PLAN_IDS);
  for (const p of r.plans) {
    assert.equal(p.ids.length, 5);
    for (const k of ["counterEffect", "execution", "proficiency"]) assert.ok(p[k] >= 0 && p[k] <= 100, k);
    assert.ok(p.rotation.defenders.length > 0 && p.rotation.engineSupport.conditionalSubs === false);
    assert.ok(!("winProbability" in p), "no fake win rate");
  }
  assert.ok(new Set(r.plans.map((p) => p.tacticId)).size >= 2, "plans pick different systems");
});

test("containment can fail: against an elite shooter the engine says so and recommends something else", () => {
  const r = plans("rookie-hc-2024", GSW);
  const contain = r.plans.find((p) => p.id === "contain");
  assert.equal(r.containViable, false);
  assert.equal(contain.viable, false);
  assert.notEqual(r.recommended, "contain");
});

test("the active coach changes the systems chosen and the comfort reading", () => {
  const a = plans("rookie-hc-2024", LAL);
  const b = plans("phil-1996-chi", LAL);
  const key = (r) => r.plans.map((p) => `${p.tacticId}:${p.proficiency}`).join();
  assert.notEqual(key(a), key(b));
});

test("previewing never writes; applying writes an opponent-bound plan, refuses stale ids, never touches the saved default", () => {
  const roster = structuredClone(MINE);
  const team = { players: structuredClone(MINE), starterIds: [...CUR], coach: structuredClone(coach("rookie-hc-2024")) };
  const before = JSON.stringify(team);
  const r = counterStrategies({ coach: team.coach, roster: team.players, opponent: scoutOpponent(LAL), currentIds: team.starterIds, currentTacticId: team.coach.specialTactics[0] });
  assert.equal(JSON.stringify(team), before, "preview left the team untouched");
  assert.equal(JSON.stringify(MINE), JSON.stringify(roster));
  const plan = r.plans.find((p) => p.id === "exhaust");
  assert.ok(applyCounterPlan(team, plan, "GSW"));
  // v4.1 P0: a plan is bound to the opponent it was built for -- the saved default is untouched.
  assert.deepEqual(team.starterIds, CUR, "saved default starters untouched");
  assert.equal(team.coach.specialTactics[0], coach("rookie-hc-2024").specialTactics[0], "saved default tactic untouched");
  assert.equal(team.matchupPlan.opponentId, "GSW");
  assert.equal(team.matchupPlan.tacticId, plan.tacticId);
  assert.deepEqual(team.matchupPlan.rotation.starterIds, plan.ids);
  assert.deepEqual(team.players, JSON.parse(before).players, "player cards untouched");
  const stale = structuredClone(team);
  assert.equal(applyCounterPlan(stale, { ...plan, ids: ["ghost", ...plan.ids.slice(1)] }, "GSW"), false);
  assert.equal(applyCounterPlan(team, plan), false, "no opponentId -- refused, never silently applies");
});

// ---- v4.1 P1: the same panel before playoff games, with series context ----
const playoffState = (series) => ({
  phase: "playoffs",
  userTeamId: "YOU",
  teams: {
    YOU: { name: "YOU", players: structuredClone(MINE), starterIds: [...CUR], coach: structuredClone(coach("rookie-hc-2024")), assistant: structuredClone(coach("phil-1996-chi")) },
    LAL: { name: "LAL", players: structuredClone(LAL.players), starterIds: LAL.players.slice(0, 5).map((p) => p.id), coach: structuredClone(coach("phil-1996-chi")), assistant: structuredClone(coach("rookie-hc-2024")) },
    GSW: { name: "GSW", players: structuredClone(GSW.players), starterIds: GSW.players.slice(0, 5).map((p) => p.id), coach: structuredClone(coach("phil-1996-chi")), assistant: structuredClone(coach("rookie-hc-2024")) },
  },
  playoffs: { east: { series: [series] }, west: { series: [] }, finals: null, championId: null },
});
const stubBox = () => ({ innerHTML: "", hidden: true, _season: null, addEventListener(_type, fn) { this._listener = fn; }, querySelector() { return null; }, contains() { return true; } });
const playoffController = (st, commit = () => true) => {
  const box = stubBox();
  const ctl = createMatchupController({ box, getLang: () => "zh", allow: () => true, commit });
  ctl.bind(() => st);
  return { box, ctl };
};
const click = (box, act) => box._listener({ target: { closest: () => ({ dataset: { act } }) } });

test("playoffs: the panel resolves the series opponent and shows game, score and home/away", () => {
  const st = playoffState({ high: { id: "YOU" }, low: { id: "LAL" }, winsHigh: 1, winsLow: 1, round: 1, done: false });
  const { box, ctl } = playoffController(st);
  ctl.paint(st);
  assert.equal(box.hidden, false);
  assert.match(box.innerHTML, /东部 · R1 · 第 3 场 · 1-1 · 客场/);
  assert.match(box.innerHTML, /Shaquille O/);
  assert.match(box.innerHTML, /应用此方案/);
});

test("playoffs: Apply writes an opponent-bound plan for the series opponent, same as the regular season", () => {
  const st = playoffState({ high: { id: "YOU" }, low: { id: "LAL" }, winsHigh: 1, winsLow: 1, round: 1, done: false });
  let committed = false;
  const { box, ctl } = playoffController(st, () => { committed = true; return true; });
  ctl.paint(st);
  const team = st.teams.YOU;
  const r = counterStrategies({ coach: team.coach, roster: team.players, opponent: scoutOpponent(LAL), currentIds: team.starterIds, currentTacticId: team.coach.specialTactics[0] });
  const plan = r.plans.find((x) => x.id === r.recommended);
  click(box, "scout-apply");
  assert.equal(committed, true);
  assert.equal(box.innerHTML.includes("已应用"), true);
  assert.equal(team.matchupPlan.opponentId, "LAL");
  assert.deepEqual(team.matchupPlan.rotation.starterIds, plan.ids);
  assert.equal(team.matchupPlan.tacticId, plan.tacticId);
});

test("v4.1 P0: 'Keep current' clears an already-applied matchup plan (QA handoff gap -- was untested)", () => {
  const st = playoffState({ high: { id: "YOU" }, low: { id: "LAL" }, winsHigh: 1, winsLow: 1, round: 1, done: false });
  let commits = 0;
  const { box, ctl } = playoffController(st, () => { commits += 1; return true; });
  ctl.paint(st);
  const team = st.teams.YOU;
  click(box, "scout-apply");
  assert.ok(team.matchupPlan, "a plan is applied first");
  assert.equal(commits, 1);
  click(box, "scout-keep");
  assert.equal(team.matchupPlan, undefined, "keep-current drops the opponent-bound plan");
  assert.equal(commits, 2, "the cleared state is saved too, not just held in memory");
  // Keeping current with nothing applied is a no-op: no spurious save.
  click(box, "scout-keep");
  assert.equal(commits, 2);
});

test("playoffs: the panel follows the series — a new round re-scouts, and the next game re-renders the score", () => {
  const st = playoffState({ high: { id: "YOU" }, low: { id: "LAL" }, winsHigh: 1, winsLow: 1, round: 1, done: false });
  const { box, ctl } = playoffController(st);
  ctl.paint(st);
  assert.match(box.innerHTML, /第 3 场 · 1-1/);
  // Game 4 of the same series: the score moves even though the opponent, starters and tactic are unchanged.
  st.playoffs.east.series[0].winsHigh = 2;
  ctl.paint(st);
  assert.match(box.innerHTML, /第 4 场 · 2-1/);
  assert.match(box.innerHTML, /Shaquille O/);
  // Round 2, new opponent: the panel re-scouts instead of showing the old series.
  st.playoffs.east.series[0] = { high: { id: "YOU" }, low: { id: "GSW" }, winsHigh: 0, winsLow: 0, round: 2, done: false };
  ctl.paint(st);
  assert.match(box.innerHTML, /东部 · R2 · 第 1 场 · 0-0 · 主场/);
  assert.match(box.innerHTML, /Stephen Curry/);
  assert.doesNotMatch(box.innerHTML, /Shaquille O/);
});

test("playoffs: no active series, no panel", () => {
  const st = playoffState({ high: { id: "YOU" }, low: { id: "LAL" }, winsHigh: 4, winsLow: 1, round: 1, done: true });
  const { box, ctl } = playoffController(st);
  ctl.paint(st);
  assert.equal(box.hidden, true);
  assert.equal(box.innerHTML, "");
});

test("paintLater: the first analysis of an opponent waits (box hidden, nothing computed yet), then fills in; a repeat paints at once", async () => {
  const st = playoffState({ high: { id: "YOU" }, low: { id: "LAL" }, winsHigh: 1, winsLow: 1, round: 1, done: false });
  const { box, ctl } = playoffController(st);
  box.hidden = false;
  box.innerHTML = "stale panel of the last opponent";
  ctl.paintLater(st);
  assert.equal(box.hidden, true, "the old panel is taken down at once");
  assert.equal(box.innerHTML, "stale panel of the last opponent", "and no analysis ran inside the call");
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(box.hidden, false);
  assert.match(box.innerHTML, /Shaquille O/, "the panel is there once the browser had a moment");
  const filled = box.innerHTML;
  box.hidden = true;
  ctl.paintLater(st);
  assert.equal(box.hidden, false, "the same opponent and five again: painted synchronously from the cache");
  assert.equal(box.innerHTML, filled);
});

test("paintLater: several calls in a row analyse only the last one (a quick series of hub renders must not queue the 800-lineup search)", async () => {
  const st = playoffState({ high: { id: "YOU" }, low: { id: "LAL" }, winsHigh: 1, winsLow: 1, round: 1, done: false });
  const { box, ctl } = playoffController(st);
  let paints = 0;
  Object.defineProperty(box, "innerHTML", { get() { return this._h || ""; }, set(v) { paints++; this._h = v; } });
  ctl.paintLater(st);
  ctl.paintLater(st);
  ctl.paintLater(st);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(paints, 1);
  ctl.paintLater(null);
  assert.equal(box.hidden, true, "no season: the box is empty and hidden");
});

// ---- B240 AC-QA (real browser): the Adaptive Coaching read-outs in a REAL season ----
// A CPU club never has a saved five -- the engine starts its top five at tip-off -- yet the fixtures above hand LAL and
// GSW one. Every read-out needs "both fives", so in every real season they silently vanished while these tests stayed
// green (real My Team season, 16 games: 0% -> 100% / 81% after the fix). These fixtures have the real shape: the user
// has a saved five, the CPU clubs have none.
const SERIES = { high: { id: "YOU" }, low: { id: "LAL" }, winsHigh: 1, winsLow: 1, round: 1, done: false };
const AC_TITLES = { zh: ["对方开场体系", "对方挡拆覆盖"], en: ["Their opening system", "Their pick-and-roll coverage"] };
const unsavedCpu = (series = SERIES) => {
  const st = playoffState(series);
  delete st.teams.LAL.starterIds;
  delete st.teams.GSW.starterIds;
  return st;
};
const paintHtml = (st, lang) => {
  const box = stubBox();
  const ctl = createMatchupController({ box, getLang: () => lang, allow: () => true, commit: () => true });
  ctl.bind(() => st);
  ctl.paint(st);
  return box.innerHTML;
};
const top5Of = (team) => [...team.players].sort((a, b) => overall(b) - overall(a)).slice(0, 5).map((p) => p.id);

test("AC read-outs: a CPU club with no saved five still gets them, in both languages", () => {
  for (const lang of ["zh", "en"]) {
    const html = paintHtml(unsavedCpu(), lang);
    for (const title of AC_TITLES[lang]) assert.ok(html.includes(title), `${lang}: missing "${title}" when the CPU club has no saved five`);
  }
});

test("AC read-outs: an unsaved CPU five behaves exactly like a saved top five, whoever coaches them", () => {
  for (const oppId of ["LAL", "GSW"]) {
    for (const c of COACHES.slice(0, 6)) {
      const series = { ...SERIES, low: { id: oppId } };
      const saved = playoffState(series);
      const unsaved = unsavedCpu(series);
      for (const st of [saved, unsaved]) st.teams[oppId].coach = structuredClone(c);
      saved.teams[oppId].starterIds = top5Of(saved.teams[oppId]);
      for (const lang of ["zh", "en"]) assert.equal(paintHtml(unsaved, lang), paintHtml(saved, lang), `${oppId} / ${c.id} / ${lang}`);
    }
  }
});

test("assumedStarters: a complete healthy saved five wins; otherwise the healthy top five, never padded", () => {
  const roster = LAL.players;
  const top = top5Of(LAL);
  const savedIds = roster.slice(-5).map((p) => p.id);
  assert.ok(savedIds.some((id) => !top.includes(id)), "fixture: the saved five must differ from the top five");
  assert.deepEqual(assumedStarters(roster, savedIds).map((p) => p.id), savedIds, "a complete healthy saved five is kept, in order");
  assert.deepEqual(assumedStarters(roster, []).map((p) => p.id), top, "no saved five -> the top five by overall");
  assert.deepEqual(assumedStarters(roster).map((p) => p.id), top, "starterIds omitted behaves the same");
  const hurtSaved = roster.map((p) => (p.id === savedIds[0] ? { ...p, injuredGames: 2 } : p));
  const fallback = assumedStarters(hurtSaved, savedIds).map((p) => p.id);
  assert.ok(!fallback.includes(savedIds[0]), "an injured saved starter breaks the saved five");
  assert.deepEqual(fallback, top5Of({ players: hurtSaved.filter((p) => !(p.injuredGames > 0)) }), "...and the top five of the HEALTHY players stands in");
  const hurtStar = roster.map((p) => (p.id === top[0] ? { ...p, injuredGames: 1 } : p));
  assert.ok(!assumedStarters(hurtStar, []).some((p) => p.id === top[0]), "an injured star is never assumed to start");
  assert.equal(assumedStarters(roster.slice(0, 4)).length, 4, "a short roster is not padded");
  assert.deepEqual(assumedStarters(null), []);
});

// The scouting panel promises "their starters". For a CPU club (no saved five) that promise is only as good as this match
// with what wrapTeam really puts on the floor, so pin it on the real engine. Modern rosters almost always agree (493/494
// real 2010-25 team-seasons as a set, 492/494 in order: scripts/measure/assumed-starters-vs-engine.mjs); older eras and the
// "development" league tier swap a 5th/6th man within a point or two of overall (see the assumedStarters doc comment),
// which is why this pins 10 modern rosters (deterministic) rather than claiming every roster.
test("assumedStarters is the five GameSim really starts for a club with no saved five (modern real rosters, real engine)", () => {
  const clubs = [["MIA", 2013], ["SAS", 2014], ["GSW", 2016], ["CLE", 2016], ["HOU", 2018], ["TOR", 2019], ["LAL", 2020], ["MIL", 2021], ["BOS", 2022], ["DEN", 2023]];
  const fixedAway = realTeam("LAL", 2000);
  let compared = 0;
  for (const [code, year] of clubs) {
    const club = realTeam(code, year);
    if (club.players.length < 8) continue;
    const sim = new GameSim({
      home: { ...club, players: club.players.map((p) => ({ ...p })) },
      away: { ...fixedAway, players: fixedAway.players.map((p) => ({ ...p })) },
      youSide: "home", injuries: false, onEvent: () => {}, onTick: () => {}, onEnd: () => {},
    });
    assert.deepEqual(assumedStarters(club.players).map((p) => p.id), sim.home.onCourt.map((p) => p.id), `${code} ${year}: the assumed five is the engine's five, in order`);
    compared += 1;
  }
  assert.ok(compared >= 8, `fixture: enough real rosters were found (${compared})`);
});

test("AC read-outs: the user's own saved five -- not the roster's top five -- is who the usage read-out is about", () => {
  // The five WORST cards share nobody with the top five, so a read-out that ignored the saved five could not pass by luck.
  const byOvr = [...MINE].sort((a, b) => overall(b) - overall(a));
  const bottom5 = byOvr.slice(-5);
  assert.ok(bottom5.every((p) => !byOvr.slice(0, 5).includes(p)), "fixture: the saved five shares nobody with the top five");
  const st = unsavedCpu();
  st.teams.YOU.starterIds = bottom5.map((p) => p.id);
  const para = paintHtml(st, "zh").match(/<b>自适应球权<\/b>：(.*?)。<\/p>/s);
  assert.ok(para, "fixture: somebody's usage shifts by 3% or more against this opponent");
  const attackers = para[1].split("；").map((row) => row.split(" 对 ")[0]);
  assert.ok(attackers.length > 0);
  for (const a of attackers) assert.ok(bottom5.some((p) => p.name === a), `"${a}" is not in the user's saved five`);
});

// Ideographs plus the full-width , : ; ( ) and the Chinese comma / full stop: none of it belongs in the English panel.
const WIDE = /[\u4e00-\u9fff\uff0c\uff1a\uff1b\uff08\uff09\u3001\u3002]/;
test("English scouting panel: no Chinese characters or full-width punctuation anywhere, on every plan tab", () => {
  const st = unsavedCpu();
  const box = stubBox();
  const ctl = createMatchupController({ box, getLang: () => "en", allow: () => true, commit: () => true });
  ctl.bind(() => st);
  ctl.paint(st);
  for (const title of AC_TITLES.en) assert.ok(box.innerHTML.includes(title), `fixture: "${title}" is on screen, so the scan below covers it`);
  const tabs = [...box.innerHTML.matchAll(/data-plan="(\w+)"/g)].map((m) => m[1]);
  assert.ok(tabs.length >= 3, "fixture: the panel offers several plans");
  for (const id of tabs) {
    box._listener({ target: { closest: () => ({ dataset: { act: "scout-plan", plan: id } }) } });
    const hit = WIDE.exec(box.innerHTML);
    assert.equal(hit, null, `plan "${id}": "${hit?.[0]}" in ...${hit ? box.innerHTML.slice(Math.max(0, hit.index - 40), hit.index + 20) : ""}...`);
  }
});

test("the second-unit sentence in the English panel is separated from the assignments before it", () => {
  const box = stubBox();
  const st = unsavedCpu();
  const ctl = createMatchupController({ box, getLang: () => "en", allow: () => true, commit: () => true });
  ctl.bind(() => st);
  ctl.paint(st);
  const text = box.innerHTML.replace(/<[^>]+>/g, "");
  assert.match(text, /Assignments: .+\. \S.* leads the second unit\./, "a full stop and a space, not \"Middleton.Gal Mekel\"");
});

// Every section and branch of the panel filled at once, so none hides behind a fixture that happens not to produce it
// (a mid-pack five never earns a cross-match; a CPU club rarely a targeted substitution).
const FULL_PANEL = (planId, rotationKind = "matchup") => {
  const [signature, adjusted] = Object.keys(TACTICS);
  const plan = (id) => ({
    id, ids: ["a", "b", "c", "d", "e"], changesFive: true, native: false, tacticId: adjusted,
    counterEffect: 60, execution: 55, proficiency: 50, viable: id !== "exhaust",
    tradeoffs: {
      gains: [{ key: "shooting", from: 60, to: 66 }, { key: "creation", from: 50, to: 55 }],
      losses: [{ key: "rebounding", from: 70, to: 64 }, { key: "benchDepth", from: 58, to: 52 }],
      benchedStars: [{ name: "Benched Star", ovr: 82 }, { name: "Other Star", ovr: 80 }],
    },
    rotation: { defenders: [{ defenderId: "a", defenderName: "Alpha", threatName: "Their Star" }, { defenderId: "b", defenderName: "Bravo", threatName: "Their Wing" }], secondUnitLeaderId: "e" },
  });
  return {
    scout: { name: "Opp", threats: [{ name: "Their Star", pos: "PG", ovr: 90, kind: "perimeter", level: "high", from: "handle 95" }, { name: "Their Big", pos: "C", ovr: 85, kind: "interior", level: "extreme", from: "paint 96" }] },
    strategy: { plans: PLAN_IDS.map(plan), recommended: PLAN_IDS[0], containViable: false },
    cards: ["Alpha", "Bravo", "Charlie", "Delta", "Echo"].map((name, i) => ({ id: "abcde"[i], name })),
    selected: planId, applied: true,
    series: { conf: "east", round: 1, gameNumber: 3, myWins: 1, theirWins: 1, atHome: false },
    adaptive: [
      { attackerName: "Handler", defenderName: "Stopper", usageMultiplier: 1.11, bestChannel: "perimeter" },
      { attackerName: "Wing", defenderName: "Big Man", usageMultiplier: 0.9, bestChannel: "speed" },
      { attackerName: "Noise", defenderName: "Noise", usageMultiplier: 1.01, bestChannel: "perimeter" },
    ],
    crossMatch: [{ attackerName: "Star Guard", defenderName: "Elite Wing", nominalDefenderName: "Weak Guard", displacedAttackerName: "Quiet Forward", channel: "perimeter" }],
    oppOpening: { tacticId: adjusted, signatureId: signature },
    oppStyle: { speed: "fast", magnitude: "small", cross: "selective", stickiness: "restless" },
    oppCoverage: { coverage: "hedge", handlerName: "Handler", screenerName: "Screener" },
    oppRotation: rotationKind === "shooting"
      ? { kind: "shooting", inName: "Sniper", outName: "Rim Guy" }
      : { kind: "matchup", inName: "Stopper", outName: "Weak", threatName: "Their Star", channel: "perimeter" },
  };
};
const FULL_PANEL_TITLES_EN = ["Adaptive usage", "Cross-match", "Their opening system", "Their pick-and-roll coverage", "Their targeted rotation", "Their coach's adaptive style", "Starters", "System", "Price", "Assignments"];
const plainText = (html) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

test("English panel, every section and branch filled at once: no Chinese characters or full-width punctuation on any plan tab", () => {
  for (const planId of PLAN_IDS) {
    for (const rotationKind of ["shooting", "matchup"]) {
      const html = matchupPlanHtml({ ...FULL_PANEL(planId, rotationKind), lang: "en" });
      for (const title of FULL_PANEL_TITLES_EN) assert.ok(html.includes(title), `fixture: "${title}" is rendered (${planId}/${rotationKind})`);
      const hit = WIDE.exec(html);
      assert.equal(hit, null, `${planId}/${rotationKind}: "${hit?.[0]}" in ...${hit ? html.slice(Math.max(0, hit.index - 40), hit.index + 20) : ""}...`);
    }
  }
});

test("English panel punctuation reads as English: colons, commas, full stops and the gap before the second-unit sentence", () => {
  const text = plainText(matchupPlanHtml({ ...FULL_PANEL("contain"), lang: "en" }));
  assert.match(text, /Starters: Alpha, Bravo, Charlie, Delta, Echo/);
  assert.match(text, /Price: Heavy help can leave shooters open and put bigs in foul trouble\./);
  assert.match(text, /Assignments: Alpha guards Their Star; Bravo guards Their Wing\. Echo leads the second unit\./);
  assert.match(text, /Cross-match: Elite Wing takes Star Guard \(perimeter creation; Weak Guard shifts to Quiet Forward\)\./);
  assert.match(text, /Adaptive usage: Handler vs Stopper \(perimeter creation\) usage weight \+11%; Wing vs Big Man \(speed edge\) usage weight -10%\./);
  assert.match(text, /Their opening system: .+ \(adjusted from his signature ".+" for our starters\)\./);
});

test("Chinese panel keeps its full-width punctuation (the shared constants did not flatten it)", () => {
  const text = plainText(matchupPlanHtml({ ...FULL_PANEL("contain"), lang: "zh" }));
  assert.match(text, /首发：Alpha、Bravo、Charlie、Delta、Echo/);
  assert.match(text, /代价：协防过多会放空外线投手/);
  assert.match(text, /职责安排：Alpha 盯防 Their Star；Bravo 盯防 Their Wing。二阵容由 Echo 带队。/);
  assert.match(text, /错位主防：Elite Wing 主防 Star Guard（外线单打，原对位 Weak Guard 改防 Quiet Forward）。/);
  assert.match(text, /自适应球权：Handler 对 Stopper（外线单打）球权权重 \+11%；Wing 对 Big Man（速度差）球权权重 -10%。/);
});
