/**
 * Custom Player: the rules (budgets, ceilings, body), the builder reducer, and the proof that he runs through the real Reborn pipeline
 * (create -> card -> games -> growth bounded by his own ceilings -> next season, older).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ORIGINS, ARCHETYPES, CUSTOM_ATTRIBUTES, FLOOR, attributeCap, templateBuild, spendOf, validateSpec, buildCustomPlayer,
} from "../js/reborn/customPlayer.js";
import { reduceBuilder, newSpec, customBuilderHtml } from "../js/ui/reborn/customBuilder.js";
import { createRebornFromChoice, creationHtml, creationChoices } from "../js/ui/reborn/creation.js";
import { customProfileHtml, createAvatarSlot, potentialOvr } from "../js/ui/reborn/customProfile.js";
import { buildPlayerCard } from "../js/reborn/identity.js";
import { nextSeasonCard } from "../js/reborn/contract.js";
import { buildSeason, playGame } from "../js/reborn/season.js";
import { awardGrowth, attributeCeiling } from "../js/career/playerGrowth.js";
import { roleForTrust } from "../js/reborn/trust.js";
import { overall } from "../js/data/players.js";
import { completeProspectCard } from "../js/data/prospectCard.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const named = (spec, name = "Test Hero") => ({ ...spec, name });
const ovrOf = (spec) => overall(completeProspectCard({ ...spec.attrs, pos: spec.pos, heightCm: spec.heightCm, weightKg: spec.weightKg }));

test("every archetype x origin template is a legal spec inside its budgets", () => {
  for (const origin of Object.keys(ORIGINS)) {
    for (const archetype of Object.keys(ARCHETYPES)) {
      const spec = named(newSpec({ origin, archetype }));
      const check = validateSpec(spec);
      assert.ok(check.ok, `${origin}/${archetype}: ${check.errors}`);
      const spent = spendOf(spec);
      assert.ok(spent.rating <= ORIGINS[origin].budget && spent.potential <= ORIGINS[origin].potentialBudget);
    }
  }
});

test("higher career starts are stronger now AND may grow further (design goal: ordered tiers)", () => {
  const tiers = ["undrafted", "rookie", "topProspect", "generational"];
  const ovr = tiers.map((origin) => ovrOf(newSpec({ origin, archetype: "allround" })));
  assert.deepEqual([...ovr].sort((a, b) => a - b), ovr);
  assert.ok(ovr[3] > ovr[0]);
  const room = tiers.map((origin) => spendOf(newSpec({ origin })).potential);
  assert.ok(room[3] > room[0]);
});

test("nobody reaches 99 everywhere: standard starts cap below 99, and a ceiling needs budget", () => {
  const spec = named(newSpec({ origin: "generational", archetype: "scorer" }));
  assert.ok(CUSTOM_ATTRIBUTES.some((a) => spec.ceilings[a] < 99));
  assert.equal(validateSpec({ ...spec, attrs: { ...spec.attrs, scoring: 99 } }).ok, false);
});

test("the body shifts caps but forbids nothing: a 211cm point guard and a shooting centre are legal", () => {
  const tallGuard = named({ ...newSpec({ origin: "rookie", archetype: "playmaker", heightCm: 211 }), pos: "PG" });
  assert.ok(validateSpec(tallGuard).ok);
  const shootingCenter = named({ ...newSpec({ origin: "rookie", archetype: "sniper", heightCm: 216 }), pos: "C" });
  assert.ok(validateSpec(shootingCenter).ok);
  assert.ok(shootingCenter.attrs.three >= 75, "a centre can be built around the three");
  assert.ok(attributeCap("speed", 220) < attributeCap("speed", 185), "tall: lower speed ceiling");
  assert.ok(attributeCap("block", 220) > attributeCap("block", 185), "tall: higher block ceiling");
});

test("the builder never overspends: a slider stops at what the budget allows; height changes refund", () => {
  let spec = newSpec({ origin: "rookie", archetype: "allround" });
  spec = reduceBuilder(spec, { type: "attr", key: "scoring", value: 99 });
  assert.ok(spendOf(spec).rating <= ORIGINS.rookie.budget);
  assert.ok(spec.attrs.scoring <= attributeCap("scoring", spec.heightCm, ORIGINS.rookie));
  spec = reduceBuilder(spec, { type: "ceil", key: "three", value: 99 });
  assert.ok(spendOf(spec).potential <= ORIGINS.rookie.potentialBudget);
  assert.ok(spec.ceilings.three >= spec.attrs.three);
  const lowered = reduceBuilder(spec, { type: "attr", key: "three", value: FLOOR });
  assert.ok(spendOf(lowered).potential <= ORIGINS.rookie.potentialBudget, "lowering a rating must not break the potential budget");
  const taller = reduceBuilder(named(spec), { type: "heightCm", value: 225 });
  assert.ok(validateSpec(taller).ok);
  assert.equal(reduceBuilder(spec, { type: "pos2", value: spec.pos }).pos2, null, "second position must differ");
});

test("sandbox has no budget, only the 99 wall", () => {
  let spec = newSpec({ origin: "sandbox" });
  for (const key of CUSTOM_ATTRIBUTES) spec = reduceBuilder(spec, { type: "attr", key, value: 99 });
  assert.ok(CUSTOM_ATTRIBUTES.some((k) => spec.attrs[k] === 99));
  assert.ok(validateSpec(named(spec)).ok);
});

test("builder panel renders, escapes the name, and the creation screen gains the fourth destiny", () => {
  const spec = named(newSpec({}), "<b>x</b>");
  const html = customBuilderHtml(spec, "en");
  assert.ok(!html.includes("<b>x</b>"));
  assert.equal((html.match(/data-cb-attr=/g) || []).length, 14);
  assert.equal((html.match(/data-cb-ceil=/g) || []).length, 14);
  const screen = creationHtml({ rows: ROWS, seed: "s", destiny: "custom", customSpec: spec });
  assert.ok(screen.includes('data-reborn-destiny="custom"') && screen.includes("data-cb-valid"));
  assert.ok(creationHtml({ rows: ROWS, seed: "s", destiny: "custom", customSpec: newSpec({}) }).includes('data-reborn-confirm="1" disabled'), "no name, no start");
});

function createHero(origin = "rookie", archetype = "playmaker", name = "Wang Cai") {
  const spec = named(newSpec({ origin, archetype }), name);
  const reborn = createRebornFromChoice({ seed: "custom-test", rows: ROWS, choice: { startYear: 1996, destiny: "custom", spec, look: { skin: "warm" } } });
  return { spec, reborn };
}

test("a custom player is a fictional+custom identity, with the origin's trust and a frozen look", () => {
  const { reborn } = createHero("generational");
  assert.equal(reborn.identity.kind, "fictional");
  assert.equal(reborn.identity.custom, true);
  assert.equal(reborn.identity.look.skin, "warm");
  assert.equal(reborn.player.coachTrust, ORIGINS.generational.trust);
  assert.equal(reborn.player.rotationRole, roleForTrust(ORIGINS.generational.trust));
  assert.equal(createHero("undrafted").reborn.player.coachTrust, 25, "undrafted keeps the old camp start");
  assert.throws(() => createRebornFromChoice({ seed: "x", rows: ROWS, choice: { startYear: 1996, destiny: "custom", spec: newSpec({}) } }), /invalid/);
});

test("the card keeps his body and ceilings, and he ages with the seasons", () => {
  const { spec, reborn } = createHero();
  const card = buildPlayerCard(reborn.identity, ROWS, { growth: reborn.player.growth, season: reborn.identity.season });
  assert.equal(card.heightCm, spec.heightCm);
  assert.equal(card.name, "Wang Cai");
  assert.ok(Number.isFinite(card.threeFg) && Number.isFinite(card.ft), "engine fields completed");
  assert.deepEqual(card.ceilings, buildCustomPlayer(spec, { seed: "custom-test" }).ceilings);
  const later = nextSeasonCard(reborn, { year: reborn.identity.season + 3, players: ROWS });
  assert.equal(later.age, card.age + 3);
});

test("growth stops at his own ceiling (and an ordinary fictional rookie is unaffected)", () => {
  const { reborn } = createHero("rookie", "allround");
  const card = buildPlayerCard(reborn.identity, ROWS, { growth: {}, season: reborn.identity.season });
  const tight = { ...card, ceilings: { ...card.ceilings, three: card.three + 2 } };
  assert.equal(attributeCeiling(tight, "three", card.three, []), card.three + 2);
  assert.equal(attributeCeiling({ ...card, ceilings: undefined }, "three", card.three, []), 99);
  let growth = {};
  const plans = { [card.bref]: { attributes: ["three"] } };
  let value = card.three;
  for (let i = 0; i < 60; i += 1) {
    const out = awardGrowth({ growth, plans, year: 1997, players: [{ ...tight, three: value }], lines: [{ id: card.id, name: card.name, min: 36, score: 90 }] });
    growth = out.growth;
    value = out.changes[card.id]?.three ?? value;
  }
  assert.equal(value, card.three + 2, "gained up to the ceiling and not one point more");
});

test("he plays real games on the real engine: no NaN lines, trust stays in range", async () => {
  const { reborn: start } = createHero("rookie", "scorer");
  const base = { ...buildSeason(start, ROWS), league: false };
  let reborn = start;
  for (let g = 0; g < 3; g += 1) {
    const out = await playGame(reborn, { ...base, index: g }, ROWS, {});
    reborn = out.reborn;
    assert.ok(Number.isFinite(out.report.line.min));
    assert.ok(Number.isFinite(out.report.line.pts ?? out.report.line.score ?? 0));
  }
  assert.ok(reborn.player.coachTrust >= 0 && reborn.player.coachTrust <= 100);
});

test("the 1995 start button is not a trap: a custom player starts there too, and templates never leave a hole at the floor", () => {
  const spec = named(newSpec({ origin: "rookie", archetype: "sniper", heightCm: 211 }));
  const reborn = createRebornFromChoice({ seed: "custom-1995", rows: ROWS, choice: { startYear: 1995, destiny: "custom", spec } });
  assert.equal(reborn.startYear, 1995);
  assert.equal(reborn.identity.season, 1996);
  // Undrafted is the hard start: 330 points cannot fund a specialist's core AND a baseline, so it is exempt on purpose.
  for (const origin of Object.keys(ORIGINS).filter((o) => o !== "undrafted")) {
    for (const archetype of Object.keys(ARCHETYPES)) {
      const { attrs } = templateBuild({ archetype, origin, heightCm: 198 });
      assert.ok(CUSTOM_ATTRIBUTES.every((a) => attrs[a] >= 40), `${origin}/${archetype} leaves an attribute near the floor`);
    }
  }
});

test("my-player panel: custom only; shows body, OVR now and at the cap, every rating against its ceiling, and the sandbox mark", () => {
  const { reborn } = createHero("rookie", "sniper");
  const card = buildPlayerCard(reborn.identity, ROWS, { growth: {}, season: reborn.identity.season });
  const html = customProfileHtml({ reborn, card, lang: "en" });
  assert.ok(html.includes("data-reborn-avatar") && html.includes(`${card.heightCm} cm`));
  assert.equal((html.match(/class="cp-bar"/g) || []).length, 14);
  assert.ok(potentialOvr(card) >= overall(card), "the cap can never be below where he is");
  assert.ok(!html.includes("sandbox-badge"));
  const sandbox = createHero("sandbox").reborn;
  assert.deepEqual(sandbox.rules, { sandbox: true });
  assert.equal(createHero("rookie").reborn.rules, undefined, "standard careers carry no custom-rules mark");
  const sbCard = buildPlayerCard(sandbox.identity, ROWS, { growth: {}, season: sandbox.identity.season });
  assert.ok(customProfileHtml({ reborn: sandbox, card: sbCard }).includes("sandbox-badge"));
  const historical = createRebornFromChoice({ seed: "h", rows: ROWS, choice: { startYear: 1996, destiny: "random" } });
  assert.equal(customProfileHtml({ reborn: historical, card }), "");
});

test("avatar slot draws the career's own look and disposes a mount that lost the race", async () => {
  const disposed = [];
  const stage = { isConnected: true };
  const root = { querySelector: () => stage };
  const slot = createAvatarSlot({ mount: async (_stage, { look }) => ({ look, dispose: () => disposed.push(look.skin) }) });
  assert.equal(await slot.mountInto(root, { skin: "warm" }), true);
  assert.equal(await slot.mountInto(root, { skin: "dark" }), true);
  assert.deepEqual(disposed, ["warm"], "the previous figure is released on the next render");
  assert.equal(await slot.mountInto({ querySelector: () => null }, { skin: "x" }), false);
  assert.equal(await slot.mountInto(root, null), false, "no frozen look (older careers), nothing to draw");
});

test("every fictional rookie ages with the seasons, not only custom players", () => {
  const pick = creationChoices(ROWS, "age-seed", 1996).fictional[0];
  const reborn = createRebornFromChoice({ seed: "age-seed", rows: ROWS, choice: { startYear: 1996, destiny: "fictional", bref: pick.bref } });
  const first = buildPlayerCard(reborn.identity, ROWS, { growth: {}, season: reborn.identity.season });
  const later = buildPlayerCard(reborn.identity, ROWS, { growth: {}, season: reborn.identity.season + 4 });
  assert.equal(later.age, first.age + 4);
});
