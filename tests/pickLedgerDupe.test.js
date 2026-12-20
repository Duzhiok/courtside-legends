// B264 (B258 finding 6): duplicate pick tokens in a corrupted/stale save.
//
// Legacy invented sweeteners live as stored tokens, so a duplicated entry made
// picksHeldBy return the same pick twice -- and executeTrade's handOver filters
// stored tokens by id (removing every copy) while adding one, silently
// destroying the second copy the UI had shown. Separately, adoptPooledTokens
// let a ROUND-1 ownership entry block adoption of a round-2 token, and
// duplicate round-2 tokens in two pools resolved last-writer-wins while
// round-1 duplicates already resolved first-writer-wins.
import test from "node:test";
import assert from "node:assert/strict";
import { executeTrade, teamDraftAssets } from "../js/engine/seasonMarket.js";
import { pickOwnerOf } from "../js/engine/pickLedger.js";

const IDS = ["USER", "AAA", "BBB", "CCC"];

function player(id) {
  return { id, name: id, season: 2024, ovr2k: 66, ratingSource: "anchor", salary: 60, age: 27 };
}

function fixture(extra = {}) {
  const roster = (prefix) => Array.from({ length: 10 }, (_, i) => player(`${prefix}${i}`));
  return {
    year: 2024,
    dayIndex: 10,
    phase: "regular",
    userTeamId: "USER",
    league: { teamIds: IDS },
    teams: Object.fromEntries(IDS.map((id) => [id, { id, name: id, players: roster(id) }])),
    standings: Object.fromEntries(IDS.map((id, i) => [id, { w: 20 + i * 10, l: 62 - i * 10, pf: 8000, pa: 8100 }])),
    tradeLog: [],
    ...extra,
  };
}

const sweetener = () => ({ id: "2024-USER-incoming-1", year: 2025, round: 1, source: "trade", protection: "lottery-protected" });
const copiesOf = (st, id) => IDS.flatMap((t) => teamDraftAssets(st, t)).filter((p) => p.id === id).length;

test("a duplicated legacy sweetener token is held once, not twice", () => {
  const st = fixture();
  st.draftAssets = [sweetener(), sweetener()];
  const mine = teamDraftAssets(st, "USER");
  assert.equal(mine.filter((p) => p.id === "2024-USER-incoming-1").length, 1);
  assert.equal(mine.length, 7, "six calendar picks plus the one sweetener");
});

test("trading a duplicated legacy token conserves the one copy shown", () => {
  const st = fixture();
  st.draftAssets = [sweetener(), sweetener()];
  assert.equal(copiesOf(st, "2024-USER-incoming-1"), 1, "one copy league-wide before the trade");
  const res = executeTrade(st, {
    givePickIds: ["2024-USER-incoming-1"],
    wantPickIds: ["AAA-r2-2024"],
    cpuTeamId: "AAA",
    acceptedProposal: true,
  });
  assert.equal(res.ok, true, res.reason);
  assert.equal(copiesOf(st, "2024-USER-incoming-1"), 1, "still exactly one copy after");
  assert.equal(teamDraftAssets(st, "AAA").filter((p) => p.id === "2024-USER-incoming-1").length, 1, "and AAA holds it");
  assert.equal(teamDraftAssets(st, "USER").filter((p) => p.id === "2024-USER-incoming-1").length, 0);
});

test("a round-1 ownership entry does not block adopting a round-2 token", () => {
  const st = fixture();
  // Old save: USER's 2026 first was traded to AAA (ledger knows), and USER's
  // 2026 second sits in BBB's pool as a token (ledger does not know yet).
  st.pickOwnership = { 2026: { USER: "AAA" } };
  st.teams.BBB.draftAssets = [{ id: "USER-r2-2026", year: 2026, round: 2, protection: "unprotected", source: "own" }];
  teamDraftAssets(st, "USER"); // triggers the one-time adoption
  assert.equal(pickOwnerOf(st, { sourceTeamId: "USER", year: 2026, round: 1 }), "AAA", "round 1 stays with AAA");
  assert.equal(pickOwnerOf(st, { sourceTeamId: "USER", year: 2026, round: 2 }), "BBB", "round 2 token is honoured");
});

test("duplicate round-2 tokens in two pools resolve first-writer-wins, like round 1", () => {
  const st = fixture();
  const token = () => ({ id: "USER-r2-2026", year: 2026, round: 2, protection: "unprotected", source: "own" });
  st.teams.AAA.draftAssets = [token()];
  st.teams.BBB.draftAssets = [token()];
  teamDraftAssets(st, "USER");
  assert.equal(pickOwnerOf(st, { sourceTeamId: "USER", year: 2026, round: 2 }), "AAA", "the first holder processed wins");
});

test("a known round-2 ownership entry still wins over a stray token", () => {
  const st = fixture();
  st.pickOwnershipR2 = { 2026: { USER: "CCC" } };
  st.teams.BBB.draftAssets = [{ id: "USER-r2-2026", year: 2026, round: 2, protection: "unprotected", source: "own" }];
  teamDraftAssets(st, "USER");
  assert.equal(pickOwnerOf(st, { sourceTeamId: "USER", year: 2026, round: 2 }), "CCC");
});

test("duplicate round-1 tokens in two pools still resolve first-writer-wins", () => {
  const st = fixture();
  const token = () => ({ id: "USER-r1-2026", year: 2026, round: 1, protection: "lottery-protected", source: "own" });
  st.teams.AAA.draftAssets = [token()];
  st.teams.BBB.draftAssets = [token()];
  teamDraftAssets(st, "USER");
  assert.equal(pickOwnerOf(st, { sourceTeamId: "USER", year: 2026, round: 1 }), "AAA");
});
