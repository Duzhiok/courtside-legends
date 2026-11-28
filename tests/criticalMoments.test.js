import test from "node:test";
import assert from "node:assert/strict";
import { GameSim } from "../js/engine/sim.js";
import { hashSeed, seededStream } from "../js/core/seededRandom.js";
import { realTeam } from "./helpers/realGame.js";
import { createMatchEventsSession } from "../js/ui/matchEventsController.js";
import { MATCH_EVENT_TUNING } from "../js/engine/matchEvents.js";
import { CRITICAL_TUNING, composeChoiceId, criticalCandidates, inCrunchWindow } from "../js/engine/criticalMoments.js";

/** A real 1996 CHI (you, home) vs SEA game placed at the given late-game situation. */
function crunch(seed, { quarter = 4, clock = 12, home = 98, away = 100, possession = "home", speed = 1 } = {}) {
  const sim = new GameSim({
    home: realTeam("CHI", 1996), away: realTeam("SEA", 1996), youSide: "home", injuries: false, speed: 3,
    rng: seededStream(hashSeed(seed)), // a string seed must be hashed: "abc" >>> 0 is 0 for every string onEvent() {}, onTick() {}, onEnd() {},
  });
  Object.assign(sim, { running: true, paused: false, quarter, clock, possession, speed });
  sim.score = { home, away };
  return sim;
}
const silentUi = () => ({ shown: [], show(e) { this.shown.push(e); }, clear() {} });
function session(sim, extra = {}) {
  const ui = silentUi();
  const s = createMatchEventsSession({ sim, ui, seed: "cm", defer: (fn) => fn(), ...extra });
  return { s, ui };
}
/** The `plan@player` id for the n-th core the card lists (0 = the situation's best). */
const pickOf = (ui, plan, n = 0) => composeChoiceId(plan, ui.shown[0].composer.cores[n].id);
/** The coach's live setup at the instant the override is taken back, i.e. what the armed possession actually ran with. */
function spyRestore(sim, read) {
  const seen = { during: null, calls: 0 };
  const orig = sim.restoreCoachState.bind(sim);
  sim.restoreCoachState = (...a) => { seen.during = read(); seen.calls += 1; return orig(...a); };
  return seen;
}
const boundary = (s, sim) => s.onDomainEvent({ type: "POSSESSION_START", snapshot: sim.snapshot() });
/** Pick, let the resumed game play the armed possession, then stop the loop (no stray timers between tests). */
function call(s, sim, choiceId) {
  const entry = s.decide(choiceId);
  sim.setPaused(true);
  return entry;
}

test("window: Q4/OT, <= 24 s, within 3 -- and nothing outside it", () => {
  const snap = (o) => crunch("w", o).snapshot();
  assert.equal(inCrunchWindow(snap({ clock: 24 })), true);
  assert.equal(inCrunchWindow(snap({ quarter: 5, clock: 10, home: 110, away: 110 })), true, "overtime counts");
  assert.equal(inCrunchWindow(snap({ clock: 25 })), false, "more than one shot clock left");
  assert.equal(inCrunchWindow(snap({ quarter: 3, clock: 10 })), false);
  assert.equal(inCrunchWindow(snap({ home: 96, away: 100 })), false, "down 4: no last-shot moment");
  assert.equal(inCrunchWindow(snap({ clock: 0 })), false);
  assert.equal(criticalCandidates(snap({}))[0].family, "clutchOffense");
  assert.equal(criticalCandidates(snap({ possession: "away" }))[0].family, "clutchDefense");
  const managed = crunch("w");
  managed.autoOffense = true;
  assert.deepEqual(criticalCandidates(managed.snapshot()), [], "managed offense: the AI handles the last shot");
});

test("offense: name ANY healthy player on the floor as the core + one of the plays the engine can run", () => {
  const sim = crunch("o", { home: 97, away: 100 });
  sim.home.onCourt[3].injuredGames = 2; // a hurt player is not a legal core
  const { s, ui } = session(sim);
  boundary(s, sim);
  const ev = ui.shown[0];
  assert.equal(ev.family, "clutchOffense");
  const floor = sim.home.onCourt.filter((p) => !(p.injuredGames > 0)).map((p) => p.id).sort();
  assert.deepEqual(ev.composer.cores.map((c) => c.id).sort(), floor, "every healthy on-court player, nobody else");
  assert.ok(ev.composer.cores.every((c) => c.name && c.pos && c.tag.zh), "name, position and his strongest scoring skill");
  assert.deepEqual(ev.composer.plans.map((p) => p.id), ["iso", "three", "pnr", "attack", "read"], "down 3: five plays, no run-the-clock");
  assert.match(ev.composer.plans[1].hint.zh, /唯一能直接追平/, "down 3: the analysis says why the three");
  assert.match(ev.composer.plans[3].hint.zh, /两分追不平/);
  assert.deepEqual(ev.choices.map((c) => c.id), ["ignore"], "the only plain choice is the default: let them play");
  assert.equal(ev.defaultChoiceId, "ignore");
  assert.equal(ev.composer.defaultPlan, "read", "the pre-selected play is the one that guarantees nothing");
  assert.equal(sim.paused, true, "a live 1x game waits for the call");
  assert.equal(Object.keys(ev.effects).length, ev.composer.cores.length * ev.composer.plans.length + 1, "every core x play, plus ignore");
  const kinds = new Set(Object.values(ev.effects).flat().map((e) => e.kind));
  assert.deepEqual([...kinds].sort(), ["setOffenseFocus", "submitDecision"], "only calls GameSim already has");
  const lead = crunch("o2", { home: 101, away: 100 });
  const l = session(lead);
  boundary(l.s, lead);
  assert.ok(l.ui.shown[0].composer.plans.some((p) => p.id === "slow"), "leading: run the clock is offered");
});

test("the core you name is the core the sim runs: a non-default player, each play", () => {
  const sim = crunch("core", { home: 99, away: 100 });
  const { s, ui } = session(sim);
  boundary(s, sim);
  const core = ui.shown[0].composer.cores[3]; // deliberately not the best shooter
  call(s, sim, composeChoiceId("three", core.id));
  assert.equal(sim.clutchLog[0].shooterId, core.id, "submitDecision plays: the possession is run for the one you named");
  for (const [plan, action] of [["iso", "iso"], ["pnr", "pnr"], ["read", undefined]]) {
    const g = crunch(`core-${plan}`, { home: 99, away: 100 });
    const gs = session(g);
    boundary(gs.s, g);
    const c = gs.ui.shown[0].composer.cores[2];
    const player = g.home.onCourt.find((p) => p.id === c.id);
    const before = player.orders?.action;
    const run = spyRestore(g, () => ({ focus: g.offenseFocusId, action: player.orders?.action, forced: g.clutchDecision }));
    call(gs.s, g, composeChoiceId(plan, c.id));
    boundary(gs.s, g); // the possession is over: the call is taken back
    assert.equal(run.calls, 1, `${plan}: taken back once, when the possession is over`);
    assert.equal(run.during.focus, c.id, `${plan}: during the possession he starts the offense`);
    assert.equal(run.during.action, action ?? before, `${plan}: his order is the engine's own '${action ?? "unchanged"}'`);
    assert.equal(run.during.forced, null, `${plan}: nothing forces the shot — naming a core is not a guaranteed shot`);
    assert.equal(player.orders?.action, before, `${plan}: afterwards his own order is back`);
  }
});

test("a forged or stale composed id never runs: it falls back to the default, and the system pause costs no timeout", () => {
  const sim = crunch("forge", { home: 99, away: 100 });
  const { s, ui } = session(sim);
  boundary(s, sim);
  const left = { ...sim.timeouts };
  const entry = call(s, sim, "three@not-a-player");
  assert.equal(entry.choiceId, "ignore", "an id the engine never generated is the default");
  assert.equal(sim.clutchDecision, null);
  assert.deepEqual(sim.timeouts, left, "the question paused the game; it did not spend a timeout");
  const again = crunch("forge2", { home: 99, away: 100 });
  const a = session(again);
  boundary(a.s, again);
  const hurt = a.ui.shown[0].composer.cores[0].id;
  assert.equal(a.s.decide(composeChoiceId("iso", hurt)).choiceId, composeChoiceId("iso", hurt), "a real combination is recorded as such");
  assert.match(a.s.state.history[0].choiceText.zh, / · 拉开单打$/);
  assert.ok(ui.shown.length >= 1);
});

test("live ball: the question is not a free substitution window; a dead ball (just scored) keeps the normal rule", () => {
  const sim = crunch("live", { home: 98, away: 100 });
  const { s } = session(sim);
  boundary(s, sim);
  assert.equal(s.state.pending.deadBall, false, "first look at the game: treated as a live ball");
  assert.equal(s.subsLocked(), true, "a steal / rebound leaves the ball live: no subs through the open pause");
  call(s, sim, "ignore");
  assert.equal(s.subsLocked(), false, "answered: lock released");
  Object.assign(sim, { quarter: 4, clock: 12, possession: "home", paused: false, running: true });
  sim.score = { home: 100, away: 100 }; // 2 points since the last boundary: they just scored
  boundary(s, sim);
  assert.equal(s.state.pending.deadBall, true, "points since the last boundary: they just scored, the ball is dead");
  assert.equal(s.subsLocked(), false, "dead ball: legal substitutions stay as they were");
});

test("acceptance: a made game-winner and a missed one -- the sim decides, the score tells the truth", () => {
  let made = null;
  let missed = null;
  for (let i = 0; i < 60 && !(made && missed); i += 1) {
    const sim = crunch(`gw-${i}`, { home: 99, away: 100 });
    const { s, ui } = session(sim);
    boundary(s, sim);
    call(s, sim, pickOf(ui, "three")); // the pick resumes the game: the armed possession plays out right away
    const out = sim.clutchLog[0];
    assert.equal(out?.shooterId, ui.shown[0].composer.cores[0].id, "the possession was run for the picked shooter");
    if (!out?.attempted) continue;
    if (out.made && sim.score.home > sim.score.away) made = { out, score: { ...sim.score } };
    if (!out.made) missed = { out, score: { ...sim.score } };
  }
  assert.ok(made, "some seed hits the game-winner");
  assert.equal(made.score.home - 99, made.out.teamPoints, "points on the board = points the possession scored");
  assert.ok(missed, "some seed misses it -- no guaranteed makes");
});

test("acceptance: a game-tying possession (down 2, attack the rim)", () => {
  let tied = null;
  for (let i = 0; i < 60 && !tied; i += 1) {
    const sim = crunch(`tie-${i}`, { home: 98, away: 100 });
    const { s, ui } = session(sim);
    boundary(s, sim);
    call(s, sim, pickOf(ui, "attack"));
    assert.equal(sim.clutchLog[0]?.actionHint, "attack");
    if (sim.score.home === sim.score.away) tied = sim.clutchLog[0];
  }
  assert.ok(tied, "some seed scores the tying two");
});

test("acceptance: a final defensive decision lands on the real defense plan", () => {
  const sim = crunch("d", { possession: "away", home: 100, away: 99 });
  const { s, ui } = session(sim);
  boundary(s, sim);
  const ev = ui.shown[0];
  assert.equal(ev.family, "clutchDefense");
  assert.deepEqual(ev.composer.plans.map((p) => p.id), ["deny", "double", "bump", "keep"], "only schemes setDefenseScheme can run");
  assert.deepEqual(ev.composer.cores.map((c) => c.id).sort(), sim.away.onCourt.map((p) => p.id).sort(), "any of their five is a legal target");
  const target = ev.composer.cores[2];
  const left = { ...sim.timeouts };
  call(s, sim, composeChoiceId("deny", target.id));
  assert.equal(sim.defensePlan.scheme, "focus");
  assert.equal(sim.defensePlan.targetId, target.id, "the one you named, not the top threat");
  assert.deepEqual(sim.timeouts, left, "no timeout spent");
  for (const [plan, scheme] of [["double", "double"], ["bump", "bump"], ["keep", null]]) {
    const g = crunch(`d-${plan}`, { possession: "away", home: 100, away: 99 });
    const gs = session(g);
    boundary(gs.s, g);
    call(gs.s, g, pickOf(gs.ui, plan, 1));
    assert.equal(g.defensePlan?.scheme ?? null, scheme, plan);
  }
  const up3 = crunch("d3", { possession: "away", home: 103, away: 100 });
  const u = session(up3);
  boundary(u.s, up3);
  assert.match(u.ui.shown[0].composer.plans[0].hint.zh, /三分/, "up 3: guard the three");
});

test("acceptance: overtime asks too", () => {
  const sim = crunch("ot", { quarter: 5, clock: 9, home: 110, away: 110 });
  const { s, ui } = session(sim);
  boundary(s, sim);
  assert.equal(ui.shown[0]?.family, "clutchOffense");
  assert.match(ui.shown[0].clock, /^OT1/);
});

test("acceptance: automatic resolution -- top speed, managed career role, never blocks or changes the game", () => {
  const fast = crunch("auto", { speed: 3 });
  const f = session(fast);
  boundary(f.s, fast);
  assert.equal(fast.paused, false, "never pauses at top speed");
  assert.equal(fast.clutchDecision, null, "the default is 'let them play': nothing armed");
  assert.equal(f.s.state.history[0].auto, true);
  const gm = crunch("gm");
  const g = session(gm, { mayDecide: () => false });
  boundary(g.s, gm);
  assert.equal(gm.paused, false, "a GM watches: no coaching prompt");
  assert.equal(g.s.state.history[0].auto, true);
  const quick = crunch("quick");
  const q = session(quick);
  boundary(q.s, quick);
  q.s.autoResolvePending();
  assert.equal(quick.clutchDecision, null, "quick sim settles it with the default");
});

test("acceptance: save/reload -- an open call reshows once and applies once; a settled one never repeats", () => {
  const sim = crunch("save", { home: 99, away: 100 });
  const a = session(sim);
  boundary(a.s, sim);
  const saved = a.s.exportState();
  const b = session(sim, { saved });
  b.s.reshowPending();
  assert.equal(b.ui.shown.length, 1, "the open call comes back after reload");
  const savedCore = b.ui.shown[0].composer.cores[0].id;
  b.s.decide(composeChoiceId("three", savedCore)); // after a reload the game is paused: the call arms the possession, play resumes later
  assert.equal(sim.clutchDecision?.shooterId, savedCore);
  sim.setPaused(false);
  sim.setPaused(true);
  assert.equal(sim.clutchLog.length, 1, "applied once");
  const again = createMatchEventsSession({ sim, ui: silentUi(), saved: b.s.exportState(), seed: "cm", defer: (fn) => fn() });
  assert.equal(again.decide(composeChoiceId("three", savedCore)), null, "nothing pending after reload: no second settlement");
  assert.equal(sim.clutchLog.length, 1);
  assert.equal(again.state.history.length, 1);
});

test("one voice at a time: routine events stay quiet in the crunch window, and the cap holds", () => {
  const sim = crunch("quiet");
  sim.autoOffense = true; // no critical question on this end ...
  const forced = { warmupBoundaries: 0, minGapBoundaries: 0, chance: { takeover: 1, weakness: 1, foulTrouble: 1 } };
  const { s, ui } = session(sim, { tuning: { ...MATCH_EVENT_TUNING, ...forced, chance: { ...MATCH_EVENT_TUNING.chance, ...forced.chance } } });
  for (const p of sim.home.onCourt) p.hot = 3;
  boundary(s, sim);
  assert.equal(ui.shown.length, 0, "... and no takeover nagging during the last shot either");
  const capped = crunch("cap");
  const c = session(capped);
  for (let i = 0; i < CRITICAL_TUNING.maxPerGame + 3; i += 1) {
    Object.assign(capped, { quarter: 4, clock: 12, possession: "home", paused: false, running: true });
    capped.score = { home: 98, away: 100 };
    boundary(c.s, capped);
    call(c.s, capped, "ignore");
  }
  assert.equal(c.s.state.history.length, CRITICAL_TUNING.maxPerGame);
});


test("resolveTuning keeps the critical-window override, and with no override the game is exactly as before", async () => {
  const { resolveTuning } = await import("../js/ui/matchEventsController.js");
  const { MATCH_EVENT_TUNING } = await import("../js/engine/matchEvents.js");
  const withOverride = resolveTuning({ critical: { clockMax: 700, margin: 99 }, chance: { takeover: 0 } });
  assert.deepEqual(withOverride.critical, { clockMax: 700, margin: 99 }, "tuning.critical survives resolveTuning");
  assert.equal(withOverride.chance.takeover, 0, "and the other families' overrides still merge");
  assert.equal(withOverride.chance.weakness, MATCH_EVENT_TUNING.chance.weakness);
  // nothing / junk -> the shipped numbers, with no `critical` key at all (the engine then uses CRITICAL_TUNING)
  for (const none of [undefined, null, "x", 3, []]) {
    const t = resolveTuning(none);
    assert.equal("critical" in t, false, `no override (${JSON.stringify(none)}) adds no critical key`);
    assert.deepEqual({ ...t, chance: { ...t.chance }, foulLimit: { ...t.foulLimit }, defaults: { ...t.defaults } }, { ...MATCH_EVENT_TUNING, chance: { ...MATCH_EVENT_TUNING.chance }, foulLimit: { ...MATCH_EVENT_TUNING.foulLimit }, defaults: { ...MATCH_EVENT_TUNING.defaults } });
  }
  // the engine side: without it the window is the production one (<= 24 s, <= 3 points); with it, wider
  const snap = (over) => ({ quarter: 4, clock: 11 * 60 + 30, score: { home: 40, away: 58 }, possession: "home", ...over });
  assert.equal(inCrunchWindow(snap({})), false, "Q4 11:30 down 18 is not a crunch under the shipped window");
  assert.equal(inCrunchWindow(snap({}), { ...CRITICAL_TUNING, ...withOverride.critical }), true, "the override widens it");
});

test("last 24 s: tied, down 1, 2, 3 (and up 1-3) all ask; down 4 does not; both ends of the floor", () => {
  const ask = (home, away, possession) => criticalCandidates(crunch("deficit", { clock: 20, home, away, possession }).snapshot()).map((c) => c.family);
  for (const [home, away] of [[100, 100], [99, 100], [98, 100], [97, 100], [101, 100], [103, 100]]) {
    assert.deepEqual(ask(home, away, "home"), ["clutchOffense"], `${home}-${away} with the ball`);
    assert.deepEqual(ask(home, away, "away"), ["clutchDefense"], `${home}-${away} defending`);
  }
  assert.deepEqual(ask(96, 100, "home"), [], "down 4: no last-shot moment");
  assert.deepEqual(ask(104, 100, "away"), [], "up 4: no last-stop moment");
});

test("the choice changes what the sim does: tied, 'three' really shoots threes, 'attack' really goes to the rim -- as a tendency, not a guarantee", () => {
  const share = (pick) => {
    let threes = 0;
    let shots = 0;
    for (let i = 0; i < 60; i += 1) {
      const sim = crunch(`z-${i}`, { home: 98, away: 98 });
      const { s, ui } = session(sim);
      boundary(s, sim);
      call(s, sim, pickOf(ui, pick));
      const out = sim.clutchLog[0];
      if (!out?.attempted) continue;
      shots += 1;
      if (out.zone === "three") threes += 1;
      assert.equal(out.honored, true);
    }
    return { share: threes / shots, shots };
  };
  const three = share("three");
  const attack = share("attack");
  assert.ok(three.shots >= 30 && attack.shots >= 30, `enough attempts (${three.shots}/${attack.shots})`);
  assert.ok(three.share - attack.share > 0.3, `three-share ${three.share.toFixed(2)} vs attack ${attack.share.toFixed(2)}`);
  assert.ok(attack.share > 0 && three.share < 1, "not a guarantee: the player's own game still decides");
});

test("the card renders the composer: two radio groups (every core, every play), the defaults pre-selected, one go button", async () => {
  const { matchEventCardHtml, matchEventSheetHtml } = await import("../js/ui/matchEventCards.js");
  const sim = crunch("html", { home: 99, away: 100 });
  const { s, ui } = session(sim);
  boundary(s, sim);
  const ev = ui.shown[0];
  for (const html of [matchEventCardHtml(ev, "zh"), matchEventSheetHtml(ev, "en")]) {
    assert.equal((html.match(/role="radiogroup"/g) || []).length, 2);
    assert.equal((html.match(/data-axis="core"/g) || []).length, ev.composer.cores.length);
    assert.equal((html.match(/data-axis="plan"/g) || []).length, ev.composer.plans.length);
    assert.equal((html.match(/aria-checked="true"/g) || []).length, 2, "one core and one play selected");
    assert.match(html, /data-go/);
    assert.ok(!html.includes("mev-choices"), "no flat list of options next to it");
    for (const c of ev.composer.cores) assert.ok(html.includes(`data-val="${c.id}"`));
  }
  assert.match(matchEventCardHtml(ev, "zh"), /指定进攻核心/);
  assert.match(matchEventSheetHtml(ev, "en"), /Offensive core/);
});

// ------------------------------------------------------------------ a critical call lasts ONE possession

const coachState = (sim, id) => {
  const p = sim.home.onCourt.find((x) => x.id === id);
  return { focus: sim.offenseFocusId, gp: sim.home.gameplan?.offenseFocusId ?? null, action: p.orders?.action, usage: p.orders?.usage, play: sim.focusPlay?.id ?? null };
};

test("override: iso / pnr / read / slow last one possession, then the team's own system comes back", () => {
  for (const plan of ["iso", "pnr", "read", "slow"]) {
    const sim = crunch(`ov-${plan}`, { home: plan === "slow" ? 101 : 99, away: 100 });
    const habit = sim.home.onCourt[4]; // the coach's own ball-handler, with his own order, plus a standing possession focus
    sim.setOffenseFocus(habit.id);
    sim.setPlayerOrders(habit.id, { action: "drive_kick" });
    sim.setFocusPlay("hunt_mismatch");
    const core = sim.home.onCourt[2];
    sim.setPlayerOrders(core.id, { action: "spot" });
    const before = { habit: coachState(sim, habit.id), core: coachState(sim, core.id) };
    const { s, ui } = session(sim);
    boundary(s, sim);
    const run = spyRestore(sim, () => ({ ...coachState(sim, core.id), chaseShooter: sim.home.temp?.lateChase?.shooterId ?? null }));
    call(s, sim, composeChoiceId(plan, core.id)); // the possession plays; the next boundary takes the override back
    boundary(s, sim);
    if (plan !== "read") assert.notDeepEqual(run.during, before.core, `${plan}: the override really changed something while it ran`);
    assert.equal(run.during.focus, core.id, `${plan}: during the possession the named core leads`);
    assert.equal(run.during.chaseShooter, null, `${plan}: the late-game script names nobody over the call (so the pass weights stay neutral too)`);
    if (plan === "slow") assert.equal(run.during.play, "slow_pace");
    if (plan !== "slow") assert.notEqual(run.during.play, "pace_three", `${plan}: the late-game script does not swap in its forced three-hunt over the call`);
    assert.deepEqual({ habit: coachState(sim, habit.id), core: coachState(sim, core.id) }, before, `${plan}: lead, orders and focus are back exactly`);
    assert.equal(s.state.override, null, "nothing left to undo");
    assert.ok(ui.shown.length >= 1);
  }
});

test("override: a defensive call is taken back too", () => {
  const sim = crunch("ov-d", { possession: "away", home: 100, away: 99 });
  const mine = sim.away.onCourt[0];
  sim.setDefenseScheme("double", mine.id);
  const was = { ...sim.defensePlan };
  const { s, ui } = session(sim);
  boundary(s, sim);
  const run = spyRestore(sim, () => ({ ...sim.defensePlan }));
  call(s, sim, pickOf(ui, "deny", 3));
  boundary(s, sim);
  assert.equal(run.during.scheme, "focus", "during their possession the named scheme ran");
  assert.deepEqual({ scheme: sim.defensePlan.scheme, targetId: sim.defensePlan.targetId, defenderId: sim.defensePlan.defenderId }, { scheme: was.scheme, targetId: was.targetId, defenderId: was.defenderId });
});

test("override: what the coach changes on purpose in between is theirs and is never undone; substitutions are never undone", () => {
  const sim = crunch("ov-own", { home: 99, away: 100 });
  const a = session(sim);
  boundary(a.s, sim);
  const reloaded = session(sim, { saved: a.s.exportState() }); // paused after a reload: the call arms, play resumes later
  reloaded.s.reshowPending();
  const core = reloaded.ui.shown[0].composer.cores[1];
  reloaded.s.decide(composeChoiceId("pnr", core.id));
  assert.ok(reloaded.s.state.override, "the call is a one-possession override");
  const other = sim.home.onCourt.find((p) => p.id !== core.id);
  sim.setOffenseFocus(other.id); // the coach takes the lead himself before play resumes
  boundary(reloaded.s, sim);
  assert.equal(sim.offenseFocusId, other.id, "his own pick survives");
  // a substitution is just a substitution
  const sim2 = crunch("ov-sub", { home: 99, away: 100 });
  const b0 = session(sim2);
  boundary(b0.s, sim2);
  const b = session(sim2, { saved: b0.s.exportState() });
  b.s.reshowPending();
  b.s.decide(composeChoiceId("iso", b.ui.shown[0].composer.cores[1].id));
  const out = sim2.home.onCourt[4];
  const inn = sim2.home.roster.find((p) => !sim2.home.onCourt.includes(p) && !(p.injuredGames > 0));
  sim2.substitute(out.id, inn.id);
  boundary(b.s, sim2);
  assert.ok(sim2.home.onCourt.some((p) => p.id === inn.id), "the sub stays in");
});

test("override: survives a save/reload between the call and the end of the possession; period end and quick sim also end it", () => {
  const mk = () => {
    const sim = crunch("ov-save", { home: 99, away: 100 });
    sim.setOffenseFocus(sim.home.onCourt[4].id);
    return sim;
  };
  /** Ask, save the open question, reload paused, answer: the call is armed but the possession has not played. */
  const armed = (plan) => {
    const sim = mk();
    const first = session(sim);
    boundary(first.s, sim);
    const re = session(sim, { saved: first.s.exportState() });
    re.s.reshowPending();
    re.s.decide(composeChoiceId(plan, re.ui.shown[0].composer.cores[0].id));
    return { sim, re };
  };
  const own = (sim) => sim.home.onCourt[4].id;
  const { sim, re } = armed("iso");
  assert.notEqual(sim.offenseFocusId, own(sim), "armed");
  const saved = re.s.exportState();
  assert.ok(saved.override, "the undo record is part of the save");
  assert.equal(sim.exportState().callLeadId, sim.offenseFocusId, "the named lead is part of the sim save, so a reload cannot hand the possession back to the script");
  assert.equal(GameSim.fromSave(sim.exportState(), { onEvent() {}, onTick() {}, onEnd() {} })?.callLeadId ?? null, sim.offenseFocusId);
  const again = session(sim, { saved: JSON.parse(JSON.stringify(saved)) }); // a second reload, the record comes back from JSON
  boundary(again.s, sim);
  assert.equal(sim.offenseFocusId, own(sim), "restored after the reload");
  const p2 = armed("iso");
  p2.re.s.onDomainEvent({ type: "PERIOD_END", snapshot: p2.sim.snapshot() });
  assert.equal(p2.sim.offenseFocusId, own(p2.sim), "overtime / the next period starts from the coach's own system");
  const p3 = armed("iso");
  p3.re.s.autoResolvePending();
  assert.equal(p3.sim.offenseFocusId, own(p3.sim), "quick sim does not carry it either");
});

test("override: only critical calls are one-possession overrides", async () => {
  const { overrideParts } = await import("../js/engine/matchEvents.js");
  assert.deepEqual(overrideParts("clutchOffense:b1", [{ kind: "setOffenseFocus" }, { kind: "setFocusPlay" }, { kind: "submitDecision" }]), ["offense", "focusPlay"]);
  assert.deepEqual(overrideParts("clutchDefense:b2", [{ kind: "setDefenseScheme" }]), ["defense"]);
  assert.deepEqual(overrideParts("takeover:b3", [{ kind: "setOffenseFocus" }]), [], "the star-takeover event keeps its lasting effect");
  assert.deepEqual(overrideParts("clutchOffense:b4", [{ kind: "substitute" }]), [], "a substitution is permanent");
});
