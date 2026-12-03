// B115(7) assistant-suggestions S0: how often would a live assistant coach
// actually have something to say? All on real code: real GameSim games
// (videoAnalyst's step-by-step drive pattern, seeded RNG, autoRotation on
// as the app does), real roster teams (top-10 by OVR of a franchise
// season), and the same snapshot fields the live UI already reads
// (fatigue / hot / confidence / stats.pf / intangibles.ballNeed / morale /
// momentum / timeouts / defensePlan.assignments + suggestDefenseScheme).
//
// A "trigger episode" counts once per continuous stretch where the
// condition holds (re-arms only after it clears), because a suggestion
// feed fires on the moment a situation appears, not on every possession
// it persists. Foul trouble is per player (pf only grows inside a game):
// one count when a player first crosses 4, one when he first crosses 5.
//
// Triggers (the candidate set the design prices in §4):
//   runOpp8      opponent run >= 8 pts (engine's own band, sim.js:2082)
//   runOpp12     same run reaching >= 12 (severity escalation, not a second
//                suggestion — excluded from the pressure sum)
//   foul4 / foul5  an on-court player of yours at 4 / 5 personal fouls
//   hot2         an on-court player of yours at hot >= 2 (On Fire)
//   fatigue80    an on-court player at fatigue >= 80 (hard band)
//   fatigue70    an on-court player at fatigue 70-79 (soft band)
//   lowConf      an on-court player at confidence < 45
//   wantsBall    an on-court player with ballNeed >= 80 (upper bound:
//                the live panel also requires non-handler; the snapshot
//                cannot tell the handler cheaply, so this is the max)
//   mismatch     suggestDefenseScheme names a threat AND an assignment
//                names a guard who is NOT your best on-court defender
//                (the "wrong guard" case — never fires in this harness,
//                where nobody sets a focus defender; see noPlan)
//   noPlan       suggestDefenseScheme names a threat AND no assignment
//                exists for him at all (the "set your matchup" moment;
//                the live panel already says 建议主防 X for this case)
//   trailing8    deficit >= 8 (the one team-level line liveLineupSuggestions
//                already shows)
//   timeoutValue opponent run >= 8 while you still hold a timeout
//                (the actionable "call one now" moment)
//   moraleLow    your team morale < 42 (engine's own band, sim.js:2129)
//
// Role split uses the design §4 proposed ownership (offense: hot2 /
// wantsBall / trailing8; defense: runOpp8 / foul4 / foul5 / mismatch /
// noPlan; development: fatigue70 / fatigue80 / lowConf / moraleLow;
// analytics: timeoutValue; spark: none — the 潜力开发 assistant owns no
// trigger, which is itself a finding for Q5).
//
// Harness honesty note: nobody sets a focus defender or a defensive
// scheme here (autoDefense off, no user input), so the numbers are the
// no-input baseline — the game as played when the user never touches the
// defensive panel. A user who sets focus defenders will see fewer noPlan
// episodes and (only then) the occasional mismatch episode.
//
// Per-trigger "ticks live" is printed alongside episodes: an episode
// counts the moment a situation appears, ticks-live shows how long it
// persists — the two together say whether a feed would repeat itself
// (long-lived states) or stutter (score oscillating around a line).
//
// NOT measured here (stated plainly): whether a suggestion, once shown,
// changes the result — that needs the accept/dismiss loop, which does not
// exist yet (design Q6). Also not measured: hiring — the assistant is
// optional (hireAssistant, regular-season only, salary-gated), so the
// share of teams that ever hire one is a separate seasonMarket question;
// Tier 1 of the design therefore works with no assistant hired.
//
// Usage: node scripts/measure/assistant-suggestions-s0.mjs [seeds...]
// Deterministic: same args print the same totals (checksum at the end).
import { readFileSync } from "node:fs";
import { GameSim, suggestDefenseScheme } from "../../js/engine/sim.js";
import { seededStream } from "../../js/core/seededRandom.js";
import { seasonToCard, overall } from "../../js/data/players.js";
import { ASSISTANTS } from "../../js/data/coaches.js";

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ["as-s1", "as-s2"];

// Six real finals-style matchups, your side = home.
const MATCHUPS = [
  ["CHI", 1996, "UTA", 1996],
  ["GSW", 2016, "CLE", 2016],
  ["LAL", 2001, "PHI", 2001],
  ["BOS", 1986, "HOU", 1986],
  ["BOS", 2024, "DAL", 2024],
  ["CHI", 1998, "UTA", 1998],
];

const TRIGGERS = ["runOpp8", "runOpp12", "foul4", "foul5", "hot2", "fatigue80", "fatigue70", "lowConf", "wantsBall", "mismatch", "noPlan", "trailing8", "timeoutValue", "moraleLow"];
// runOpp12 is a severity escalation of runOpp8, not a second suggestion.
const PRESSURE_TRIGGERS = TRIGGERS.filter((t) => t !== "runOpp12");
const ROLE_MAP = {
  offense: ["hot2", "wantsBall", "trailing8"],
  defense: ["runOpp8", "foul4", "foul5", "mismatch", "noPlan"],
  development: ["fatigue70", "fatigue80", "lowConf", "moraleLow"],
  analytics: ["timeoutValue"],
  spark: [],
};

function buildTeam(code, season) {
  const players = ROWS.filter((r) => r.team === code && r.season === season)
    .map(seasonToCard)
    .sort((a, b) => (overall(b) || 0) - (overall(a) || 0))
    .slice(0, 10);
  if (players.length < 10) throw new Error(`only ${players.length} rows for ${code} ${season}`);
  return { name: code, players };
}

const avg = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Drive one real game, counting trigger episodes on the home side. */
function measureGame(home, away, seed) {
  const episodes = Object.fromEntries(TRIGGERS.map((t) => [t, 0]));
  const ticksLive = Object.fromEntries(TRIGGERS.map((t) => [t, 0]));
  const active = Object.fromEntries(TRIGGERS.map((t) => [t, false]));
  const fouled4 = new Set();
  const fouled5 = new Set();
  let ticks = 0;
  let ticksWithAny = 0;
  let maxConcurrent = 0;
  const sim = new GameSim({
    home, away, youSide: "home", injuries: false, speed: 3,
    rng: seededStream(seed),
    onEvent: () => {},
    onTick: (snap) => {
      ticks += 1;
      const you = snap.home;
      const opp = snap.away;
      const deficit = (snap.score?.away ?? 0) - (snap.score?.home ?? 0);
      const onCourt = you?.onCourt || [];
      const oppOnCourt = opp?.onCourt || [];
      const now = {};
      const mom = snap.momentum || {};
      const runOpp = mom.side === "away" ? mom.points || 0 : 0;
      now.runOpp8 = runOpp >= 8;
      now.runOpp12 = runOpp >= 12;
      now.hot2 = onCourt.some((p) => (p.hot || 0) >= 2);
      now.fatigue80 = onCourt.some((p) => (p.fatigue || 0) >= 80);
      now.fatigue70 = onCourt.some((p) => (p.fatigue || 0) >= 70 && (p.fatigue || 0) < 80);
      now.lowConf = onCourt.some((p) => (p.confidence ?? 50) < 45);
      now.wantsBall = onCourt.some((p) => (p.intangibles?.ballNeed ?? 0) >= 80);
      now.trailing8 = deficit >= 8;
      now.timeoutValue = now.runOpp8 && (snap.timeouts?.home ?? 0) > 0;
      now.moraleLow = (you?.morale ?? 50) < 42;
      // Foul trouble is per player: fire once when crossing the line.
      for (const p of onCourt) {
        const pf = p.stats?.pf || 0;
        if (pf >= 4 && !fouled4.has(p.id)) { fouled4.add(p.id); episodes.foul4 += 1; }
        if (pf >= 5 && !fouled5.has(p.id)) { fouled5.add(p.id); episodes.foul5 += 1; }
      }
      now.foul4 = false; // counted per player above, not as an episode
      now.foul5 = false;
      // Mismatch vs no-plan: a named threat with an assignment on the wrong
      // guard (mismatch), or with no assignment at all (noPlan). With no
      // user defensive input the assignment map stays empty, so mismatch
      // stays 0 and noPlan carries the whole signal — that split is the
      // point: it separates "your plan is wrong" from "you have no plan".
      let mismatch = false;
      let noPlan = false;
      try {
        const { threat } = suggestDefenseScheme(oppOnCourt, deficit);
        if (threat) {
          const guardId = snap.defensePlan?.assignments?.[threat.id];
          const best = [...onCourt].sort((a, b) => (b.defense || 0) - (a.defense || 0))[0];
          if (guardId == null) noPlan = true;
          else mismatch = !!best && guardId !== best.id;
        }
      } catch { mismatch = false; noPlan = false; }
      now.mismatch = mismatch;
      now.noPlan = noPlan;
      let concurrent = 0;
      for (const t of TRIGGERS) {
        if (t === "foul4" || t === "foul5") continue;
        if (now[t] && !active[t]) episodes[t] += 1;
        active[t] = !!now[t];
        if (now[t]) { concurrent += 1; ticksLive[t] += 1; }
      }
      if (concurrent > 0) ticksWithAny += 1;
      if (concurrent > maxConcurrent) maxConcurrent = concurrent;
    },
    onEnd: () => {},
  });
  sim.autoRotation = true;
  sim.running = true;
  let steps = 0;
  while (sim.running && steps < 3000) {
    sim.step();
    steps += 1;
    if (sim.paused) sim.setPaused(false); // quarter-break resume, like the UI
  }
  const pressure = PRESSURE_TRIGGERS.reduce((s, t) => s + episodes[t], 0);
  return { ticks, ticksWithAny, maxConcurrent, pressure, episodes, ticksLive };
}

const roleCounts = {};
for (const a of ASSISTANTS) roleCounts[a.role] = (roleCounts[a.role] || 0) + 1;
console.log(`assistants on file: ${ASSISTANTS.length} (${Object.entries(roleCounts).map(([r, n]) => `${r} ${n}`).join(", ")})`);

let checksum = 0;
const games = [];
for (const seed of seeds) {
  for (const [hc, hy, ac, ay] of MATCHUPS) {
    const home = buildTeam(hc, hy);
    const away = buildTeam(ac, ay);
    const g = measureGame(home, away, `${seed}-${hc}${hy}v${ac}${ay}`);
    games.push({ seed, matchup: `${hc}${hy} vs ${ac}${ay}`, ...g });
    for (const t of TRIGGERS) checksum = (checksum + g.episodes[t] * 31 + g.ticksLive[t] * 3 + g.ticks) % 1000000007;
    checksum = (checksum + g.pressure * 7) % 1000000007;
    console.log(`${seed} ${hc}${hy} vs ${ac}${ay}: ${g.ticks} poss | pressure ${g.pressure} episodes | ticks w/ any trigger ${g.ticksWithAny}/${g.ticks} (${Math.round((g.ticksWithAny / Math.max(1, g.ticks)) * 100)}%) max concurrent ${g.maxConcurrent} | ${TRIGGERS.map((t) => `${t} ${g.episodes[t]}`).join(" ")}`);
    console.log(`    ticks live %: ${TRIGGERS.filter((t) => t !== "foul4" && t !== "foul5").map((t) => `${t} ${Math.round((g.ticksLive[t] / Math.max(1, g.ticks)) * 100)}%`).join(" ")}`);
  }
}

const n = games.length;
console.log(`---- ${n} games (${seeds.length} seeds x ${MATCHUPS.length} matchups), your side = home ----`);
for (const t of TRIGGERS) {
  const xs = games.map((g) => g.episodes[t]);
  const withAny = games.filter((g) => g.episodes[t] > 0).length;
  const live = t === "foul4" || t === "foul5" ? null : f1(avg(games.map((g) => (g.ticksLive[t] / Math.max(1, g.ticks)) * 100)));
  console.log(`  ${t}: mean ${f1(avg(xs))}/game, median ${median(xs)}, range ${Math.min(...xs)}–${Math.max(...xs)}, games with >=1: ${withAny}/${n}${live === null ? "" : `, ticks live mean ${live}%`}`);
}
const pressures = games.map((g) => g.pressure);
console.log(`  pressure (episodes/game, runOpp12 excluded): mean ${f1(avg(pressures))}, median ${median(pressures)}, range ${Math.min(...pressures)}–${Math.max(...pressures)}`);
const coverage = games.map((g) => g.ticksWithAny / Math.max(1, g.ticks));
console.log(`  ticks with >=1 trigger live: mean ${Math.round(avg(coverage) * 100)}% (range ${Math.round(Math.min(...coverage) * 100)}–${Math.round(Math.max(...coverage) * 100)}%)`);
console.log(`  quiet games (0 episodes): ${games.filter((g) => g.pressure === 0).length}/${n}`);
for (const [role, ts] of Object.entries(ROLE_MAP)) {
  const xs = games.map((g) => ts.reduce((s, t) => s + g.episodes[t], 0));
  console.log(`  role ${role} (${ts.join("+") || "no trigger"}): mean ${f1(avg(xs))}/game, range ${Math.min(...xs)}–${Math.max(...xs)}`);
}
console.log(`checksum ${checksum} (same args => same checksum)`);
