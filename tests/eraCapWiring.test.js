/**
 * B459 slice 6: every place that asks "what is the cap?" gets the SAME answer from the season it is asked about -- the era limits for a franchise career,
 * the shipped ones for anything unstamped -- so a screen can never show one number while the market enforces another.
 * Fixture year 2031: era cap/hard cap/CPU line 2800/3220/3290; shipped 2000/2300/2350.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cpuCapBlocksTrade, executeTrade, payrollSummary, signFreeAgent, teamPayroll, userCapBlocksTrade } from "../js/engine/seasonMarket.js";
import { LEGACY_SALARY_LIMITS, MINIMUM_DEAL, SALARY_POLICY_ERA, capBlocksTrade, salaryLimits, signingRefusal } from "../js/engine/salaryRules.js";
import { capRefusal } from "../js/career/freeAgency.js";
import { hubHeading } from "../js/ui/seasonHubView.js";
import { card } from "./helpers/lockerRoomFixture.js";
import { league } from "./helpers/freeAgencyFixture.js";

/** A franchise-career season whose user club (T3, ten men) carries `payroll`, with one man on the shelf asking `ask`; `era:false` takes the stamp off. */
function market({ payroll, ask = 120, era = true }) {
  const st = structuredClone(league().season);
  for (const p of st.teams.T3.players) p.salary = payroll / st.teams.T3.players.length;
  st.freeAgents = [{ ...card("shelf", 70), salary: ask }];
  if (!era) delete st.salaryPolicy;
  return st;
}

test("the fixture is what the tests assume: a stamped 2031 franchise season, and the same season unstamped", () => {
  assert.deepEqual([salaryLimits(market({ payroll: 0 })).cap, salaryLimits(market({ payroll: 0 })).apron, salaryLimits(market({ payroll: 0 })).cpuLine], [2800, 3220, 3290]);
  assert.equal(salaryLimits(market({ payroll: 0, era: false })), LEGACY_SALARY_LIMITS);
});

test("signing from the shelf: the hard cap is the era hard cap, and without the stamp the old one", () => {
  const roomy = market({ payroll: 2500 });
  assert.equal(signFreeAgent(roomy, "shelf", "en").ok, true, "2500 + 120 is far under the era hard cap 3220");
  const old = market({ payroll: 2500, era: false });
  const refused = signFreeAgent(old, "shelf", "en");
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /hard cap 2300/, "the same club in an unstamped season is over the shipped 2300");
  const full = signFreeAgent(market({ payroll: 3200 }), "shelf", "en");
  assert.equal(full.ok, false);
  assert.match(full.reason, /hard cap 3220/, "the refusal names the era number, not 2300");
});

test("signing from the shelf: over the era soft cap only a minimum deal goes through", () => {
  const over = market({ payroll: 2800, ask: 150 });
  const refused = signFreeAgent(over, "shelf", "en");
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /soft cap 2800/);
  assert.equal(signFreeAgent(market({ payroll: 2800, ask: 80 }), "shelf", "en").ok, true, "a deal under 90 is still allowed");
  assert.equal(signFreeAgent(market({ payroll: 2500, ask: 150 }), "shelf", "en").ok, true, "2500 is under the era soft cap, though over the shipped 2000");
});

test("the career free-agent window refuses on the same limits", () => {
  const era = market({ payroll: 2500 });
  const old = market({ payroll: 2500, era: false });
  assert.equal(capRefusal(era.teams.T3, 120, salaryLimits(era)), null);
  assert.equal(capRefusal(old.teams.T3, 120, salaryLimits(old)), "apron");
  assert.equal(capRefusal(old.teams.T3, 120), "apron", "no limits passed: the shipped ones");
});

test("a trade is held to the era hard cap on the user's side, and the number in the refusal is the era one", () => {
  const trade = (era) => {
    const st = market({ payroll: 2500, era });
    st.teams.T0.players[0].salary = 400; // user sends a 250 man, takes a 400 man: payroll 2650
    return executeTrade(st, { giveIds: ["T3-p9"], wantIds: ["T0-p0"], cpuTeamId: "T0", lang: "en" });
  };
  assert.match(trade(false).reason, /hard cap 2300/);
  assert.doesNotMatch(trade(true).reason || "", /hard cap/, "2650 fits under the era hard cap, so the cap is not why it is refused or accepted");
});

test("the pure rules take the season's limits, and fall back to the shipped ones", () => {
  const era = salaryLimits({ year: 2023, salaryPolicy: SALARY_POLICY_ERA });
  assert.equal(userCapBlocksTrade(2500, 300, 0), true);
  assert.equal(userCapBlocksTrade(2500, 300, 0, era), false);
  assert.equal(userCapBlocksTrade(3000, 300, 0, era), true, "3300 is over the era hard cap 3220");
  assert.equal(cpuCapBlocksTrade(2900, 300, 0), true);
  assert.equal(cpuCapBlocksTrade(2900, 300, 0, era), false, "3200 is under the era CPU line 3290");
  assert.equal(cpuCapBlocksTrade(3000, 300, 0, era), true, "3300 is over it");
  assert.equal(cpuCapBlocksTrade(3000, 300, 300, era), false, "a swap that does not raise the payroll is never refused");
});

test("the payroll summary and the hub heading read the same limits the market enforces", () => {
  for (const era of [true, false]) {
    const st = market({ payroll: 2500, era });
    const limits = salaryLimits(st);
    const pay = payrollSummary(st.teams.T3, limits);
    assert.deepEqual([pay.cap, pay.apron, pay.space, pay.overCap], [limits.cap, limits.apron, limits.cap - teamPayroll(st.teams.T3), era ? false : true]);
    const heading = hubHeading({ ...st, mode: "fresh" }, { you: st.teams.T3, pay, lang: "en" });
    assert.ok(heading.metaParts.some((part) => part.includes(`/${limits.cap}`)), `the heading shows the ${limits.cap} cap`);
  }
  assert.equal(payrollSummary(market({ payroll: 2500 }).teams.T3).cap, 2000, "no limits passed: the shipped ones");
});

test("no consumer outside the season-draft setup and the definitions still reads a shipped cap constant", () => {
  const files = [
    "js/engine/tradeProposals.js", "js/engine/tradeComparison.js", "js/career/freeAgency.js", "js/modes/careerFreeAgency.js",
    "js/modes/careerContracts.js", "js/modes/careerLockerRoom.js", "js/ui/seasonHubView.js", "js/ui/seasonMarketView.js",
  ];
  for (const file of files) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\b(SEASON_SALARY_CAP|SEASON_APRON|CPU_PAYROLL_LINE|CPU_APRON_SLACK)\b/, `${file} must ask salaryLimits(st), not a constant`);
  }
});

// B459 slice 6: the signing rule is asked in three places (the market's signFreeAgent, the career free-agency desk's capRefusal, the market's buttons) and the
// trade direction rule in two (user, CPU). Each is ONE function now; the reference below is the rule as it was written out in each place before.
const oldSigning = (pay, sal, limits) => (pay + sal > limits.apron ? "apron" : pay >= limits.cap && sal > 90 ? "cap" : null);

test("the signing rule: signFreeAgent, capRefusal and signingRefusal agree with the old wording on every (payroll, price), era and shipped caps, at every boundary", () => {
  const payrolls = [0, 1800, 1999, 2000, 2001, 2210, 2290, 2300, 2500, 2799, 2800, 2801, 3129, 3130, 3131, 3220, 3400];
  const asks = [25, 89, 90, 91, 100, 190, 400];
  let refused = 0;
  for (const era of [true, false]) {
    for (const payroll of payrolls) {
      for (const ask of asks) {
        const st = market({ payroll, ask, era });
        const limits = salaryLimits(st);
        const pay = teamPayroll(st.teams.T3);
        const expected = oldSigning(pay, ask, limits);
        const label = `${era ? "era" : "shipped"} payroll ${pay} ask ${ask}`;
        assert.equal(signingRefusal(pay, ask, limits), expected, label);
        assert.equal(capRefusal(st.teams.T3, ask, limits), expected, `${label} (capRefusal)`);
        const signed = signFreeAgent(st, "shelf", "en");
        assert.equal(signed.ok, expected === null, `${label} (signFreeAgent)`);
        if (expected === "apron") assert.match(signed.reason, /hard cap/, label);
        if (expected === "cap") assert.match(signed.reason, new RegExp(`soft cap ${limits.cap}.*¤${MINIMUM_DEAL}`), label);
        refused += expected ? 1 : 0;
      }
    }
  }
  assert.ok(refused > 20 && refused < 2 * payrolls.length * asks.length - 20, `the grid has both answers (${refused} refused)`);
});

test("the direction rule is one function: user = hard cap, CPU = its own line, a salary-neutral or salary-cutting trade is never blocked", () => {
  for (const limits of [LEGACY_SALARY_LIMITS, salaryLimits(market({ payroll: 0 }))]) {
    for (const payroll of [0, limits.apron - 100, limits.apron, limits.cpuLine - 1, limits.cpuLine + 500]) {
      for (const [takes, sends] of [[0, 0], [100, 0], [101, 1], [300, 300], [50, 400], [400, 100]]) {
        const oldRule = (line) => takes > sends && payroll - sends + takes > line;
        assert.equal(userCapBlocksTrade(payroll, takes, sends, limits), oldRule(limits.apron));
        assert.equal(cpuCapBlocksTrade(payroll, takes, sends, limits), oldRule(limits.cpuLine));
        assert.equal(capBlocksTrade(payroll, takes, sends, 1234), oldRule(1234));
      }
    }
  }
});
