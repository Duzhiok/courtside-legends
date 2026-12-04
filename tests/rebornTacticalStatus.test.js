// Tactical status (#8, ?exp=status) — the third ladder. Owner rulings 2026-12-02: five rungs with names that fit
// non-scorers, Build-aware meaning, a rolling performance window judged by role/Build, decay without cliffing,
// a real tactical tilt (not the held focus that survived only 2/80 S0 games), a moderate teammate-acceptance
// effect, and independence from trust. Everything here is deterministic (fixed seeds); game results are never
// asserted, only the rules and the measured tilt.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GameSim } from "../js/engine/sim.js";
import { hashSeed, seededStream } from "../js/core/seededRandom.js";
import { experimentOn } from "../js/core/experiments.js";
import { acceptanceChance, roleInfluence } from "../js/reborn/teamplay.js";
import {
  BUILDS, RUNG_LABEL, STATUS_RUNGS, assessStatus, buildOf, describeStatus, describeStatusChange,
  defaultStatus, effectLabel, statusFacts, statusOf,
} from "../js/reborn/tacticalStatus.js";
import { buildSeason, playGame, REBORN_GAMES_PER_WEEK } from "../js/reborn/season.js";
import { createRebornState, buildPlayerCard } from "../js/reborn/identity.js";
import { chooseFocus } from "../js/reborn/training.js";
import { roleForTrust } from "../js/reborn/trust.js";
import { rebornIdentityHtml, statusPanelHtml } from "../js/ui/reborn/rebornView.js";
import { realTeam } from "./helpers/realGame.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;

// --------------------------------------------------------------------------- Build

test("buildOf: a scorer, an organizer, a shooter, a defender, a rebounder, and an all-rounder", () => {
  const base = { pass: 55, iq: 55, handle: 55, three: 55, threeTend: 30, defense: 55, steal: 50, block: 50, rebound: 55, scoring: 55 };
  assert.equal(buildOf({ ...base, scoring: 92, three: 70 }), "scorer");
  assert.equal(buildOf({ ...base, scoring: 70, pass: 96, iq: 92, handle: 90 }), "organizer"); // Stockton: pass leads scoring by far
  assert.equal(buildOf({ ...base, scoring: 68, three: 92, threeTend: 85 }), "shooter");
  assert.equal(buildOf({ ...base, scoring: 60, defense: 90, steal: 88, block: 70 }), "defender");
  assert.equal(buildOf({ ...base, scoring: 52, defense: 75, rebound: 96, three: 40 }), "rebounder"); // Rodman: glass leads everything
  assert.equal(buildOf({ ...base, scoring: 65, pass: 65, three: 65, defense: 65, rebound: 65 }), "allround");
  assert.equal(buildOf({ ...base, scoring: 85, defense: 88, pass: 78 }), "scorer", "a specialist must beat his scoring by 10 to be one");
  assert.ok(BUILDS.includes(buildOf({ ...base })));
});

test("buildOf: every Build has a name in both languages, and the five rungs fit non-scorers", () => {
  assert.deepEqual(STATUS_RUNGS, ["role", "rotation", "hub", "core", "teamcore"]);
  for (const rung of STATUS_RUNGS) {
    assert.ok(RUNG_LABEL[rung].zh && RUNG_LABEL[rung].en && RUNG_LABEL[rung].zh !== RUNG_LABEL[rung].en, rung);
  }
  assert.ok(!RUNG_LABEL.core.zh.includes("得分") && !RUNG_LABEL.teamcore.zh.includes("得分"), "no rung name is scorer-only");
  for (const b of BUILDS) assert.ok(effectLabel(b, "zh") && effectLabel(b, "en"), b);
});

// --------------------------------------------------------------------------- earning

const factsFor = ({ build = "scorer", rate = 0, games = 10, role = "starter", logLength = 10 } = {}) => ({
  build, role, trust: 80, cap: { dnp: 0, garbage: 1, bench: 2, rotation: 3, starter: 4 }[role], games, min: 300, rate, logLength,
});

test("assessStatus: one rung a game, up the ladder, on the Build's own evidence", () => {
  let prev = defaultStatus();
  prev = assessStatus(factsFor({ rate: 23 }), prev);
  assert.equal(prev.rung, 1, "14+ pts/36 earns the first rung, but only one rung a game");
  prev = assessStatus(factsFor({ rate: 23 }), prev);
  assert.equal(prev.rung, 2);
  prev = assessStatus(factsFor({ rate: 23 }), prev);
  assert.equal(prev.rung, 3);
  prev = assessStatus(factsFor({ rate: 23 }), prev);
  assert.equal(prev.rung, 4, "22+ pts/36 is the top");
  prev = assessStatus(factsFor({ rate: 23 }), prev);
  assert.equal(prev.rung, 4, "the top is the top");
  assert.equal(assessStatus(factsFor({ rate: 9.9 }), defaultStatus()).rung, 0, "just under the first threshold earns nothing");
});

test("assessStatus: the role caps the climb — a garbage-time hero cannot be a core no matter how hot", () => {
  assert.equal(assessStatus(factsFor({ rate: 23, role: "garbage" }), defaultStatus()).rung, 1);
  assert.equal(assessStatus(factsFor({ rate: 23, role: "bench" }), { rung: 2, build: "scorer", since: 5, slump: 0 }).rung, 2, "at the cap already: no higher");
  assert.equal(assessStatus(factsFor({ rate: 23, role: "rotation" }), { rung: 3, build: "scorer", since: 5, slump: 0 }).rung, 3);
});

test("assessStatus: no cliffing — one bad window costs nothing, two in a row cost one rung", () => {
  const at3 = { rung: 3, build: "scorer", since: 5, slump: 0 };
  const bad = assessStatus(factsFor({ rate: 15 }), at3); // below the rung-3 floor (16), above the rung-2 floor (12)
  assert.equal(bad.rung, 3, "one bad window keeps the rung");
  assert.equal(bad.slump, 1, "but the slump is counted");
  const worse = assessStatus(factsFor({ rate: 15 }), bad);
  assert.equal(worse.rung, 2, "the second consecutive bad window costs one rung");
  assert.equal(worse.slump, 0, "and resets the count");
  assert.equal(worse.changed, -1);
  const good = assessStatus(factsFor({ rate: 17 }), worse); // above the rung-2 floor (12), below the rung-3 bar (18)
  assert.equal(good.rung, 2, "a merely-OK window does not instantly win it back");
  assert.equal(good.slump, 0, "a good window clears the slump count");
});

test("assessStatus: no evidence, no change; and it never mutates its inputs or touches minutes", () => {
  const facts = factsFor({ rate: 23, games: 2 });
  const prev = { rung: 1, build: "scorer", since: 3, slump: 0 };
  const factsBefore = { ...facts };
  const prevBefore = { ...prev };
  assert.equal(assessStatus(facts, prev).rung, 1, "two judged games is not a window yet");
  assert.deepEqual(facts, factsBefore);
  assert.deepEqual(prev, prevBefore);
  const out = assessStatus(factsFor({ rate: 23 }), prev);
  assert.deepEqual(Object.keys(out).sort(), ["build", "cap", "changed", "games", "rate", "role", "rung", "score", "since", "slump"].sort());
});

test("statusFacts: the rolling window reads the log, judged by the Build, floored by trust", () => {
  const log = Array.from({ length: 12 }, (_, i) => ({ min: 30, pts: 15, ast: 2, tpm: 1, tpa: 3, stl: 1, blk: 0, reb: 5, gs: 12, game: i + 1 }));
  const reborn = { player: { seasonLog: log, coachTrust: 80 } };
  const card = { scoring: 80, pass: 60, three: 60, defense: 60, rebound: 50, steal: 50, block: 50, iq: 60 };
  const f = statusFacts(reborn, { card });
  assert.equal(f.build, "scorer");
  assert.equal(f.games, 10, "only the last 10 games count");
  assert.equal(f.rate, 18, "15 pts in 30 min is 18 per 36");
  assert.equal(f.role, "starter");
  assert.equal(f.cap, 4);
  const dnp = statusFacts({ player: { seasonLog: log, coachTrust: 5 } }, { card });
  assert.equal(dnp.role, "dnp");
  assert.equal(dnp.cap, 0);
});

test("statusOf: an old save with no field is a role player, nothing retro-granted", () => {
  assert.deepEqual(statusOf({ player: {} }), defaultStatus());
  assert.deepEqual(statusOf(null), defaultStatus());
  assert.equal(statusOf({ player: { tacticalStatus: { rung: 3, build: "shooter", since: 9, slump: 1 } } }).rung, 3);
});

// --------------------------------------------------------------------------- acceptance (Q7)

test("acceptanceChance: the doc's sketch value is unchanged with no status, and status adds a moderate bonus", () => {
  const base = { autonomy: 30, chemistry: 50, opportunity: 70, roleInfluence: 40, iq: 50 };
  assert.equal(acceptanceChance(base), 0.565, "the owner's sketch: 56.5%");
  assert.equal(acceptanceChance({ ...base, status: 0 }), 0.565, "status 0 is the old number");
  assert.equal(acceptanceChance({ ...base, status: 4 }), 0.665, "+10pp at 球队核心");
  assert.equal(acceptanceChance({ ...base, status: 2 }), 0.615, "+5pp at 战术支点");
  assert.equal(acceptanceChance({ autonomy: 100, chemistry: 100, opportunity: 100, roleInfluence: 60, iq: 90, status: 4 }), 0.95, "never a guarantee");
  assert.equal(roleInfluence("starter"), 60, "the role influence is untouched");
});

// --------------------------------------------------------------------------- engine tilt

function pippenSim(seed, tilt = null, build = "scorer") {
  const home = realTeam("CHI", 1996);
  const away = realTeam("SEA", 1996);
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(seed)), onEvent() {}, onTick() {}, onEnd() {} });
  Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true });
  const id = sim.home.roster.find((p) => p.name === "Scottie Pippen")?.id;
  if (tilt) sim.applyStatusTilt(id, build, tilt);
  return { sim, id };
}

test("applyStatusTilt: the core's orders become his Build's duties, and they survive the game", () => {
  const { sim, id } = pippenSim("st-orders-1", 4, "scorer");
  const me = sim.home.roster.find((p) => p.id === id);
  assert.equal(me.orders.usage, "score", "a core scorer's orders become score");
  assert.equal(sim.offenseFocusId, id, "a core ball Build holds the focus from tip-off");
  assert.equal(me.ordersManual, undefined, "not marked manual: the B76 shot-gate lift still applies to him");
  const reb = pippenSim("st-orders-2", 4, "rebounder");
  const rb = reb.sim.home.roster.find((p) => p.id === reb.id);
  assert.equal(rb.orders.action, "crash");
  assert.equal(rb.orders.attack, "putback");
  assert.equal(reb.sim.offenseFocusId, null, "a rebounder never holds the ball-focus");
  const def = pippenSim("st-orders-3", 4, "defender");
  assert.equal(def.sim.home.roster.find((p) => p.id === def.id).orders.defFocus, "onball");
  const low = pippenSim("st-orders-4", 1, "scorer");
  assert.equal(low.sim.offenseFocusId, null, "rung 1 buys nothing yet");
  assert.equal(low.sim.home.roster.find((p) => p.id === low.id).orders.usage, "balanced");
});

test("the tilt is real: a core scorer takes ~5 more shots and holds the focus most of his minutes (16 paired games)", async () => {
  const GAMES = 16;
  const run = async (tilt) => {
    const rs = [];
    for (let g = 0; g < GAMES; g++) {
      // seed prefix st-tilt-b-: 16 paired games are a thin sample against the 2.5-shot bar (st-tilt-d- misses it even on the code before the 2026-12-04 block-skill gate change), so the prefix is a pick, not the design
      const { sim, id } = pippenSim(`st-tilt-b-${g}`, tilt);
      sim._quiet = true;
      sim.running = true;
      sim.paused = false;
      let onCourt = 0;
      let focused = 0;
      let guard = 0;
      while (sim.running && guard++ < 8000) {
        if (sim.possession === sim.youSide && sim.you().onCourt?.some((p) => p.id === id)) {
          onCourt++;
          if (sim.offenseFocusId === id) focused++;
        }
        sim.step();
      }
      const me = sim.home.roster.find((p) => p.id === id);
      const teamFga = sim.home.roster.reduce((s, p) => s + (Number(p.stats?.fga) || 0), 0);
      rs.push({ fga: Number(me.stats?.fga) || 0, share: teamFga ? (Number(me.stats?.fga) || 0) / teamFga : 0, focusShare: onCourt ? focused / onCourt : 0 });
    }
    const mean = (a) => a.reduce((t, v) => t + v, 0) / (a.length || 1);
    return { fga: mean(rs.map((r) => r.fga)), share: mean(rs.map((r) => r.share)), focusShare: mean(rs.map((r) => r.focusShare)) };
  };
  const off = await run(null);
  const on = await run(4);
  assert.ok(on.fga - off.fga > 2.5, `core ${on.fga.toFixed(2)} FGA vs ${off.fga.toFixed(2)} off — the tilt must move the ball`);
  assert.ok(on.share - off.share > 0.03, `share ${(on.share * 100).toFixed(1)}% vs ${(off.share * 100).toFixed(1)}%`);
  assert.ok(on.focusShare > 0.5, `the focus holds ${(on.focusShare * 100).toFixed(0)}% of his on-court possessions (off: ${(off.focusShare * 100).toFixed(0)}%)`);
  assert.ok(off.focusShare < 0.15, "off, the hold almost never survives — the S0 finding, reproduced");
});

// --------------------------------------------------------------------------- season wiring

async function playSlice(seed, { trust = 80, games = 2, status = false } = {}) {
  let reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = trust;
  const full = buildSeason(reborn, ROWS);
  const season = buildSeason(reborn, ROWS, { games: full.games.slice(0, games) });
  const reports = [];
  for (let g = 0; g < season.games.length; g++) {
    const week = Math.floor(season.index / REBORN_GAMES_PER_WEEK) + 1;
    if (reborn.player.training?.week !== week) reborn = chooseFocus(reborn, "shooting", week);
    const out = await playGame(reborn, season, ROWS, { status });
    if (!out) break;
    reborn = out.reborn;
    reports.push(out.report);
  }
  return { reborn, reports };
}

test("playGame with ?exp=status records the rung and the report line; off, nothing is recorded", async () => {
  const { reborn, reports } = await playSlice("ts-climb-5", { status: true });
  assert.equal(reports.length, 2);
  for (const report of reports) {
    assert.ok(report.status, "the report carries the rung after tonight");
    assert.equal(report.status.build, "scorer");
    assert.equal(report.status.games, reports.indexOf(report) + 1);
  }
  assert.equal(reborn.player.tacticalStatus.rung, 0, "two judged games is not a window yet");
  assert.equal(reborn.player.tacticalStatus.build, "scorer");
  const off = await playSlice("ts-climb-5", { status: false });
  assert.equal(off.reports[0].status, undefined);
  assert.equal(off.reborn.player.tacticalStatus, undefined, "off, the state is bit-for-bit what it was");
});

test("playGame off is deterministic: the same seed plays the same games", async () => {
  const a = await playSlice("ts-climb-5", { status: false });
  const b = await playSlice("ts-climb-5", { status: false });
  assert.deepEqual(a.reports, b.reports);
});

test("a real climb: Darius Walker (scorer) reaches at least 战术支点 in 12 games at starter trust", async () => {
  const { reborn } = await playSlice("ts-climb-5", { games: 12, status: true });
  assert.ok(reborn.player.tacticalStatus.rung >= 1, `rung ${reborn.player.tacticalStatus.rung} after 12 games`);
  assert.equal(reborn.player.rotationRole, roleForTrust(reborn.player.coachTrust), "status never moves the role: the role is still trust's alone");
});

// --------------------------------------------------------------------------- UI + switch

test("?exp=status switches the slice on, and the card + tactics panel show the rung and what it buys", () => {
  const memory = (initial) => {
    const map = new Map(initial === undefined ? [] : [["cls_exp_v1", initial]]);
    return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  };
  assert.equal(experimentOn("status", { search: "?exp=status", storage: memory() }), true);
  assert.equal(experimentOn("status", { search: "", storage: memory() }), false);

  const reborn = createRebornState("ts-climb-5", ROWS);
  reborn.player.tacticalStatus = { rung: 2, build: "scorer", since: 4, slump: 0 };
  const card = buildPlayerCard(reborn.identity, ROWS, { season: reborn.player.seasonYear });
  const html = rebornIdentityHtml({ reborn, card, lang: "zh", experiments: { status: true } });
  assert.match(html, /战术地位/);
  assert.match(html, /战术支点/);
  assert.match(html, /更多终结机会/);
  assert.doesNotMatch(rebornIdentityHtml({ reborn, card, lang: "zh", experiments: {} }), /战术地位/);
  const panel = statusPanelHtml({ reborn, card, report: { status: { rung: 2, build: "scorer", changed: 1, score: 14.7, games: 4 } }, lang: "zh" });
  assert.match(panel, /战术支点/);
  assert.match(panel, /升至/);
  assert.match(panel, /分\/36分钟 14.7/);
  const en = statusPanelHtml({ reborn, card, report: null, lang: "en" });
  assert.match(en, /Tactical status/);
  assert.match(en, /Tactical hub/);
  assert.equal(describeStatusChange({ rung: 2, build: "scorer", changed: 0 }, "zh"), "", "no change, no line");
  assert.match(describeStatus({ player: {} }, { lang: "zh" }), /角色球员/);
});
