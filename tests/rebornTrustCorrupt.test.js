/**
 * B361: corrupt-input guards for js/reborn/trust.js (clampTrust / roleForTrust /
 * expectedGameScore / nextTier / updateTrust / describeTrustChange). A corrupt
 * save or context must never fabricate trust, a rotation role/minutes, or a
 * training/takeover/agency delta (NaN reading as starter, "80" concatenating
 * to the cap, "false" paying training), and never throw; it falls back to the
 * existing defaults (trust 0 / bench expectation 4 / no delta). Valid inputs
 * are byte-identical (anchor test).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "../js/reborn/trust.js";
import { describeAsk } from "../js/reborn/ask.js";
import { describeStart } from "../js/reborn/start.js";
import { describeNegotiation } from "../js/reborn/negotiation.js";
import { negotiationHtml } from "../js/ui/reborn/negotiationView.js";
import { museumCareerLine } from "../js/ui/legacyMuseumView.js";
import { createRebornState } from "../js/reborn/identity.js";
import { settleRebornPromises } from "../js/reborn/promiseSettle.js";
import { makePromise, recordPerson } from "../js/career/careerRelationships.js";

test("anchor: valid trust inputs are unchanged", () => {
  assert.equal(T.clampTrust(50.5), 51);
  assert.equal(T.clampTrust(-3), 0);
  assert.equal(T.clampTrust(140), 100);
  assert.equal(T.roleForTrust(74), "rotation");
  assert.equal(T.roleForTrust(74, { vacancy: true }), "starter");
  assert.equal(T.roleForTrust(10), "dnp");
  assert.deepEqual(T.nextTier(74), { role: "starter", at: 75, missing: 1 });
  assert.equal(T.nextTier(90), null);
  assert.equal(T.expectedGameScore("starter"), 10);
  assert.equal(T.expectedGameScore("nope"), 4);
  assert.equal(T.roleRank("bench"), 2);
  assert.equal(T.roleRank("nope"), -1);
  assert.equal(T.tierFloor("rotation"), 50);
  assert.equal(T.trainingTrust("dnp"), 4);
  const u = T.updateTrust(50, { gameScore: 10, role: "bench", trainingDone: true, minutes: 20 });
  assert.deepEqual(u, {
    trust: 59, delta: 9, role: "bench",
    parts: [
      { kind: "performance", delta: 7, gameScore: 10, expected: 4 },
      { kind: "training", delta: 2 },
    ],
  });
  assert.equal(T.describeNextTier(74, "en"),
    "Next: Starter at trust 75 (1 to go). Finish the week's training (+2 a week); good minutes move it faster.");
  assert.match(T.describeTrustChange(u), /^信任 \+9：/);
});

test("clampTrust/roleForTrust/nextTier: corrupt trust reads 0/dnp, never starter, never throws", () => {
  for (const bad of [NaN, Infinity, -Infinity, "80", true, [80], null, undefined, {}, ""]) {
    assert.equal(T.clampTrust(bad), 0, `clampTrust(${String(bad)})`);
    assert.equal(T.roleForTrust(bad), "dnp", `roleForTrust(${String(bad)}) fabricates no minutes`);
  }
  assert.deepEqual(T.nextTier(NaN), { role: "garbage", at: 15, missing: 15 });
  assert.equal(T.roleForTrust(20, null), "garbage", "null opts do not throw");
  assert.equal(T.roleForTrust(20, { vacancy: "false" }), "garbage", "vacancy only counts as boolean true");
  assert.equal(T.roleForTrust(20, { vacancy: 1 }), "garbage");
});

test("expectedGameScore: prototype keys fall back to the bench expectation", () => {
  for (const role of ["constructor", "__proto__", "toString", "hasOwnProperty", null, 5]) {
    assert.equal(T.expectedGameScore(role), 4, `role=${String(role)}`);
  }
});

test("updateTrust: corrupt gameScore/trust/opts fabricate no delta and never throw", () => {
  assert.equal(T.updateTrust(50, null).delta, -5, "null opts read as the defaults, no throw");
  for (const gs of [Infinity, "20", true, [20]]) {
    const u = T.updateTrust(50, { gameScore: gs, role: "bench" });
    assert.equal(u.parts[0].gameScore, 0, `gameScore=${String(gs)} reads as the default 0`);
    assert.equal(u.delta, -5);
  }
  const nan = T.updateTrust(50, { gameScore: NaN, role: "bench" });
  assert.ok(Number.isFinite(nan.trust) && Number.isFinite(nan.delta), "NaN gameScore writes no NaN trust");
  assert.equal(T.updateTrust("80", { gameScore: 4, role: "bench" }).trust, 0, '"80" does not concatenate to the cap');
  assert.equal(T.updateTrust(NaN, { gameScore: 4, role: "bench" }).trust, 0);
  assert.equal(T.updateTrust(Infinity, { gameScore: 4, role: "bench" }).trust, 0);
});

test("updateTrust: string booleans and corrupt agency/decided pay nothing", () => {
  const base = { gameScore: 4, role: "bench" };
  assert.equal(T.updateTrust(50, { ...base, trainingDone: "false" }).delta, 0);
  assert.equal(T.updateTrust(50, { ...base, takeover: { attempted: "false", made: "false" } }).delta, 0);
  assert.equal(T.updateTrust(50, { ...base, takeover: { attempted: true, made: "false" } }).delta, -2,
    "made only counts as boolean true");
  assert.equal(T.updateTrust(50, { ...base, agency: { trustDelta: "5", verdict: "x" } }).delta, 0);
  assert.equal(T.updateTrust(50, { ...base, agency: { trustDelta: Infinity } }).delta, 0);
  assert.equal(T.updateTrust(50, { ...base, agency: "false" }).delta, 0);
  const dec = T.updateTrust(50, { ...base, minutes: 20, decided: { minutes: "10", gameScore: "20" } });
  assert.equal(dec.delta, 0, "corrupt decided line is ignored, judged normally");
  assert.equal(dec.parts[0].decided, undefined);
  const decNan = T.updateTrust(50, { ...base, minutes: 20, decided: { minutes: 10, gameScore: NaN } });
  assert.ok(Number.isFinite(decNan.trust) && Number.isFinite(decNan.delta));
});

test("describeTrustChange: corrupt change/parts render the neutral line, never throw", () => {
  assert.equal(T.describeTrustChange(null), "信任 +0：");
  assert.equal(T.describeTrustChange({ delta: 1, parts: 5 }), "信任 +1：");
  assert.equal(T.describeTrustChange({ delta: NaN, parts: [null, "x", 7] }), "信任 +0：");
  const line = T.describeTrustChange({
    delta: 1, role: "constructor",
    parts: [{ kind: "performance", gameScore: "9", expected: NaN, delta: "1", decided: { minutes: "x" } }],
  });
  assert.ok(!line.includes("NaN") && !line.includes("undefined"), line);
  assert.equal(T.describeTrustChange({ delta: -2, parts: [{ kind: "takeover", made: "false", delta: -2 }] }),
    "信任 -2：关键回合没打成 -2");
});

test("ROLE_MINUTES/ROLE_LABEL are frozen against pollution", () => {
  assert.ok(Object.isFrozen(T.ROLE_MINUTES));
  assert.ok(Object.isFrozen(T.ROLE_LABEL));
  assert.ok(Object.isFrozen(T.ROLE_LABEL.bench));
  assert.equal(T.ROLE_MINUTES.starter, 30);
});

// B362: B361 recorded residuals, trivial subset -- bare ROLE_LABEL consumer
// lookups (prototype keys read as "undefined"), updateTrust corrupt
// role/standing passthrough, promiseSettle local clampTrust coercion.
const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const FACTS = { role: "bench", meanGs: 5, judged: 5, expected: 4, trust: 40, trainedWeeks: 0, rivalName: "X", rivalGap: 1, reviewLeft: 1, reviewCooldown: 1, chanceLeft: 1 };

test("B362 anchor: valid consumer labels and settle are unchanged", () => {
  assert.match(describeAsk({ reason: "poor" }, FACTS, "en"), /"End of bench" tier/);
  assert.match(describeStart({ reason: "not-rotation" }, { ...FACTS, role: "rotation" }, "en"), /You are at "Rotation"/);
  assert.match(describeNegotiation({ verdict: "grant", tier: "rotation", done: true }, { ask: { kind: "role", tier: "rotation" } }, "en"),
    /start you next season at "Rotation" \(trust 50\)/);
  assert.match(museumCareerLine({ role: "COACH", seasons: 2 }, "en"), /Coach career/);
  assert.match(museumCareerLine({ role: "WIZARD", seasons: 2 }, "en"), /WIZARD/, "unknown role shown as-is");
});

test("B362: describeAsk/describeStart/describeNegotiation prototype role falls back to bench label", () => {
  for (const role of ["constructor", "__proto__", "toString", "nope", null, 7]) {
    const ask = describeAsk({ reason: "poor" }, { ...FACTS, role }, "en");
    assert.match(ask, /"End of bench" tier/, `ask role=${String(role)}: ${ask}`);
    const start = describeStart({ reason: "not-rotation" }, { ...FACTS, role }, "en");
    assert.match(start, /You are at "End of bench"/, `start role=${String(role)}: ${start}`);
    const neg = describeNegotiation({ verdict: "grant", tier: role, done: true }, { ask: { kind: "role", tier: role } }, "en");
    assert.ok(!neg.includes("undefined"), `neg tier=${String(role)}: ${neg}`);
    assert.match(neg, /"End of bench"/, `neg tier=${String(role)}: ${neg}`);
  }
});

test("B362: negotiationView struck line with corrupt grantedTier falls back to rotation label", () => {
  const reborn = createRebornState("b362-struck", ROWS);
  const year = reborn.player.seasonYear;
  reborn.player.negotiation = {
    outcome: "struck", year, to: reborn.player.teamId,
    ask: { kind: "role", tier: "rotation" }, grantedTier: "constructor", negotiatedTrust: 50,
  };
  const html = negotiationHtml({ reborn, year, rows: ROWS, card: {}, ui: { ask: "role:rotation", last: null }, offersOn: true, lang: "en" });
  assert.ok(!html.includes("undefined"), html);
  assert.match(html, /start at &quot;Rotation&quot; \(trust 50\)/);
});

test("B362: museumCareerLine prototype role is shown as-is, not blanked", () => {
  for (const role of ["constructor", "__proto__", "toString"]) {
    const line = museumCareerLine({ role, seasons: 2 }, "en");
    assert.match(line, new RegExp(`<strong>${role}</strong>`), `role=${role}: ${line}`);
  }
});

test("B362: updateTrust corrupt role normalizes to bench, corrupt standing falls back to role", () => {
  const u = T.updateTrust(50, { gameScore: 10, role: "constructor", standing: "__proto__", trainingDone: true, minutes: 20 });
  assert.equal(u.role, "bench");
  assert.equal(u.delta, 9, "bench expectation and non-DNP training pay, as before");
  const dnp = T.updateTrust(50, { gameScore: 10, role: "dnp", standing: "constructor", trainingDone: true, minutes: 20 });
  assert.equal(dnp.role, "dnp");
  assert.deepEqual(dnp.parts[1], { kind: "training", delta: 4 }, "corrupt standing reads as omitted: standing = role");
  const kept = T.updateTrust(50, { gameScore: 10, role: "nope", standing: "dnp", trainingDone: true, minutes: 20 });
  assert.equal(kept.role, "bench");
  assert.deepEqual(kept.parts[1], { kind: "training", delta: 4 }, "valid standing is kept");
});

test("B362 anchor: promiseSettle trust clamp overflow/corrupt base stay clamped, never NaN", () => {
  const settle = (coachTrust) => {
    const a = { playerIds: [] };
    recordPerson(a, { id: "coach", name: "Coach", role: "coach" });
    recordPerson(a, { id: "me", name: "Me", role: "player", bref: "me01" });
    makePromise(a, { makerId: "coach", targetId: "me", kind: "start", text: "start", madeSeason: 1996, madeGame: 0, check: { type: "start", dueAfterGames: 5 } });
    const log = [{ year: 1996, game: 1, min: 20, role: "bench", started: true }];
    const run = { seed: "s1", identity: { bref: "me01" }, player: { coachTrust, rotationRole: "bench", seasonLog: log }, timeline: { events: [] } };
    return settleRebornPromises(a, run).reborn.player.coachTrust;
  };
  assert.equal(settle(40), 43);
  assert.equal(settle(Number.MAX_VALUE), 100, "huge finite base + delta clamps to the cap, not the floor");
  assert.equal(settle("80"), 28, "corrupt base reads as the existing 25 fallback, string never coerced in");
  assert.equal(settle(NaN), 28);
});
