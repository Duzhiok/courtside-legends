// B459: the user's hard cap used to refuse any trade that left the USER above SEASON_APRON, whether the trade added salary or removed it,
// so a club that starts over the line (about a quarter of the clubs of a freshly built 1996-2014 league, nine in ten in 2023) could not trade
// its way back. The rule is now the CPU's, seen from the user's side: the cap only stops a trade that makes the user's payroll go UP past the line.
import test from "node:test";
import assert from "node:assert/strict";
import { SEASON_APRON, executeTrade, teamPayroll, userCapBlocksTrade } from "../js/engine/seasonMarket.js";
import { acceptTradeProposal, generateTradeProposals } from "../js/engine/tradeProposals.js";

function player(id, ovr, salary) {
  return { id, name: id, season: 1994, ovr2k: ovr, ratingSource: "anchor", salary, age: 26 };
}
const fillers = (prefix, count, ovr, salary) => Array.from({ length: count }, (_, i) => player(`${prefix}${i}`, ovr, salary));

/** A user club well over the hard cap (a 1500 contract) against a CPU club with plenty of room. */
function overCapUserFixture() {
  return {
    year: 1994, dayIndex: 10, phase: "regular", userTeamId: "USER",
    teams: {
      USER: { name: "我方", players: [player("whale", 70, 1500), player("role", 72, 100), ...fillers("u", 8, 68, 300)] },
      CPU: { name: "对手", players: [player("cheap", 65, 100), player("mid", 70, 160), ...fillers("c", 8, 60, 60)] },
    },
    tradeLog: [], draftAssets: [],
  };
}

test("sanity: the fixture's user really is over the hard cap and the CPU club has room", () => {
  const st = overCapUserFixture();
  assert.ok(teamPayroll(st.teams.USER) > SEASON_APRON + 100);
  assert.ok(teamPayroll(st.teams.CPU) < SEASON_APRON - 500);
});

test("userCapBlocksTrade: only a trade that adds salary AND ends above the hard cap is blocked", () => {
  assert.equal(userCapBlocksTrade(5000, 100, 0), true, "over the line and taking on more");
  assert.equal(userCapBlocksTrade(5000, 0, 0), false, "over the line but a salary-neutral swap");
  assert.equal(userCapBlocksTrade(5000, 100, 100), false, "equal salaries swapped");
  assert.equal(userCapBlocksTrade(5000, 100, 400), false, "over the line and shedding salary");
  assert.equal(userCapBlocksTrade(2000, 100, 0), false, "adds salary but still ends under the line");
});

test("userCapBlocksTrade: the boundary is exact", () => {
  assert.equal(userCapBlocksTrade(SEASON_APRON - 100, 100, 0), false, "ending exactly on the line is allowed");
  assert.equal(userCapBlocksTrade(SEASON_APRON - 100, 101, 0), true, "one over is not");
  assert.equal(userCapBlocksTrade(SEASON_APRON - 99, 101, 1), true, "a net +100 from one dollar higher lands one over the line");
});

test("executeTrade: a user over the hard cap CAN make a trade that cuts its payroll (the case that was refused)", () => {
  const st = overCapUserFixture();
  const before = teamPayroll(st.teams.USER);
  const res = executeTrade(st, { giveIds: ["whale"], wantIds: ["cheap"], cpuTeamId: "CPU" });
  assert.equal(res.ok, true, res.reason);
  assert.equal(teamPayroll(st.teams.USER), before - 1400);
});

test("executeTrade: a user over the hard cap still CANNOT take on more salary", () => {
  const st = overCapUserFixture();
  const res = executeTrade(st, { giveIds: ["role"], wantIds: ["mid"], cpuTeamId: "CPU" });
  assert.equal(res.ok, false);
  assert.match(res.reason, /hard cap|硬帽/);
});

function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test("proposals: every offer made to a user over the hard cap can actually be accepted (100 random leagues)", () => {
  const rand = lcg(459);
  const pick = (lo, hi) => Math.floor(lo + rand() * (hi - lo + 1));
  let offered = 0;
  const failures = [];
  for (let n = 0; n < 100; n++) {
    const userSalaries = Array.from({ length: pick(9, 12) }, () => pick(250, 420));
    const cpuSalaries = Array.from({ length: pick(10, 13) }, () => pick(0, 400));
    const st = {
      year: 1994, dayIndex: 20, phase: "regular", userTeamId: "USER",
      teams: {
        USER: { name: "我方", players: userSalaries.map((sal, i) => player(i === 0 ? "star" : `u${i}`, i === 0 ? 86 : pick(55, 80), sal)) },
        CPU: { name: "对手", players: cpuSalaries.map((sal, i) => player(`c${i}`, pick(45, 90), sal)) },
      },
      playerSeason: { "USER:star": { stats: { gp: 10, pts: 220, plusMinus: 30 } } },
      tradeLog: [], draftAssets: [],
    };
    assert.ok(teamPayroll(st.teams.USER) > SEASON_APRON, "every user in the sweep starts over the hard cap");
    st.tradeProposals = generateTradeProposals(st);
    for (const proposal of st.tradeProposals) {
      offered++;
      const res = acceptTradeProposal(structuredClone(st), proposal.id);
      if (!res.ok) failures.push(`league ${n}: ${res.reason}`);
    }
  }
  assert.ok(offered > 10, `the sweep must actually exercise offers (got ${offered})`);
  assert.deepEqual(failures, []);
});
