/**
 * Ratings must reach the game: the fields GameSim reads (zone percentages, sub-attributes) follow the 14 ratings when training, growth or aging
 * move them (data/prospectCard.js followRatings, called by buildPlayerCard). scripts/measure/stale-derived.mjs is the measurement behind it:
 * +15 rebound used to change nothing in games, +15 shooting changed a fifth of what it should.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ZONE_FIT, completeProspectCard, followRatings } from "../js/data/prospectCard.js";
import { buildPlayerCard } from "../js/reborn/identity.js";
import { createRebornFromChoice } from "../js/ui/reborn/creation.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);

const sample = () => completeProspectCard({ pos: "SF", heightCm: 200, scoring: 60, three: 60, mid: 60, paint: 60, defense: 60, rebound: 60, pass: 60, speed: 60, strength: 60, stamina: 60, iq: 60, clutch: 60, steal: 60, block: 60 });

test("the fit is one table: completeProspectCard fills from it and followRatings moves by its slopes", () => {
  const card = sample();
  const before = { ...card };
  card.three += 10;
  followRatings(card, before);
  assert.ok(Math.abs(card.threeFg - (before.threeFg + 10 * ZONE_FIT.threeFg.slope)) < 1e-9);
  assert.ok(Math.abs(card.ft - (before.ft + 5 * ZONE_FIT.ft.slope)) < 1e-9, "free throws follow the mean of three and mid");
  assert.equal(card.midFg, before.midFg, "a rating that did not move moves nothing");
});

test("rebounding, defence and handling sub-attributes follow their ratings", () => {
  const card = sample();
  const before = { ...card };
  Object.assign(card, { rebound: card.rebound + 12, defense: card.defense + 12, pass: card.pass + 12 });
  followRatings(card, before);
  assert.ok(card.offReb > before.offReb && card.defReb > before.defReb, "rebounding");
  assert.ok(card.perimDef > before.perimDef && card.interiorDef > before.interiorDef, "defence");
  assert.ok(card.handle > before.handle, "handling follows passing");
});

test("a real player's own quirks are kept: only the movement is added", () => {
  const card = { ...sample(), threeFg: 0.41 };   // a 60-rated three who really shoots 41%
  const before = { ...card };
  card.three += 5;
  followRatings(card, before);
  assert.ok(Math.abs(card.threeFg - (0.41 + 5 * ZONE_FIT.threeFg.slope)) < 1e-9);
});

test("no change, no effect; the clamps hold", () => {
  const card = sample();
  const snapshot = JSON.stringify(card);
  followRatings(card, { ...card });
  assert.equal(JSON.stringify(card), snapshot);
  const star = { ...sample(), threeFg: 0.499 };
  const was = { ...star };
  star.three += 40;
  followRatings(star, was);
  assert.equal(star.threeFg, ZONE_FIT.threeFg.max);
  assert.equal(followRatings(null, was), null);
});

test("buildPlayerCard: growth deltas and aging reach the fields the engine reads", () => {
  const reborn = createRebornFromChoice({ seed: "ff-1", rows: ROWS, choice: { startYear: 2001, destiny: "custom", spec: { ...newSpec({}), name: "Follow", age: 24 } } });
  const season = reborn.identity.season;
  const plain = buildPlayerCard(reborn.identity, ROWS, { growth: {}, season });
  const trained = buildPlayerCard(reborn.identity, ROWS, { growth: { [reborn.identity.bref]: { year: season, xp: 0, levels: 3, deltas: { rebound: 4, three: 4 } } }, season });
  assert.equal(trained.rebound, plain.rebound + 4);
  assert.ok(trained.defReb > plain.defReb && trained.offReb > plain.offReb, "trained rebounding reaches the boards");
  assert.ok(trained.threeFg > plain.threeFg, "trained shooting reaches the percentage");
  const old = buildPlayerCard(reborn.identity, ROWS, { growth: {}, season: season + 10 });
  assert.ok(old.defReb < plain.defReb && old.threeFg <= plain.threeFg, "an older hero rebounds worse and does not shoot better");
  assert.ok(old.perimDef < plain.perimDef, "an older hero defends the perimeter worse (his legs)");
});
