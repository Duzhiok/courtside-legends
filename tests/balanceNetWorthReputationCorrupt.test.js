import test from "node:test";
import assert from "node:assert/strict";
import {
  COACH_PERK_LINES, GROWTH_AGE_TABLE, HOUSE_TIERS, INVESTMENT_ASSET_CLASSES,
  LEGACY_TIER_MIN, PROPHECY_HIT, PROPHECY_MISS,
  REPUTATION_BAD_SEASON, REPUTATION_GOOD_SEASON, REPUTATION_WINNING_SEASON,
} from "../js/career/balance.js";
import { netWorthLine, netWorthReadout } from "../js/career/netWorth.js";
import { seasonReputationDelta, settleSeasonReputation } from "../js/career/reputation.js";

// B353: fallback code-review rotation over balance.js / netWorth.js /
// reputation.js. Pure corrupt-input guards: valid input unchanged, corrupt
// input falls back to existing default/empty/refusal shapes, and no money,
// result or reputation is ever fabricated.

const goodHistory = [{ year: 1995, teamId: "A", record: { w: 55, l: 27 }, championId: "B" }];
const rootWith = (history, log, reputation = 50) => ({
  coach: { reputation, perks: {} },
  leagueCareer: { management: { seasonHistory: history } },
  story: { eventLog: log },
});

test("anchor: valid inputs behave as before", () => {
  assert.equal(seasonReputationDelta({ record: { w: 55, l: 27 } }), REPUTATION_GOOD_SEASON);
  assert.equal(seasonReputationDelta({ record: { w: 0, l: 0 } }), REPUTATION_WINNING_SEASON,
    "empty record is average by design (pinned in reputation.test.js)");
  const settled = settleSeasonReputation(rootWith(goodHistory, []));
  assert.equal(settled.coach.reputation, 50 + REPUTATION_GOOD_SEASON);
  assert.equal(settleSeasonReputation(settled), settled, "idempotent per season");
  const readout = netWorthReadout({ housing: "mansion", cash: 42 }, null);
  assert.equal(readout.hasCareer, true);
  assert.equal(readout.total, HOUSE_TIERS.mansion.cost + 42);
  assert.match(netWorthLine(readout), /豪宅 ¤150/);
  assert.equal(HOUSE_TIERS.apartment.cost, 20);
});

test("seasonReputationDelta: corrupt record/champion never fabricates a band or a title", () => {
  assert.equal(seasonReputationDelta(null), REPUTATION_WINNING_SEASON, "null arg reads as the empty record");
  assert.equal(seasonReputationDelta({ record: { w: "60", l: "40" } }), REPUTATION_WINNING_SEASON,
    "string wins/losses are not concatenated into a fabricated bad season");
  assert.equal(seasonReputationDelta({ record: { w: 10, l: -5 } }), REPUTATION_WINNING_SEASON,
    "negative losses do not fabricate a 1.000 good season");
  assert.equal(seasonReputationDelta({ record: { w: Infinity, l: 0 } }), REPUTATION_WINNING_SEASON);
  assert.equal(seasonReputationDelta({ record: { w: 20, l: 62 }, champion: "false" }), REPUTATION_BAD_SEASON,
    "champion only counts as boolean true, never a truthy string");
});

test("settleSeasonReputation: corrupt log/history/story refuses instead of throwing or fabricating", () => {
  const badLog = rootWith(goodHistory, "x");
  assert.equal(settleSeasonReputation(badLog), badLog, "non-array eventLog: refusal, log not silently dropped");
  const withNullEntry = settleSeasonReputation(rootWith(goodHistory, [null]));
  assert.equal(withNullEntry.coach.reputation, 50 + REPUTATION_GOOD_SEASON, "null log entries are skipped");
  const badLast = rootWith(["x"], []);
  assert.equal(settleSeasonReputation(badLast), badLast, "a non-object history entry settles nothing");
  const nanYear = rootWith([{ year: NaN, teamId: "A", record: { w: 55, l: 27 }, championId: "B" }], []);
  assert.equal(settleSeasonReputation(nanYear), nanYear,
    "NaN year can never match its settled marker, so settling would double-pay every run");
  const badStory = { ...rootWith(goodHistory, []), story: "x" };
  assert.equal(settleSeasonReputation(badStory), badStory, "a string story is not deformed into an object");
});

test("settleSeasonReputation: corrupt stored reputation never writes NaN/Infinity back", () => {
  for (const reputation of [NaN, "abc", "50"]) {
    const out = settleSeasonReputation(rootWith(goodHistory, [], reputation));
    assert.equal(out.coach.reputation, REPUTATION_GOOD_SEASON, `reputation ${String(reputation)} reads as the 0 default`);
    assert.equal(out.story.eventLog.at(-1).from, 0);
  }
  const inf = settleSeasonReputation(rootWith(goodHistory, [], Infinity));
  assert.equal(inf.coach.reputation, REPUTATION_GOOD_SEASON, "Infinity reads as the 0 default like NaN");
  assert.equal(inf.story.eventLog.at(-1).delta, REPUTATION_GOOD_SEASON, "no -Infinity delta in the log");
  const over = settleSeasonReputation(rootWith(goodHistory, [], 150));
  assert.equal(over.story.eventLog.at(-1).from, 100, "stored reputation clamps into 0-100 before settling");
});

test("netWorth: corrupt coach/leg shapes fabricate no career and no legs", () => {
  const arrayCoach = netWorthReadout([], null);
  assert.equal(arrayCoach.hasCareer, false, "an array is not a coach profile");
  assert.equal(arrayCoach.house, null);
  assert.equal(arrayCoach.cash, null);
  const line = netWorthLine({ house: "x", furniture: { count: 0, value: 0 }, cash: "x", total: 0 });
  assert.equal(line, "净资产：¤0（家具 ¤0）", "truthy non-object legs are omitted, not shown as ¤0 legs");
});

test("balance: exported tuning tables are frozen against pollution", () => {
  for (const table of [
    COACH_PERK_LINES, HOUSE_TIERS, HOUSE_TIERS.mansion, INVESTMENT_ASSET_CLASSES,
    INVESTMENT_ASSET_CLASSES[2012], INVESTMENT_ASSET_CLASSES[2012][0],
    LEGACY_TIER_MIN, GROWTH_AGE_TABLE, GROWTH_AGE_TABLE[0], PROPHECY_HIT, PROPHECY_MISS,
  ]) assert.ok(Object.isFrozen(table));
  assert.throws(() => { HOUSE_TIERS.mansion.cost = 1; }, TypeError);
  assert.equal(HOUSE_TIERS.mansion.cost, 150);
});
