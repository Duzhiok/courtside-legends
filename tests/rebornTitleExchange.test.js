// Player Reborn Playoffs v1, P4: a title is real evidence for the Jersey Exchange (and only real evidence), and the offseason carries on from it.
import test from "node:test";
import assert from "node:assert/strict";
import { rivalryLedger, recordRivalryMeetings } from "../js/reborn/rivalry.js";
import { acceptJerseyExchange, expireOffers, jerseyState, offersForGame } from "../js/collectibles/jerseyExchange.js";
import { EXCHANGE_RULES, evaluateExchangeCandidate, gameEvidenceFromReport, respectFromRival } from "../js/collectibles/jerseyEligibility.js";
import { rolloverSeason, settleContract } from "../js/reborn/contract.js";
import { buildSeason } from "../js/reborn/season.js";
import { rosterCards } from "../js/reborn/rosters.js";
import { ROWS } from "./helpers/rebornLeagueFixtures.js";
import { findPlayoffRun, unsettled } from "./helpers/rebornPlayoffRuns.js";

/**
 * A real GameSim playoff run that wins the title with him on court AND leaves exactly one keepsake offer for a rival he has met before (found by what it is, not by
 * a seed: see helpers/rebornPlayoffRuns.js; "tx-151" is only the hint that saves the scan, re-found 2026-12-19 after B240 AC8 targeted rotation moved every trajectory — tx-89 before it, which is now eliminated, and no clean run exists in tx-1..tx-150, so the scan budget alone could not find one; tx-151 is champion with him playing 17 title-game minutes and exactly one offer). Returns the state just before the title game, the title game's report and the final state.
 */
const keepsakeOffers = (before, report) => {
  const { state } = withRival(before, report);
  const ledger = rivalryLedger(state);
  const rivalry = recordRivalryMeetings(ledger, report);
  return offersForGame(jerseyState(state), { report, ledger: rivalry.ledger, rivalry }).created.length;
};
const cleanTitle = (r) => {
  try { return r.reborn.playoffs.status === "champion" && !!r.title && r.title.report.line.min > 0 && keepsakeOffers(r.title.before, r.title.report) === 1; } catch { return false; }
};
async function realTitleRun() {
  const r = await findPlayoffRun("title", { hint: "tx-151", accept: cleanTitle });
  return { before: r.title.before, report: r.title.report, reborn: r.reborn };
}

/** A rival the run already has: a man from the Finals opponent who really played in the title game, with three earlier meetings behind him. */
function withRival(state, report) {
  const opp = [...report.opponents].filter((o) => o.bref && o.min > 0).sort((a, b) => b.min - a.min)[0];
  const next = structuredClone(state);
  const ledger = rivalryLedger(next);
  const meeting = (n) => ({ gameId: `earlier-${n}`, year: 1997, game: n, won: n === 2, margin: 15, you: { pts: 6, gs: 6 }, rival: { pts: 12, gs: 11 } });
  ledger.rivals.push({ bref: opp.bref, name: opp.name, nameEn: opp.nameEn || opp.name, pos: opp.pos, team: opp.team || null, origin: "auto", reason: "repeated", since: { year: 1997, game: 1, gameId: "earlier-1" }, games: [1, 2, 3].map(meeting) });
  next.rivalries = ledger;
  return { state: next, opp };
}

test("the title game's real report carries the evidence a championship keepsake needs: settled, a title, a win, only men who really played", { timeout: 900000 }, async () => {
  const { before, report, reborn } = await realTitleRun();
  assert.equal(reborn.playoffs.status, "champion");
  assert.ok(report && before, "the run has a title game");
  const finals = reborn.playoffs.series.find((s) => s.id === "F");
  const oppId = finals.high === reborn.player.teamId ? finals.low : finals.high;
  const ev = gameEvidenceFromReport(report, rivalryLedger(before));
  assert.equal(ev.settled, true, "he was on court");
  assert.equal(ev.isChampionship, true);
  assert.equal(ev.won, true);
  assert.equal(ev.id, report.gameId);
  assert.equal(ev.year, 1997);
  assert.ok(ev.participants.length >= 5);
  const roster = new Set(rosterCards(ROWS, oppId, 1997).map((c) => c.bref));
  assert.ok(ev.participants.every((b) => roster.has(b)), "every participant is on the Finals opponent's real roster");
  assert.equal(report.opponents.filter((o) => o.bref && o.min > 0).length, ev.participants.length);
});

test("the title is what unlocks the keepsake: the same real game, a man he has met three times: offered with the title, nothing without it", { timeout: 900000 }, async () => {
  const { before, report } = await realTitleRun();
  const { state, opp } = withRival(before, report);
  const ledger0 = rivalryLedger(state);
  // The man with three earlier meetings is `opp`, whom withRival appends — not necessarily rivals[0]:
  // the run may already carry earlier rivals (after B240 AC3 moved the tx-89 trajectory it does, and
  // rivals[0] never played in the title game, so his reason reads NOT_A_PARTICIPANT, not LOW_RESPECT).
  const rival = ledger0.rivals.find((r) => r.bref === opp.bref);
  const respect = respectFromRival(rival);
  assert.ok(respect >= EXCHANGE_RULES.RESPECT_FLOOR && respect < EXCHANGE_RULES.MIN_RESPECT, `respect ${respect}: enough to be asked, not enough on its own`);

  const asOf = (rep) => { const rivalry = recordRivalryMeetings(ledger0, rep); return offersForGame(jerseyState(state), { report: rep, ledger: rivalry.ledger, rivalry }); };
  const withTitle = asOf(report);
  assert.equal(withTitle.created.length, 1);
  const offer = withTitle.created[0];
  assert.equal(offer.fromBref, opp.bref);
  assert.ok(offer.reasons.includes("CHAMPIONSHIP"));
  assert.equal(offer.gameId, report.gameId, "the offer names the game it comes from");
  assert.equal(offer.evidence.year, 1997);
  assert.equal(offer.evidence.won, true);
  assert.equal(offer.evidence.settled, true);
  assert.ok(offer.evidence.meetings >= 4, "the three before and the title game");

  const withoutTitle = asOf({ ...report, isChampionship: false });
  assert.equal(withoutTitle.created.length, 0, "a regular win over the same man at the same respect offers nothing");
  assert.equal(evaluateExchangeCandidate({ opponent: rival, game: { ...gameEvidenceFromReport(report, ledger0), isChampionship: false }, respect, meetings: 4 }).reason, "LOW_RESPECT");

  // accepting it: the jersey carries its provenance (game, player, season, result, reason)
  const accepted = acceptJerseyExchange(withTitle.state, offer.id);
  assert.equal(accepted.ok, true);
  const p = accepted.jersey.provenance;
  assert.equal(p.gameId, report.gameId);
  assert.equal(p.fromBref, opp.bref);
  assert.equal(p.year, 1997);
  assert.equal(p.won, true);
  assert.ok(p.reasons.includes("CHAMPIONSHIP"));
  assert.equal(acceptJerseyExchange(accepted.state, offer.id).duplicate, true, "accepting twice is a no-op");
});

test("no title evidence, no championship keepsake: not on court, not a participant, a lost game, or just not flagged", { timeout: 900000 }, async () => {
  const { before, report } = await realTitleRun();
  const { state } = withRival(before, report);
  const ledger0 = rivalryLedger(state);
  const offeredBrefs = (rep) => {
    const rivalry = recordRivalryMeetings(ledger0, rep);
    return offersForGame(jerseyState(state), { report: rep, ledger: rivalry.ledger, rivalry }).created.map((o) => o.fromBref);
  };
  assert.equal(offeredBrefs(report).length, 1, "the control: the real report does offer");
  const man = offeredBrefs(report)[0];
  assert.equal(offeredBrefs({ ...report, line: { ...report.line, min: 0 } }).length, 0, "he never got on court: an unsettled game");
  assert.equal(offeredBrefs({ ...report, opponents: report.opponents.filter((o) => o.bref !== man) }).includes(man), false, "the man did not play in it");
  assert.equal(offeredBrefs({ ...report, opponents: report.opponents.map((o) => (o.bref === man ? { ...o, min: 0 } : o)) }).includes(man), false, "he was on the roster but did not play");
  assert.equal(offeredBrefs({ ...report, gameId: null }).length, 0, "no game id, no evidence");
  const ledgerless = offersForGame(jerseyState(before), { report, ledger: rivalryLedger(before), rivalry: recordRivalryMeetings(rivalryLedger(before), report) });
  assert.equal(ledgerless.created.length, 0, "and a man the run never met is never invented: with the real ledger, this title game offers nothing");
});

test("a title game he did not play a minute of offers nothing: the evidence is unsettled, the keepsake is for men he really shared the floor with (the rule, on the real title report with his minutes taken out)", { timeout: 900000 }, async () => {
  const { before, report } = await realTitleRun();
  const dnp = unsettled(report);
  assert.equal(dnp.line.min, 0);
  assert.equal(dnp.isChampionship, true, "it is still the title game");
  assert.equal(gameEvidenceFromReport(dnp, rivalryLedger(before)).settled, false);
  assert.equal(gameEvidenceFromReport(report, rivalryLedger(before)).settled, true, "the control: with his minutes it is settled");
  assert.equal(keepsakeOffers(before, report), 1, "the control: the same game offers with his minutes");
  assert.equal(keepsakeOffers(before, dnp), 0, "and nothing without them");
  // the eligibility rule on its own too (offersForGame filters first, so the offer count alone cannot tell whether this gate is still there)
  const ledger0 = rivalryLedger(withRival(before, report).state);
  const asked = (game) => evaluateExchangeCandidate({ opponent: ledger0.rivals[0], game, respect: respectFromRival(ledger0.rivals[0]), meetings: 4 }).reason;
  assert.equal(asked(gameEvidenceFromReport(dnp, ledger0)), "GAME_NOT_SETTLED");
  assert.notEqual(asked(gameEvidenceFromReport(report, ledger0)), "GAME_NOT_SETTLED", "the control: his title game gets past that gate");
});

// The same rule through the real flow needs a title won with him on the bench: about 1 run in 700, so no scan can find one. `tx-17` is the first in (re-found 2026-12-18 after B240 — the old clean-title hint drifted into exactly this rare case; `tx-263` before it, re-found 2026-12-08 after B209)
// `find-playoff-seeds.mjs tx 241 1200`; when a GameSim change moves it, this test SKIPS (visibly) and the rule above still runs on the fixture.
test("a title won without playing a minute offers nothing (real run, the flow end to end; skipped when its rare seed has drifted)", { timeout: 900000 }, async (t) => {
  const r = await findPlayoffRun("title-dnp", { hint: "tx-17", scan: false, accept: (x) => x.reborn.playoffs.status === "champion" && x.title?.report.line.min === 0 });
  if (!r) return t.skip("tx-17 no longer wins a title without a minute after a GameSim change: re-find one with `node scripts/measure/find-playoff-seeds.mjs tx 241 1200 8` (the rule itself is covered by the fixture test above)");
  assert.equal(r.reborn.playoffs.status, "champion");
  assert.equal(r.title.report.line.min, 0);
  assert.equal(gameEvidenceFromReport(r.title.report, rivalryLedger(r.title.before)).settled, false);
  assert.ok(!jerseyState(r.reborn).offers.some((o) => o.gameId === r.title.report.gameId), "no offer from that game");
});

test("the offseason carries on from a title: contract, rollover, the next season starts clean; the honour, the jersey and the history stay", { timeout: 900000 }, async () => {
  const { before, report, reborn } = await realTitleRun();
  const { state } = withRival(before, report);
  // the title game's offer, as the player would have got it, then the season ends
  const rivalry = recordRivalryMeetings(rivalryLedger(state), report);
  const offered = offersForGame(jerseyState(state), { report, ledger: rivalry.ledger, rivalry }).state;
  const accepted = acceptJerseyExchange(offered, offered.offers[0].id).state;
  const final = structuredClone(reborn);
  final.rivalries = rivalry.ledger;
  final.jerseys = accepted;
  assert.equal(final.playoffs.status, "champion");
  const settled = settleContract(final, { year: 1997 });
  assert.ok(["resign", "minimum", "cut"].includes(settled.outcome.type));
  assert.equal(settled.outcome.games, 82, "the contract is judged on the 82 games, not on the playoffs");
  const rolled = rolloverSeason(settled.reborn, { year: 1997, players: ROWS });
  assert.equal(rolled.year, 1998);
  assert.equal(rolled.reborn.player.seasonYear, 1998);
  assert.equal(rolled.reborn.playoffs, undefined);
  assert.equal(rolled.reborn.league, undefined);
  assert.equal(rolled.reborn.honors.length, 1);
  assert.equal(rolled.reborn.honors[0].id, "champion:1997");
  assert.equal(rolled.reborn.seasonHistory[1997].playoffs.outcome, "champion");
  assert.equal(jerseyState(rolled.reborn).collection.length, 1, "the kept jersey stays");
  const next = buildSeason(rolled.reborn, ROWS);
  assert.equal(next.year, 1998);
  assert.equal(next.index, 0);
  assert.equal(rolled.reborn.player.seasonLog.filter((e) => e.year === 1998).length, 0);
  // a keepsake still open when the season ends lapses in the new one
  const lapsed = expireOffers(jerseyState({ jerseys: offered }), 1998);
  assert.ok(lapsed.offers.every((o) => o.status !== "pending"));
});
