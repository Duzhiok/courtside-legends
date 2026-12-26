/**
 * B286 collectibles review: a corrupted pending offer (template missing or malformed in the stored
 * run state) must not be accepted into a phantom jersey. Before the fix, acceptJerseyExchange only
 * validated the evidence, so it minted an instance with no template: listOwnedJerseys filters such
 * instances out (the jersey is invisible everywhere) yet it still consumed the one-accepted-per-game
 * slot and the per-person-per-season slot. Refusing keeps the offer pending, so it can still be
 * declined or lapse at season end.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { acceptJerseyExchange, declineJerseyExchange } from "../js/collectibles/jerseyExchange.js";
import { listOwnedJerseys } from "../js/collectibles/jerseyCollection.js";

const offer = (overrides = {}) => ({
  id: "jersey-offer:g1:x01",
  type: "JERSEY_EXCHANGE",
  status: "pending",
  gameId: "g1",
  fromBref: "x01",
  fromName: "X",
  templateId: "exchange:x01:1997",
  template: { id: "exchange:x01:1997", releaseLevel: "story", playerName: "X", season: 1997 },
  signed: false,
  evidence: { id: "g1", settled: true, year: 1997, game: 3, won: true, margin: 2 },
  ...overrides,
});
const stateWith = (o) => ({ version: 1, offers: [o], collection: [] });

test("a pending offer whose template is missing is refused, not minted as an invisible jersey", () => {
  const { template: _template, ...noTemplate } = offer();
  const out = acceptJerseyExchange(stateWith(noTemplate), noTemplate.id);
  assert.equal(out.ok, false);
  assert.equal(out.reason, "INVALID_OFFER");
  assert.equal(out.state.offers[0].status, "pending", "still pending: decline / season-end lapse remain possible");
  assert.deepEqual(out.state.collection, [], "no phantom instance consuming the per-game slot");
});

test("a pending offer whose template is malformed (non-object or no id) is refused the same way", () => {
  for (const template of ["exchange:x01:1997", 42, {}, { id: "" }, { id: 7 }]) {
    const out = acceptJerseyExchange(stateWith(offer({ template })), "jersey-offer:g1:x01");
    assert.equal(out.ok, false, `template ${JSON.stringify(template)}`);
    assert.equal(out.reason, "INVALID_OFFER");
    assert.deepEqual(out.state.collection, []);
  }
});

test("a valid offer still accepts exactly as before, and a refused corrupted offer can still be declined", () => {
  const ok = acceptJerseyExchange(stateWith(offer()), "jersey-offer:g1:x01");
  assert.equal(ok.ok, true);
  assert.equal(ok.duplicate, false);
  assert.equal(listOwnedJerseys({ shop: {}, jerseyCollection: ok.state.collection }).length, 1, "the kept jersey is visible");

  const { template: _template, ...noTemplate } = offer();
  const declined = declineJerseyExchange(stateWith(noTemplate), noTemplate.id);
  assert.equal(declined.ok, true);
  assert.equal(declined.state.offers[0].status, "declined");
});
