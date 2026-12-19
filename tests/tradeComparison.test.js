import test from "node:test";
import assert from "node:assert/strict";
import { buildTradeComparison, renderTradeComparisonHtml } from "../js/engine/tradeComparison.js";

function player(id, ovr, salary = 100) {
  return { id, name: id, ovr2k: ovr, ratingSource: "anchor", salary };
}

function seasonFixture() {
  return {
    year: 1995,
    userTeamId: "USER",
    teams: {
      USER: { players: [player("star", 86, 200), player("bench", 70, 60)] },
    },
    tradeProposals: [
      {
        fromTeamId: "CPU",
        fromTeamName: "对手",
        giveIds: ["star"],
        receivePlayers: [player("incoming", 83, 150)],
        offerPicks: [{ year: 1996, round: 1 }],
      },
    ],
    freeAgents: [player("fa-good", 75, 90), player("fa-cheap", 68, 40)],
  };
}

const helpers = {
  salaryOf: (p) => p.salary,
  overallOf: (p) => p.ovr2k,
};

test("comparison includes keep, an existing inbound trade offer, and best cut-and-sign option", () => {
  const st = seasonFixture();
  const comparison = buildTradeComparison(st, "star", helpers);
  assert.equal(comparison.keep.salaryDelta, 0);
  assert.equal(comparison.trade.partnerTeamName, "对手");
  assert.equal(comparison.trade.ovrDelta, 83 - 86);
  assert.ok(comparison.trade.pickValue > 0);
  assert.equal(comparison.trade.netValueDelta, comparison.trade.ovrDelta + comparison.trade.pickValue);
  assert.match(renderTradeComparisonHtml(comparison), /综合价值变化/);
  assert.equal(comparison.cutSign.freeAgentName, "fa-good");
});

test("player with no inbound proposal gets an explicit no-offer message instead of a fabricated trade", () => {
  const st = seasonFixture();
  const comparison = buildTradeComparison(st, "bench", helpers);
  assert.equal(comparison.trade, null);
  const html = renderTradeComparisonHtml(comparison);
  assert.match(html, /没有收到主动交易请求/);
});

test("comparison never mutates roster, free agents, or proposals", () => {
  const st = seasonFixture();
  buildTradeComparison(st, "star", helpers);
  assert.equal(st.teams.USER.players.length, 2);
  assert.equal(st.freeAgents.length, 2);
  assert.equal(st.tradeProposals.length, 1);
});

test("a picks-only proposal compares as picks, not NaN OVR (B258)", () => {
  const st = seasonFixture();
  st.tradeProposals = [
    {
      fromTeamId: "REB",
      fromTeamName: "重建队",
      giveIds: ["star"],
      wantIds: [],
      receivePlayers: [],
      offerPicks: [{ year: 1996, round: 1 }, { year: 1996, round: 2 }],
      askPickIds: [],
    },
  ];
  const comparison = buildTradeComparison(st, "star", helpers);
  assert.ok(Number.isFinite(comparison.trade.ovrDelta), "ovrDelta must not be NaN");
  assert.equal(comparison.trade.ovrDelta, -86, "no player comes back, so the full OVR leaves");
  assert.ok(Number.isFinite(comparison.trade.netValueDelta));
  assert.equal(comparison.trade.netValueDelta, comparison.trade.ovrDelta + comparison.trade.pickValue);
  assert.equal(comparison.trade.salaryDelta, -200);
  assert.match(comparison.trade.note, /选秀权/);
  assert.doesNotMatch(comparison.trade.note, /换回\s+\+/);
  assert.doesNotMatch(renderTradeComparisonHtml(comparison), /NaN/);
});

test("picks the CPU asks from the user count against the net value (B258)", () => {
  const st = seasonFixture();
  st.tradeProposals[0].askPickIds = ["USER-r2-1996"];
  const comparison = buildTradeComparison(st, "star", helpers);
  assert.ok(comparison.trade.askPickValue > 0);
  assert.equal(
    comparison.trade.netValueDelta,
    comparison.trade.ovrDelta + comparison.trade.pickValue - comparison.trade.askPickValue,
  );
  assert.match(comparison.trade.note, /另送出 1 个选秀权/);
  assert.doesNotMatch(renderTradeComparisonHtml(comparison), /NaN/);
});

test("an old saved proposal without receivePlayers/offerPicks does not crash the comparison (B258)", () => {
  const st = seasonFixture();
  st.tradeProposals = [{ fromTeamId: "CPU", fromTeamName: "对手", giveIds: ["star"] }];
  const comparison = buildTradeComparison(st, "star", helpers);
  assert.ok(Number.isFinite(comparison.trade.ovrDelta));
  assert.ok(Number.isFinite(comparison.trade.netValueDelta));
  assert.doesNotMatch(renderTradeComparisonHtml(comparison), /NaN/);
});
