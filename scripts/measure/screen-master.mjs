// B204 Task 4: Screen Master and the autopilot. Two questions the +0.00 of the S5 split could not tell apart: is the SKILL worth anything, and does the AUTOPILOT ever use it?
// (In auto mode the hero was never seen to choose "set a screen", so 0.00 says nothing about the skill.)
//
//  Part 1  possession level (as set-screen.mjs): the same big, same game, alternating possessions of ours, three groups that differ only by what is asked:
//            control = the possession as the engine plays it · plain = he sets the screen, no Screen Master · master = he sets it WITH Screen Master.
//          master - plain is the skill's own worth; plain - control is what choosing a screen is worth at all.
//  Part 2  game level, the real Reborn flow (playGame, trust pinned so role and minutes cannot follow the skill), the SAME bigs in four groups:
//            A no skill, asked to set the screen whenever it is offered · B Screen Master, same · C no skill, the autopilot · D Screen Master, the autopilot.
//          A / B force the choice HERE, in the script only (a hook that answers "setscreen" when it is on the table); nothing in the product forces anything.
//          Every group is asked at the production autopilot's own pace ("key"), through a hook that is the autopilot's own answer (autoAnswer on the same context), so C / D
//          are the autopilot and we can still see every question: how often the screen was on the table, what it was worth against the option the hero took, how often he took it.
//          SM_CADENCE=full asks at the Full mode's pace instead (every routine possession), to see what the screen looks like when he is asked more often.
//          SM_PROD=1 runs C / D through the real participation mode "auto" instead, to prove the hook changes nothing.
// Usage: node scripts/measure/screen-master.mjs poss [games=6]                          part 1
//        SM_GROUP=A SM_OUT=/tmp/sm node scripts/measure/screen-master.mjs game [heroes=16] [games=30]    one group of part 2 (run A-D as parallel processes)
//        SM_LOAD=/tmp/sm node scripts/measure/screen-master.mjs report                    aggregate what was written
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { GameSim } from "../../js/engine/sim.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";
import { createRebornState } from "../../js/reborn/identity.js";
import { buildSeason, playGame } from "../../js/reborn/season.js";
import { autoAnswer } from "../../js/reborn/agency.js";
import { createCooldowns } from "../../js/reborn/activeSkills.js";
import { playSetScreenPossession, setScreenOffer } from "../../js/reborn/offenseMoves.js";
import { screenQuality } from "../../js/engine/pnrPlan.js";
import { canRetainSkill } from "../../js/data/skills.js";
import { ROWS, cardFor, equipNode } from "./lib/s5Hero.mjs";

const MODE = process.argv[2] || "report";
const MASTER = "screen_master";
const TRUST = 60;
const CADENCE = process.env.SM_CADENCE || "key";
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const se = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / Math.max(1, xs.length)); };
const f3 = (v) => (v >= 0 ? "+" : "") + v.toFixed(3);
const diff = (a, b) => `${f3(mean(a) - mean(b))} ±${Math.sqrt(se(a) ** 2 + se(b) ** 2).toFixed(3)}`;

// ---------------- Part 1: possessions ----------------
function possessions(games, offset = 0) {
  const TEAMS = [["SEA", 1996], ["LAL", 2001], ["SAS", 1999], ["HOU", 1995], ["DET", 2004], ["BOS", 1986]];
  const rows = { control: [], plain: [], master: [] };
  const sum = (team, key) => team.roster.reduce((t, p) => t + (p.stats?.[key] || 0), 0);
  const withSkill = (sim, id, on) => {
    for (const p of [...sim.home.roster, ...sim.home.onCourt]) if (p.id === id) p.skills = on ? [...new Set([...(p.skills || []), MASTER])] : (p.skills || []).filter((s) => s !== MASTER);
  };
  let parity = 0;
  for (const [abbr, year] of TEAMS) {
    for (let g = 0; g < games; g++) {
      const sim = new GameSim({ home: realTeam(abbr, year), away: realTeam("CHI", 1996), youSide: "home", injuries: false, speed: 3, rng: seededStream(hashSeed(`smp-${abbr}-${offset + g}`)), onEvent() {}, onTick() {} });
      Object.assign(sim, { autoOffense: true, autoDefense: true, autoRotation: true, _quiet: true, running: true });
      for (let guard = 0; guard < 4000 && sim.running; guard++) {
        const big = sim.possession === "home" && sim.clock > 30 ? sim.home.onCourt.find((p) => ["C", "PF"].includes(p.playPos || p.pos)) : null;
        const offer = big ? setScreenOffer(sim, big.id) : null;
        if (!offer) { sim.step(); continue; }
        const slot = ["control", "plain", "master"][parity++ % 3];
        withSkill(sim, big.id, slot === "master");
        const hero = sim.home.roster.find((p) => p.id === big.id);
        const handler = sim.home.roster.find((p) => p.id === offer.teammateId);
        const before = { pts: sim.score.home, tov: sum(sim.home, "tov"), hp: hero.stats.pts || 0, ap: handler.stats.pts || 0 };
        const q = screenQuality(hero, handler, null);
        if (slot === "control") sim.step(); else playSetScreenPossession(sim, { playerId: big.id, offer, cooldowns: createCooldowns() });
        rows[slot].push({ q, pts: sim.score.home - before.pts, tov: sum(sim.home, "tov") - before.tov > 0 ? 1 : 0, heroPts: (hero.stats.pts || 0) - before.hp, handlerPts: (handler.stats.pts || 0) - before.ap });
        withSkill(sim, big.id, false); // the next possession decides again; nobody keeps the skill by accident
      }
    }
  }
  return rows;
}

function reportPossessions(rows) {
  const col = (g, k) => rows[g].map((r) => r[k]);
  console.log(`== Part 1: possessions (control ${rows.control.length}, plain ${rows.plain.length}, master ${rows.master.length}); the same bigs, the same games, alternating`);
  console.log(`screen quality  plain ${mean(col("plain", "q")).toFixed(2)}  master ${mean(col("master", "q")).toFixed(2)}`);
  for (const k of ["pts", "tov", "heroPts", "handlerPts"]) {
    console.log(`${k.padEnd(10)} control ${mean(col("control", k)).toFixed(3)}  plain ${mean(col("plain", k)).toFixed(3)}  master ${mean(col("master", k)).toFixed(3)}   | plain-control ${diff(col("plain", k), col("control", k))}  master-plain ${diff(col("master", k), col("plain", k))}  master-control ${diff(col("master", k), col("control", k))}`);
  }
}

// ---------------- Part 2: games ----------------
/** The pool: bigs who could really buy Screen Master (the same for all four groups). */
function bigs(n) {
  const out = [];
  for (let i = 0; out.length < n && i < 4000; i++) {
    const r = createRebornState(`sm-${i}`, ROWS);
    const card = cardFor(r, r.identity.season);
    if (["C", "PF"].includes(card.playPos || card.pos) && canRetainSkill(card, MASTER) && card.strength >= 55) out.push(i);
  }
  return out;
}

const GROUPS = { A: { skill: false, forced: true }, B: { skill: true, forced: true }, C: { skill: false, forced: false }, D: { skill: true, forced: false } };

async function playHero(i, group, games) {
  const { skill, forced } = GROUPS[group];
  let reborn = createRebornState(`sm-${i}`, ROWS);
  const year = reborn.identity.season;
  const base = { ...buildSeason(reborn, ROWS), league: false };
  if (skill) {
    reborn.player.skillTree = { version: 1, unlocked: [{ skillId: MASTER, source: "tree" }] };
    equipNode(reborn, year, MASTER);
  }
  const rows = [];
  for (let g = 0; g < games; g++) {
    reborn.player.coachTrust = TRUST;
    const log = { asks: 0, offered: 0, took: 0, would: 0, gap: [], picked: {}, call: 0, feed: 0, audible: 0, free: 0, freeOn: 0, best: 0, bestTaken: 0 };
    const hook = ({ context }) => {
      log.asks++;
      const seen = autoAnswer(context, context.playerState?.iq).choiceId; // the autopilot's own answer to this very question
      const on = context.options.includes("setscreen");
      // why the screen is rarely on the table: a question that already carries a call (the coach's, a teammate's ask, his own play) never gets the extra moves
      if (context.coachInstruction) log.call++;
      else if (context.feedOffer) log.feed++;
      else if (context.audible) log.audible++;
      else { log.free++; if (on) log.freeOn++; }
      if (on) {
        log.offered++;
        if (seen === "setscreen") log.would++;
        const others = Object.entries(context.values).filter(([k]) => k !== "setscreen" && context.options.includes(k));
        const best = others.sort((a, b) => b[1] - a[1])[0];
        log.gap.push(context.values.setscreen - (best?.[1] ?? 0));
        if (context.values.setscreen > (best?.[1] ?? 0)) { log.best++; if (seen === "setscreen") log.bestTaken++; }
        log.picked[seen] = (log.picked[seen] || 0) + 1;
      }
      const choiceId = forced && on ? "setscreen" : seen;
      if (choiceId === "setscreen") log.took++;
      return { choiceId };
    };
    const prod = !forced && process.env.SM_PROD;
    const out = await playGame(reborn, { ...base, index: g }, ROWS, { trainingDone: false, skillTree: true, activeSkills: true, participation: { getMode: () => (prod ? "auto" : CADENCE) }, ...(prod ? {} : { onTakeover: hook }) });
    if (!out) break;
    reborn = out.reborn;
    const r = out.report;
    if (r.line.min <= 0) continue;
    const runs = (r.offense || []).filter((o) => o.move === "setscreen" && o.used);
    rows.push({
      hero: i, pts: r.line.pts, min: r.line.min, tov: r.line.tov, team: r.home ? r.score.home : r.score.away, margin: r.margin,
      asks: log.asks, offered: log.offered, call: log.call, feed: log.feed, audible: log.audible, free: log.free, freeOn: log.freeOn, best: log.best, bestTaken: log.bestTaken, took: prod ? runs.length : log.took, would: log.would, gap: log.gap, picked: log.picked,
      ran: runs.length, runPts: runs.reduce((t, o) => t + (o.points || 0), 0), runTov: runs.filter((o) => o.turnover).length
    });
  }
  return rows;
}

function report(groups) {
  console.log("== Part 2: games (trust pinned at 60), the same bigs in every group");
  console.log("grp  games  asks/g  offered/g  took/g  ran/g  pts/run   tov/run   hero pts  min   team pts  margin");
  for (const g of Object.keys(GROUPS)) {
    const rows = groups[g] || [];
    if (!rows.length) continue;
    const per = (k) => mean(rows.map((r) => r[k]));
    const runs = rows.reduce((t, r) => t + r.ran, 0);
    const pts = runs ? rows.reduce((t, r) => t + r.runPts, 0) / runs : 0;
    const tov = runs ? rows.reduce((t, r) => t + r.runTov, 0) / runs : 0;
    console.log(`${g}    ${String(rows.length).padStart(5)}  ${per("asks").toFixed(2).padStart(6)}  ${per("offered").toFixed(2).padStart(9)}  ${per("took").toFixed(2).padStart(6)}  ${per("ran").toFixed(2).padStart(5)}  ${pts.toFixed(2).padStart(7)}  ${tov.toFixed(2).padStart(7)}  ${per("pts").toFixed(1).padStart(8)}  ${per("min").toFixed(1).padStart(4)}  ${per("team").toFixed(1).padStart(8)}  ${per("margin").toFixed(2).padStart(6)}`);
  }
  const cmp = (a, b, label) => {
    if (!groups[a]?.length || !groups[b]?.length) return;
    const col = (g, k) => groups[g].map((r) => r[k]);
    console.log(`${label}: hero pts ${diff(col(a, "pts"), col(b, "pts"))}  team pts ${diff(col(a, "team"), col(b, "team"))}  margin ${diff(col(a, "margin"), col(b, "margin"))}  screens run ${diff(col(a, "ran"), col(b, "ran"))}`);
  };
  console.log("");
  cmp("B", "A", "B - A  (the skill, screens chosen on purpose)");
  cmp("D", "C", "D - C  (the skill, the autopilot)       ");
  cmp("C", "A", "C - A  (no skill: autopilot - forced)    ");
  cmp("D", "B", "D - B  (skill: autopilot - forced)       ");
  for (const g of ["C", "D"]) {
    const rows = groups[g] || [];
    if (!rows.length) continue;
    const offered = rows.reduce((t, r) => t + r.offered, 0);
    const would = rows.reduce((t, r) => t + r.would, 0);
    const gaps = rows.flatMap((r) => r.gap);
    const picked = {};
    for (const r of rows) for (const [k, n] of Object.entries(r.picked)) picked[k] = (picked[k] || 0) + n;
    const top = Object.entries(picked).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${Math.round((100 * n) / Math.max(1, offered))}%`).join(", ");
    console.log(`\nautopilot ${g}: the screen was on the table ${offered} times (${(offered / rows.length).toFixed(2)}/game); he took it ${would} times (${offered ? Math.round((100 * would) / offered) : 0}%). What he took instead: ${top || "-"}`);
    const tot = (k) => rows.reduce((t, r) => t + r[k], 0);
    console.log(`          of ${tot("asks")} questions: ${tot("call")} carried a call (coach / teammate ask / his own play) and offer no extra moves, ${tot("feed")} a teammate's ask for the ball, ${tot("audible")} his own play; ${tot("free")} were free, the screen was on the table in ${tot("freeOn")} of them`);
    console.log(`          when the screen was the best option by true value (${tot("best")} times) the autopilot took it ${tot("best") ? Math.round((100 * tot("bestTaken")) / tot("best")) : 0}% of the time`);
    console.log(`          true value of the screen minus the best OTHER option on the table: mean ${gaps.length ? f3(mean(gaps)) : "-"}, screen is the best by true value in ${gaps.length ? Math.round((100 * gaps.filter((x) => x > 0).length) / gaps.length) : 0}% of the questions`);
  }
}

if (MODE === "poss") {
  const rows = possessions(Number(process.argv[3]) || 6, Number(process.env.SMP_OFFSET) || 0);
  if (process.env.SM_OUT) writeFileSync(`${process.env.SM_OUT}/P-${process.env.SMP_OFFSET || 0}.json`, JSON.stringify(rows));
  else reportPossessions(rows);
}
else if (MODE === "game") {
  const group = process.env.SM_GROUP;
  if (!GROUPS[group]) throw new Error("SM_GROUP must be A, B, C or D");
  const heroes = bigs(Number(process.argv[3]) || 16);
  const games = Number(process.argv[4]) || 30;
  const rows = [];
  for (const i of heroes) rows.push(...(await playHero(i, group, games)));
  if (process.env.SM_OUT) writeFileSync(`${process.env.SM_OUT}/${group}${process.env.SM_PROD ? "-prod" : ""}.json`, JSON.stringify(rows));
  report({ [group]: rows });
} else {
  const groups = {};
  for (const f of readdirSync(process.env.SM_LOAD).filter((n) => /^[A-D]\.json$/.test(n))) groups[f[0]] = JSON.parse(readFileSync(`${process.env.SM_LOAD}/${f}`, "utf8"));
  const poss = { control: [], plain: [], master: [] };
  for (const f of readdirSync(process.env.SM_LOAD).filter((n) => /^P-\d+\.json$/.test(n))) {
    const part = JSON.parse(readFileSync(`${process.env.SM_LOAD}/${f}`, "utf8"));
    for (const k of Object.keys(poss)) poss[k].push(...part[k]);
  }
  if (poss.control.length) reportPossessions(poss);
  report(groups);
}
