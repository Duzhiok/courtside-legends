import test from "node:test";
import assert from "node:assert/strict";
import {
  acceptTradeProposal,
  counterTradeProposal,
  ensureTradeProposals,
  generateTradeProposals,
} from "../js/engine/tradeProposals.js";

// B258 finding 3: live proposals reserved offerPicks across offers but not
// askPickIds, so two offers could demand the same user pick; accepting the
// second then bounced in executeTrade. Ask picks must be reserved the same
// way, including round-2 revisions and stale saved offers.

function player(id, ovr, salary = 100) {
  return { id, name: id, season: 1994, ovr2k: ovr, ratingSource: "anchor", salary, age: ovr < 80 ? 22 : 28 };
}

function cpuTeam(prefix) {
  return [player(`${prefix}-star`, 83, 150), player(`${prefix}-prospect`, 70, 35),
    ...Array.from({ length: 7 }, (_, i) => player(`${prefix}${i}`, 79, 45))];
}

function seasonFixture() {
  return {
    year: 1994,
    dayIndex: 20,
    phase: "regular",
    userTeamId: "USER",
    teams: {
      USER: { name: "You", players: [player("star", 86, 160), player("star2", 85, 160),
        ...Array.from({ length: 7 }, (_, i) => player(`u${i}`, 70, 50))] },
      CPU: { name: "Rivals", players: cpuTeam("c") },
      CPU2: { name: "Rivals2", players: cpuTeam("d") },
    },
    playerSeason: {
      "USER:star": { stats: { gp: 10, pts: 220, plusMinus: 30 } },
      "USER:star2": { stats: { gp: 10, pts: 210, plusMinus: 30 } },
    },
    tradeLog: [],
    draftAssets: [],
  };
}

const allAskIds = (proposals) => proposals.flatMap((p) => p.askPickIds || []);

test("two live proposals never ask for the same user pick, and both can be accepted", () => {
  const st = seasonFixture();
  const proposals = generateTradeProposals(st, 3, "en");
  assert.equal(proposals.length, 2, "both stars draw an offer");
  assert.ok(proposals.every((p) => p.askPickIds.length === 1), "each overpaying package asks for a pick");
  const asked = allAskIds(proposals);
  assert.equal(new Set(asked).size, asked.length, `ask picks are distinct across offers: ${asked}`);
  assert.deepEqual(asked, ["USER-r2-1994", "USER-r2-1995"], "the second offer asks for the next 2nd-rounder");

  const stored = ensureTradeProposals(st, "en");
  for (const proposal of [...stored]) {
    assert.equal(acceptTradeProposal(st, proposal.id, "en").ok, true, `accepting ${proposal.id} does not bounce`);
  }
});

test("saved proposals that double-ask one pick are refreshed, not dangled", () => {
  const st = seasonFixture();
  const stored = ensureTradeProposals(st, "en");
  assert.equal(stored.length, 2);
  // An old save from before ask reservation: both offers demand the same pick.
  stored[1].askPickIds = [...stored[0].askPickIds];
  const refreshed = ensureTradeProposals(st, "en");
  const asked = allAskIds(refreshed);
  assert.equal(new Set(asked).size, asked.length, `refreshed offers do not double-ask: ${asked}`);
});

test("a round-2 harden revision does not ask for a pick another live offer already asks for", () => {
  const st = seasonFixture();
  const stored = ensureTradeProposals(st, "en");
  assert.equal(stored.length, 2);
  // Round 1 of the first offer asks for no pick; the other live offer already
  // asks for the nearest 2nd-rounder, which a harden revision would grab.
  stored[0].askPickIds = [];
  stored[1].askPickIds = ["USER-r2-1994"];
  const countered = counterTradeProposal(st, stored[0].id, "en");
  assert.equal(countered.ok, true);
  assert.equal(countered.proposal.round, 2);
  const asked = allAskIds(st.tradeProposals);
  assert.equal(new Set(asked).size, asked.length, `live offers do not double-ask after counter: ${asked}`);
  assert.deepEqual(countered.proposal.askPickIds, ["USER-r2-1995"], "the revision asks for the next 2nd-rounder");
});
