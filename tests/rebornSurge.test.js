/**
 * Star Surge (experimental): the meter fills from his real line, a full meter lets him take the game over for a few possessions, GameSim still decides
 * everything, nothing happens with the experiment off, and asking is free (it consumes no dice).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GameSim } from "../js/engine/sim.js";
import { fastForward } from "../js/reborn/fastForward.js";
import { surgeDialogHtml, takeoverDialogHtml } from "../js/ui/reborn/takeover.js";
import { rebornIdentityHtml } from "../js/ui/reborn/rebornView.js";
import { createRebornState } from "../js/reborn/identity.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { CHARGE, SURGE_FATIGUE, SURGE_FULL, SURGE_POSSESSIONS, chargeOf, createSurgeMeter, describeSurge, wantsSurge } from "../js/reborn/surge.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002]/;
const ZERO = { pts: 0, fgm: 0, fga: 0, ast: 0, stl: 0, blk: 0, tov: 0 };

// A fake sim: just what the meter reads.
function fakeSim() {
  const hero = { id: "h", stats: { ...ZERO }, fatigue: 0 };
  const sim = { youSide: "home", quarter: 2, clock: 300, score: { home: 50, away: 48 }, surge: null, home: { roster: [hero], onCourt: [hero] }, away: { roster: [], onCourt: [] }, garbageTimeQuiet: false };
  return {
    sim,
    hero,
    play: (meter, stats) => { meter.before(); Object.assign(hero.stats, stats); meter.after(); },
    // The engine drops a surge DURING a step (a sub at the start of it), so the meter saw it at before() and not at after().
    playDropped: (meter, stats) => { meter.before(); Object.assign(hero.stats, stats); sim.surge = null; meter.after(); },
  };
}

test("1. what his line is worth: scoring and creating fill it, a miss drains a little, a turnover a lot", () => {
  assert.equal(chargeOf({ ...ZERO, pts: 2, fgm: 1, fga: 1 }), 2 * CHARGE.pts);
  assert.equal(chargeOf({ ...ZERO, ast: 1 }), CHARGE.ast);
  assert.equal(chargeOf({ ...ZERO, stl: 1, blk: 1 }), CHARGE.stl + CHARGE.blk);
  assert.equal(chargeOf({ ...ZERO, fga: 1 }), CHARGE.miss, "a miss costs");
  assert.equal(chargeOf({ ...ZERO, tov: 1 }), CHARGE.tov, "a turnover costs");
  assert.ok(CHARGE.miss < 0 && CHARGE.tov < CHARGE.miss, "chucking cannot fill it");
  assert.ok(chargeOf({ ...ZERO, pts: 3, fgm: 1, fga: 4 }) < chargeOf({ ...ZERO, pts: 3, fgm: 1, fga: 1 }), "four shots for three points charge less than one");
});

test("2. the meter follows the game: it fills, never passes full or goes below empty, and starts empty", () => {
  const { sim, play } = fakeSim();
  const m = createSurgeMeter(sim, "h");
  assert.equal(m.level(), 0);
  play(m, { pts: 2, fgm: 1, fga: 1 });
  assert.equal(m.level(), chargeOf({ ...ZERO, pts: 2, fgm: 1, fga: 1 }));
  play(m, { pts: 2, fgm: 1, fga: 1, tov: 5 });
  assert.equal(m.level(), 0, "turnovers cannot take it below empty");
  play(m, { pts: 2000, fgm: 1, fga: 1, tov: 5 });
  assert.equal(m.level(), SURGE_FULL, "and it stops at full");
  assert.ok(m.result().charged > SURGE_FULL, "what the game paid in is still counted, for the pace");
  assert.equal(createSurgeMeter(sim, "h", { startLevel: 500 }).level(), SURGE_FULL, "a start level is clamped too");
});

test("3. ready needs: full, not already running, on the floor, the game not decided, and not just refused", () => {
  const { sim, hero, play } = fakeSim();
  const m = createSurgeMeter(sim, "h", { startLevel: SURGE_FULL });
  assert.equal(m.ready(), true);
  hero.stats.pts = 0;
  sim.home.onCourt = [];
  assert.equal(m.ready(), false, "on the bench: no");
  sim.home.onCourt = [hero];
  sim.quarter = 4;
  sim.score = { home: 90, away: 60 };
  sim.garbageTimeQuiet = false;
  assert.equal(m.ready(), false, "a decided game: no");
  sim.score = { home: 60, away: 58 };
  assert.equal(m.ready(), true);
  m.declined();
  assert.equal(m.ready(), false, "just said 'not yet'");
  for (let i = 0; i < 12; i++) play(m, {});
  assert.equal(m.ready(), true, "asked again a few possessions later, the meter still full");
});

test("4. taking it over: the sim gets the surge, the meter empties, nothing charges it while it runs, and the stretch is recorded when it ends", () => {
  const { sim, hero, play, playDropped } = fakeSim();
  const m = createSurgeMeter(sim, "h", { startLevel: SURGE_FULL });
  m.activate();
  assert.deepEqual(sim.surge, { playerId: "h", left: SURGE_POSSESSIONS, makeBoost: 0.06, fatigue: SURGE_FATIGUE });
  assert.equal(m.level(), 0);
  assert.equal(m.ready(), false, "already running");
  play(m, { pts: 12, fgm: 6, fga: 6 });
  assert.equal(m.level(), 0, "the points scored in a surge do not refill it");
  sim.surge.left = 0; // the engine has used the last possession
  play(m, { pts: 15, fgm: 7, fga: 8, tov: 1 });
  assert.equal(m.surging(), false);
  assert.deepEqual(m.result().uses, [{ quarter: 2, clock: 300, possessions: SURGE_POSSESSIONS, pts: 15, fgm: 7, fga: 8, tov: 1 }]);
  assert.ok(hero.stats.pts === 15);
  m.activate();
  sim.surge.left = 2; // three of the five were his, then he went to the bench and the engine dropped it
  play(m, { pts: 17, fgm: 8, fga: 9 });
  playDropped(m, { pts: 19, fgm: 9, fga: 10 });
  assert.equal(m.result().uses.length, 2);
  assert.equal(m.result().uses[1].possessions, 3, "an ended surge is recorded for the possessions he really had");
  assert.equal(m.level(), 0);
  m.activate();
  playDropped(m, {}); // taken off before a single possession of it was his: nothing was spent
  assert.equal(m.result().uses.length, 2, "no use is recorded");
  assert.equal(m.level(), SURGE_FULL, "and the meter is given back");
});

test("5. automatic mode uses it when the game still matters, never in a lost cause, and not in a blowout of the first half", () => {
  const sim = { quarter: 3, score: { home: 70, away: 40 }, garbageTimeQuiet: false };
  assert.equal(wantsSurge({ ...sim, quarter: 4 }), false, "decided");
  assert.equal(wantsSurge({ quarter: 3, score: { home: 60, away: 58 } }), true);
  assert.equal(wantsSurge({ quarter: 1, score: { home: 20, away: 18 } }), true, "close early: fine");
  assert.equal(wantsSurge({ quarter: 1, score: { home: 30, away: 10 } }), false, "a 20 point lead in the 1st: not yet");
});

test("6. the post-game lines: what he did with it, or that it was full and unused; both languages, no Chinese in English", () => {
  const used = { uses: [{ quarter: 3, clock: 400, possessions: 5, pts: 9, fgm: 4, fga: 7, tov: 1 }], level: 5, charged: 30 };
  const en = describeSurge(used, "en");
  assert.equal(en.length, 1);
  assert.match(en[0], /took the game over in Q3 — 5 possessions, 9 points on 4\/7 shooting, 1 turnover/);
  assert.doesNotMatch(en[0], CJK);
  assert.match(describeSurge(used, "zh")[0], /Q3你接管了比赛——5 个回合，4\/7 命中拿下 9 分，1 次失误/);
  assert.match(describeSurge({ uses: [], level: SURGE_FULL, charged: 140 }, "en")[0], /full at the final buzzer: you never used it/);
  assert.deepEqual(describeSurge({ uses: [], level: SURGE_FULL - 1, charged: 40 }, "en"), []);
  assert.deepEqual(describeSurge(null, "en"), []);
});

// ---- the real engine ----
const heroGame = (seed, opts) => {
  const reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = 85;
  const season = buildSeason(reborn, ROWS, { league: false });
  return playGame(reborn, season, ROWS, opts);
};

test("7. with the experiment off there is no surge in the report, and asking him is free: a game where he says 'not yet' every time is the same game", async () => {
  const off = await heroGame("surge-t1", {});
  const asked = await heroGame("surge-t1", { surge: { onSurge: async () => "hold", startLevel: SURGE_FULL, kind: "scoring" } });
  assert.equal(off.report.surge, undefined);
  assert.ok(asked.report.surge, "a game played with it on carries the meter's result");
  const { surge: _drop, ...rest } = asked.report;
  assert.deepEqual(rest, off.report, "no dice are spent on asking");
});

test("8. a surge gives him the ball on his team's possessions for exactly its length, tires him, and ends", async () => {
  const taps = [];
  const orig = GameSim.prototype.step;
  GameSim.prototype.step = function tapped(...a) {
    const before = this.surge?.left;
    const r = orig.apply(this, a);
    if (this._surgeLive) taps.push({ id: this._surgeLive, fatigue: (this.home.roster.concat(this.away.roster).find((p) => p.id === this._surgeLive) || {}).fatigue, before });
    return r;
  };
  let sim = null;
  try {
    const hook = async ({ sim: s, playerId }) => { sim = s; return s.quarter >= 3 ? "surge" : "hold"; };
    const base = await heroGame("surge-t2", { surge: { onSurge: async () => "hold", startLevel: SURGE_FULL, kind: "scoring" } });
    taps.length = 0;
    const hot = await heroGame("surge-t2", { surge: { onSurge: hook, startLevel: SURGE_FULL, kind: "scoring" } });
    assert.equal(hot.report.surge.uses.length >= 1, true, "he took it over");
    assert.ok(taps.length >= 1 && taps.length <= SURGE_POSSESSIONS * hot.report.surge.uses.length, `the ball was his on ${taps.length} possessions of at most ${SURGE_POSSESSIONS * hot.report.surge.uses.length}`);
    assert.ok(taps.every((t) => t.id === taps[0].id), "always the same man");
    assert.equal(sim.surge === null || sim.surge.left === 0, true, "and it ended");
    assert.notEqual(JSON.stringify(hot.report.line), JSON.stringify(base.report.line), "it really changed his night");
  } finally {
    GameSim.prototype.step = orig;
  }
});

test("9. the surge is part of the saved game: it survives exportState / fromSave, and an older save without it has none", async () => {
  let saved = null;
  const hook = async ({ sim: s }) => { if (!saved && s.quarter >= 2) { s.surge = { playerId: "x", left: 3, makeBoost: 0.06, fatigue: 4 }; saved = s.exportState(); } return "hold"; };
  await heroGame("surge-t4", { surge: { onSurge: hook, startLevel: SURGE_FULL, kind: "scoring" } });
  assert.deepEqual(saved?.surge, { playerId: "x", left: 3, makeBoost: 0.06, fatigue: 4 });
  const restored = GameSim.fromSave(saved);
  assert.deepEqual(restored.surge, { playerId: "x", left: 3, makeBoost: 0.06, fatigue: 4 });
  const { surge: _old, ...older } = saved;
  assert.equal(GameSim.fromSave(older).surge, null, "an older save has no surge");
});

test("10. the question: two choices with the price said plainly, in both languages; the dialog routes it; Esc is 'not yet'", () => {
  const context = { kind: "surge", options: ["surge", "hold"], tier: "L2", level: 12, possessions: 5, fatigueCost: 4, quarter: 3, clock: 542, fatigue: 31, margin: -2 };
  const en = surgeDialogHtml({ context, lang: "en" });
  assert.match(en, /Star Surge is ready/);
  assert.match(en, /Q3 9:02 · -2 · fatigue 31/);
  assert.match(en, /data-option="surge" data-key="1"/);
  assert.match(en, /data-option="hold" data-key="2"/);
  assert.match(en, /For the next 5 possessions the ball is yours.*\+4 fatigue each, and your teammates touch it less/);
  assert.match(en, /Press 1 \/ 2 to choose/);
  assert.doesNotMatch(en, CJK);
  assert.match(surgeDialogHtml({ context, lang: "zh" }), /球星爆发已就绪[\s\S]*接管比赛[\s\S]*再等等/);
  assert.equal(takeoverDialogHtml({ context, lang: "en" }), en, "the takeover dialog hands a surge question to this panel");
  assert.match(surgeDialogHtml({ context: { ...context, margin: 0 }, lang: "en" }), /tied/);
});

test("11. the home says the experiment is on, only when it is, in both languages", () => {
  const reborn = createRebornState("surge-t3", ROWS);
  const off = rebornIdentityHtml({ reborn, card: null, lang: "en" });
  const on = rebornIdentityHtml({ reborn, card: null, lang: "en", experiments: { surge: true } });
  assert.doesNotMatch(off, /exp-surge/);
  assert.match(on, /data-testid="exp-surge"/);
  assert.match(on, /Experiment on: Star Surge/);
  assert.match(on, /\?exp=off/);
  assert.match(rebornIdentityHtml({ reborn, card: null, lang: "zh", experiments: { surge: true } }), /实验玩法已开启：球星爆发/);
});

test("12. fast play asks nothing: the surge option reaches every game with no question attached, and off stays off", async () => {
  const seen = [];
  const playOne = async (_r, _s, _p, opts) => { seen.push(opts.surge); return null; };
  const reborn = createRebornState("surge-t5", ROWS);
  const season = buildSeason(reborn, ROWS, { league: false });
  await fastForward(reborn, season, ROWS, { playOne, surge: { onSurge: async () => "surge", startLevel: 3 } });
  await fastForward(reborn, season, ROWS, { playOne });
  assert.deepEqual(seen[0], { onSurge: null, startLevel: 3 }, "the dialog is dropped, the rule decides");
  assert.equal(seen[1], null, "with the experiment off, no surge at all");
});

// Two kinds of claim, kept apart (B214). "Every surge possession costs him the fatigue it says" is exact, so it is asserted on EVERY game. "The ball ends with him" is a rate: a
// foul or a rebound can take the odd possession, so a single game proves nothing either way. B240 AC4 moved the trajectories and surge-t5 read 2 of 5 while the rate over
// 24 games was unchanged (18 surges, 85.6% ended with him; 85.3% with the CPU coach's tactic choice patched out — no interference, the old 95% comment was a stale
// small sample). B240 AC5 moved them again and the same 24 games read 84% (18 surges, inside one
// standard error of the old rate), so the sample doubles to 48 games; the 0.85 bar is unchanged.
test("13. the ball is really his on every surge possession, and every one of them costs him the fatigue it says", async () => {
  const orig = GameSim.prototype.step;
  let taps = [];
  let lastPoss = -1;
  let firstSurge = null;
  let putbackSpent = 0;
  GameSim.prototype.step = function tapped(...a) {
    const surgeBefore = this.surge;
    const leftBefore = surgeBefore?.left;
    const r = orig.apply(this, a);
    // A crash put-back stays a put-back (sim.js): the surge possession is spent (left drops) but
    // the ball never goes to the star, so no tap fires for it. Count those spends explicitly so
    // taps + putbackSpent still accounts for every surge possession exactly.
    if (surgeBefore && this.surge === surgeBefore && this.surge.left < leftBefore && !this._surgeLive
      && (!firstSurge || surgeBefore === firstSurge)) putbackSpent += 1;
    const poss = this.tally.home.poss + this.tally.away.poss;
    // only a step that played a possession counts: the one at a quarter break plays none, and the break gives him his rest back.
    // Only the FIRST surge's taps: uses[0] is what is asserted below, and a game can surge twice
    // (surge-t23 after B240 AC5 moved its trajectory: two whole surges, 10 taps — a counting
    // premise, not a lost or doubled surge possession).
    if (this._surgeLive && poss !== lastPoss) {
      if (!firstSurge) firstSurge = this.surge;
      if (this.surge === firstSurge) taps.push({ q: this.quarter, to: this.timeouts.home + this.timeouts.away, fatigue: (this.home.roster.concat(this.away.roster).find((p) => p.id === this._surgeLive) || {}).fatigue });
    }
    lastPoss = poss;
    return r;
  };
  const surges = [];
  try {
    for (let i = 1; i <= 48; i++) { const seed = `surge-t${i}`;
      taps = [];
      lastPoss = -1;
      firstSurge = null;
      putbackSpent = 0;
      const out = await heroGame(seed, { surge: { onSurge: async ({ sim }) => (sim.quarter >= 3 ? "surge" : "hold"), startLevel: SURGE_FULL, kind: "scoring" } });
      const use = out.report.surge.uses[0];
      if (!use) continue; // no chance to surge came up in this game: nothing to check in it
      surges.push(use);
      assert.equal(use.possessions, SURGE_POSSESSIONS, `${seed}: a whole surge was played`);
      // One tap per surge possession, except a surge that crosses a quarter break: the break step can
      // play the last possession of one quarter and the first of the next inside a single step, so two
      // surge possessions share one tap (surge-t1 after B240 AC3 moved its trajectory: Q3 2:09 -> Q4,
      // 4 taps for 5 possessions; 11 of 12 seeds scanned tap exactly 5, and with adaptiveDefense off
      // surge-t1 taps 5 inside Q3 — a counting edge at the break, not a lost surge possession, since
      // use.possessions above still reads the whole surge). A crash put-back likewise spends a
      // surge possession without a tap (surge-t1 after B240 AC8 moved its trajectory: Divac's
      // put-back spends the third possession, 4 taps all in Q3, left 3 -> 2 with no _surgeLive —
      // verified in the step trace, not a lost or doubled possession), so putbackSpent is added
      // back into the same exact accounting.
      const crossesBreak = taps.some((t, k) => k > 0 && t.q !== taps[k - 1].q);
      assert.ok(taps.length + putbackSpent === SURGE_POSSESSIONS || (crossesBreak && taps.length + putbackSpent === SURGE_POSSESSIONS - 1),
        `${seed}: one tap per surge possession (${taps.length} taps + ${putbackSpent} putback-spent, quarters ${taps.map((t) => t.q).join("/")})`);
      for (let k = 1; k < taps.length; k++) {
        if (taps[k].q !== taps[k - 1].q) continue; // across a quarter break he rests: the cost is per possession within a quarter
        if (taps[k].to !== taps[k - 1].to) continue; // a timeout between possessions gives fatigue back (surge-t20 netted +3): the exact charge is 13b's paired proof
        assert.ok(taps[k].fatigue - taps[k - 1].fatigue >= SURGE_FATIGUE - 1e-9, `${seed}: each possession costs at least ${SURGE_FATIGUE}: ${taps.map((t) => `q${t.q}:${Math.round(t.fatigue)}`).join(",")}`);
      }
    }
  } finally {
    GameSim.prototype.step = orig;
  }
  assert.ok(surges.length >= 24, `the premise: at least 24 of 48 games had a surge to read (${surges.length})`);
  const ended = surges.reduce((n, u) => n + u.fga + u.tov, 0);
  const share = ended / (surges.length * SURGE_POSSESSIONS);
  assert.ok(share >= 0.85, `the ball ended with him on ${Math.round(share * 100)}% of the surge possessions over ${surges.length} games (a shot or a turnover; a foul or a rebound can take the odd one; measured 85.6% over 18 surges pre-AC5)`);
});

// The loose "at least SURGE_FATIGUE per possession" above cannot tell a surge that charges the full cost from one that charges half: normal wear adds 2-8 a possession on its own.
// So the cost is measured the exact way, as a pair: the same game and the same first surge possession with the surge charging 0, then 20, then what it really charges.
async function firstSurgeFatigue(seed, cost) {
  const orig = GameSim.prototype.step;
  let first = null;
  let charged = null;
  GameSim.prototype.step = function tapped(...a) {
    if (this.surge && cost !== null && first === null) { charged = this.surge.fatigue; this.surge.fatigue = cost; }
    const r = orig.apply(this, a);
    if (this._surgeLive && first === null) first = (this.home.roster.concat(this.away.roster).find((p) => p.id === this._surgeLive) || {}).fatigue;
    return r;
  };
  try { await heroGame(seed, { surge: { onSurge: async ({ sim }) => (sim.quarter >= 3 ? "surge" : "hold"), startLevel: SURGE_FULL, kind: "scoring" } }); } finally { GameSim.prototype.step = orig; }
  return { first, charged };
}

test("13b. a surge possession costs him exactly what the surge says, on top of ordinary wear: 0 vs 20 differ by 20, and the real surge charges SURGE_FATIGUE", async () => {
  let paired = 0;
  for (const seed of ["surge-t2", "surge-t4", "surge-t5"]) {
    const free = await firstSurgeFatigue(seed, 0);
    if (free.first === null) continue; // no surge in this game
    const dear = await firstSurgeFatigue(seed, 20);
    const real = await firstSurgeFatigue(seed, null);
    assert.ok(Math.abs(dear.first - free.first - 20) < 1e-6, `${seed}: a surge charging 20 leaves him ${dear.first - free.first} above one charging 0`);
    assert.ok(Math.abs(real.first - free.first - SURGE_FATIGUE) < 1e-6, `${seed}: the real surge charges ${real.first - free.first}, not ${SURGE_FATIGUE}`);
    assert.ok(free.first > 0, `${seed}: ordinary wear is still there with a free surge (${free.first})`);
    paired += 1;
  }
  assert.ok(paired >= 2, `the premise: at least 2 of 3 games had a surge to pair (${paired})`);
});

test("14. a surge for a man who is not on the floor ends at once, and never gives anyone the ball", async () => {
  let sim = null;
  let ever = false;
  const orig = GameSim.prototype.step;
  GameSim.prototype.step = function tapped(...a) {
    const r = orig.apply(this, a);
    if (this._surgeLive) ever = true;
    return r;
  };
  try {
    const hook = async ({ sim: s }) => { sim = s; return "hold"; };
    const reborn = createRebornState("surge-t3", ROWS);
    reborn.player.coachTrust = 85;
    const season = buildSeason(reborn, ROWS, { league: false });
    ever = false;
    await playGame(reborn, season, ROWS, { surge: { onSurge: async (a) => { if (!a.sim.surge) a.sim.surge = { playerId: "nobody-on-the-floor", left: 5, makeBoost: 0.5, fatigue: 50 }; return hook(a); }, startLevel: SURGE_FULL } });
    assert.equal(sim.surge, null, "it was dropped at his team's next possession");
    assert.equal(ever, false, "and nobody was handed the ball because of it");
  } finally {
    GameSim.prototype.step = orig;
  }
});

test("15. while a surge runs the star cannot be subbed off; an injury or a sixth foul still takes him off; and when it is over he can sit", async () => {
  let checked = false;
  const hook = async ({ sim, playerId }) => {
    if (!checked && sim.quarter >= 2) {
      checked = true;
      const star = sim.you().onCourt.find((p) => p.id === playerId);
      const bench = sim.you().bench.find((p) => !(p.injuredGames > 0));
      sim.surge = { playerId, left: 3, makeBoost: 0.06, fatigue: 4 };
      assert.equal(sim.substitute(playerId, bench.id, sim.youSide), false, "refused while it runs");
      assert.ok(sim.you().onCourt.some((p) => p.id === playerId), "he is still on the floor");
      assert.equal(sim.substitute(sim.you().onCourt.find((p) => p.id !== playerId).id, bench.id, sim.youSide), true, "anyone else can still be subbed");
      star.injuredGames = 2;
      assert.equal(sim.substitute(playerId, sim.you().bench.find((p) => !(p.injuredGames > 0)).id, sim.youSide), true, "an injury still takes him off");
      sim.surge = null;
    }
    return "hold";
  };
  await heroGame("surge-t1", { surge: { onSurge: hook, startLevel: SURGE_FULL, kind: "scoring" } });
  assert.equal(checked, true);
});
