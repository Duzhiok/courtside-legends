// Coach Personality 3.0 AC10 (B240): all-mode integration matrix. Every
// mode's derivation/protection of the AC2-AC8 control flags pinned in one
// place: a manual side is never rewritten (each channel follows its own
// switch), two-human online is both-off even if switches flip, coach-run
// fast sims are both-on, hosted/tournament/Reborn-league inherit through
// autoCoach, Legend Duel 1v1 is a separate engine, and an old save with no
// adaptive fields re-derives. Also: season fast-sim snapshots carry the
// AC9 review facts beside the coach report (user's game only).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GameSim } from "../js/engine/sim.js";
import { simScheduledGame } from "../js/engine/season.js";
import { buildAdaptiveReview } from "../js/engine/adaptiveReview.js";
import { autoCoach } from "../js/reborn/rosters.js";
import { realTeam } from "./helpers/realGame.js";
import { historicalSeasonState } from "./helpers/historicalSeasonState.js";

const FLAGS = ["adaptiveCoaching", "adaptiveDefense", "adaptiveTactics", "adaptiveDiscipline",
  "adaptivePersonality", "adaptiveCoverage", "adaptiveRotation"];
const mk = (opts = {}) => new GameSim({
  home: realTeam("SEA", 2008), away: realTeam("BOS", 2008), youSide: "home", injuries: false, ...opts,
});
const channels = (sim, side) => ({
  usage: sim.adaptiveOffenseEnabled(side),
  defense: sim.adaptiveDefenseEnabled(side),
  tactics: sim.adaptiveTacticsEnabled(side),
  coverage: sim.adaptiveCoverageEnabled(side),
  rotation: sim.adaptiveRotationEnabled(side),
  discipline: sim.adaptiveDisciplineEnabled(side),
  personality: sim.adaptivePersonalityEnabled(side),
});
const ALL_OFF = { usage: false, defense: false, tactics: false, coverage: false, rotation: false, discipline: false, personality: false };
const ALL_ON = { usage: true, defense: true, tactics: true, coverage: true, rotation: true, discipline: true, personality: true };

test("AC10 matrix: manual side never rewritten — each channel follows its own switch, CPU coach may adapt", () => {
  const sim = mk();
  // Discipline/personality derive on but never enable a channel by themselves.
  assert.deepEqual(channels(sim, "home"), { ...ALL_OFF, discipline: true, personality: true });
  assert.deepEqual(channels(sim, "away"), ALL_ON);

  const off = mk(); off.autoOffense = true;
  assert.deepEqual(channels(off, "home"), { ...ALL_OFF, usage: true, tactics: true, discipline: true, personality: true },
    "autoOffense opens usage+tactics only");

  const def = mk(); def.autoDefense = true;
  assert.deepEqual(channels(def, "home"), { ...ALL_OFF, defense: true, coverage: true, discipline: true, personality: true },
    "autoDefense opens defence+coverage only");

  const rot = mk(); rot.autoRotation = true;
  assert.deepEqual(channels(rot, "home"), { ...ALL_OFF, rotation: true, discipline: true, personality: true },
    "autoRotation opens targeted rotation only");
});

test("AC10 matrix: explicit both-off (two-human online) wins over every switch; explicit both-on (fast sim) needs no switch", () => {
  const online = mk(Object.fromEntries(FLAGS.map((f) => [f, { home: false, away: false }])));
  online.autoOffense = online.autoDefense = online.autoRotation = true;
  assert.deepEqual(channels(online, "home"), ALL_OFF);
  assert.deepEqual(channels(online, "away"), ALL_OFF);

  const fast = mk(Object.fromEntries(FLAGS.map((f) => [f, { home: true, away: true }])));
  assert.deepEqual(channels(fast, "home"), ALL_ON);
  assert.deepEqual(channels(fast, "away"), ALL_ON);
});

test("AC10 matrix: hosted/tournament/Reborn-league inherit both-on through autoCoach", () => {
  const sim = autoCoach(mk());
  assert.deepEqual(channels(sim, "home"), ALL_ON, "designated side adapts through the three auto switches");
  assert.deepEqual(channels(sim, "away"), ALL_ON, "CPU side adapts by derivation");
  for (const file of ["../js/data/hostedPlay.js", "../js/modes/tournamentSim.js", "../js/reborn/league.js"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(src, /autoCoach\(new GameSim\(/, `${file} wraps its sim in autoCoach`);
  }
});

test("AC10 matrix: mode wiring source pins — fast sims both-true, online both-false, duel untouched", () => {
  for (const file of ["../js/engine/season.js", "../js/modes/halfCourt3v3.js", "../js/modes/hometownChallengeGame.js"]) {
    const src = readFileSync(new URL(file, import.meta.url), "utf8");
    for (const f of FLAGS) assert.match(src, new RegExp(`${f}: \\{ home: true, away: true \\}`), `${file} ${f} both true`);
  }
  const online = readFileSync(new URL("../server/online-server.mjs", import.meta.url), "utf8");
  for (const f of FLAGS) assert.match(online, new RegExp(`${f}: \\{ home: false, away: false \\}`), `online ${f} both false`);
  const duel = readFileSync(new URL("../js/duel/duelSim.js", import.meta.url), "utf8");
  assert.ok(!/adaptive|from ".*engine\/sim\.js"/.test(duel), "Legend Duel 1v1 is a separate engine, not covered");
});

test("AC10 matrix: old saves re-derive, explicit configs survive a save round-trip", () => {
  const sim = mk();
  const data = sim.exportState();
  for (const f of FLAGS) delete data[f]; // a save from before AC2-AC8
  const restored = GameSim.fromSave(structuredClone(data), {});
  assert.deepEqual(channels(restored, "home"), { ...ALL_OFF, discipline: true, personality: true },
    "manual side stays manual after re-derivation");
  assert.deepEqual(channels(restored, "away"), ALL_ON);

  const explicit = mk(Object.fromEntries(FLAGS.map((f) => [f, { home: false, away: false }])));
  const back = GameSim.fromSave(structuredClone(explicit.exportState()), {});
  assert.deepEqual(channels(back, "home"), ALL_OFF);
  assert.deepEqual(channels(back, "away"), ALL_OFF);
});

test("AC10: season fast-sim snapshot carries AC9 review facts for the user's game only, facts-only in both languages", () => {
  const st = historicalSeasonState(1996, 1);
  const all = st.schedule.flat();
  const mine = all.find((g) => g.homeId === st.userTeamId || g.awayId === st.userTeamId);
  const cpu = all.find((g) => g.homeId !== st.userTeamId && g.awayId !== st.userTeamId);
  const snap = simScheduledGame(st, mine);
  assert.ok(snap.adaptiveReview, "user fast-sim game carries the review facts beside snap.style");
  assert.ok(snap.style, "coach report still attached");
  const side = mine.homeId === st.userTeamId ? "home" : "away";
  assert.equal(snap.adaptiveReview.side, side);
  assert.deepEqual(snap.adaptiveReview.control, { usage: true, defense: true, tactics: true, coverage: true, rotation: true },
    "fast sim: his coach adapted, and the facts say so");
  assert.deepEqual(snap.adaptiveReview.oppControl, { usage: true, defense: true, tactics: true, coverage: true, rotation: true });
  assert.ok(snap.adaptiveReview.mine.poss > 60);
  for (const lang of ["zh", "en"]) {
    const review = buildAdaptiveReview(snap.adaptiveReview, lang);
    assert.ok(review?.lines.length > 0, `${lang} review speaks`);
    const text = [...review.lines, ...review.suggestions].map((l) => l.text).join("\n");
    assert.ok(!/because|led to|thanks to|won the game|lost the game|decided the game|赢下|输掉|导致|因为|多亏|决定了胜负/.test(text), text);
    if (lang === "en") assert.ok(!/[㐀-鿿]/.test(text), text);
  }
  const cpuSnap = simScheduledGame(st, cpu);
  assert.equal(cpuSnap.adaptiveReview, undefined, "two CPU teams have nobody reading it");
  assert.equal(cpuSnap.style, undefined);
});
