/**
 * B459 slice 2, wired: in a career built with the contract rule, a CPU club whose re-signings would carry its payroll past the CPU line lets the worst
 * value-for-money ones walk (the free-agent market), while a club under the line re-signs everyone who stays.
 *
 * B459 slice 4 (the renewal exception): the user's club gets the same rule against the HARD cap instead of the CPU line, at the price each man's character
 * asks, and the panel (contractBoard) and the rollover read the same answer.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createLeagueCareer } from "../js/modes/leagueCareer.js";
import { rookieContractForPick } from "../js/engine/leagueDraft.js";
import { contractBoard, letPayrollWalk, startRollover } from "../js/modes/careerContracts.js";
import { teamPayroll } from "../js/engine/seasonMarket.js";
import { card } from "./helpers/lockerRoomFixture.js";

const YEAR = 2030;
const IDS = ["A", "B", "C", "D"];
const deal = (c, yearsRemaining, salary) => ({ ...c, salary, contract: { kind: "standard", signedYear: YEAR - 2, salary, years: yearsRemaining + 2, yearsRemaining } });

/** 15 men: five core (90..82, mid-contract, `coreSalary` each) and ten rotation men (70..61) whose deals all end this season. */
const club = (id, coreSalary) => [
  ...[90, 88, 86, 84, 82].map((o, i) => deal(card(`${id}-core${i}`, o), 3, coreSalary)),
  ...Array.from({ length: 10 }, (_, i) => deal(card(`${id}-rot${i}`, 70 - i), 1, 100)),
];

/** `coreSalary` 600 puts A at 4000, past the era CPU line of 2030 (3290); `era:false` takes the policy stamp off, so the shipped line 2350 applies. */
function league({ coreSalary = 600, era = true } = {}) {
  const season = {
    v: 2, phase: "done", year: YEAR, mode: "modern", seed: 77, userTeamId: "B", customNames: {},
    league: { teamIds: IDS, eastIds: ["A", "B"], westIds: ["C", "D"], labels: Object.fromEntries(IDS.map((id) => [id, id])), confById: { A: "East", B: "East", C: "West", D: "West" } },
    teams: {
      A: { id: "A", name: "A", isCpu: true, players: club("A", coreSalary) }, // 5 x coreSalary + 1000
      B: { id: "B", name: "B", isCpu: false, players: club("B", coreSalary) }, // the user's club is just as rich: it must not be touched
      C: { id: "C", name: "C", isCpu: true, players: club("C", 150) }, // 750 + 1000 = 1750, well under
      D: { id: "D", name: "D", isCpu: true, players: club("D", 150) },
    },
    standings: Object.fromEntries(IDS.map((id) => [id, { w: 41, l: 41, pf: 8000, pa: 8000 }])),
    schedule: [], playerSeason: {}, resultsLog: [], tradeLog: [], freeAgents: [], awards: null,
    playoffs: { championId: "D", east: { series: [] }, west: { series: [] }, finals: { high: { id: "B" }, low: { id: "D" } } },
  };
  const career = createLeagueCareer({ kind: "franchise", careerId: "b459", season, contracts: true });
  if (!era) delete career.season.salaryPolicy;
  return career;
}

/** Who walks, by club: the expiring men `settle` returns no deal for. */
function walkers(career) {
  const rollover = startRollover(career);
  const out = {};
  for (const id of IDS) {
    out[id] = career.season.teams[id].players
      .filter((p) => p.contract.yearsRemaining === 1)
      .filter((p) => rollover.settle(p, { teamId: id, year: YEAR + 1, seed: 5 }) === null)
      .map((p) => p.bref);
  }
  return out;
}

test("a CPU club far over its line lets two men walk (down to 13) and picks the worst value, never a core man", () => {
  const career = league();
  assert.ok(teamPayroll(career.season.teams.A) > 3290, "past the era CPU line of 2030");
  const out = walkers(career);
  assert.equal(out.A.length, 2);
  assert.ok(out.A.every((bref) => bref.startsWith("A-rot")), "only rotation men");
  // Same price band: the lowest rated of the ten has the lowest rating per unit of salary, so he is first out.
  assert.ok(out.A.includes("A-rot9"));
});

test("a CPU club under the line re-signs everyone who stays", () => {
  const out = walkers(league());
  assert.deepEqual(out.C, []);
  assert.deepEqual(out.D, []);
});

test("the user's club far over the HARD cap lets the same two men go (down to 13), worst value first, never a core man", () => {
  const career = league();
  assert.ok(teamPayroll(career.season.teams.B) > 3220, "past the era hard cap of 2030 (3220)");
  const out = walkers(career);
  assert.equal(out.B.length, 2);
  assert.ok(out.B.every((bref) => bref.startsWith("B-rot")), "only rotation men");
  assert.ok(out.B.includes("B-rot9"));
});

// The rule reads the payroll AFTER the re-signings: in this fixture the ten expiring men (100 each today) ask about 1400 together, so it is today's payroll + ~400.
test("a re-signing may pass the SOFT cap: a user club whose payroll AFTER re-signing is between the soft (2800) and hard (3220) cap keeps everyone who stays", () => {
  const career = league({ coreSalary: 360 }); // 2800 today, about 3200 after the re-signings
  const payroll = teamPayroll(career.season.teams.B);
  assert.equal(payroll, 2800);
  const asks = contractBoard(career).expiring.reduce((sum, man) => sum + man.ask - man.salary, 0);
  assert.ok(payroll + asks > 2800 && payroll + asks <= 3220, `projected ${payroll + asks} is past the soft cap and not past the hard cap`);
  assert.deepEqual(walkers(career).B, []);
});

test("the user is held to the hard cap, the CPU to its own line: a projected payroll of about 3250 is past 3220 but under the CPU line 3290", () => {
  const career = league({ coreSalary: 370 }); // 2850 today, about 3250 after
  const out = walkers(career);
  assert.equal(out.B.length, 1, "one man is enough to get back under the hard cap");
  assert.deepEqual(out.A, [], "a CPU club with the same payroll and prices is still under its line");
});

test("the panel and the offseason agree: the men the board says will not be re-signed for payroll are the ones the rollover lets go", () => {
  const career = league();
  const board = contractBoard(career);
  const onBoard = board.expiring.filter((man) => man.stance.tags.includes("payroll")).map((man) => man.bref).sort();
  assert.deepEqual(onBoard, [...walkers(career).B].sort());
  assert.equal(board.hardCap, 3220);
  assert.ok(onBoard.length > 0);
});

test("a man's own price counts for the user's club, and not for a CPU club's (market price)", () => {
  const { season } = league();
  const entriesAt = (markup) => season.teams.B.players.filter((p) => p.contract.yearsRemaining === 1).map((player) => ({ player, stance: { stays: true, tags: [], reasons: [], markup } }));
  const walked = (entries, options) => { letPayrollWalk(season, "B", entries, options); return entries.filter((e) => !e.stance.stays).length; };
  // The loosest line at which market-price re-signings already need one man to go: scan down from a line nobody is held to (no guessing at the fixture's prices).
  let line = teamPayroll(season.teams.B) + 1000;
  while (walked(entriesAt(1), { line, priced: true }) === 0) line -= 1;
  assert.equal(walked(entriesAt(1), { line, priced: true }), 1);
  assert.equal(walked(entriesAt(1.5), { line, priced: true }), 2, "a dearer re-signing needs more room (capped by the roster minimum of 13)");
  assert.equal(walked(entriesAt(1.5), { line }), 1, "not priced (a CPU club): his character's markup is ignored");
});

// B459 slice 5: the draft happens before the rollover, so the rookies are already in the payroll the re-signing rule is held against.
test("a drafted rookie is counted: the same club that keeps everyone at 2800 must let a man go once a first-pick contract is on its books", () => {
  const career = league({ coreSalary: 360 });
  assert.deepEqual(walkers(career).B, []);
  const rookie = { ...card("B-rookie", 60), _rookie: true, salary: 0, contract: rookieContractForPick(1, 2030) };
  rookie.salary = rookie.contract.salary;
  career.season.teams.B.players.push(rookie);
  const out = walkers(career).B;
  assert.ok(out.length >= 1, "the first-pick money (190) pushed the projection past the hard cap");
  assert.ok(!out.includes("B-rookie"), "and the rookie himself is not the one who leaves (he is on a scale contract, not expiring)");
});

test("a career on the shipped caps (no era policy): the user is held to the shipped hard cap 2300", () => {
  const career = league({ coreSalary: 300, era: false }); // 2500
  assert.ok(walkers(career).B.length >= 1);
});

test("men who already leave by their own character count against the club's minimum: payroll never takes it below 13 on top of them", () => {
  const { season } = league();
  const entries = season.teams.A.players
    .filter((p) => p.contract.yearsRemaining === 1)
    .map((player, i) => ({ player, stance: { stays: i >= 3, tags: [], reasons: [] } })); // the first three walk by their own character
  letPayrollWalk(season, "A", entries);
  const walking = entries.filter((e) => !e.stance.stays).map((e) => e.player.bref);
  // 15 men, 3 already going = 12 left: the club is under its minimum of 13, so the payroll rule lets nobody else go.
  assert.deepEqual(walking, ["A-rot0", "A-rot1", "A-rot2"]);
  assert.ok(entries.every((e) => e.stance.stays || !e.stance.tags.includes("payroll")));
});

test("with one man already going, the payroll rule may let exactly one more go (15 - 1 - 1 = 13)", () => {
  const { season } = league();
  const entries = season.teams.A.players
    .filter((p) => p.contract.yearsRemaining === 1)
    .map((player, i) => ({ player, stance: { stays: i !== 0, tags: [], reasons: [] } }));
  letPayrollWalk(season, "A", entries);
  const byPayroll = entries.filter((e) => e.stance.tags.includes("payroll"));
  assert.equal(byPayroll.length, 1);
});

test("the line a club is held to is the season's: a payroll of 2500 is past the shipped line 2350 but well under the era line 3290", () => {
  const eraWalks = walkers(league({ coreSalary: 300 }));
  assert.deepEqual(eraWalks.A, [], "an era career: 1500 + 1000 = 2500 (re-signed prices a little more) stays under 3290, everyone who stays is re-signed");
  const shipped = walkers(league({ coreSalary: 300, era: false }));
  assert.equal(shipped.A.length, 2, "the same league without the era policy: 2500 is past 2350, two men walk");
});
