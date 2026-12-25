/**
 * B365: B364 residual corrupt-input guards for js/reborn/teamchange.js.
 * applyTransfer must not move him to a team outside the league he would join,
 * a huge finite trust must not carry past the trust ceiling, and
 * tradeCandidates/requestTrade corrupt opts/year/limit/timeline fall back to
 * the existing refusal shapes (TypeError like an invalid motive, the default
 * candidate count, an empty candidate list, a fresh timeline) instead of
 * coercing, deforming or throwing bare property errors. Valid inputs are
 * byte-identical (anchor test).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornState } from "../js/reborn/identity.js";
import { nextSeasonCard } from "../js/reborn/contract.js";
import * as TC from "../js/reborn/teamchange.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const hero = (seed = "trade-residual-1") => {
  const start = createRebornState(seed, ROWS);
  const year = start.player.seasonYear;
  const card = nextSeasonCard(start, { year: year + 1, players: ROWS });
  return { start, year, card };
};

test("anchor: valid inputs are unchanged", () => {
  assert.equal(TC.carriedTrust(100), 63);
  assert.equal(TC.carriedTrust(80), 53);
  const good = { player: { teamId: "AAA", coachTrust: 80, transfer: { year: 2025, to: "BOS" } } };
  assert.equal(TC.applyTransfer(good, 2025), true);
  assert.equal(good.player.teamId, "BOS");
  assert.equal(good.player.coachTrust, 53);
  const { start, year, card } = hero();
  assert.equal(TC.tradeCandidates(start, { players: ROWS, year, card, motive: "minutes", limit: 1 }).length, 1);
  assert.equal(TC.tradeCandidates(start, { players: ROWS, year, card, motive: "minutes", limit: 0 }).length, 0);
  const [pick] = TC.tradeCandidates(start, { players: ROWS, year, card, motive: "minutes" });
  const before = { year: year - 1, event: "season_start" };
  start.timeline = { events: [before] };
  const out = TC.requestTrade(start, { players: ROWS, year, card, motive: "minutes", to: pick.teamId });
  assert.equal(out.reborn.timeline.events.length, 2);
  assert.deepEqual(out.reborn.timeline.events[0], before);
});

test("carriedTrust: a huge finite trust carries no more than the trust ceiling", () => {
  assert.equal(TC.carriedTrust(1000), 63);
  assert.equal(TC.carriedTrust(1e9), 63);
  assert.equal(TC.carriedTrust(Number.MAX_SAFE_INTEGER), 63);
});

test("applyTransfer: a destination outside the joining season's league moves nobody", () => {
  for (const to of ["ZZZ", "NBA", "bos", " BOS"]) {
    const bad = { player: { teamId: "LAL", coachTrust: 80, transfer: { year: 2025, to } } };
    assert.equal(TC.applyTransfer(bad, 2025), false, `to=${to}`);
    assert.equal(bad.player.teamId, "LAL");
    assert.equal(bad.player.coachTrust, 80);
    assert.ok(bad.player.transfer, "the corrupt record is left in place, not silently deleted");
  }
  // CHA joins in 2005: a 2003 request would join the 2004 league (no CHA yet),
  // a 2004 request joins the 2005 league (CHA is in it).
  const early = { player: { teamId: "LAL", coachTrust: 80, transfer: { year: 2003, to: "CHA" } } };
  assert.equal(TC.applyTransfer(early, 2003), false);
  const joining = { player: { teamId: "LAL", coachTrust: 80, transfer: { year: 2004, to: "CHA" } } };
  assert.equal(TC.applyTransfer(joining, 2004), true);
  assert.equal(joining.player.teamId, "CHA");
  const fractional = { player: { teamId: "LAL", coachTrust: 80, transfer: { year: 2025.5, to: "BOS" } } };
  assert.equal(TC.applyTransfer(fractional, 2025.5), false);
});

test("tradeCandidates: corrupt year refuses like an invalid motive; corrupt limit/players/player fall back", () => {
  const { start, year, card } = hero("trade-residual-2");
  for (const badYear of [String(year), NaN, Infinity, year + 0.5, null]) {
    assert.throws(
      () => TC.tradeCandidates(start, { players: ROWS, year: badYear, card, motive: "minutes" }),
      /year is invalid/,
      `year=${String(badYear)}`,
    );
  }
  assert.throws(() => TC.tradeCandidates(start, null), TypeError);
  for (const limit of [-1, "1", NaN, 1.5, Infinity, null]) {
    assert.equal(
      TC.tradeCandidates(start, { players: ROWS, year, card, motive: "minutes", limit }).length,
      TC.CANDIDATES,
      `limit=${String(limit)}`,
    );
  }
  assert.deepEqual(TC.tradeCandidates(start, { players: "rows", year, card, motive: "minutes" }), []);
  assert.deepEqual(TC.tradeCandidates({ player: null }, { players: ROWS, year, card, motive: "minutes" }), []);
  assert.deepEqual(TC.tradeCandidates(null, { players: ROWS, year, card, motive: "minutes" }), []);
  assert.deepEqual(TC.tradeCandidates({ player: { teamId: 42 } }, { players: ROWS, year, card, motive: "minutes" }), []);
});

test("requestTrade: corrupt year/opts refuse; a corrupt timeline is rebuilt, never deformed", () => {
  const { start, year, card } = hero("trade-residual-3");
  const [pick] = TC.tradeCandidates(start, { players: ROWS, year, card, motive: "minutes" });
  assert.throws(() => TC.requestTrade(start, null), TypeError);
  assert.throws(
    () => TC.requestTrade(start, { players: ROWS, year: String(year), card, motive: "minutes", to: pick.teamId }),
    /year is invalid/,
  );
  for (const timeline of ["abc", 42, ["x"], { events: "abc" }, { events: 42 }, { events: { 0: "x" } }]) {
    const corrupt = structuredClone(start);
    corrupt.timeline = timeline;
    const out = TC.requestTrade(corrupt, { players: ROWS, year, card, motive: "minutes", to: pick.teamId });
    assert.equal(Array.isArray(out.reborn.timeline.events), true, `timeline=${JSON.stringify(timeline)}`);
    assert.equal(out.reborn.timeline.events.length, 1);
    assert.equal(out.reborn.timeline.events[0].to, pick.teamId);
  }
});
