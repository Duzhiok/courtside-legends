// B236-B follow-up (owner 2026-12-15): a Reborn hero always has room to grow (current OVR + HERO_ROOM_FLOOR), the creation list shows the
// potential the run will really hold, and nothing else (the league's drafted cards, a custom hero) is touched.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { overall } from "../js/data/players.js";
import { completeProspectCard } from "../js/data/prospectCard.js";
import {
  HERO_ROOM_FLOOR, withHeroRoom, generatedProspects, identityForGenerated, drawIdentity, createRebornState,
} from "../js/reborn/identity.js";
import { creationChoices, creationHtml, campTeamFor } from "../js/ui/reborn/creation.js";
import { buildCustomPlayer } from "../js/reborn/customPlayer.js";
import { newSpec } from "../js/ui/reborn/customBuilder.js";
import { rookieClassForYear } from "../js/engine/leagueDraft.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const roomOf = (card) => overall(completeProspectCard({ ...card, ...card.ceilings })) - overall(completeProspectCard(card));
const classes = (n, year = 1996) => Array.from({ length: n }, (_, i) => generatedProspects(`room-t-${i}`, ROWS, year));

test("a hero chosen from the list has at least the floor of room, whatever the draw gave him", () => {
  let lifted = 0;
  let total = 0;
  for (const list of classes(25)) {
    for (const wrapper of list) {
      const hero = identityForGenerated(wrapper.player, campTeamFor("s", wrapper.player.bref, 1997), 1997, { potential: wrapper.potential });
      total += 1;
      if (hero.generated !== wrapper.player) lifted += 1;
      assert.ok(roomOf(hero.generated) >= HERO_ROOM_FLOOR - 1, `${hero.bref}: room ${roomOf(hero.generated)}`);
      assert.ok(hero.potential >= overall(completeProspectCard(wrapper.player)) + HERO_ROOM_FLOOR, "the stored potential matches the ceilings");
    }
  }
  assert.ok(lifted > total * 0.2 && lifted < total, `some, not all, needed lifting (${lifted}/${total})`);
});

test("a prospect that already has the room is not touched, and the lift is idempotent", () => {
  const wrapper = classes(25).flat().find((w) => w.potential >= overall(completeProspectCard(w.player)) + HERO_ROOM_FLOOR + 3);
  assert.ok(wrapper, "found a roomy prospect");
  const same = withHeroRoom(wrapper.player, wrapper.potential, wrapper.scoutingRange);
  assert.equal(same.player, wrapper.player);
  assert.equal(same.potential, wrapper.potential);
  const poor = classes(25).flat().find((w) => w.potential < overall(completeProspectCard(w.player)) + 2);
  const once = withHeroRoom(poor.player, poor.potential, poor.scoutingRange);
  const twice = withHeroRoom(once.player, once.potential, once.range);
  assert.deepEqual(twice.player.ceilings, once.player.ceilings);
  assert.equal(twice.potential, once.potential);
  assert.ok(once.range.min > poor.scoutingRange.min, "the scouting range moves with the potential");
});

test("the random draw gives the hero the same floor", () => {
  for (let n = 0; n < 40; n += 1) {
    const state = createRebornState(`room-draw-${n}`, ROWS, { startYear: 1996 });
    const identity = state.identity;
    if (identity.kind !== "fictional") continue;
    assert.ok(roomOf(identity.generated) >= HERO_ROOM_FLOOR - 1, `${identity.bref} room ${roomOf(identity.generated)}`);
  }
  assert.ok(drawIdentity);
});

test("the league's drafted cards keep the calibrated (real) room; a custom hero keeps his own ceilings", () => {
  const drafted = Array.from({ length: 12 }, (_, i) => rookieClassForYear(2030, { seed: `room-d-${i}`, minimumSize: 60, players: ROWS })).flat()
    .filter((p) => String(p.bref).startsWith("generated-"));
  assert.ok(drafted.some((p) => roomOf(p.player) < HERO_ROOM_FLOOR - 2), "the draft still has men with almost no room (the real thing)");
  const custom = buildCustomPlayer({ ...newSpec({ archetype: "allround", origin: "rookie" }), name: "Hero", age: 19 }, { seed: "x", startYear: 1996 });
  const out = withHeroRoom(custom, 50);
  assert.equal(out.player, custom, "a custom hero is not rewritten");
});

test("the creation list shows the potential the run will hold, and the picked hero holds exactly that", () => {
  const choices = creationChoices(ROWS, "room-list-1", 1996);
  assert.ok(choices.fictional.length > 0);
  for (const entry of choices.fictional) {
    assert.ok(entry.potential >= entry.ovr + HERO_ROOM_FLOOR, `${entry.bref}: potential ${entry.potential} vs OVR ${entry.ovr}`);
    assert.ok(entry.potentialRange.min <= entry.potential && entry.potential <= entry.potentialRange.max + 1);
    const wrapper = generatedProspects("room-list-1", ROWS, 1996).find((w) => w.player.bref === entry.bref);
    const hero = identityForGenerated(wrapper.player, campTeamFor("room-list-1", entry.bref, 1997), 1997, { potential: wrapper.potential });
    assert.equal(hero.potential, entry.potential, "list == run");
  }
  const html = creationHtml({ rows: ROWS, seed: "room-list-1", lang: "zh", startYear: 1996, destiny: "fictional" });
  const first = choices.fictional[0];
  assert.ok(html.includes(`潜力 ${first.potentialRange.min}–${first.potentialRange.max}`), "the pick row shows the range");
  assert.ok(creationHtml({ rows: ROWS, seed: "room-list-1", lang: "en", startYear: 1996, destiny: "fictional" }).includes("Potential "), "English too");
});
